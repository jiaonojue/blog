<script setup lang="ts">
/**
 * 渐进式折叠查词胶囊（直接挂载在阅读器根节点内，严守全屏可见 + 光标不消失 + 永不超屏截断）。
 *
 * 布局与防截断策略：
 *   · 不再使用 Teleport to="body"：全屏 Top Layer 下依然完全可见，且层级严守在 --z-cursor(300) 之下
 *   · 桌面端安全锚定在阅读器右上/居中安全区，头部与关闭按钮锁死在容器顶缘内，折叠面板内部独立滚动
 *   · 剧场模式下底缘自动避让底部对话框（绝不遮挡当前台词），手机端贴底半屏 Sheet
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  BookOpen,
  Check,
  ChevronDown,
  CornerUpRight,
  GitBranch,
  Layers,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from '@lucide/vue'
import {
  buildPitchPattern,
  conjugateJapaneseWord,
  loadJpDictEntry,
  loadJpGrammarMap,
} from '@/composables/jp/useJpData'
import { jpSettings, requestAiSentenceExplain, useJpDb } from '@/composables/jp/useJpDb'
import { useJpSpeech } from '@/composables/jp/useJpSpeech'
import type {
  JpAtmosphere,
  JpDictEntry,
  JpExampleTuple,
  JpGrammarItem,
  JpJumpRequest,
  JpLineAnnotation,
  JpSelectedTokenContext,
  JpWork,
} from '@/types/jp'

const props = withDefaults(
  defineProps<{
    open: boolean
    context: JpSelectedTokenContext | null
    /** 仅打开整句句法拆解模式（用户点击「句法」按钮时） */
    syntaxOnly?: boolean
    /** 当前是否处于剧场模式（用于底缘预留对话框空间，避免挡台词） */
    inTheater?: boolean
    work: JpWork
    target: string
    chapterTitle: string
    atmosphere?: JpAtmosphere
  }>(),
  {
    syntaxOnly: false,
    inTheater: false,
    atmosphere: 'terra',
  },
)

const emit = defineEmits<{
  close: []
  jump: [req: JpJumpRequest]
}>()

const jpDb = useJpDb()
const speech = useJpSpeech()

type FoldTab = 'conj' | 'examples' | 'syntax' | null
const activeTab = ref<FoldTab>(null)
const dictEntry = ref<JpDictEntry | null>(null)
const loadingDict = ref(false)
const grammarMap = ref<Record<string, JpGrammarItem>>({})
const passiveAck = ref(false)
const aiLoading = ref(false)
const aiAnswer = ref('')
const aiError = ref('')
const hasAiConfig = computed(() =>
  Boolean(jpSettings.aiApiBase.trim() && jpSettings.aiApiKey.trim()),
)

const POS_LABELS: Record<string, string> = {
  n: '名词',
  prop: '专有名词',
  pron: '代词',
  v: '动词',
  adj: 'い形容词',
  na: 'な形容词',
  adv: '副词',
  prt: '助词',
  aux: '助动词',
  conj: '接续词',
  int: '感叹词',
  adn: '连体词',
  pref: '接头辞',
  suf: '接尾辞',
  oth: '其他',
}

const token = computed(() => props.context?.token ?? null)
const dictId = computed(() => token.value?.[5] ?? 0)
const isProper = computed(() => Boolean(token.value && (token.value[6] & 1) !== 0))
const colloquialHint = computed(() => token.value?.[7] || '')
const isSaved = computed(() => (dictId.value > 0 ? jpDb.hasVocab(dictId.value) : false))
const isWeak = computed(() =>
  dictId.value > 0 ? jpDb.weakVocabIds.value.has(dictId.value) : false,
)
const isWordSpeaking = computed(() => speech.isSpeaking.value && speech.activeMode.value === 'word')

const displayWord = computed(() => {
  if (dictEntry.value?.w) return dictEntry.value.w
  if (!token.value) return ''
  return token.value[2] || token.value[0]
})

const displaySurface = computed(() => token.value?.[0] ?? '')
const displayReading = computed(() => {
  if (dictEntry.value?.r) return dictEntry.value.r
  return token.value?.[1] || token.value?.[0] || ''
})

