<script setup lang="ts">
/**
 * 工作台页签：JLPT N5~N1 语法手册（挂双作真实例句）+ 动词/形容词 12 形态活用器与专项变形测验。
 */
import { computed, onMounted, ref } from 'vue'
import { Check, CornerUpRight, GitBranch, RefreshCw, Search, Volume2 } from '@lucide/vue'
import { conjugateJapaneseWord, loadJpGrammarList } from '@/composables/jp/useJpData'
import { useJpSpeech } from '@/composables/jp/useJpSpeech'
import type { JpExampleTuple, JpGrammarItem, JpJumpRequest } from '@/types/jp'

const emit = defineEmits<{
  jump: [req: JpJumpRequest]
}>()

const speech = useJpSpeech()

const sub = ref<'handbook' | 'conjugator' | 'quiz'>('handbook')

/* ── A: JLPT 语法手册 ── */
const grammarList = ref<JpGrammarItem[]>([])
const loadingGrammar = ref(false)
const levelFilter = ref<'ALL' | 'N5' | 'N4' | 'N3' | 'N2' | 'N1'>('ALL')
const query = ref('')

const filteredGrammar = computed(() => {
  const q = query.value.trim().toLowerCase()
  return grammarList.value.filter((g) => {
    if (levelFilter.value !== 'ALL' && g.level !== levelFilter.value) return false
    if (!q) return true
    return `${g.title} ${g.formula} ${g.meaning} ${g.note}`.toLowerCase().includes(q)
  })
})

function onExampleJump(ex: JpExampleTuple): void {
  emit('jump', { work: ex[0], target: ex[1], lineKey: ex[2] })
}

/* ── B: 12 形态活用器 ── */
interface SampleVerb {
  w: string
  r: string
  pos: string
  ct: string
  zh: string
}

const SAMPLE_WORDS: readonly SampleVerb[] = [
  { w: '行く', r: 'いく', pos: 'v', ct: 'v5-カ行', zh: '去（五段·特殊音便）' },
  { w: '食べる', r: 'たべる', pos: 'v', ct: 'v1', zh: '吃（一段动词）' },
  { w: '見る', r: 'みる', pos: 'v', ct: 'v1', zh: '看（一段动词）' },
  { w: '待つ', r: 'まつ', pos: 'v', ct: 'v5-タ行', zh: '等待（五段动词）' },
  { w: '話す', r: 'はなす', pos: 'v', ct: 'v5-サ行', zh: '说话（五段动词）' },
  { w: '読む', r: 'よむ', pos: 'v', ct: 'v5-マ行', zh: '读（五段动词）' },
  { w: '書く', r: 'かく', pos: 'v', ct: 'v5-カ行', zh: '写（五段动词）' },
  { w: '思う', r: 'おもう', pos: 'v', ct: 'v5-ワ行', zh: '想、觉得（五段）' },
  { w: '知る', r: 'しる', pos: 'v', ct: 'v5-ラ行', zh: '知道（五段动词）' },
  { w: 'する', r: 'する', pos: 'v', ct: 'vs', zh: '做（サ变动词）' },
  { w: '来る', r: 'くる', pos: 'v', ct: 'vk', zh: '来（カ变动词）' },
  { w: '高い', r: 'たかい', pos: 'adj', ct: 'adj-i', zh: '高的/贵的（い形容词）' },
  { w: 'いい', r: 'いい', pos: 'adj', ct: 'adj-i', zh: '好的（特殊い形容词）' },
  { w: '静か', r: 'しずか', pos: 'na', ct: '', zh: '安静（な形容词）' },
]

const conjWord = ref('食べる')
const conjReading = ref('たべる')
const conjType = ref('v1')
const conjPos = ref('v')

const conjRows = computed(() =>
  conjugateJapaneseWord(
    conjWord.value.trim(),
    conjReading.value.trim(),
    conjPos.value,
    conjType.value,
  ),
)

