<script setup lang="ts">
/**
 * 共享日语学习工作台浮层（Phase 0~3 完整 7 页签版 —— 挂载在阅读器根节点内，不离场、全屏可见、零首屏体积）。
 *
 * 7 大标签页：
 *   1. 复习 & 词书（佛系 FSRS-5 翻面卡 + 4 套词书：章节预习 / 五十音 / TOP 2000 / JLPT N5~N1）
 *   2. 双作语料本（筛选 / 标签笔记 / 一键转完形听写自测 / 跳回原剧场）
 *   3. 语法 & 活用（JLPT N5~N1 语法手册 + 12 形态活用器 + 动词变形测验）
 *   4. 语序 & 角色（词块语序重组小练 + 60 位本命角色词包与角落轻量立绘伴学）
 *   5. 50 万句搜索（双作台词秒搜，支持作品/官配原声/角色筛选）
 *   6. 自由文本精读（粘贴歌词/推文/字幕，即时切分与反查）
 *   7. 看板 & 设置（12 周热力图 / JLPT 进度 / 4 枚日语集章 / Anki & MD 导出 / Gist 同步 / AI 精讲 & 快捷键）
 */
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  BarChart3,
  BookMarked,
  BookOpen,
  Check,
  CornerUpRight,
  FileText,
  GitBranch,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from '@lucide/vue'
import {
  buildPitchPattern,
  loadJpCharacters,
  loadJpDictBatch,
  loadJpDictEntry,
  loadJpJlptBook,
  loadJpKanaBook,
  loadJpPreviewIndex,
  loadJpTop2000,
} from '@/composables/jp/useJpData'
import { jpSettings, useJpDb } from '@/composables/jp/useJpDb'
import { pickChillReviewBatch, previewRatingIntervals } from '@/composables/jp/useJpFsrs'
import { useJpSpeech } from '@/composables/jp/useJpSpeech'
import { kivotosShardUrl } from '@/composables/useKivotosLibrary'
import { terraAssetUrl } from '@/composables/useTerraLibrary'
import type {
  FsrsRating,
  JpAtmosphere,
  JpCharacterPack,
  JpCorpusItem,
  JpDictEntry,
  JpExampleTuple,
  JpJlptPayload,
  JpJumpRequest,
  JpKanaBook,
  JpTopWordTuple,
  JpVocabCard,
  JpWork,
} from '@/types/jp'

const JpGrammarTab = defineAsyncComponent(() => import('@/components/jp/hub/JpGrammarTab.vue'))
const JpPracticeCharTab = defineAsyncComponent(
  () => import('@/components/jp/hub/JpPracticeCharTab.vue'),
)
const JpSearchTab = defineAsyncComponent(() => import('@/components/jp/hub/JpSearchTab.vue'))
const JpFreeTextTab = defineAsyncComponent(() => import('@/components/jp/hub/JpFreeTextTab.vue'))
const JpDashboardTab = defineAsyncComponent(() => import('@/components/jp/hub/JpDashboardTab.vue'))

const props = withDefaults(
  defineProps<{
    open: boolean
    atmosphere?: JpAtmosphere
    currentPreviewKey?: string
    currentChapterLabel?: string
  }>(),
  {
    atmosphere: 'terra',
    currentPreviewKey: '',
    currentChapterLabel: '',
  },
)

const emit = defineEmits<{
  close: []
  jump: [req: JpJumpRequest]
}>()

const jpDb = useJpDb()
const speech = useJpSpeech()

type HubTab = 'review' | 'corpus' | 'grammar' | 'practice' | 'search' | 'freetext' | 'dashboard'
const activeTab = ref<HubTab>('review')

/* ── 角落轻量本命角色立绘伴学 ──────────────────────────── */
const allCharacters = ref<JpCharacterPack[]>([])
const companionChar = computed<JpCharacterPack | null>(() => {
  if (!jpSettings.showCompanion || !jpSettings.favoriteCharId) return null
  return allCharacters.value.find((c) => c.id === jpSettings.favoriteCharId) ?? null
})
const companionAvatarUrl = computed(() => {
  const c = companionChar.value
  if (!c?.avatar) return ''
  return c.work === 'terra' ? terraAssetUrl(`img/${c.avatar}`) : kivotosShardUrl(c.avatar)
})

/* ── Tab 1: 佛系 FSRS 翻面卡 & 4 套内置词书 ─────────────── */
type ReviewSub = 'fsrs' | 'preview' | 'kana' | 'top2000' | 'jlpt'
const reviewSub = ref<ReviewSub>('fsrs')

const reviewQueue = ref<JpVocabCard[]>([])
const reviewIdx = ref(0)
const flipped = ref(false)
const sessionDone = ref(0)
const activeCardDict = ref<JpDictEntry | null>(null)
const exampleCursor = ref(0)

const currentCard = computed<JpVocabCard | null>(() => reviewQueue.value[reviewIdx.value] ?? null)

const currentCardPitch = computed(() => {
  const c = currentCard.value
  if (!c || c.pitch < 0) return []
  return buildPitchPattern(c.reading, c.pitch)
})

const currentCardExamples = computed<JpExampleTuple[]>(() => {
  const list: JpExampleTuple[] = []
  const c = currentCard.value
  if (c?.source?.ja) {
    list.push([
      c.source.work,
      c.source.target,
      c.source.lineKey,
      c.source.speaker || '',
      c.source.ja,
      c.source.zh,
    ])
  }
  for (const ex of activeCardDict.value?.ex ?? []) {
    if (!list.some((x) => x[4] === ex[4])) list.push(ex)
  }
  return list
})

const activeExample = computed<JpExampleTuple | null>(() => {
  const list = currentCardExamples.value
  if (!list.length) return null
  return list[exampleCursor.value % list.length] ?? list[0] ?? null
})

const intervalPreviews = computed(() =>
  currentCard.value ? previewRatingIntervals(currentCard.value) : null,
)

function refreshReviewBatch(): void {
  reviewQueue.value = pickChillReviewBatch(jpDb.vocabList.value, 10)
  reviewIdx.value = 0
  flipped.value = false
  exampleCursor.value = 0
}