const pitchPattern = computed(() => {
  const p = dictEntry.value?.p ?? -1
  if (p < 0) return []
  return buildPitchPattern(displayReading.value, p)
})

const pitchLabel = computed(() => {
  const p = dictEntry.value?.p ?? -1
  if (p < 0) return ''
  if (p === 0) return '◎0 平板'
  if (p === 1) return '① 头高'
  return `(${p}) 中高/尾高`
})

const conjugations = computed(() => {
  if (!dictEntry.value) return []
  return conjugateJapaneseWord(
    dictEntry.value.w,
    dictEntry.value.r,
    dictEntry.value.pos,
    dictEntry.value.ct,
  )
})

/** 按文节边界将整句 token 分组，保证 100% 全句有清晰结构拆解 */
const bunsetsuBlocks = computed(() => {
  const ann: JpLineAnnotation | null = props.context?.annotation ?? null
  if (!ann || !ann.t.length) return []
  const starts = ann.b.length ? ann.b : [0]
  const blocks: Array<{
    idx: number
    text: string
    tokens: JpLineAnnotation['t']
  }> = []
  for (let i = 0; i < starts.length; i++) {
    const from = starts[i]!
    const to = i + 1 < starts.length ? starts[i + 1]! : ann.t.length
    const slice = ann.t.slice(from, to).filter((t) => t[3] !== 'sym')
    if (!slice.length) continue
    blocks.push({
      idx: i,
      text: slice.map((t) => t[0]).join(''),
      tokens: slice,
    })
  }
  return blocks
})

const matchedGrammars = computed<JpGrammarItem[]>(() => {
  const ids = props.context?.annotation?.g ?? []
  return ids.map((id) => grammarMap.value[id]).filter((g): g is JpGrammarItem => Boolean(g))
})

watch(
  () => [props.open, props.context, props.syntaxOnly] as const,
  async ([isOpen, ctx, isSyntaxOnly]) => {
    passiveAck.value = false
    aiAnswer.value = ''
    aiError.value = ''
    if (!isOpen || !ctx) return
    activeTab.value = isSyntaxOnly ? 'syntax' : null
    void loadJpGrammarMap().then((m) => {
      grammarMap.value = m
    })
    const did = ctx.token[5]
    if (!isSyntaxOnly && did > 0) {
      loadingDict.value = true
      try {
        dictEntry.value = await loadJpDictEntry(did)
      } finally {
        loadingDict.value = false
      }
    } else {
      dictEntry.value = null
    }
  },
  { immediate: true },
)

function toggleTab(tab: FoldTab): void {
  activeTab.value = activeTab.value === tab ? null : tab
}

function onSpeakWordClick(): void {
  if (isWordSpeaking.value) {
    speech.stop()
  } else {
    void speech.speakWord(displayReading.value || displayWord.value)
  }
}

async function onAddVocab(): Promise<void> {
  if (!dictEntry.value || !props.context) return
  await jpDb.addVocabFromDict(dictEntry.value, {
    work: props.work,
    target: props.target,
    chapterTitle: props.chapterTitle,
    lineKey: props.context.lineKey,
    speaker: props.context.speaker,
    ja: props.context.ja,
    zh: props.context.zh,
  })
}

async function onMarkKnown(): Promise<void> {
  if (!dictId.value) return
  await jpDb.markVocabPassiveKnown(dictId.value)
  passiveAck.value = true
}

async function onRemoveVocab(): Promise<void> {
  if (!dictId.value) return
  await jpDb.removeVocab(dictId.value)
}

function onExampleJump(ex: JpExampleTuple): void {
  emit('jump', { work: ex[0], target: ex[1], lineKey: ex[2] })
  emit('close')
}

async function onRunAiExplain(): Promise<void> {
  if (!props.context || aiLoading.value) return
  aiLoading.value = true
  aiError.value = ''
  try {
    aiAnswer.value = await requestAiSentenceExplain(
      props.context.ja,
      props.context.zh,
      props.context.annotation?.s,
    )
  } catch (err) {
    aiError.value = err instanceof Error ? err.message : 'AI 精讲请求失败'
  } finally {
    aiLoading.value = false
  }
}

function onEsc(e: KeyboardEvent): void {
  if (e.key === 'Escape' && props.open) {
    e.stopPropagation()
    emit('close')
  }
}