function pickSample(item: SampleVerb): void {
  conjWord.value = item.w
  conjReading.value = item.r
  conjPos.value = item.pos
  conjType.value = item.ct
}

/* ── C: 专项动词/形容词变形小测验（补强“新标日动词遗忘”） ── */
interface ConjQuestion {
  base: SampleVerb
  targetLabel: string
  answer: string
  answerReading: string
  options: string[]
}

const quizQuestion = ref<ConjQuestion | null>(null)
const quizPicked = ref('')
const quizCorrectCount = ref(0)
const quizTotalCount = ref(0)

function nextConjQuiz(): void {
  const pool = SAMPLE_WORDS
  const pick = pool[Math.floor(Math.random() * pool.length)]!
  const rows = conjugateJapaneseWord(pick.w, pick.r, pick.pos, pick.ct).filter(
    (r) => r.label !== '辞书形' && r.label !== '词干',
  )
  const target = rows[Math.floor(Math.random() * rows.length)]!
  const distractors = rows
    .filter((r) => r.form !== target.form)
    .sort(() => Math.random() - 0.5)
    .slice(0, 3)
    .map((r) => r.form)
  const options = [target.form, ...distractors].sort(() => Math.random() - 0.5)
  quizQuestion.value = {
    base: pick,
    targetLabel: target.label,
    answer: target.form,
    answerReading: target.reading,
    options,
  }
  quizPicked.value = ''
}

function answerConjQuiz(opt: string): void {
  if (!quizQuestion.value || quizPicked.value) return
  quizPicked.value = opt
  quizTotalCount.value += 1
  if (opt === quizQuestion.value.answer) {
    quizCorrectCount.value += 1
  }
  void speech.speakWord(quizQuestion.value.answerReading)
}

onMounted(async () => {
  loadingGrammar.value = true
  try {
    grammarList.value = await loadJpGrammarList()
  } finally {
    loadingGrammar.value = false
  }
  nextConjQuiz()
})
</script>