watch(
  currentCard,
  async (card) => {
    exampleCursor.value = 0
    if (!card) {
      activeCardDict.value = null
      return
    }
    activeCardDict.value = await loadJpDictEntry(card.dictId)
  },
  { immediate: true },
)

function jumpToActiveExample(): void {
  const ex = activeExample.value
  if (!ex) return
  emit('jump', { work: ex[0], target: ex[1], lineKey: ex[2] })
  emit('close')
}

async function onRateCard(rating: FsrsRating): Promise<void> {
  const card = currentCard.value
  if (!card) return
  await jpDb.rateVocab(card.dictId, rating)
  sessionDone.value += 1
  flipped.value = false
  if (reviewIdx.value + 1 < reviewQueue.value.length) {
    reviewIdx.value += 1
  } else {
    reviewQueue.value = []
  }
}

/* 词书 A: 当前章节预习词包 */
const previewEntries = ref<JpDictEntry[]>([])
const loadingPreview = ref(false)

async function loadCurrentPreview(): Promise<void> {
  if (!props.currentPreviewKey) {
    previewEntries.value = []
    return
  }
  loadingPreview.value = true
  try {
    const idx = await loadJpPreviewIndex()
    const ids = idx?.chapters[props.currentPreviewKey] ?? []
    previewEntries.value = ids.length ? await loadJpDictBatch(ids) : []
  } finally {
    loadingPreview.value = false
  }
}

async function addAllEntries(entries: JpDictEntry[]): Promise<void> {
  for (const entry of entries) {
    if (!jpDb.hasVocab(entry.id)) {
      await jpDb.addVocabFromDict(entry)
    }
  }
}

/* 词书 B: 五十音 */
const kanaBook = ref<JpKanaBook | null>(null)
const kanaView = ref<'seion' | 'dakuon' | 'yoon' | 'confusables'>('confusables')

/* 词书 C: TOP 2000 高频剧情词 */
const top2000Raw = ref<JpTopWordTuple[]>([])
const topPage = ref(0)
const topEntries = ref<Array<{ entry: JpDictEntry; freq: number }>>([])
const loadingTop = ref(false)

async function loadTopPage(page: number): Promise<void> {
  topPage.value = Math.max(0, page)
  if (!top2000Raw.value.length) {
    const data = await loadJpTop2000()
    top2000Raw.value = data?.items ?? []
  }
  const slice = top2000Raw.value.slice(topPage.value * 30, topPage.value * 30 + 30)
  if (!slice.length) {
    topEntries.value = []
    return
  }
  loadingTop.value = true
  try {
    const dicts = await loadJpDictBatch(slice.map((s) => s[0]))
    const byId = new Map(dicts.map((d) => [d.id, d]))
    topEntries.value = slice
      .map((s) => ({ entry: byId.get(s[0])!, freq: s[1] }))
      .filter((x) => Boolean(x.entry))
  } finally {
    loadingTop.value = false
  }
}

/* 词书 D: JLPT N5~N1 分级词书 */
const jlptPayload = ref<JpJlptPayload | null>(null)
const jlptLevel = ref<'N5' | 'N4' | 'N3' | 'N2' | 'N1'>('N5')
const jlptEntries = ref<JpDictEntry[]>([])
const loadingJlpt = ref(false)

async function loadJlptLevel(lvl: 'N5' | 'N4' | 'N3' | 'N2' | 'N1'): Promise<void> {
  jlptLevel.value = lvl
  if (!jlptPayload.value) jlptPayload.value = await loadJpJlptBook()
  const ids = (jlptPayload.value?.levels[lvl] ?? []).slice(0, 60)
  loadingJlpt.value = true
  try {
    jlptEntries.value = ids.length ? await loadJpDictBatch(ids) : []
  } finally {
    loadingJlpt.value = false
  }
}

watch(reviewSub, (sub) => {
  if (sub === 'top2000' && !topEntries.value.length) void loadTopPage(0)
  else if (sub === 'jlpt' && !jlptEntries.value.length) void loadJlptLevel(jlptLevel.value)
  else if (sub === 'kana' && !kanaBook.value) {
    void loadJpKanaBook().then((b) => {
      kanaBook.value = b
    })
  }
})

/* ── Tab 2: 双作统一语料本 + 一键转完形/听写自测 ────────── */
const corpusFilter = ref<'all' | JpWork>('all')
const corpusQuery = ref('')
const editingCorpusKey = ref('')
const editNoteDraft = ref('')
const editTagsDraft = ref('')
const clozeItem = ref<JpCorpusItem | null>(null)
const clozeReveal = ref(false)

const filteredCorpus = computed<JpCorpusItem[]>(() => {
  const q = corpusQuery.value.trim().toLowerCase()
  return jpDb.corpusList.value.filter((item) => {
    if (corpusFilter.value !== 'all' && item.work !== corpusFilter.value) return false
    if (!q) return true
    return `${item.ja} ${item.zh} ${item.speaker || ''} ${item.chapterTitle} ${item.note} ${item.tags.join(' ')}`
      .toLowerCase()
      .includes(q)
  })
})

const clozeMaskedJa = computed(() => {
  if (!clozeItem.value) return ''
  if (clozeReveal.value) return clozeItem.value.ja
  // 遮罩句子中段核心词块，方便听写/填空自测
  const s = clozeItem.value.ja
  if (s.length <= 6) return '＿＿＿＿'
  const cutStart = Math.floor(s.length * 0.28)
  const cutEnd = Math.min(s.length - 1, Math.ceil(s.length * 0.72))
  return `${s.slice(0, cutStart)}［ ＿＿＿＿ ］${s.slice(cutEnd)}`
})

function startEditCorpus(item: JpCorpusItem): void {
  editingCorpusKey.value = item.key
  editNoteDraft.value = item.note
  editTagsDraft.value = item.tags.join(' ')
}

async function saveCorpusEdit(key: string): Promise<void> {
  const tags = editTagsDraft.value
    .split(/[\s,，、]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6)
  await jpDb.updateCorpusMeta(key, { tags, note: editNoteDraft.value.trim() })
  editingCorpusKey.value = ''
}

function speakCorpusItem(item: JpCorpusItem): void {
  const voUrl = item.vo ? kivotosShardUrl(item.vo) : undefined
  void speech.speakSentence(item.ja, voUrl)
}