onMounted(() => {
  window.addEventListener('keydown', onEsc)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onEsc)
})
</script>

<template>
  <div
    v-if="open && context"
    class="jp-pop-backdrop"
    :class="{ 'is-theater': inTheater }"
    :data-jp-atmosphere="atmosphere"
    @click.stop.self="emit('close')"
  >
    <section
      class="jp-pop-card"
      :class="{ 'is-syntax-mode': syntaxOnly, 'is-expanded': activeTab !== null }"
      role="dialog"
      aria-label="日语查词与句法拆解"
      @click.stop
    >
      <!-- 顶部固定栏（绝不随内容滚出或顶出屏幕） -->
      <header class="pop-head">
        <div class="pop-badges">
          <span v-if="syntaxOnly" class="badge is-accent">整句文节与语法拆解</span>
          <span v-if="!syntaxOnly && colloquialHint" class="badge is-col">
            口语还原：{{ displaySurface }} ← {{ colloquialHint }}
          </span>
          <span v-if="!syntaxOnly && isProper" class="badge is-prop">世界观专名 · 免背</span>
          <span v-if="!syntaxOnly && dictEntry?.j" class="badge is-jlpt">N{{ dictEntry.j }}</span>
          <span v-if="!syntaxOnly && token" class="badge is-pos">
            {{ POS_LABELS[token[3]] || token[3] }}
          </span>
          <span v-if="context.annotation?.s && syntaxOnly" class="badge is-pos">
            {{ context.annotation.s }}
          </span>
        </div>
        <button type="button" class="pop-close" aria-label="关闭查词胶囊" @click="emit('close')">
          <X :size="15" />
        </button>
      </header>

      <!-- 首屏极简主视图（查词模式，固定高度不截断） -->
      <div v-if="!syntaxOnly" class="pop-main">
        <div class="word-row">
          <div class="word-left">
            <strong class="word-head">{{ displayWord }}</strong>
            <span v-if="displaySurface && displaySurface !== displayWord" class="word-surf">
              （句中：{{ displaySurface }}）
            </span>
            <div class="reading-line">
              <span class="word-reading">{{ displayReading }}</span>
              <!-- 东京高低声调折线图 -->
              <span v-if="pitchPattern.length" class="pitch-vis" :title="`声调核：${pitchLabel}`">
                <span
                  v-for="(m, i) in pitchPattern"
                  :key="i"
                  class="pitch-mora"
                  :class="{ 'is-hi': m.high, 'is-drop': m.drop }"
                >
                  {{ m.mora }}
                </span>
                <small class="pitch-num">{{ pitchLabel }}</small>
              </span>
            </div>
          </div>

          <div class="word-actions">
            <button
              type="button"
              class="pop-btn"
              :class="{ 'is-speaking': isWordSpeaking }"
              :title="isWordSpeaking ? '停止朗读' : '朗读该词'"
              @click="onSpeakWordClick"
            >
              <Square v-if="isWordSpeaking" :size="12" />
              <Volume2 v-else :size="14" />
            </button>

            <template v-if="!isProper && dictEntry">
              <button v-if="!isSaved" type="button" class="pop-btn is-primary" @click="onAddVocab">
                <Plus :size="13" />
                <span>收词</span>
              </button>
              <template v-else>
                <button
                  v-if="isWeak && !passiveAck"
                  type="button"
                  class="pop-btn is-good"
                  title="顺手完成一次温和复习"
                  @click="onMarkKnown"
                >
                  <Check :size="13" />
                  <span>认得</span>
                </button>
                <span v-else class="saved-pill">
                  <Check :size="12" />
                  {{ passiveAck ? '已温和续命' : '已收词' }}
                </span>
                <button
                  type="button"
                  class="pop-btn is-danger"
                  title="从生词本移出"
                  @click="onRemoveVocab"
                >
                  <Trash2 :size="13" />
                </button>
              </template>
            </template>
          </div>
        </div>

        <p v-if="loadingDict" class="pop-gloss is-dim">正在查词分片……</p>
        <p v-else class="pop-gloss">{{ dictEntry?.z || '（暂无释义）' }}</p>

        <p v-if="token?.[4]" class="pop-conj-chip">当前句中形态：{{ token[4] }}</p>
      </div>

      <!-- 折叠页签栏（默认收起，点一下展开） -->
      <nav v-if="!syntaxOnly" class="pop-tabs" aria-label="展开深度词法与句法">
        <button
          type="button"
          class="fold-tab"
          :class="{ active: activeTab === 'conj' }"
          @click="toggleTab('conj')"
        >
          <GitBranch :size="12" />
          <span>变形活用</span>
          <ChevronDown :size="11" class="chev" :class="{ open: activeTab === 'conj' }" />
        </button>
        <button
          type="button"
          class="fold-tab"
          :class="{ active: activeTab === 'examples' }"
          @click="toggleTab('examples')"
        >
          <BookOpen :size="12" />
          <span>语境反查</span>
          <small v-if="dictEntry?.ex.length" class="tab-num">{{ dictEntry.ex.length }}</small>
        </button>
        <button
          type="button"
          class="fold-tab"
          :class="{ active: activeTab === 'syntax' }"
          @click="toggleTab('syntax')"
        >
          <Layers :size="12" />
          <span>句法拆解</span>
        </button>
      </nav>

      <!-- 独立滚动折叠内容面板（严格限高在容器内部，绝不顶出屏幕） -->
      <div v-if="activeTab === 'conj'" class="fold-panel">
        <p v-if="!conjugations.length" class="fold-empty">
          该词为非活用词（{{ POS_LABELS[dictEntry?.pos || ''] || '词条' }}），无动词/形容词变形表。
        </p>
        <div v-else class="conj-grid">
          <button
            v-for="row in conjugations"
            :key="row.label"
            type="button"
            class="conj-cell"
            :title="`点击朗读：${row.form}（${row.hint}）`"
            @click="speech.speakWord(row.reading)"
          >
            <span class="conj-lbl">{{ row.label }}</span>
            <strong class="conj-form">{{ row.form }}</strong>
            <small class="conj-hint">{{ row.hint }}</small>
          </button>
        </div>
      </div>

      <div v-else-if="activeTab === 'examples'" class="fold-panel">
        <p v-if="!dictEntry?.ex.length" class="fold-empty">
          语料中暂未收录更多双语例句，可在「工作台 → 台词搜索」中按关键词反查全库 50.9 万句。
        </p>
        <ul v-else class="ex-list">
          <li v-for="(ex, i) in dictEntry.ex" :key="i" class="ex-item">
            <div class="ex-top">
              <span class="ex-work" :class="`is-${ex[0]}`">
                {{ ex[0] === 'terra' ? '明日方舟' : '蔚蓝档案' }}
              </span>
              <span v-if="ex[3]" class="ex-spk">{{ ex[3] }}</span>
              <div class="ex-acts">
                <button
                  type="button"
                  class="ex-mini"
                  title="朗读例句"
                  @click="speech.speakSentence(ex[4])"
                >
                  <Volume2 :size="11" />
                </button>
                <button
                  type="button"
                  class="ex-mini"
                  title="跳到该句剧情"
                  @click="onExampleJump(ex)"
                >
                  <CornerUpRight :size="11" />
                </button>
              </div>
            </div>
            <p class="ex-ja">{{ ex[4] }}</p>
            <p class="ex-zh">{{ ex[5] }}</p>
          </li>
        </ul>
      </div>

      <div v-else-if="activeTab === 'syntax'" class="fold-panel">
        <div class="syntax-sentence">
          <p class="syn-ja">{{ context.ja }}</p>
          <p v-if="context.zh" class="syn-zh">{{ context.zh }}</p>
          <div class="syn-meta">
            <span v-if="context.annotation?.s" class="syn-style">
              语体：{{ context.annotation.s }}
            </span>
            <button
              type="button"
              class="ex-mini"
              @click="speech.speakSentence(context.ja, context.vo)"
            >
              <Volume2 :size="11" />
              <span>朗读整句</span>
            </button>
          </div>
        </div>

        <div v-if="bunsetsuBlocks.length" class="bunsetsu-wrap">
          <p class="syn-kicker">文节切分与逐词成分（100% 覆盖）</p>
          <div class="bunsetsu-flow">
            <div
              v-for="blk in bunsetsuBlocks"
              :key="blk.idx"
              class="bun-chip"
              :class="`tone-${blk.idx % 4}`"
            >
              <strong class="bun-text">{{ blk.text }}</strong>
              <div class="bun-sub">
                <span v-for="(t, ti) in blk.tokens" :key="ti" class="bun-tok">
                  {{ t[0] }}
                  <em>{{ POS_LABELS[t[3]] || t[3] }}{{ t[4] ? `·${t[4]}` : '' }}</em>
                </span>
              </div>
            </div>
          </div>
        </div>

        <div v-if="matchedGrammars.length" class="grammar-wrap">
          <p class="syn-kicker">命中的核心语法</p>
          <div v-for="g in matchedGrammars" :key="g.id" class="gram-card">
            <div class="gram-head">
              <span class="gram-lvl">{{ g.level }}</span>
              <strong>{{ g.title }}</strong>
            </div>
            <p class="gram-formula">{{ g.formula }}</p>
            <p class="gram-mean">{{ g.meaning }}</p>
            <p class="gram-note">{{ g.note }}</p>
          </div>
        </div>
        <p v-else class="fold-empty">本句为简洁基础句式，可结合上方文节切分与助词标注直接理解。</p>

        <div class="ai-explain-box">
          <div class="ai-head">
            <span class="syn-kicker">AI 长难句深度精讲（可选）</span>
            <button type="button" class="ex-mini" :disabled="aiLoading" @click="onRunAiExplain">
              <Sparkles :size="11" />
              <span>
                {{ aiLoading ? '精讲中…' : hasAiConfig ? 'AI 深度精讲' : '未配置 API Key' }}
              </span>
            </button>
          </div>
          <p v-if="aiError" class="ai-err">{{ aiError }}</p>
          <p v-else-if="aiAnswer" class="ai-ans">{{ aiAnswer }}</p>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