<template>
  <div class="gram-tab">
    <div class="sub-bar">
      <button
        type="button"
        class="pill"
        :class="{ active: sub === 'handbook' }"
        @click="sub = 'handbook'"
      >
        JLPT 语法手册 ({{ grammarList.length }})
      </button>
      <button
        type="button"
        class="pill"
        :class="{ active: sub === 'conjugator' }"
        @click="sub = 'conjugator'"
      >
        <GitBranch :size="12" />
        12 形态活用器
      </button>
      <button type="button" class="pill" :class="{ active: sub === 'quiz' }" @click="sub = 'quiz'">
        动词变形专项测验
      </button>
    </div>

    <!-- A. 语法手册 -->
    <template v-if="sub === 'handbook'">
      <div class="filter-row">
        <div class="lvl-pills">
          <button
            v-for="lvl in ['ALL', 'N5', 'N4', 'N3', 'N2', 'N1'] as const"
            :key="lvl"
            type="button"
            class="mini-pill"
            :class="{ active: levelFilter === lvl }"
            @click="levelFilter = lvl"
          >
            {{ lvl === 'ALL' ? '全部' : lvl }}
          </button>
        </div>
        <label class="search-in">
          <Search :size="13" />
          <input v-model="query" type="search" placeholder="搜语法、接续公式或中文含义…" />
        </label>
      </div>

      <p v-if="loadingGrammar" class="dim-tip">正在载入 N5~N1 语法手册……</p>
      <div v-else class="gram-list">
        <article v-for="g in filteredGrammar" :key="g.id" class="gram-card">
          <div class="gc-head">
            <span class="gc-lvl">{{ g.level }}</span>
            <strong>{{ g.title }}</strong>
            <span class="gc-mean">{{ g.meaning }}</span>
          </div>
          <p class="gc-formula">接续：{{ g.formula }}</p>
          <p class="gc-note">{{ g.note }}</p>
          <div v-if="g.examples.length" class="gc-exs">
            <div v-for="(ex, i) in g.examples.slice(0, 3)" :key="i" class="gc-ex">
              <span class="work-tag" :class="`is-${ex[0]}`">
                {{ ex[0] === 'terra' ? '方舟' : '蔚蓝' }}
              </span>
              <div class="gc-ex-txt">
                <p>{{ ex[4] }}</p>
                <small>{{ ex[5] }}</small>
              </div>
              <button
                type="button"
                class="icon-btn"
                title="朗读"
                @click="speech.speakSentence(ex[4])"
              >
                <Volume2 :size="11" />
              </button>
              <button type="button" class="icon-btn" title="跳回原剧场" @click="onExampleJump(ex)">
                <CornerUpRight :size="11" />
              </button>
            </div>
          </div>
        </article>
      </div>
    </template>

    <!-- B. 动词/形容词活用器 -->
    <template v-else-if="sub === 'conjugator'">
      <div class="conj-inputs">
        <input v-model="conjWord" type="text" placeholder="输入词条（如 食べる / 行く / 高い）" />
        <input v-model="conjReading" type="text" placeholder="假名读音（如 たべる）" />
        <select
          v-model="conjType"
          @change="conjPos = conjType === 'adj-i' ? 'adj' : conjType === 'na' ? 'na' : 'v'"
        >
          <option value="v1">一段动词 (v1)</option>
          <option value="v5">五段动词 (v5)</option>
          <option value="vs">サ变动词 (する)</option>
          <option value="vk">カ变动词 (来る)</option>
          <option value="adj-i">い形容词</option>
          <option value="na">な形容词</option>
        </select>
      </div>

      <div class="sample-chips">
        <button
          v-for="s in SAMPLE_WORDS"
          :key="s.w"
          type="button"
          class="mini-pill"
          :class="{ active: conjWord === s.w }"
          @click="pickSample(s)"
        >
          {{ s.w }}
        </button>
      </div>

      <div v-if="conjRows.length" class="conj-grid">
        <button
          v-for="row in conjRows"
          :key="row.label"
          type="button"
          class="conj-box"
          @click="speech.speakWord(row.reading)"
        >
          <span class="cb-lbl">{{ row.label }}</span>
          <strong>{{ row.form }}</strong>
          <small>{{ row.reading }} · {{ row.hint }}</small>
        </button>
      </div>
      <p v-else class="dim-tip">请输入正确的动词辞书形或形容词原形并选择对应词类。</p>
    </template>

    <!-- C. 专项变形小测验 -->
    <template v-else>
      <div v-if="quizQuestion" class="quiz-box">
        <div class="quiz-stat">
          <span>已答 {{ quizTotalCount }} 题 · 正确 {{ quizCorrectCount }} 题</span>
          <button type="button" class="mini-pill" @click="nextConjQuiz">
            <RefreshCw :size="11" />
            换一题
          </button>
        </div>
        <p class="quiz-prompt">
          请选出
          <strong>{{ quizQuestion.base.w }}</strong>
          （{{ quizQuestion.base.r }} · {{ quizQuestion.base.zh }}）的
          <span class="quiz-target">{{ quizQuestion.targetLabel }}</span>
          ：
        </p>
        <div class="quiz-opts">
          <button
            v-for="opt in quizQuestion.options"
            :key="opt"
            type="button"
            class="quiz-opt"
            :class="{
              'is-ok': quizPicked && opt === quizQuestion.answer,
              'is-err': quizPicked === opt && opt !== quizQuestion.answer,
            }"
            @click="answerConjQuiz(opt)"
          >
            <span>{{ opt }}</span>
            <Check v-if="quizPicked && opt === quizQuestion.answer" :size="14" />
          </button>
        </div>
        <div v-if="quizPicked" class="quiz-foot">
          <span :class="quizPicked === quizQuestion.answer ? 'ok-txt' : 'err-txt'">
            {{
              quizPicked === quizQuestion.answer
                ? `答对了！${quizQuestion.answer}（${quizQuestion.answerReading}）`
                : `正确答案是：${quizQuestion.answer}（${quizQuestion.answerReading}）`
            }}
          </span>
          <button type="button" class="pill active" @click="nextConjQuiz">下一题</button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.gram-tab {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sub-bar,
.filter-row,
.lvl-pills,
.sample-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.pill,
.mini-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
  font-size: 12px;
}