function handleSubJump(req: JpJumpRequest): void {
  emit('jump', req)
  emit('close')
}

watch(
  () => props.open,
  async (isOpen) => {
    if (!isOpen) return
    sessionDone.value = 0
    clozeItem.value = null
    refreshReviewBatch()
    void loadCurrentPreview()
    if (!kanaBook.value) {
      void loadJpKanaBook().then((b) => {
        kanaBook.value = b
      })
    }
    if (!allCharacters.value.length) {
      void loadJpCharacters().then((c) => {
        allCharacters.value = c?.items ?? []
      })
    }
  },
  { immediate: true },
)

watch(
  () => props.currentPreviewKey,
  () => {
    if (props.open) void loadCurrentPreview()
  },
)

function onKeydown(e: KeyboardEvent): void {
  if (!props.open) return
  const tag = (e.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
  if (e.key === 'Escape') {
    e.stopPropagation()
    emit('close')
    return
  }
  if (activeTab.value === 'review' && reviewSub.value === 'fsrs' && currentCard.value) {
    if (e.key === ' ') {
      e.preventDefault()
      flipped.value = !flipped.value
    } else if (flipped.value && ['1', '2', '3', '4'].includes(e.key)) {
      e.preventDefault()
      void onRateCard(Number(e.key) as FsrsRating)
    }
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div
    v-if="open"
    class="jp-hub-mask"
    :data-jp-atmosphere="atmosphere"
    @click.stop.self="emit('close')"
  >
    <section class="jp-hub-dialog" role="dialog" aria-modal="true" aria-label="日语学习工作台">
      <!-- 顶栏 -->
      <header class="hub-head">
        <div class="hub-brand">
          <span class="hub-kicker">
            {{ atmosphere === 'kivotos' ? 'SCHALE JP WORKBENCH' : 'RHODES JP WORKBENCH' }}
          </span>
          <h3>日语沉浸学习工作台 · 全量 51.2 万句</h3>
        </div>

        <div class="hub-stats">
          <span>生词 {{ jpDb.vocabList.value.length }}</span>
          <span>语料 {{ jpDb.corpusList.value.length }}</span>
          <span>今日复习 {{ jpDb.todayLog.value.reviews }}</span>
        </div>

        <button type="button" class="hub-close" aria-label="关闭工作台" @click="emit('close')">
          <X :size="16" />
        </button>
      </header>

      <!-- 7 大核心页签 -->
      <nav class="hub-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="hub-tab"
          :class="{ active: activeTab === 'review' }"
          @click="activeTab = 'review'"
        >
          <Sparkles :size="13" />
          <span>复习 & 词书</span>
          <small v-if="jpDb.chillDueCount.value">
            {{ Math.min(10, jpDb.chillDueCount.value) }}
          </small>
        </button>

        <button
          type="button"
          role="tab"
          class="hub-tab"
          :class="{ active: activeTab === 'corpus' }"
          @click="activeTab = 'corpus'"
        >
          <BookMarked :size="13" />
          <span>语料本</span>
          <small v-if="jpDb.corpusList.value.length">{{ jpDb.corpusList.value.length }}</small>
        </button>

        <button
          type="button"
          role="tab"
          class="hub-tab"
          :class="{ active: activeTab === 'grammar' }"
          @click="activeTab = 'grammar'"
        >
          <GitBranch :size="13" />
          <span>语法 & 活用</span>
        </button>

        <button
          type="button"
          role="tab"
          class="hub-tab"
          :class="{ active: activeTab === 'practice' }"
          @click="activeTab = 'practice'"
        >
          <Shuffle :size="13" />
          <span>语序 & 角色</span>
        </button>

        <button
          type="button"
          role="tab"
          class="hub-tab"
          :class="{ active: activeTab === 'search' }"
          @click="activeTab = 'search'"
        >
          <Search :size="13" />
          <span>50万句搜索</span>
        </button>

        <button
          type="button"
          role="tab"
          class="hub-tab"
          :class="{ active: activeTab === 'freetext' }"
          @click="activeTab = 'freetext'"
        >
          <FileText :size="13" />
          <span>自由精读</span>
        </button>

        <button
          type="button"
          role="tab"
          class="hub-tab"
          :class="{ active: activeTab === 'dashboard' }"
          @click="activeTab = 'dashboard'"
        >
          <BarChart3 :size="13" />
          <span>看板 & 设置</span>
        </button>
      </nav>

      <!-- 主体滚动内容区 -->
      <div
        class="hub-body"
        :class="{ 'has-companion': Boolean(companionChar && companionAvatarUrl) }"
      >
        <!-- ══ Tab 1: 佛系 FSRS + 4 套词书 ══ -->
        <div v-if="activeTab === 'review'" class="tab-pane">
          <div class="sub-pills">
            <button
              type="button"
              class="pill-btn"
              :class="{ active: reviewSub === 'fsrs' }"
              @click="reviewSub = 'fsrs'"
            >
              佛系 FSRS 翻面卡
            </button>
            <button
              type="button"
              class="pill-btn"
              :class="{ active: reviewSub === 'preview' }"
              @click="reviewSub = 'preview'"
            >
              <Layers :size="12" />
              当前章节预习
            </button>
            <button
              type="button"
              class="pill-btn"
              :class="{ active: reviewSub === 'kana' }"
              @click="reviewSub = 'kana'"
            >
              五十音巩固
            </button>
            <button
              type="button"
              class="pill-btn"
              :class="{ active: reviewSub === 'top2000' }"
              @click="reviewSub = 'top2000'"
            >
              <BookOpen :size="12" />
              剧情高频 TOP 2000
            </button>
            <button
              type="button"
              class="pill-btn"
              :class="{ active: reviewSub === 'jlpt' }"
              @click="reviewSub = 'jlpt'"
            >
              JLPT N5~N1 词书
            </button>
          </div>

          <!-- 1A. FSRS 翻面卡 -->
          <template v-if="reviewSub === 'fsrs'">
            <div v-if="!jpDb.vocabList.value.length" class="empty-box">
              <p class="empty-title">生词本还是空的</p>
              <p class="empty-desc">
                推剧情点词即可「＋收词」，也可以从上方「当前章节预习 / TOP 2000 / JLPT
                词书」挑几个词开始。
              </p>
              <button type="button" class="hub-btn is-accent" @click="reviewSub = 'preview'">
                去看看当前章节预习词包
              </button>
            </div>

            <div v-else-if="!currentCard" class="empty-box">
              <p class="empty-title">
                {{
                  sessionDone > 0 ? `这轮顺手刷完 ${sessionDone} 张啦！` : '眼前没有急着复习的词'
                }}
              </p>
              <p class="empty-desc">佛系学习绝不催促，随时关掉继续推剧情，或再来温和的下一轮。</p>
              <div class="empty-actions">
                <button type="button" class="hub-btn is-accent" @click="refreshReviewBatch">
                  <RefreshCw :size="13" />
                  再抽一批（最多 10 张）
                </button>
                <button type="button" class="hub-btn" @click="emit('close')">回到剧场继续读</button>
              </div>
            </div>

            <div v-else class="flashcard-shell">
              <div class="fc-progress">
                <span>本轮轻复习 {{ reviewIdx + 1 }} / {{ reviewQueue.length }}</span>
                <span class="fc-hint">空格翻面 · 1~4 评分</span>
              </div>

              <div class="flashcard" :class="{ 'is-flipped': flipped }" @click="flipped = !flipped">
                <div class="fc-front">
                  <div class="fc-top-badges">
                    <span v-if="currentCard.jlpt" class="fc-badge">N{{ currentCard.jlpt }}</span>
                    <span class="fc-badge is-dim">
                      {{ currentCard.state === 'new' ? '新词' : '温故' }}
                    </span>
                  </div>

                  <strong class="fc-word">{{ currentCard.word }}</strong>

                  <div class="fc-front-actions" @click.stop>
                    <button
                      type="button"
                      class="hub-mini-btn"
                      @click="speech.speakWord(currentCard.reading || currentCard.word)"
                    >
                      <Volume2 :size="13" />
                      听读音
                    </button>
                  </div>

                  <div v-if="activeExample" class="fc-example" @click.stop>
                    <div class="fc-ex-head">
                      <span class="ex-tag" :class="`is-${activeExample[0]}`">
                        {{ activeExample[0] === 'terra' ? '明日方舟' : '蔚蓝档案' }}
                      </span>
                      <span v-if="activeExample[3]" class="ex-spk">{{ activeExample[3] }}</span>
                      <button
                        type="button"
                        class="hub-mini-btn"
                        @click="speech.speakSentence(activeExample[4])"
                      >
                        <Volume2 :size="11" />
                      </button>
                      <button
                        v-if="currentCardExamples.length > 1"
                        type="button"
                        class="hub-mini-btn"
                        @click="exampleCursor += 1"
                      >
                        换例句 ({{ (exampleCursor % currentCardExamples.length) + 1 }}/{{
                          currentCardExamples.length
                        }})
                      </button>
                    </div>
                    <p class="fc-ex-ja">{{ activeExample[4] }}</p>
                    <p v-if="flipped" class="fc-ex-zh">{{ activeExample[5] }}</p>
                  </div>

                  <p v-if="!flipped" class="fc-tap-tip">点击卡片或按空格翻面查看释义</p>
                </div>

                <div v-if="flipped" class="fc-back" @click.stop>
                  <div class="fc-reading-row">
                    <span class="fc-reading">{{ currentCard.reading }}</span>
                    <span v-if="currentCardPitch.length" class="pitch-vis">
                      <span
                        v-for="(m, i) in currentCardPitch"
                        :key="i"
                        class="pitch-mora"
                        :class="{ 'is-hi': m.high, 'is-drop': m.drop }"
                      >
                        {{ m.mora }}
                      </span>
                    </span>
                  </div>

                  <p class="fc-gloss">{{ currentCard.zh }}</p>

                  <div v-if="activeExample" class="fc-jump-row">
                    <button type="button" class="hub-mini-btn" @click="jumpToActiveExample">
                      <CornerUpRight :size="12" />
                      跳回原剧场重温这一幕
                    </button>
                  </div>
                </div>
              </div>

              <div v-if="flipped && intervalPreviews" class="fc-ratings">
                <button type="button" class="rate-btn r1" @click="onRateCard(1)">
                  <strong>1 重来</strong>
                  <small>{{ intervalPreviews[1] }}</small>
                </button>
                <button type="button" class="rate-btn r2" @click="onRateCard(2)">
                  <strong>2 困难</strong>
                  <small>{{ intervalPreviews[2] }}</small>
                </button>
                <button type="button" class="rate-btn r3" @click="onRateCard(3)">
                  <strong>3 记得</strong>
                  <small>{{ intervalPreviews[3] }}</small>
                </button>
                <button type="button" class="rate-btn r4" @click="onRateCard(4)">
                  <strong>4 秒懂</strong>
                  <small>{{ intervalPreviews[4] }}</small>
                </button>
              </div>
            </div>
          </template>

          <!-- 1B. 当前章节预习词包 -->
          <template v-else-if="reviewSub === 'preview'">
            <div class="preview-head">
              <div>
                <strong>{{ currentChapterLabel || '当前章节核心词' }}</strong>
                <p>已过滤专有名词与虚词，推这一节前扫一眼即可显著提升读懂率。</p>
              </div>
              <button
                v-if="previewEntries.length"
                type="button"
                class="hub-btn is-accent"
                @click="addAllEntries(previewEntries)"
              >
                <Plus :size="13" />
                全部加入生词本
              </button>
            </div>
            <p v-if="loadingPreview" class="empty-desc">正在载入本节核心词汇……</p>
            <div v-else class="preview-grid">
              <div v-for="entry in previewEntries" :key="entry.id" class="pv-card">
                <div class="pv-top">
                  <div>
                    <strong class="pv-word">{{ entry.w }}</strong>
                    <span class="pv-read">{{ entry.r }}</span>
                    <span v-if="entry.j" class="pv-jlpt">N{{ entry.j }}</span>
                  </div>
                  <div class="pv-acts">
                    <button
                      type="button"
                      class="hub-mini-btn"
                      @click="speech.speakWord(entry.r || entry.w)"
                    >
                      <Volume2 :size="11" />
                    </button>
                    <button
                      type="button"
                      class="hub-mini-btn"
                      :class="{ 'is-done': jpDb.hasVocab(entry.id) }"
                      @click="
                        jpDb.hasVocab(entry.id)
                          ? jpDb.removeVocab(entry.id)
                          : jpDb.addVocabFromDict(entry)
                      "
                    >
                      <Check v-if="jpDb.hasVocab(entry.id)" :size="11" />
                      <Plus v-else :size="11" />
                      {{ jpDb.hasVocab(entry.id) ? '已收' : '收词' }}
                    </button>
                  </div>
                </div>
                <p class="pv-zh">{{ entry.z }}</p>
              </div>
            </div>
          </template>

          <!-- 1C. 五十音 -->
          <template v-else-if="reviewSub === 'kana'">
            <div class="kana-modes">
              <button
                type="button"
                class="pill-btn"
                :class="{ active: kanaView === 'confusables' }"
                @click="kanaView = 'confusables'"
              >
                片假名/平假名易混辨析
              </button>
              <button
                type="button"
                class="pill-btn"
                :class="{ active: kanaView === 'seion' }"
                @click="kanaView = 'seion'"
              >
                清音 46 音
              </button>
              <button
                type="button"
                class="pill-btn"
                :class="{ active: kanaView === 'dakuon' }"
                @click="kanaView = 'dakuon'"
              >
                浊音 / 半浊音
              </button>
              <button
                type="button"
                class="pill-btn"
                :class="{ active: kanaView === 'yoon' }"
                @click="kanaView = 'yoon'"
              >
                拗音
              </button>
            </div>
            <template v-if="kanaBook">
              <div v-if="kanaView === 'confusables'" class="conf-list">
                <div v-for="grp in kanaBook.confusables" :key="grp.group" class="conf-card">
                  <strong>{{ grp.group }}</strong>
                  <p class="conf-tip">{{ grp.tip }}</p>
                  <div class="conf-pairs">
                    <button
                      v-for="p in grp.pairs"
                      :key="p[0]"
                      type="button"
                      class="kana-cell"
                      @click="speech.speakWord(p[0])"
                    >
                      <strong>{{ p[0] }}</strong>
                      <span>{{ p[1] }}</span>
                      <small>{{ p[2] }}</small>
                    </button>
                  </div>
                </div>
              </div>
              <div v-else class="kana-table">
                <div
                  v-for="row in kanaView === 'seion'
                    ? kanaBook.seion
                    : kanaView === 'dakuon'
                      ? kanaBook.dakuon
                      : kanaBook.yoon"
                  :key="row.row"
                  class="kana-row"
                >
                  <span class="kana-row-lbl">{{ row.row }}</span>
                  <div class="kana-cells" :class="{ 'is-3': kanaView === 'yoon' }">
                    <template v-for="(cell, ci) in row.items" :key="ci">
                      <button
                        v-if="cell[0]"
                        type="button"
                        class="kana-cell"
                        @click="speech.speakWord(cell[0])"
                      >
                        <strong>{{ cell[0] }}</strong>
                        <span>{{ cell[1] }}</span>
                        <small>{{ cell[2] }}</small>
                      </button>
                      <span v-else class="kana-empty" />
                    </template>
                  </div>
                </div>
              </div>
            </template>
          </template>

          <!-- 1D. 双作高频 TOP 2000 词书 -->
          <template v-else-if="reviewSub === 'top2000'">
            <div class="preview-head">
              <div>
                <strong>方舟 + 蔚蓝 51.2 万句实测高频词 TOP 2000</strong>
                <p>
                  第 {{ topPage * 30 + 1 }} ~
                  {{ topPage * 30 + topEntries.length }} 名（已剔除世界观专名）
                </p>
              </div>
              <div class="pv-acts">
                <button
                  type="button"
                  class="hub-mini-btn"
                  :disabled="topPage <= 0"
                  @click="loadTopPage(topPage - 1)"
                >
                  上一页
                </button>
                <button
                  type="button"
                  class="hub-mini-btn"
                  :disabled="(topPage + 1) * 30 >= top2000Raw.length"
                  @click="loadTopPage(topPage + 1)"
                >
                  下一页
                </button>
              </div>
            </div>
            <p v-if="loadingTop" class="empty-desc">正在加载高频词分片……</p>
            <div v-else class="preview-grid">
              <div v-for="row in topEntries" :key="row.entry.id" class="pv-card">
                <div class="pv-top">
                  <div>
                    <strong class="pv-word">{{ row.entry.w }}</strong>
                    <span class="pv-read">{{ row.entry.r }}</span>
                    <span class="pv-jlpt">×{{ row.freq }}</span>
                  </div>
                  <div class="pv-acts">
                    <button
                      type="button"
                      class="hub-mini-btn"
                      @click="speech.speakWord(row.entry.r || row.entry.w)"
                    >
                      <Volume2 :size="11" />
                    </button>
                    <button
                      type="button"
                      class="hub-mini-btn"
                      :class="{ 'is-done': jpDb.hasVocab(row.entry.id) }"
                      @click="
                        jpDb.hasVocab(row.entry.id)
                          ? jpDb.removeVocab(row.entry.id)
                          : jpDb.addVocabFromDict(row.entry)
                      "
                    >
                      <Check v-if="jpDb.hasVocab(row.entry.id)" :size="11" />
                      <Plus v-else :size="11" />
                      {{ jpDb.hasVocab(row.entry.id) ? '已收' : '收词' }}
                    </button>
                  </div>
                </div>
                <p class="pv-zh">{{ row.entry.z }}</p>
              </div>
            </div>
          </template>

          <!-- 1E. JLPT N5~N1 词书 -->
          <template v-else>
            <div class="kana-modes">
              <button
                v-for="lvl in ['N5', 'N4', 'N3', 'N2', 'N1'] as const"
                :key="lvl"
                type="button"
                class="pill-btn"
                :class="{ active: jlptLevel === lvl }"
                @click="loadJlptLevel(lvl)"
              >
                {{ lvl }} ({{ jlptPayload?.levels[lvl]?.length ?? '…' }})
              </button>
            </div>
            <p v-if="loadingJlpt" class="empty-desc">正在载入 {{ jlptLevel }} 词书……</p>
            <div v-else class="preview-grid">
              <div v-for="entry in jlptEntries" :key="entry.id" class="pv-card">
                <div class="pv-top">
                  <div>
                    <strong class="pv-word">{{ entry.w }}</strong>
                    <span class="pv-read">{{ entry.r }}</span>
                  </div>
                  <div class="pv-acts">
                    <button
                      type="button"
                      class="hub-mini-btn"
                      @click="speech.speakWord(entry.r || entry.w)"
                    >
                      <Volume2 :size="11" />
                    </button>
                    <button
                      type="button"
                      class="hub-mini-btn"
                      :class="{ 'is-done': jpDb.hasVocab(entry.id) }"
                      @click="
                        jpDb.hasVocab(entry.id)
                          ? jpDb.removeVocab(entry.id)
                          : jpDb.addVocabFromDict(entry)
                      "
                    >
                      <Check v-if="jpDb.hasVocab(entry.id)" :size="11" />
                      <Plus v-else :size="11" />
                      {{ jpDb.hasVocab(entry.id) ? '已收' : '收词' }}
                    </button>
                  </div>
                </div>
                <p class="pv-zh">{{ entry.z }}</p>
              </div>
            </div>
          </template>
        </div>

        <!-- ══ Tab 2: 双作统一语料本（含一键转听写/完形自测） ══ -->
        <div v-else-if="activeTab === 'corpus'" class="tab-pane">
          <div class="corpus-toolbar">
            <div class="filter-pills">
              <button
                type="button"
                class="pill-btn"
                :class="{ active: corpusFilter === 'all' }"
                @click="corpusFilter = 'all'"
              >
                全部
              </button>
              <button
                type="button"
                class="pill-btn"
                :class="{ active: corpusFilter === 'terra' }"
                @click="corpusFilter = 'terra'"
              >
                明日方舟
              </button>
              <button
                type="button"
                class="pill-btn"
                :class="{ active: corpusFilter === 'kivotos' }"
                @click="corpusFilter = 'kivotos'"
              >
                蔚蓝档案
              </button>
            </div>

            <label class="search-box">
              <Search :size="13" />
              <input
                v-model="corpusQuery"
                type="search"
                placeholder="搜日文 / 中文 / 角色 / 笔记…"
              />
            </label>
          </div>

          <!-- 语料一键听写/完形自测浮卡 -->
          <div v-if="clozeItem" class="cloze-card">
            <div class="cc-head">
              <strong>语料听写 / 完形自测</strong>
              <div class="cc-acts">
                <button type="button" class="hub-mini-btn" @click="speakCorpusItem(clozeItem)">
                  <Volume2 :size="11" />
                  听原句
                </button>
                <button type="button" class="hub-mini-btn" @click="clozeReveal = !clozeReveal">
                  {{ clozeReveal ? '重新遮空' : '核对原文' }}
                </button>
                <button type="button" class="hub-mini-btn" @click="clozeItem = null">关闭</button>
              </div>
            </div>
            <p class="cc-ja">{{ clozeMaskedJa }}</p>
            <p v-if="clozeItem.zh" class="cc-zh">提示译文：{{ clozeItem.zh }}</p>
          </div>

          <div v-if="!filteredCorpus.length" class="empty-box">
            <p class="empty-title">暂无匹配的收藏语料</p>
            <p class="empty-desc">
              在明日方舟或蔚蓝档案阅读器中点击书签图标（或按快捷键 S），即可将名台词收入统一语料本。
            </p>
          </div>

          <ul v-else class="corpus-list">
            <li v-for="item in filteredCorpus" :key="item.key" class="corpus-card">
              <div class="cc-head">
                <span class="ex-tag" :class="`is-${item.work}`">
                  {{ item.work === 'terra' ? '明日方舟' : '蔚蓝档案' }}
                </span>
                <span class="cc-chap">{{ item.workTitle }} · {{ item.chapterTitle }}</span>
                <span v-if="item.speaker" class="cc-spk">{{ item.speaker }}</span>

                <div class="cc-acts">
                  <button type="button" class="hub-mini-btn" @click="speakCorpusItem(item)">
                    <Volume2 :size="11" />
                    {{ item.vo ? '原声' : '读' }}
                  </button>
                  <button
                    type="button"
                    class="hub-mini-btn"
                    @click="
                      () => {
                        clozeItem = item
                        clozeReveal = false
                        speakCorpusItem(item)
                      }
                    "
                  >
                    填空自测
                  </button>
                  <button
                    type="button"
                    class="hub-mini-btn"
                    @click="
                      handleSubJump({ work: item.work, target: item.target, lineKey: item.lineKey })
                    "
                  >
                    <CornerUpRight :size="11" />
                    回剧场
                  </button>
                  <button
                    type="button"
                    class="hub-mini-btn"
                    @click="
                      editingCorpusKey === item.key
                        ? (editingCorpusKey = '')
                        : startEditCorpus(item)
                    "
                  >
                    笔记
                  </button>
                  <button
                    type="button"
                    class="hub-mini-btn is-danger"
                    title="删除语料"
                    @click="jpDb.removeCorpusItem(item.key)"
                  >
                    <Trash2 :size="11" />
                  </button>
                </div>
              </div>

              <p class="cc-ja">{{ item.ja }}</p>
              <p v-if="item.zh" class="cc-zh">{{ item.zh }}</p>

              <div v-if="item.tags.length || item.note" class="cc-meta">
                <span v-for="t in item.tags" :key="t" class="cc-tag">#{{ t }}</span>
                <span v-if="item.note" class="cc-note">{{ item.note }}</span>
              </div>

              <div v-if="editingCorpusKey === item.key" class="cc-editor">
                <input
                  v-model="editTagsDraft"
                  type="text"
                  placeholder="标签（空格分隔，如：口语 名台词 语法）"
                />
                <textarea v-model="editNoteDraft" rows="2" placeholder="记一句心得或语法要点…" />
                <div class="cc-editor-acts">
                  <button type="button" class="hub-btn is-accent" @click="saveCorpusEdit(item.key)">
                    保存笔记
                  </button>
                  <button type="button" class="hub-btn" @click="editingCorpusKey = ''">取消</button>
                </div>
              </div>
            </li>
          </ul>
        </div>

        <!-- ══ Tab 3~7: 按需懒加载模块 ══ -->
        <JpGrammarTab v-else-if="activeTab === 'grammar'" @jump="handleSubJump" />
        <JpPracticeCharTab v-else-if="activeTab === 'practice'" @jump="handleSubJump" />
        <JpSearchTab v-else-if="activeTab === 'search'" @jump="handleSubJump" />
        <JpFreeTextTab v-else-if="activeTab === 'freetext'" @jump="handleSubJump" />
        <JpDashboardTab v-else-if="activeTab === 'dashboard'" />
      </div>

      <!-- 角落轻量本命角色伴学挂件（零额外素材，一键关闭） -->
      <div v-if="companionChar && companionAvatarUrl" class="companion-pill">
        <img :src="companionAvatarUrl" :alt="companionChar.nameZh" />
        <div>
          <strong>{{ companionChar.nameZh }} 伴学中</strong>
          <small>慢一点也没关系，多听一句是一句</small>
        </div>
        <button
          type="button"
          class="comp-close"
          aria-label="隐藏角色伴学"
          @click="jpSettings.showCompanion = false"
        >
          <X :size="12" />
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.jp-hub-mask {
  --jp-accent: var(--accent);
  --jp-accent-soft: color-mix(in srgb, var(--accent) 16%, transparent);
  position: absolute;
  inset: 0;
  z-index: 255;
  display: grid;
  place-items: center;
  padding: 14px;
  background: rgba(8, 7, 14, 0.62);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.jp-hub-mask[data-jp-atmosphere='kivotos'] {
  --jp-accent: var(--bms-lane-2, #38bdf8);
  --jp-accent-soft: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 18%, transparent);
}

.jp-hub-mask[data-jp-atmosphere='terra'] {
  --jp-accent: var(--bms-bpm, #f59e0b);
  --jp-accent-soft: color-mix(in srgb, var(--bms-bpm, #f59e0b) 18%, transparent);
}

.jp-hub-dialog {
  position: relative;
  width: min(900px, 100%);
  height: min(720px, 100%);
  max-height: 100%;
  display: flex;
  flex-direction: column;
  border-radius: 20px;
  border: 1px solid color-mix(in srgb, var(--jp-accent) 42%, var(--line));
  background: var(--surface);
  color: var(--ink);
  box-shadow: var(--shadow-lift);
  overflow: hidden;
}

.hub-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 13px 18px 11px;
  border-bottom: 1px solid var(--line);
  background: linear-gradient(90deg, var(--jp-accent-soft), transparent 65%);
}

.hub-kicker {
  display: block;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.16em;
  color: var(--jp-accent);
}

.hub-brand h3 {
  font-size: 1.02rem;
  font-weight: 700;
  margin-top: 2px;
}

.hub-stats {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
  font-size: 12px;
  color: var(--ink-soft);
}

.hub-close {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  color: var(--ink-soft);
}

.hub-close:hover {
  background: var(--bg-soft);
  color: var(--ink);
}

.hub-tabs {
  display: flex;
  gap: 5px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--line);
  background: var(--bg-soft);
  overflow-x: auto;
  scrollbar-width: none;
  flex-shrink: 0;
}

.hub-tabs::-webkit-scrollbar {
  display: none;
}

.hub-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  padding: 6px 12px;
  border-radius: var(--r-pill);
  border: 1px solid transparent;
  font-size: 12px;
  color: var(--ink-soft);
  white-space: nowrap;
}

.hub-tab:hover {
  color: var(--ink);
}

.hub-tab.active {
  background: var(--surface);
  border-color: color-mix(in srgb, var(--jp-accent) 45%, var(--line));
  color: var(--jp-accent);
  font-weight: 600;
}

.hub-tab small {
  font-family: var(--font-mono);
  font-size: 10px;
  padding: 0 5px;
  border-radius: var(--r-pill);
  background: var(--jp-accent-soft);
  color: var(--jp-accent);
}

.hub-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 18px 20px;
}

.hub-body.has-companion {
  padding-bottom: 72px;
}

.sub-pills,
.filter-pills,
.kana-modes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}

.hub-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink);
  font-size: 12.5px;
}