/* 严守在 --z-cursor(300) 之下，且位于阅读器根节点内，保证非全屏不遮光标、全屏 Top Layer 完全可见 */
.jp-pop-backdrop {
  --jp-accent: var(--accent);
  --jp-accent-soft: color-mix(in srgb, var(--accent) 16%, transparent);
  position: absolute;
  inset: 0;
  z-index: 240;
  display: flex;
  align-items: flex-start;
  justify-content: flex-end;
  padding: 54px 16px 16px;
  background: transparent;
}

.jp-pop-backdrop.is-theater {
  /* 剧场模式顶部避让主行+学习行双层 HUD，底部留出对话框视区，绝不撞车或挡台词 */
  padding: 86px 16px clamp(156px, 28%, 250px);
}

.jp-pop-backdrop[data-jp-atmosphere='kivotos'] {
  --jp-accent: var(--bms-lane-2, #38bdf8);
  --jp-accent-soft: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 18%, transparent);
}

.jp-pop-backdrop[data-jp-atmosphere='terra'] {
  --jp-accent: var(--bms-bpm, #f59e0b);
  --jp-accent-soft: color-mix(in srgb, var(--bms-bpm, #f59e0b) 18%, transparent);
}

.jp-pop-card {
  width: min(440px, 100%);
  max-height: 100%;
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  border: 1px solid color-mix(in srgb, var(--jp-accent) 44%, var(--line));
  background: color-mix(in srgb, var(--surface) 95%, var(--bg));
  color: var(--ink);
  box-shadow: var(--shadow-lift);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  overflow: hidden;
}

.jp-pop-card.is-syntax-mode {
  margin-inline: auto;
  width: min(580px, 100%);
}

.pop-head {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px 6px;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
  background: linear-gradient(90deg, var(--jp-accent-soft), transparent 72%);
}

.pop-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.badge {
  font-size: 10.5px;
  padding: 2px 7px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
  line-height: 1.3;
}

.badge.is-accent {
  border-color: color-mix(in srgb, var(--jp-accent) 55%, transparent);
  background: var(--jp-accent-soft);
  color: var(--jp-accent);
  font-weight: 600;
}

.badge.is-col {
  border-color: color-mix(in srgb, var(--local-ink) 50%, transparent);
  background: color-mix(in srgb, var(--local-ink) 14%, transparent);
  color: var(--local-ink);
}

.badge.is-prop {
  border-style: dashed;
  color: var(--ink-soft);
}

.badge.is-jlpt {
  font-family: var(--font-mono);
  font-weight: 600;
  color: var(--jp-accent);
  border-color: color-mix(in srgb, var(--jp-accent) 45%, transparent);
}

.pop-close {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  color: var(--ink-soft);
  flex-shrink: 0;
}

.pop-close:hover {
  background: var(--bg-soft);
  color: var(--ink);
}

.pop-main {
  flex-shrink: 0;
  padding: 10px 14px 9px;
}

.word-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.word-head {
  font-size: 1.15rem;
  font-weight: 700;
  line-height: 1.25;
}

.word-surf {
  font-size: 11.5px;
  color: var(--ink-soft);
}

.reading-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}

.word-reading {
  font-size: 12.5px;
  color: var(--ink-soft);
}

/* 东京高低声调折线微图 */
.pitch-vis {
  display: inline-flex;
  align-items: center;
  gap: 0;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--bg-soft);
  font-size: 11px;
}

.pitch-mora {
  display: inline-block;
  padding: 2px 1.5px 0;
  border-top: 2px solid transparent;
  line-height: 1.2;
}

.pitch-mora.is-hi {
  border-top-color: var(--jp-accent);
  color: var(--ink);
}

.pitch-mora.is-drop {
  border-right: 2px solid var(--jp-accent);
  padding-right: 3px;
}

.pitch-num {
  margin-left: 5px;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--jp-accent);
}