.mini-pill {
  padding: 3px 9px;
  font-size: 11px;
}

.pill.active,
.mini-pill.active {
  background: var(--jp-accent, var(--accent));
  border-color: var(--jp-accent, var(--accent));
  color: var(--accent-ink);
  font-weight: 600;
}

.search-in {
  flex: 1;
  min-width: 180px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
}

.search-in input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--ink);
  font-size: 12px;
  outline: none;
}

.dim-tip {
  font-size: 12.5px;
  color: var(--ink-soft);
}

.gram-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gram-card {
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.gc-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.gc-lvl {
  font-family: var(--font-mono);
  font-size: 10.5px;
  padding: 1px 7px;
  border-radius: var(--r-pill);
  background: var(--jp-accent, var(--accent));
  color: var(--accent-ink);
  font-weight: 700;
}

.gc-mean {
  font-size: 12.5px;
  color: var(--jp-accent, var(--accent));
  font-weight: 600;
}

.gc-formula {
  margin-top: 5px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.gc-note {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.5;
}

.gc-exs {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.gc-ex {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 8px;
  border-radius: 9px;
  background: var(--surface);
  border: 1px solid var(--line);
}

.gc-ex-txt {
  flex: 1;
  min-width: 0;
}

.gc-ex-txt p {
  font-size: 12.5px;
}

.gc-ex-txt small {
  font-size: 11px;
  color: var(--ink-soft);
}

.work-tag {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  font-weight: 600;
  flex-shrink: 0;
}

.work-tag.is-terra {
  background: color-mix(in srgb, var(--bms-bpm, #f59e0b) 20%, transparent);
  color: var(--bms-bpm, #f59e0b);
}

.work-tag.is-kivotos {
  background: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 20%, transparent);
  color: var(--bms-lane-2, #38bdf8);
}

.icon-btn {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
  flex-shrink: 0;
}

.icon-btn:hover {
  border-color: var(--jp-accent, var(--accent));
  color: var(--jp-accent, var(--accent));
}

.conj-inputs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.conj-inputs input,
.conj-inputs select {
  padding: 7px 10px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink);
  font-size: 12.5px;
}

.conj-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 8px;
}

.conj-box {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 9px 11px;
  border-radius: 11px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  text-align: left;
}

.conj-box:hover {
  border-color: var(--jp-accent, var(--accent));
}

.cb-lbl {
  font-size: 10.5px;
  color: var(--jp-accent, var(--accent));
  font-weight: 600;
}

.conj-box strong {
  font-size: 14px;
}

.conj-box small {
  font-size: 10.5px;
  color: var(--ink-soft);
}

.quiz-box {
  max-width: 560px;
  margin: 4px auto;
  padding: 16px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.quiz-stat {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  color: var(--ink-soft);
}

.quiz-prompt {
  font-size: 14.5px;
  line-height: 1.6;
}

.quiz-target {
  color: var(--jp-accent, var(--accent));
  font-weight: 700;
}

.quiz-opts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.quiz-opt {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 14px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface);
  font-size: 14px;
  font-weight: 600;
}

.quiz-opt:hover {
  border-color: var(--jp-accent, var(--accent));
}

.quiz-opt.is-ok {
  border-color: var(--local-ink);
  color: var(--local-ink);
}

.quiz-opt.is-err {
  border-color: var(--stamp-ink);
  color: var(--stamp-ink);
}

.quiz-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.ok-txt {
  color: var(--local-ink);
  font-size: 12.5px;
  font-weight: 600;
}

.err-txt {
  color: var(--stamp-ink);
  font-size: 12.5px;
  font-weight: 600;
}

@media (max-width: 640px) {
  .conj-inputs {
    grid-template-columns: 1fr;
  }
}
</style>