.hub-btn.is-accent {
  background: var(--jp-accent);
  border-color: var(--jp-accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.hub-mini-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 11px;
  white-space: nowrap;
}

.hub-mini-btn:hover:not(:disabled) {
  border-color: var(--jp-accent);
  color: var(--jp-accent);
}

.hub-mini-btn:disabled {
  opacity: 0.4;
}

.hub-mini-btn.is-done {
  border-color: color-mix(in srgb, var(--local-ink) 55%, transparent);
  color: var(--local-ink);
}

.hub-mini-btn.is-danger:hover {
  border-color: var(--stamp-ink);
  color: var(--stamp-ink);
}

.pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
  font-size: 11.5px;
}

.pill-btn.active {
  background: var(--jp-accent);
  border-color: var(--jp-accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.empty-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
  padding: 40px 16px;
}

.empty-title {
  font-size: 1rem;
  font-weight: 700;
}

.empty-desc {
  max-width: 440px;
  font-size: 12.5px;
  color: var(--ink-soft);
  line-height: 1.6;
}

.empty-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

/* FSRS 卡片 */
.flashcard-shell {
  max-width: 560px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.fc-progress {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--ink-soft);
}

.fc-hint {
  font-family: var(--font-mono);
  font-size: 11px;
}

.flashcard {
  padding: 18px;
  border-radius: 16px;
  border: 1px solid color-mix(in srgb, var(--jp-accent) 34%, var(--line));
  background: var(--bg-soft);
  cursor: pointer;
}

.fc-top-badges {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
}

.fc-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: var(--r-pill);
  background: var(--jp-accent-soft);
  color: var(--jp-accent);
  font-weight: 600;
}