.word-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.pop-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink);
  font-size: 11.5px;
  transition:
    border-color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.pop-btn:hover {
  border-color: var(--jp-accent);
  color: var(--jp-accent);
}

.pop-btn.is-speaking {
  border-color: var(--jp-accent);
  background: var(--jp-accent-soft);
  color: var(--jp-accent);
}

.pop-btn.is-primary {
  background: var(--jp-accent);
  border-color: var(--jp-accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.pop-btn.is-good {
  border-color: color-mix(in srgb, var(--local-ink) 65%, transparent);
  background: color-mix(in srgb, var(--local-ink) 16%, transparent);
  color: var(--local-ink);
  font-weight: 600;
}

.pop-btn.is-danger {
  padding: 0 7px;
  color: var(--ink-soft);
}

.pop-btn.is-danger:hover {
  border-color: var(--stamp-ink);
  color: var(--stamp-ink);
}

.saved-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11px;
  color: var(--local-ink);
  padding: 0 6px;
}

.pop-gloss {
  margin-top: 7px;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--ink);
}

.pop-gloss.is-dim {
  color: var(--ink-soft);
}

.pop-conj-chip {
  margin-top: 4px;
  font-size: 11px;
  color: var(--ink-soft);
}

/* 底部折叠页签条 */
.pop-tabs {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding: 6px 10px 7px;
  border-top: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
  background: color-mix(in srgb, var(--bg-soft) 70%, transparent);
}

.fold-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 5px 4px;
  border-radius: 8px;
  font-size: 11px;
  white-space: nowrap;
  color: var(--ink-soft);
  border: 1px solid transparent;
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.fold-tab:hover {
  color: var(--ink);
  background: var(--surface);
}

.fold-tab.active {
  background: var(--surface);
  border-color: color-mix(in srgb, var(--jp-accent) 45%, var(--line));
  color: var(--jp-accent);
  font-weight: 600;
}

.tab-num {
  font-family: var(--font-mono);
  font-size: 10px;
  opacity: 0.75;
}

.chev {
  transition: transform var(--t-fast) var(--ease-out);
}

.chev.open {
  transform: rotate(180deg);
}

/* 独立滚动折叠面板：flex: 1 + min-height: 0，严格锁死在屏幕可见区域内 */
.fold-panel {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 14px 12px;
  border-top: 1px solid var(--line);
}

.fold-empty {
  font-size: 12px;
  color: var(--ink-soft);
  line-height: 1.5;
}

.conj-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.conj-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  padding: 6px 8px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  text-align: left;
  transition: border-color var(--t-fast) var(--ease-out);
}

.conj-cell:hover {
  border-color: var(--jp-accent);
}

.conj-lbl {
  font-size: 10px;
  color: var(--jp-accent);
  font-weight: 600;
}