.fc-badge.is-dim {
  background: var(--surface);
  color: var(--ink-soft);
}

.fc-word {
  display: block;
  text-align: center;
  font-size: 1.9rem;
  font-weight: 700;
  margin: 8px 0;
}

.fc-front-actions {
  display: flex;
  justify-content: center;
  margin-bottom: 12px;
}

.fc-example {
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface);
}

.fc-ex-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}

.ex-tag {
  font-size: 10px;
  padding: 1px 7px;
  border-radius: var(--r-pill);
  font-weight: 600;
}

.ex-tag.is-terra {
  background: color-mix(in srgb, var(--bms-bpm, #f59e0b) 20%, transparent);
  color: var(--bms-bpm, #f59e0b);
}

.ex-tag.is-kivotos {
  background: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 20%, transparent);
  color: var(--bms-lane-2, #38bdf8);
}

.ex-spk {
  font-size: 11.5px;
  color: var(--ink-soft);
}

.fc-ex-ja {
  font-size: 13.5px;
  line-height: 1.55;
}

.fc-ex-zh {
  margin-top: 4px;
  font-size: 12px;
  color: var(--ink-soft);
}

.fc-tap-tip {
  text-align: center;
  margin-top: 12px;
  font-size: 12px;
  color: var(--ink-soft);
}

.fc-back {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
}

.fc-reading-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.fc-reading {
  font-size: 14px;
  color: var(--jp-accent);
  font-weight: 600;
}

.pitch-vis {
  display: inline-flex;
  padding: 2px 6px;
  border-radius: 6px;
  background: var(--surface);
  font-size: 11.5px;
}

.pitch-mora {
  padding: 2px 1.5px 0;
  border-top: 2px solid transparent;
}

.pitch-mora.is-hi {
  border-top-color: var(--jp-accent);
}

.pitch-mora.is-drop {
  border-right: 2px solid var(--jp-accent);
  padding-right: 3px;
}

.fc-gloss {
  margin-top: 8px;
  font-size: 15px;
  line-height: 1.55;
  font-weight: 600;
}

.fc-jump-row {
  margin-top: 10px;
}

.fc-ratings {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.rate-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 9px 6px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.rate-btn strong {
  font-size: 12.5px;
}

.rate-btn small {
  font-size: 10.5px;
  color: var(--ink-soft);
}

.rate-btn.r1:hover {
  border-color: var(--stamp-ink);
  color: var(--stamp-ink);
}

.rate-btn.r2:hover {
  border-color: var(--bms-bpm, #f59e0b);
  color: var(--bms-bpm, #f59e0b);
}

.rate-btn.r3:hover {
  border-color: var(--local-ink);
  color: var(--local-ink);
}

.rate-btn.r4:hover {
  border-color: var(--jp-accent);
  color: var(--jp-accent);
}

/* 词书 / 语料本 / 五十音 */
.preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.preview-head p {
  font-size: 12px;
  color: var(--ink-soft);
  margin-top: 2px;
}

.preview-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 8px;
}

.pv-card {
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.pv-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
}

.pv-top > div:first-child {
  min-width: 0;
  word-break: break-word;
}

.pv-word {
  font-size: 14px;
}

.pv-read {
  margin-left: 6px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.pv-jlpt {
  margin-left: 5px;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--jp-accent);
  font-weight: 600;
}

.pv-acts {
  display: flex;
  gap: 4px;
}

.pv-zh {
  margin-top: 5px;
  font-size: 12px;
  color: var(--ink-soft);
  line-height: 1.45;
}

.conf-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 10px;
}

.conf-card {
  padding: 12px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.conf-tip {
  margin-top: 4px;
  font-size: 12px;
  color: var(--ink-soft);
  line-height: 1.5;
}

.conf-pairs {
  margin-top: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.kana-table {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.kana-row {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
}

.kana-row-lbl {
  font-size: 11.5px;
  color: var(--ink-soft);
}

.kana-cells {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 6px;
}

.kana-cells.is-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.kana-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 7px 6px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  min-width: 54px;
}

.kana-cell:hover {
  border-color: var(--jp-accent);
}

.kana-cell strong {
  font-size: 16px;
}

.kana-cell span {
  font-size: 12px;
  color: var(--jp-accent);
}

.kana-cell small {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink-soft);
}

.kana-empty {
  display: block;
}

.corpus-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.search-box {
  flex: 1;
  min-width: 180px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
}

.search-box input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--ink);
  font-size: 12.5px;
  outline: none;
}

.cloze-card {
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid color-mix(in srgb, var(--jp-accent) 45%, var(--line));
  background: color-mix(in srgb, var(--jp-accent) 10%, var(--bg-soft));
  margin-bottom: 12px;
}

.corpus-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.corpus-card {
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.cc-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 6px;
}

.cc-chap {
  font-size: 11.5px;
  color: var(--ink-soft);
}

.cc-spk {
  font-size: 11.5px;
  font-weight: 600;
}

.cc-acts {
  margin-left: auto;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.cc-ja {
  font-size: 14px;
  line-height: 1.55;
  font-weight: 500;
}

.cc-zh {
  margin-top: 3px;
  font-size: 12.5px;
  color: var(--ink-soft);
}

.cc-meta {
  margin-top: 7px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.cc-tag {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: var(--r-pill);
  background: var(--jp-accent-soft);
  color: var(--jp-accent);
}

.cc-note {
  font-size: 11.5px;
  color: var(--ink-soft);
}

.cc-editor {
  margin-top: 9px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cc-editor input,
.cc-editor textarea {
  width: 100%;
  padding: 7px 10px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12px;
}

.cc-editor-acts {
  display: flex;
  gap: 6px;
}

/* 角落轻量立绘伴学挂件 */
.companion-pill {
  position: absolute;
  right: 16px;
  bottom: 14px;
  z-index: 4;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px 6px 6px;
  border-radius: var(--r-pill);
  border: 1px solid color-mix(in srgb, var(--jp-accent) 45%, var(--line));
  background: color-mix(in srgb, var(--surface) 92%, var(--bg));
  box-shadow: var(--shadow);
  backdrop-filter: blur(8px);
}

.companion-pill img {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  object-fit: cover;
  object-position: top;
}

.companion-pill strong {
  display: block;
  font-size: 11.5px;
}

.companion-pill small {
  display: block;
  font-size: 10px;
  color: var(--ink-soft);
}

.comp-close {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  color: var(--ink-soft);
}

@media (max-width: 720px) {
  .jp-hub-mask {
    padding: 0;
  }

  .jp-hub-dialog {
    width: 100%;
    height: 100%;
    border-radius: 0;
    border: none;
  }

  .hub-stats,
  .companion-pill {
    display: none;
  }

  .fc-ratings {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