.conj-form {
  font-size: 12.5px;
  color: var(--ink);
}

.conj-hint {
  font-size: 10px;
  color: var(--ink-soft);
}

.ex-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  list-style: none;
  padding: 0;
  margin: 0;
}

.ex-item {
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.ex-top {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}

.ex-work {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  font-weight: 600;
}

.ex-work.is-terra {
  background: color-mix(in srgb, var(--bms-bpm, #f59e0b) 20%, transparent);
  color: var(--bms-bpm, #f59e0b);
}

.ex-work.is-kivotos {
  background: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 20%, transparent);
  color: var(--bms-lane-2, #38bdf8);
}

.ex-spk {
  font-size: 11px;
  color: var(--ink-soft);
}

.ex-acts {
  margin-left: auto;
  display: flex;
  gap: 4px;
}

.ex-mini {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 7px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 10.5px;
}

.ex-mini:hover {
  border-color: var(--jp-accent);
  color: var(--jp-accent);
}

.ex-ja {
  font-size: 12.5px;
  line-height: 1.5;
}

.ex-zh {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

/* 句法拆解 */
.syntax-sentence {
  padding: 9px 11px;
  border-radius: 10px;
  background: var(--bg-soft);
  border: 1px solid var(--line);
  margin-bottom: 10px;
}

.syn-ja {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.55;
}

.syn-zh {
  margin-top: 3px;
  font-size: 12px;
  color: var(--ink-soft);
}

.syn-meta {
  margin-top: 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.syn-style {
  font-size: 11px;
  color: var(--jp-accent);
  font-weight: 600;
}

.syn-kicker {
  font-size: 11px;
  color: var(--ink-soft);
  margin-bottom: 6px;
  font-weight: 600;
}

.bunsetsu-wrap {
  margin-bottom: 10px;
}

.bunsetsu-flow {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.bun-chip {
  padding: 5px 8px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.bun-chip.tone-0 {
  border-color: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 45%, var(--line));
}

.bun-chip.tone-1 {
  border-color: color-mix(in srgb, var(--bms-bpm, #f59e0b) 45%, var(--line));
}

.bun-chip.tone-2 {
  border-color: color-mix(in srgb, var(--local-ink, #6ee7b0) 45%, var(--line));
}

.bun-chip.tone-3 {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
}

.bun-text {
  display: block;
  font-size: 12.5px;
}

.bun-sub {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 2px;
}

.bun-tok {
  font-size: 10.5px;
  color: var(--ink-soft);
}

.bun-tok em {
  font-style: normal;
  margin-left: 2px;
  opacity: 0.85;
}

.gram-card {
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--jp-accent) 35%, var(--line));
  background: color-mix(in srgb, var(--jp-accent) 7%, var(--bg-soft));
  margin-bottom: 7px;
}

.gram-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.gram-lvl {
  font-family: var(--font-mono);
  font-size: 10px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: var(--jp-accent);
  color: var(--accent-ink);
  font-weight: 700;
}

.gram-formula {
  margin-top: 4px;
  font-size: 11px;
  color: var(--jp-accent);
}

.gram-mean {
  margin-top: 2px;
  font-size: 12.5px;
  font-weight: 600;
}

.gram-note {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--ink-soft);
  line-height: 1.45;
}

.ai-explain-box {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
}

.ai-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ai-err {
  margin-top: 5px;
  font-size: 11.5px;
  color: var(--stamp-ink);
}

.ai-ans {
  margin-top: 6px;
  padding: 8px 10px;
  border-radius: 9px;
  background: var(--bg-soft);
  border: 1px solid var(--line);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
}

/* 手机端优雅停靠底部半屏 Sheet，绝不遮挡角色脸部 */
@media (max-width: 720px) {
  .jp-pop-backdrop,
  .jp-pop-backdrop.is-theater {
    align-items: flex-end;
    justify-content: center;
    padding: 0;
    background: rgba(0, 0, 0, 0.28);
  }

  .jp-pop-card,
  .jp-pop-card.is-syntax-mode {
    width: 100%;
    max-height: 60%;
    border-radius: 18px 18px 0 0;
    border-bottom: none;
  }

  .conj-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
