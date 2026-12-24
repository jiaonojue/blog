<script setup lang="ts">
/**
 * 摸鱼分区第 9 页「蔚蓝档案」—— 全剧情 Spine 2D 动态剧场（主线 + 活动 + 社团支线 + 迷你 + 学生羁绊 + 其他）。
 *
 * 完整还原游戏内推剧情体验，同时融入「回声记录」视觉体系（全部颜色走 tokens.css，零硬编码色）：
 *   · 懒加载 PixiJS v7 + Spine 4.2 舞台（5 槽位呼吸/眨眼/表情差分/情绪气泡/剪影/全息/L2D 背景）
 *   · 真实 SelectionGroup 选项分支跳转 + 章节标题黑幕过场 + 地点横幅 + 剧情弹窗插图
 *   · 自定义「老师」称呼（实时替换 [USERNAME]）+ 简中 / 日文 / 中日双语一键切换
 *   · 三轨音频引擎（BGM 循环淡入淡出 + 剧情音效 + 日配语音，默认静音不自动播音）
 *   · 对话框自定义透明度（0%~100% + 5 档预设）、自动播放（A）、对话回跳（L）、纯赏画面（H）、沉浸全屏（F）
 *   · 100% 自有仓库托管 + 桌面零裁切 + 手机竖屏单行横滑适配
 */
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  watch,
} from 'vue'
import {
  Bookmark,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Eye,
  EyeOff,
  GraduationCap,
  History,
  Layers,
  List,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Search,
  SlidersHorizontal,
  Sparkles,
  User,
  Volume2,
  VolumeX,
  X,
} from '@lucide/vue'
import {
  kivotosShardUrl,
  loadKivotosIndex,
  loadKivotosShards,
  loadKivotosStory,
  loadKivotosTables,
  type KivotosActorTuple,
  type KivotosBgEntry,
  type KivotosCategory,
  type KivotosEpisodeMeta,
  type KivotosGroupMeta,
  type KivotosIndexPayload,
  type KivotosStep,
  type KivotosStoryPayload,
  type KivotosTablesPayload,
} from '@/composables/useKivotosLibrary'
import { useKivotosAudio } from '@/composables/useKivotosAudio'
import { useReaderFullscreen } from '@/composables/useReaderFullscreen'
import { motionEnabled } from '@/composables/useSettings'
import { setMoyuTab } from '@/composables/useMoyuZone'
import {
  computePersonalReadability,
  loadJpDifficultyIndex,
  loadJpKivotosEpisode,
} from '@/composables/jp/useJpData'
import { jpSettings, pendingJpJump, requestJpJump, useJpDb } from '@/composables/jp/useJpDb'
import { registerJpBgmDucker, useJpSpeech } from '@/composables/jp/useJpSpeech'
import type {
  JpDifficultyIndex,
  JpFuriganaMode,
  JpJumpRequest,
  JpLineAnnotation,
  JpSectionAnnotation,
  JpSelectedTokenContext,
} from '@/types/jp'

const KivotosSpineStage = defineAsyncComponent(
  () => import('@/components/content/KivotosSpineStage.vue'),
)
const JpInteractiveLine = defineAsyncComponent(
  () => import('@/components/jp/JpInteractiveLine.vue'),
)
const JpWordPopover = defineAsyncComponent(() => import('@/components/jp/JpWordPopover.vue'))
const JpSpeechBar = defineAsyncComponent(() => import('@/components/jp/JpSpeechBar.vue'))
const JpStudyHubModal = defineAsyncComponent(() => import('@/components/jp/JpStudyHubModal.vue'))

type ViewMode = 'galgame' | 'doc'
type LangMode = 'zh-ja' | 'ja-zh' | 'side' | 'zh' | 'ja'

interface KivotosPrefs {
  viewMode: ViewMode
  lang: LangMode
  hideSecond: boolean
  senseiName: string
  boxOpacity: number
  showSprites: boolean
  jpMode: boolean
}

interface KivotosProgress {
  groupId: string
  episodeId: number
  groupTitle: string
  episodeTitle: string
  updatedAt: number
}

const PREFS_KEY = 'site:kivotos:prefs:v1'
const PROGRESS_KEY = 'site:kivotos:progress:v1'

const CAT_TABS: readonly { key: KivotosCategory; label: string }[] = [
  { key: 'main', label: '主线' },
  { key: 'event', label: '活动' },
  { key: 'group', label: '社团支线' },
  { key: 'mini', label: '迷你' },
  { key: 'favor', label: '学生羁绊' },
  { key: 'other', label: '其他' },
]

const LANG_OPTIONS: readonly { key: LangMode; label: string }[] = [
  { key: 'zh-ja', label: '中/日' },
  { key: 'ja-zh', label: '日/中' },
  { key: 'side', label: '并排' },
  { key: 'zh', label: '仅中' },
  { key: 'ja', label: '仅日' },
]

const FURIGANA_OPTIONS: readonly { key: JpFuriganaMode; label: string }[] = [
  { key: 'all', label: '全标' },
  { key: 'n3plus', label: 'N3+' },
  { key: 'vocab', label: '生词' },
  { key: 'off', label: '隐藏' },
]

const prefs = reactive<KivotosPrefs>({
  viewMode: 'galgame',
  lang: 'zh-ja',
  hideSecond: false,
  senseiName: '',
  boxOpacity: 86,
  showSprites: true,
  jpMode: false,
})

const rootEl = ref<HTMLElement | null>(null)
const docScrollEl = ref<HTMLElement | null>(null)
const { isFullscreen, toggleFullscreen } = useReaderFullscreen(rootEl, { portrait: false })
const audio = useKivotosAudio()
const jpDb = useJpDb()
const jpSpeech = useJpSpeech()
const jpSection = ref<JpSectionAnnotation | null>(null)
const jpDifficulty = ref<JpDifficultyIndex | null>(null)
const beginnerOnly = ref(false)
const jpPopOpen = ref(false)
const jpPopSyntaxOnly = ref(false)
const jpPopContext = ref<JpSelectedTokenContext | null>(null)
const jpHubOpen = ref(false)
const secondShown = ref(true)
const revealedSteps = ref<Set<string>>(new Set())
const highlightedStepKey = ref('')
let unregisterJpDucker: (() => void) | null = null

const index = ref<KivotosIndexPayload | null>(null)
const tables = ref<KivotosTablesPayload>({ bgs: {}, chars: {}, bgms: {} })
const loadingIndex = ref(true)
const indexError = ref('')

const activeGroup = ref<KivotosGroupMeta | null>(null)
const activeEpIdx = ref(0)
const activeStory = ref<KivotosStoryPayload | null>(null)
const loadingStory = ref(false)
const storyError = ref('')

const stepIdx = ref(0)
/** 当前走入的 SelectionGroup 分支（0 表示主干） */
const activeBranchSg = ref(0)
const hideUi = ref(false)
const autoPlay = ref(false)
const logOpen = ref(false)
const catalogOpen = ref(false)
const audioPanelOpen = ref(false)
const opacityPanelOpen = ref(false)

const catalogCat = ref<KivotosCategory>('main')
const catalogQuery = ref('')
const expandedGroups = ref<Set<string>>(new Set())
const lastProgress = ref<KivotosProgress | null>(null)

const isMobile = ref(false)
const typedLen = ref(9999)
let typeTimer = 0
let autoTimer = 0

function updateMobileFlag(): void {
  if (typeof window === 'undefined') return
  isMobile.value = window.innerWidth <= 720
}

/* ── 本地持久化 ──────────────────────────────────────────── */

function loadLocal(): void {
  if (typeof localStorage === 'undefined') return
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) Object.assign(prefs, JSON.parse(raw) as Partial<KivotosPrefs>)
  } catch {
    /* ignore */
  }
  try {
    const rawP = localStorage.getItem(PROGRESS_KEY)
    if (rawP) lastProgress.value = JSON.parse(rawP) as KivotosProgress
  } catch {
    /* ignore */
  }
}

watch(
  prefs,
  () => {
    if (typeof localStorage === 'undefined') return
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
    } catch {
      /* ignore */
    }
  },
  { deep: true },
)

function saveProgress(group: KivotosGroupMeta, ep: KivotosEpisodeMeta): void {
  const p: KivotosProgress = {
    groupId: group.id,
    episodeId: ep.id,
    groupTitle: group.titleZh,
    episodeTitle: ep.titleZh || ep.titleJa,
    updatedAt: Date.now(),
  }
  lastProgress.value = p
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(p))
  } catch {
    /* ignore */
  }
}

/* ── 目录筛选与加载 ──────────────────────────────────────── */

const activeEpisode = computed<KivotosEpisodeMeta | null>(
  () => activeGroup.value?.episodes[activeEpIdx.value] ?? null,
)

const filteredGroups = computed<KivotosGroupMeta[]>(() => {
  if (!index.value) return []
  const q = catalogQuery.value.trim().toLowerCase()
  const base = index.value.groups.filter((g) => (q ? true : g.cat === catalogCat.value))
  const byQuery = !q
    ? base
    : base.filter((g) => {
        const gHit = `${g.volume || ''} ${g.titleZh} ${g.titleJa}`.toLowerCase().includes(q)
        if (gHit) return true
        return g.episodes.some((ep) =>
          `${ep.code} ${ep.titleZh} ${ep.titleJa}`.toLowerCase().includes(q),
        )
      })
  if (!beginnerOnly.value || !jpDifficulty.value) return byQuery
  return byQuery.filter((g) =>
    g.episodes.some((ep) => {
      const d = jpDifficulty.value?.chapters[`kivotos:${ep.id}`]
      return d && d[3] <= 2
    }),
  )
})

function episodeDifficultyLabel(epId: number): string {
  const d = jpDifficulty.value?.chapters[`kivotos:${epId}`]
  if (!d) return ''
  const stars = '★'.repeat(d[3]) + '☆'.repeat(Math.max(0, 5 - d[3]))
  const pct = computePersonalReadability(d, jpDb.masteredVocabIds.value)
  const vo = d[4] > 0 ? ` · 声${d[4]}` : ''
  return `${stars} · 懂${pct}%${vo}`
}

watch(catalogOpen, (open) => {
  if (open && !jpDifficulty.value) {
    void loadJpDifficultyIndex().then((d) => {
      jpDifficulty.value = d
    })
  }
})

function toggleGroupExpand(id: string): void {
  const next = new Set(expandedGroups.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expandedGroups.value = next
}

async function openEpisode(
  groupId: string,
  episodeId?: number,
  targetLineKey?: string,
): Promise<void> {
  if (!index.value) return
  const group = index.value.groups.find((g) => g.id === groupId) ?? index.value.groups[0]
  if (!group) return
  let eIdx = 0
  if (episodeId !== undefined) {
    const found = group.episodes.findIndex((e) => e.id === episodeId)
    if (found >= 0) eIdx = found
  }
  const ep = group.episodes[eIdx]
  if (!ep) return

  loadingStory.value = true
  storyError.value = ''
  catalogOpen.value = false
  logOpen.value = false
  hideUi.value = false
  revealedSteps.value = new Set()
  stopAuto()
  try {
    const story = await loadKivotosStory(ep.id)
    activeGroup.value = group
    activeEpIdx.value = eIdx
    activeStory.value = story
    let targetIdx = 0
    if (targetLineKey && targetLineKey.startsWith('s-')) {
      const parsed = Number(targetLineKey.slice(2))
      if (Number.isFinite(parsed) && parsed >= 0 && parsed < story.steps.length) {
        targetIdx = parsed
      }
    }
    stepIdx.value = targetIdx
    activeBranchSg.value = 0
    saveProgress(group, ep)
    await nextTick()
    if (prefs.viewMode === 'galgame') {
      startTypewriter()
      syncAudioForCurrentStep(false)
    } else if (targetLineKey && docScrollEl.value) {
      const el = docScrollEl.value.querySelector<HTMLElement>(`[data-step-key="${targetLineKey}"]`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        highlightedStepKey.value = targetLineKey
        window.setTimeout(() => {
          if (highlightedStepKey.value === targetLineKey) highlightedStepKey.value = ''
        }, 1600)
      }
    } else if (docScrollEl.value) {
      docScrollEl.value.scrollTop = 0
    }
  } catch {
    storyError.value = '该节剧情脚本加载失败，请稍后重试。'
  } finally {
    loadingStory.value = false
  }
}

function stepEpisode(delta: number): void {
  const g = activeGroup.value
  if (!g) return
  const next = activeEpIdx.value + delta
  if (next < 0 || next >= g.episodes.length) return
  const ep = g.episodes[next]
  if (ep) void openEpisode(g.id, ep.id)
}

/* ── 剧情状态机重放（0 -> stepIdx，< 0.05ms） ─────────────── */

const steps = computed<KivotosStep[]>(() => activeStory.value?.steps ?? [])

const currentStep = computed<KivotosStep | null>(() => steps.value[stepIdx.value] ?? null)

const stageState = computed(() => {
  const list = steps.value
  const end = Math.min(stepIdx.value, list.length - 1)
  let bgHash = ''
  let popPath = ''
  let bgmId = 0
  let placeText = ''
  let memoryFilter = false
  let actors: KivotosActorTuple[] = []

  for (let i = 0; i <= end; i++) {
    const s = list[i]
    if (!s) continue
    // 跳过不属于当前选中分支的支线行
    if (s.sg && s.sg !== activeBranchSg.value && i < end) continue
    if (s.bg !== undefined) bgHash = s.bg
    if (s.pop !== undefined) popPath = s.pop
    if (s.bgm !== undefined) bgmId = s.bgm
    if (s.t === 'place') placeText = formatText(s.z || s.j || '')
    if (s.fx === 'memory_on') memoryFilter = true
    else if (s.fx === 'memory_off') memoryFilter = false
    if (s.ch !== undefined) actors = s.ch
  }

  const bgEntry: KivotosBgEntry | null = bgHash ? (tables.value.bgs[bgHash] ?? null) : null
  const bgmEntry = bgmId > 0 && bgmId !== 999 ? (tables.value.bgms[String(bgmId)] ?? null) : null
  return {
    bgEntry,
    popupUrl: popPath ? kivotosShardUrl(popPath) : '',
    bgm: bgmEntry ? { path: bgmEntry.p, scale: bgmEntry.v || 0.8 } : null,
    placeText,
    memoryFilter,
    actors,
    fx: currentStep.value?.fx || '',
  }
})

function formatText(raw?: string): string {
  if (!raw) return ''
  const trimmed = prefs.senseiName.trim()
  const custom = trimmed && trimmed !== '老师' && trimmed !== '先生' ? trimmed : ''
  return raw
    .replace(/(?:\[USERNAME\]|\{USERNAME\}|\{@nickname\})(?=老师|先生)/gi, custom)
    .replace(/\[USERNAME\]|\{USERNAME\}|\{@nickname\}/gi, custom || '老师')
    .replace(/\[[0-9a-fA-F]{6}\](.*?)\[-\]/g, '$1')
    .replace(/\[\/?[bicu]\]/gi, '')
    .trim()
}

const isBilingual = computed(() => prefs.lang !== 'zh' && prefs.lang !== 'ja')
const primaryLang = computed<'zh' | 'ja'>(() =>
  prefs.lang === 'ja' || prefs.lang === 'ja-zh' ? 'ja' : 'zh',
)

function stepSpeakerMeta(s: KivotosStep): { name: string; sub: string; club: string } {
  if (s.t !== 'l') return { name: '', sub: '', club: '' }
  const meta = s.spk ? tables.value.chars[s.spk] : undefined
  const zh = s.nz || meta?.zh || ''
  const ja = s.nj || meta?.ja || ''
  const club =
    primaryLang.value === 'ja'
      ? meta?.clubJa || meta?.clubZh || ''
      : meta?.clubZh || meta?.clubJa || ''
  if (prefs.lang === 'ja') return { name: ja || zh, sub: '', club }
  if (prefs.lang === 'zh') return { name: zh || ja, sub: '', club }
  if (primaryLang.value === 'ja') {
    return { name: ja || zh, sub: zh && zh !== ja ? zh : '', club }
  }
  return { name: zh || ja, sub: ja && ja !== zh ? ja : '', club }
}

const currentSpeaker = computed(() =>
  currentStep.value ? stepSpeakerMeta(currentStep.value) : { name: '', sub: '', club: '' },
)

function primaryTextOf(s: KivotosStep): string {
  if (primaryLang.value === 'ja') return formatText(s.j || s.z)
  return formatText(s.z || s.j)
}

function secondTextOf(s: KivotosStep): string {
  if (!isBilingual.value) return ''
  const ja = formatText(s.j)
  const zh = formatText(s.z)
  if (!ja || !zh || ja === zh) return ''
  return primaryLang.value === 'ja' ? zh : ja
}

const primaryTextFull = computed(() => (currentStep.value ? primaryTextOf(currentStep.value) : ''))

const secondTextFull = computed(() => (currentStep.value ? secondTextOf(currentStep.value) : ''))

const currentVoUrl = computed(() =>
  currentStep.value?.vo ? kivotosShardUrl(currentStep.value.vo) : '',
)

const primaryTextShown = computed(() => {
  const full = primaryTextFull.value
  if (typedLen.value >= full.length) return full
  return full.slice(0, typedLen.value)
})

const isTyping = computed(() => typedLen.value < primaryTextFull.value.length)

const atEnd = computed(() => steps.value.length > 0 && stepIdx.value >= steps.value.length - 1)

const logEntries = computed(() =>
  steps.value
    .slice(0, stepIdx.value + 1)
    .map((s, idx) => ({ s, idx }))
    .filter((x) => x.s.t === 'l' && (!x.s.sg || x.s.sg === activeBranchSg.value)),
)

/* ── 推进、分支、打字机、自动播放与音频同步 ──────────────── */

function clearTimers(): void {
  window.clearInterval(typeTimer)
  window.clearTimeout(autoTimer)
  typeTimer = 0
  autoTimer = 0
}

function stopAuto(): void {
  autoPlay.value = false
  window.clearTimeout(autoTimer)
  autoTimer = 0
}

function scheduleAuto(): void {
  window.clearTimeout(autoTimer)
  if (!autoPlay.value || currentStep.value?.t === 'o' || atEnd.value) {
    if (atEnd.value) autoPlay.value = false
    return
  }
  const waitMs = Math.max(1900, Math.min(5000, 1300 + primaryTextFull.value.length * 52))
  autoTimer = window.setTimeout(() => {
    if (autoPlay.value) nextStep(true)
  }, waitMs)
}

function startTypewriter(): void {
  clearTimers()
  secondShown.value = !prefs.hideSecond
  const full = primaryTextFull.value
  if (prefs.jpMode || !motionEnabled.value || !full || currentStep.value?.t !== 'l') {
    typedLen.value = 9999
    if (autoPlay.value) scheduleAuto()
    return
  }
  typedLen.value = 0
  typeTimer = window.setInterval(() => {
    typedLen.value += 2
    if (typedLen.value >= full.length) {
      typedLen.value = full.length
      window.clearInterval(typeTimer)
      typeTimer = 0
      if (autoPlay.value) scheduleAuto()
    }
  }, 22)
}

function syncAudioForCurrentStep(triggerOneShots: boolean): void {
  const s = currentStep.value
  audio.syncStep(stageState.value.bgm, triggerOneShots ? { se: s?.se, vo: s?.vo } : undefined)
}

function gotoStep(idx: number): void {
  if (!steps.value.length) return
  stepIdx.value = Math.max(0, Math.min(steps.value.length - 1, idx))
  logOpen.value = false
  startTypewriter()
  syncAudioForCurrentStep(true)
  const cur = steps.value[stepIdx.value]
  if (prefs.jpMode && cur && cur.t === 'l' && cur.j) {
    jpDb.recordLineRead(formatText(cur.j))
  }
}

function nextStep(fromAuto = false): void {
  if (hideUi.value) {
    hideUi.value = false
    return
  }
  if (!steps.value.length) return
  if (currentStep.value?.t === 'o') return
  if (isTyping.value && !fromAuto) {
    typedLen.value = primaryTextFull.value.length
    window.clearInterval(typeTimer)
    typeTimer = 0
    if (autoPlay.value) scheduleAuto()
    return
  }
  if (
    !fromAuto &&
    isBilingual.value &&
    prefs.hideSecond &&
    secondTextFull.value &&
    !secondShown.value
  ) {
    secondShown.value = true
    return
  }

  // 寻找下一条属于当前分支或主干(sg=0)的步骤
  const list = steps.value
  let nxt = stepIdx.value + 1
  while (nxt < list.length) {
    const cand = list[nxt]!
    if (!cand.sg || cand.sg === activeBranchSg.value) {
      if (!cand.sg) activeBranchSg.value = 0
      gotoStep(nxt)
      return
    }
    nxt += 1
  }

  // 本节播完自动切下一节
  if (activeGroup.value && activeEpIdx.value < activeGroup.value.episodes.length - 1) {
    stepEpisode(1)
  } else {
    stopAuto()
  }
}

function prevStep(): void {
  stopAuto()
  const list = steps.value
  let prv = stepIdx.value - 1
  while (prv >= 0) {
    const cand = list[prv]!
    if (!cand.sg || cand.sg === activeBranchSg.value) {
      gotoStep(prv)
      return
    }
    prv -= 1
  }
}

function chooseOption(targetSg: number): void {
  activeBranchSg.value = targetSg
  const list = steps.value
  for (let i = stepIdx.value + 1; i < list.length; i++) {
    if (list[i]?.sg === targetSg) {
      gotoStep(i)
      return
    }
  }
  // 未找到专属支线则直接继续下一主干句
  activeBranchSg.value = 0
  if (stepIdx.value + 1 < list.length) gotoStep(stepIdx.value + 1)
}

function toggleAuto(): void {
  autoPlay.value = !autoPlay.value
  if (autoPlay.value && !isTyping.value) scheduleAuto()
  else if (!autoPlay.value) stopAuto()
}

function toggleAudio(): void {
  audio.toggleEnabled(stageState.value.bgm)
  if (!audio.enabled.value) audioPanelOpen.value = false
}

function toggleAudioPanel(): void {
  audioPanelOpen.value = !audioPanelOpen.value
  if (audioPanelOpen.value) opacityPanelOpen.value = false
}

function toggleOpacityPanel(): void {
  opacityPanelOpen.value = !opacityPanelOpen.value
  if (opacityPanelOpen.value) audioPanelOpen.value = false
}

const rootStyle = computed(() => {
  const alpha = Math.max(0, Math.min(100, Math.round(prefs.boxOpacity ?? 86)))
  const blurPx = alpha <= 4 ? 0 : Math.round((alpha / 100) * 14)
  return {
    '--kivo-alpha': `${alpha}%`,
    '--kivo-blur': `${blurPx}px`,
  }
})

function setViewMode(mode: ViewMode): void {
  if (prefs.viewMode === mode) return
  prefs.viewMode = mode
  if (mode === 'galgame') {
    hideUi.value = false
    startTypewriter()
    syncAudioForCurrentStep(false)
  } else {
    stopAuto()
    clearTimers()
    audioPanelOpen.value = false
    opacityPanelOpen.value = false
    audio.stopAll(200)
  }
}

function enterTheaterAt(idx: number): void {
  prefs.viewMode = 'galgame'
  hideUi.value = false
  gotoStep(idx)
}

/* ── 句级收藏（同步至双作统一语料本） & 日语学习模式控制 ── */

function stepKey(idx: number): string {
  return `s-${idx}`
}

const jpCurrentTarget = computed(() =>
  activeGroup.value && activeEpisode.value
    ? `${activeGroup.value.id}/${activeEpisode.value.id}`
    : '',
)

const jpPreviewKey = computed(() =>
  activeEpisode.value ? `kivotos:${activeEpisode.value.id}` : '',
)

const jpChapterLabel = computed(() =>
  activeGroup.value && activeEpisode.value
    ? `${activeGroup.value.titleZh} · ${activeEpisode.value.titleZh || activeEpisode.value.titleJa}`
    : '',
)

function stepCorpusKey(idx: number): string {
  return `kivotos:${jpCurrentTarget.value}:${stepKey(idx)}`
}

function isStepBookmarked(idx: number): boolean {
  if (!jpCurrentTarget.value) return false
  return jpDb.hasCorpus(stepCorpusKey(idx))
}

function toggleStepBookmark(s: KivotosStep, idx: number): void {
  if (!activeGroup.value || !activeEpisode.value) return
  const meta = stepSpeakerMeta(s)
  void jpDb.toggleCorpusItem({
    key: stepCorpusKey(idx),
    work: 'kivotos',
    target: jpCurrentTarget.value,
    workTitle: activeGroup.value.titleZh,
    chapterTitle: activeEpisode.value.titleZh || activeEpisode.value.titleJa,
    lineKey: stepKey(idx),
    speaker: meta.name || undefined,
    ja: formatText(s.j),
    zh: formatText(s.z),
    vo: s.vo,
  })
}

function isDocSecondVisible(idx: number): boolean {
  if (!isBilingual.value) return false
  const k = stepKey(idx)
  return prefs.hideSecond ? revealedSteps.value.has(k) : !revealedSteps.value.has(k)
}

function toggleDocStepSecond(idx: number): void {
  if (!isBilingual.value) return
  const k = stepKey(idx)
  const next = new Set(revealedSteps.value)
  if (next.has(k)) next.delete(k)
  else next.add(k)
  revealedSteps.value = next
}

function toggleAllSecond(): void {
  prefs.hideSecond = !prefs.hideSecond
  revealedSteps.value = new Set()
  secondShown.value = !prefs.hideSecond
}

function cycleFuriganaMode(): void {
  const idx = FURIGANA_OPTIONS.findIndex((o) => o.key === jpSettings.furiganaMode)
  jpSettings.furiganaMode = FURIGANA_OPTIONS[(idx + 1) % FURIGANA_OPTIONS.length]!.key
}

const currentFuriganaLabel = computed(
  () => FURIGANA_OPTIONS.find((o) => o.key === jpSettings.furiganaMode)?.label ?? '全标',
)

function onDocStepClick(idx: number): void {
  if (!isBilingual.value) return
  if (!prefs.hideSecond && !prefs.jpMode) return
  toggleDocStepSecond(idx)
}

async function refreshJpAnnotation(): Promise<void> {
  if (!prefs.jpMode || !activeEpisode.value) {
    jpSection.value = null
    return
  }
  jpSection.value = await loadJpKivotosEpisode(activeEpisode.value.id)
}

function getStepAnnotation(idx: number): JpLineAnnotation | null {
  if (!jpSection.value) return null
  return jpSection.value.lines[stepKey(idx)] ?? null
}

function toggleJpMode(): void {
  prefs.jpMode = !prefs.jpMode
  if (prefs.jpMode) {
    // 默认日上中下：中文默认正常显示在日文下方小字区，点一下可遮住，亦可一键全遮
    if (prefs.lang !== 'ja-zh') {
      prefs.lang = 'ja-zh'
    }
    prefs.hideSecond = false
    revealedSteps.value = new Set()
    secondShown.value = true
    typedLen.value = 9999
    // 进入学习模式默认先全屏，避免非全屏小窗口拥挤或查词面板截断
    if (!isFullscreen.value) {
      void toggleFullscreen()
    }
    void refreshJpAnnotation()
  } else {
    jpPopOpen.value = false
    jpSpeech.stop()
  }
}

function onSelectJpToken(ctx: JpSelectedTokenContext): void {
  jpPopSyntaxOnly.value = false
  jpPopContext.value = ctx
  jpPopOpen.value = true
}

function openStepSyntax(s: KivotosStep, idx: number): void {
  const ja = formatText(s.j)
  if (!ja) return
  const meta = stepSpeakerMeta(s)
  jpPopSyntaxOnly.value = true
  jpPopContext.value = {
    token: [ja, '', '', 'oth', '', 0, 0],
    tokenIndex: 0,
    lineKey: stepKey(idx),
    ja,
    zh: formatText(s.z),
    speaker: meta.name || undefined,
    vo: s.vo ? kivotosShardUrl(s.vo) : undefined,
    annotation: getStepAnnotation(idx),
    anchorRect: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
  }
  jpPopOpen.value = true
}

function handleJpJump(req: JpJumpRequest): void {
  if (req.work === 'kivotos') {
    const [gid, epStr] = req.target.split('/')
    const epId = epStr ? Number(epStr) : undefined
    if (gid) void openEpisode(gid, Number.isFinite(epId) ? epId : undefined, req.lineKey)
  } else {
    requestJpJump(req)
    setMoyuTab(7)
  }
}

watch(
  () => prefs.hideSecond,
  (hidden) => {
    secondShown.value = !hidden
  },
)

watch(
  () => [prefs.jpMode, activeEpisode.value?.id] as const,
  () => {
    jpPopOpen.value = false
    jpSpeech.stop()
    void refreshJpAnnotation()
  },
)

watch(
  pendingJpJump,
  (req) => {
    if (!req || req.work !== 'kivotos' || !index.value) return
    pendingJpJump.value = null
    handleJpJump(req)
  },
  { immediate: true },
)

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    if (jpPopOpen.value) jpPopOpen.value = false
    else if (jpHubOpen.value) jpHubOpen.value = false
    else if (audioPanelOpen.value) audioPanelOpen.value = false
    else if (opacityPanelOpen.value) opacityPanelOpen.value = false
    else if (logOpen.value) logOpen.value = false
    else if (hideUi.value) hideUi.value = false
    else if (catalogOpen.value) catalogOpen.value = false
    return
  }
  if (
    prefs.viewMode !== 'galgame' ||
    catalogOpen.value ||
    logOpen.value ||
    jpHubOpen.value ||
    jpPopOpen.value
  ) {
    return
  }
  const tag = (e.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
  if (e.metaKey || e.ctrlKey || e.altKey) return

  const lowKey = e.key.toLowerCase()
  const hkToggleZh = (jpSettings.hotkeys.toggleZh || 'e').toLowerCase()
  const hkSpeak = (jpSettings.hotkeys.speak || 'r').toLowerCase()
  const hkBookmark = (jpSettings.hotkeys.bookmark || 's').toLowerCase()

  if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
    e.preventDefault()
    nextStep()
  } else if (e.key === 'ArrowLeft' || e.key === 'Backspace') {
    e.preventDefault()
    prevStep()
  } else if (lowKey === 'h') {
    e.preventDefault()
    hideUi.value = !hideUi.value
  } else if (lowKey === 'a') {
    e.preventDefault()
    toggleAuto()
  } else if (lowKey === 'l') {
    e.preventDefault()
    logOpen.value = !logOpen.value
  } else if (lowKey === 'm') {
    e.preventDefault()
    toggleAudio()
  } else if (lowKey === 'f') {
    e.preventDefault()
    void toggleFullscreen()
  } else if (lowKey === hkToggleZh && isBilingual.value) {
    e.preventDefault()
    if (e.shiftKey) toggleAllSecond()
    else secondShown.value = !secondShown.value
  } else if (lowKey === hkSpeak && currentStep.value?.j) {
    e.preventDefault()
    void jpSpeech.speakSentence(formatText(currentStep.value.j), currentVoUrl.value || undefined)
  } else if (lowKey === hkBookmark && currentStep.value) {
    e.preventDefault()
    toggleStepBookmark(currentStep.value, stepIdx.value)
  }
}

/* ── 全屏模式下顶栏小组件 2 秒无操作自动隐退 ── */
const fsHudVisible = ref(true)
const fsHudHovered = ref(false)
let fsHudTimer = 0
let lastFsPointerX = -1
let lastFsPointerY = -1

const fsHudPinned = computed(
  () =>
    audioPanelOpen.value ||
    opacityPanelOpen.value ||
    logOpen.value ||
    catalogOpen.value ||
    jpPopOpen.value ||
    jpHubOpen.value,
)

function clearFsHudTimer(): void {
  if (fsHudTimer) {
    window.clearTimeout(fsHudTimer)
    fsHudTimer = 0
  }
}

function scheduleFsHudHide(): void {
  clearFsHudTimer()
  if (!isFullscreen.value) {
    fsHudVisible.value = true
    return
  }
  if (fsHudPinned.value || fsHudHovered.value) {
    fsHudVisible.value = true
    return
  }
  fsHudTimer = window.setTimeout(() => {
    fsHudTimer = 0
    if (isFullscreen.value && !fsHudPinned.value && !fsHudHovered.value) {
      fsHudVisible.value = false
    }
  }, 2000)
}

function wakeFsHud(): void {
  if (!isFullscreen.value) return
  fsHudVisible.value = true
  scheduleFsHudHide()
}

function onFsHudHover(entering: boolean): void {
  fsHudHovered.value = entering
  if (!isFullscreen.value) return
  if (entering) {
    clearFsHudTimer()
    fsHudVisible.value = true
  } else {
    scheduleFsHudHide()
  }
}

function onFsStagePointerMove(e: PointerEvent): void {
  if (!isFullscreen.value || e.pointerType !== 'mouse') return
  const dx = Math.abs(e.clientX - lastFsPointerX)
  const dy = Math.abs(e.clientY - lastFsPointerY)
  if (lastFsPointerX >= 0 && dx < 4 && dy < 4) return
  lastFsPointerX = e.clientX
  lastFsPointerY = e.clientY
  wakeFsHud()
}

function onKivoStageClick(e: MouseEvent): void {
  if (isFullscreen.value && !fsHudVisible.value && !hideUi.value) {
    const el = e.currentTarget as HTMLElement | null
    if (el) {
      const rect = el.getBoundingClientRect()
      const ratioY = (e.clientY - rect.top) / Math.max(1, rect.height)
      // 全屏隐藏态下轻触顶缘 16% 唤醒工具栏，点画面中下部正常推台词不挡脸
      if (ratioY <= 0.16) {
        wakeFsHud()
        return
      }
    }
  }
  nextStep()
}

watch(isFullscreen, (fs) => {
  fsHudHovered.value = false
  lastFsPointerX = -1
  lastFsPointerY = -1
  if (fs) {
    fsHudVisible.value = true
    scheduleFsHudHide()
  } else {
    clearFsHudTimer()
    fsHudVisible.value = true
  }
})

watch(fsHudPinned, (pinned) => {
  if (!isFullscreen.value) return
  if (pinned) {
    clearFsHudTimer()
    fsHudVisible.value = true
  } else {
    scheduleFsHudHide()
  }
})

onMounted(async () => {
  loadLocal()
  updateMobileFlag()
  window.addEventListener('resize', updateMobileFlag, { passive: true })
  window.addEventListener('keydown', onKeydown)
  unregisterJpDucker = registerJpBgmDucker((ducked) => audio.setDucked(ducked))
  try {
    const [idx, tbl] = await Promise.all([
      loadKivotosIndex(),
      loadKivotosTables(),
      loadKivotosShards(),
    ])
    index.value = idx
    tables.value = tbl
    if (pendingJpJump.value && pendingJpJump.value.work === 'kivotos') {
      const j = pendingJpJump.value
      pendingJpJump.value = null
      handleJpJump(j)
    } else if (lastProgress.value && idx.groups.some((g) => g.id === lastProgress.value?.groupId)) {
      await openEpisode(lastProgress.value.groupId, lastProgress.value.episodeId)
    } else if (idx.groups[0]) {
      expandedGroups.value = new Set([idx.groups[0].id])
      await openEpisode(idx.groups[0].id, idx.groups[0].episodes[0]?.id)
    }
  } catch {
    indexError.value = '蔚蓝档案全剧情索引加载失败，请确认资源仓已就绪或稍后重试。'
  } finally {
    loadingIndex.value = false
  }
})

onUnmounted(() => {
  clearTimers()
  clearFsHudTimer()
  audio.stopAll(0)
  jpSpeech.stop()
  unregisterJpDucker?.()
  unregisterJpDucker = null
  window.removeEventListener('resize', updateMobileFlag)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div
    ref="rootEl"
    class="kivotos-reader"
    :class="{ 'is-fullscreen': isFullscreen, 'is-doc': prefs.viewMode === 'doc' }"
    :style="rootStyle"
  >
    <!-- 顶部控制条（全屏剧场时自动隐藏） -->
    <header class="kivo-bar">
      <div class="bar-left">
        <button
          type="button"
          class="k-btn is-accent"
          aria-label="打开蔚蓝档案全剧情目录"
          @click="catalogOpen = true"
        >
          <List :size="14" aria-hidden="true" />
          <span>目录</span>
          <small v-if="index" class="k-count">{{ index.totalEpisodes }}节</small>
        </button>

        <div v-if="activeGroup && activeEpisode" class="bar-crumb">
          <span class="crumb-cat">{{ activeGroup.catLabel }}</span>
          <span class="crumb-sep">/</span>
          <strong class="crumb-book">{{ activeGroup.titleZh }}</strong>
          <span class="crumb-sep">·</span>
          <span class="crumb-chap">{{ activeEpisode.titleZh || activeEpisode.titleJa }}</span>
        </div>
      </div>

      <div class="bar-right">
        <!-- 夏莱沉浸日语学习开关 & 共享工作台 -->
        <button
          type="button"
          class="k-btn is-jp-toggle"
          :class="{ active: prefs.jpMode }"
          title="开启/关闭沉浸式日语学习模式（智能振假名、即点即查、官配原声/TTS 复读）"
          @click="toggleJpMode"
        >
          <GraduationCap :size="13" aria-hidden="true" />
          <span>学日语</span>
        </button>

        <button
          type="button"
          class="k-btn is-jp-hub"
          title="打开共享日语工作台（佛系 FSRS 词卡 / 双作语料本 / 预习词包 & 五十音）"
          @click="jpHubOpen = true"
        >
          <Sparkles :size="13" aria-hidden="true" />
          <span class="hide-sm">工作台</span>
          <small v-if="jpDb.chillDueCount.value" class="k-count is-jp-due">
            {{ jpDb.chillDueCount.value > 10 ? '10+' : jpDb.chillDueCount.value }}
          </small>
        </button>

        <!-- 文档流 / Spine 剧场双模式切换 -->
        <div class="lang-group" role="group" aria-label="文档与剧场模式切换">
          <button
            type="button"
            class="seg-btn"
            :class="{ active: prefs.viewMode === 'doc' }"
            title="文档流双语对照阅读"
            @click="setViewMode('doc')"
          >
            文档
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ active: prefs.viewMode === 'galgame' }"
            title="Spine 4.2 动态剧场模式"
            @click="setViewMode('galgame')"
          >
            剧场
          </button>
        </div>

        <div class="lang-group" role="group" aria-label="语言显示切换">
          <button
            v-for="opt in LANG_OPTIONS"
            :key="opt.key"
            type="button"
            class="seg-btn"
            :class="{ active: prefs.lang === opt.key }"
            @click="prefs.lang = opt.key"
          >
            {{ opt.label }}
          </button>
        </div>

        <button
          v-if="isBilingual"
          type="button"
          class="k-btn"
          :class="{ active: prefs.hideSecond }"
          title="一键遮住/显示全部对照译文（单句仍可随时点一下切换，快捷键 Shift+E）"
          @click="toggleAllSecond"
        >
          <EyeOff v-if="prefs.hideSecond" :size="13" aria-hidden="true" />
          <Eye v-else :size="13" aria-hidden="true" />
          <span class="hide-sm">{{ prefs.hideSecond ? '全显中文' : '全遮中文' }}</span>
        </button>

        <label class="sensei-input-wrap" title="自定义剧情中老师称呼（替换 [USERNAME]）">
          <User :size="12" aria-hidden="true" />
          <input
            v-model="prefs.senseiName"
            type="text"
            maxlength="12"
            placeholder="老师"
            aria-label="自定义老师称呼"
          />
        </label>

        <button
          type="button"
          class="k-btn"
          :title="isFullscreen ? '退出全屏' : '沉浸式全屏剧场（快捷键 F）'"
          @click="toggleFullscreen"
        >
          <Minimize2 v-if="isFullscreen" :size="13" aria-hidden="true" />
          <Maximize2 v-else :size="13" aria-hidden="true" />
        </button>
      </div>
    </header>

    <!-- 夏莱学院清透蓝：沉浸日语学习微控制条 -->
    <div v-if="prefs.jpMode && !(isFullscreen && prefs.viewMode === 'galgame')" class="jp-subbar">
      <div class="jp-sub-group">
        <span class="jp-sub-lbl">振假名</span>
        <div class="lang-group" role="group" aria-label="振假名显示档位">
          <button
            v-for="opt in FURIGANA_OPTIONS"
            :key="opt.key"
            type="button"
            class="seg-btn"
            :class="{ active: jpSettings.furiganaMode === opt.key }"
            @click="jpSettings.furiganaMode = opt.key"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>

      <span class="jp-sub-status" :class="{ 'is-ready': Boolean(jpSection) }">
        <template v-if="jpSection">
          全库 3,379 节夏莱精标已就绪 · 点词查义/活用/句法（官配原声优先）
        </template>
        <template v-else>正在载入本节离线精标分片……</template>
      </span>

      <span class="jp-sub-keys hide-sm">点中文遮住 · Shift+E 全遮/全显 · R 原声/读句 · S 收藏</span>
    </div>

    <!-- 剧场主舞台 -->
    <div
      v-if="prefs.viewMode === 'galgame'"
      class="kivo-stage"
      :class="{ 'is-ui-hidden': hideUi, 'is-fs-hud-hidden': isFullscreen && !fsHudVisible }"
      @click="onKivoStageClick"
      @pointermove="onFsStagePointerMove"
    >
      <p v-if="loadingIndex" class="kivo-state">正在调阅基沃托斯全剧情档案……</p>
      <p v-else-if="indexError" class="kivo-state is-err">{{ indexError }}</p>
      <p v-else-if="loadingStory" class="kivo-state">正在切入夏莱剧场……</p>
      <p v-else-if="storyError" class="kivo-state is-err">{{ storyError }}</p>

      <template v-else-if="activeGroup && activeEpisode && activeStory">
        <!-- 底层 + 中层：懒加载 PixiJS + Spine 4.2 动态舞台 -->
        <KivotosSpineStage
          :bg="stageState.bgEntry"
          :popup-url="stageState.popupUrl"
          :actors="stageState.actors"
          :chars-table="tables.chars"
          :fx="stageState.fx"
          :memory-filter="stageState.memoryFilter"
          :show-sprites="prefs.showSprites"
          :is-mobile="isMobile"
          :is-fullscreen="isFullscreen"
        />

        <!-- 全屏隐藏态顶部极淡唤醒手柄（移动端/触摸屏可点顶部唤出） -->
        <button
          v-if="isFullscreen && !fsHudVisible && !hideUi"
          type="button"
          class="fs-wake-pill"
          aria-label="展开全屏控制栏"
          @click.stop="wakeFsHud"
        />

        <!-- 顶部浮层 HUD（主行 + 全屏学习行 + 地点横幅纵向顺排，数学级杜绝互相重叠） -->
        <div
          class="kivo-hud-top"
          :class="{ 'is-fs-hidden': isFullscreen && !fsHudVisible }"
          @click.stop="wakeFsHud"
          @pointerdown="wakeFsHud"
          @mouseenter="onFsHudHover(true)"
          @mouseleave="onFsHudHover(false)"
        >
          <div class="hud-main-row">
            <div class="kivo-scene-tag">
              <Sparkles :size="11" class="kivo-tag-icon" aria-hidden="true" />
              <span class="kivo-scene-title">
                <strong class="kivo-vol">{{ activeGroup.titleZh }}</strong>
                <span class="kivo-sep">·</span>
                <span>{{ activeEpisode.titleZh || activeEpisode.titleJa }}</span>
              </span>
              <span class="kivo-counter">{{ stepIdx + 1 }} / {{ Math.max(1, steps.length) }}</span>
            </div>

            <div class="kivo-hud-actions">
              <button
                type="button"
                class="kivo-pill"
                :class="{ active: audio.enabled.value }"
                title="开启/关闭 BGM、音效与日配语音（快捷键 M，默认静音）"
                @click="toggleAudio"
              >
                <Volume2 v-if="audio.enabled.value" :size="12" aria-hidden="true" />
                <VolumeX v-else :size="12" aria-hidden="true" />
                <span>{{ audio.enabled.value ? '声音开' : '静音' }}</span>
              </button>

              <button
                v-if="audio.enabled.value"
                type="button"
                class="kivo-pill"
                :class="{ active: audioPanelOpen }"
                title="调节 BGM、音效与语音音量"
                @click="toggleAudioPanel"
              >
                <SlidersHorizontal :size="12" aria-hidden="true" />
              </button>

              <button
                type="button"
                class="kivo-pill"
                :class="{ active: autoPlay }"
                title="自动播放（快捷键 A）"
                @click="toggleAuto"
              >
                <Pause v-if="autoPlay" :size="12" aria-hidden="true" />
                <Play v-else :size="12" aria-hidden="true" />
                <span>{{ autoPlay ? '暂停' : '自动' }}</span>
              </button>

              <button
                type="button"
                class="kivo-pill"
                title="对话历史（快捷键 L）"
                @click="logOpen = true"
              >
                <History :size="12" aria-hidden="true" />
                <span>历史</span>
              </button>

              <button
                type="button"
                class="kivo-pill"
                :class="{ active: prefs.showSprites }"
                title="显示/隐藏 Spine 人物立绘"
                @click="prefs.showSprites = !prefs.showSprites"
              >
                <span>{{ prefs.showSprites ? '立绘开' : '立绘关' }}</span>
              </button>

              <button
                type="button"
                class="kivo-pill"
                :class="{ active: opacityPanelOpen }"
                title="自定义对话框背景不透明度（0%~100%）"
                @click="toggleOpacityPanel"
              >
                <span>透明 {{ prefs.boxOpacity }}%</span>
              </button>

              <button
                v-if="currentStep && currentStep.t === 'l' && !prefs.jpMode"
                type="button"
                class="kivo-pill"
                :class="{ active: isStepBookmarked(stepIdx) }"
                title="收藏当前双语句子至语料本（快捷键 S）"
                @click="toggleStepBookmark(currentStep, stepIdx)"
              >
                <Bookmark :size="12" aria-hidden="true" />
              </button>

              <button
                type="button"
                class="kivo-pill"
                title="隐藏对话框纯赏画面（快捷键 H）"
                @click="hideUi = true"
              >
                <EyeOff :size="12" aria-hidden="true" />
                <span>纯赏</span>
              </button>

              <button
                v-if="isFullscreen"
                type="button"
                class="kivo-pill"
                title="全屏内打开目录"
                @click="catalogOpen = true"
              >
                <List :size="12" aria-hidden="true" />
                <span>目录</span>
              </button>

              <button
                type="button"
                class="kivo-pill"
                :class="{ active: isFullscreen }"
                :title="isFullscreen ? '退出全屏（F / Esc）' : '沉浸式全屏剧场（F）'"
                @click="toggleFullscreen"
              >
                <Minimize2 v-if="isFullscreen" :size="12" aria-hidden="true" />
                <Maximize2 v-else :size="12" aria-hidden="true" />
                <span>{{ isFullscreen ? '退出全屏' : '全屏' }}</span>
              </button>
            </div>
          </div>

          <!-- 全屏学习模式专属第二行控制条（独立分行，绝不溢出裁切） -->
          <div v-if="isFullscreen && prefs.jpMode" class="hud-jp-row">
            <button
              type="button"
              class="kivo-pill is-jp-pill active"
              title="退出夏莱沉浸日语学习模式"
              @click="toggleJpMode"
            >
              <GraduationCap :size="12" aria-hidden="true" />
              <span>学习中</span>
            </button>

            <button
              type="button"
              class="kivo-pill"
              title="切换振假名档位（全标 / N3+ / 生词 / 隐藏）"
              @click="cycleFuriganaMode"
            >
              <span>振假名:{{ currentFuriganaLabel }}</span>
            </button>

            <button
              v-if="isBilingual"
              type="button"
              class="kivo-pill"
              :class="{ active: prefs.hideSecond }"
              title="一键遮住/显示全部句子的中文译文（快捷键 Shift+E）"
              @click="toggleAllSecond"
            >
              <EyeOff v-if="prefs.hideSecond" :size="12" aria-hidden="true" />
              <Eye v-else :size="12" aria-hidden="true" />
              <span>{{ prefs.hideSecond ? '全显中文' : '全遮中文' }}</span>
            </button>

            <button
              type="button"
              class="kivo-pill"
              title="打开共享日语工作台"
              @click="jpHubOpen = true"
            >
              <Sparkles :size="12" aria-hidden="true" />
              <span>工作台</span>
            </button>

            <button
              v-if="currentStep && currentStep.t === 'l'"
              type="button"
              class="kivo-pill"
              :class="{ active: isStepBookmarked(stepIdx) }"
              title="收藏当前双语句子至语料本（快捷键 S）"
              @click="toggleStepBookmark(currentStep, stepIdx)"
            >
              <Bookmark :size="12" aria-hidden="true" />
              <span>收藏</span>
            </button>
          </div>

          <!-- 地点横幅纳入顶部流式排布，永不与 HUD 按钮撞车 -->
          <div v-if="stageState.placeText && !hideUi" class="kivo-place-banner">
            {{ stageState.placeText }}
          </div>

          <!-- 三轨音量浮层（直接挂 .kivo-hud-top 下，手机横滑不裁切） -->
          <div v-if="audioPanelOpen && audio.enabled.value" class="kivo-popover">
            <p class="kivo-track">
              <span>当前 BGM：</span>
              <strong>{{ audio.currentBgmLabel.value || '无配乐' }}</strong>
            </p>
            <label class="kivo-vol-row">
              <span>BGM {{ Math.round(audio.bgmVolume.value * 100) }}%</span>
              <input
                v-model.number="audio.bgmVolume.value"
                type="range"
                min="0"
                max="1"
                step="0.05"
              />
            </label>
            <label class="kivo-vol-row">
              <span>音效 {{ Math.round(audio.sfxVolume.value * 100) }}%</span>
              <input
                v-model.number="audio.sfxVolume.value"
                type="range"
                min="0"
                max="1"
                step="0.05"
              />
            </label>
            <label class="kivo-vol-row">
              <span>语音 {{ Math.round(audio.voiceVolume.value * 100) }}%</span>
              <input
                v-model.number="audio.voiceVolume.value"
                type="range"
                min="0"
                max="1"
                step="0.05"
              />
            </label>
          </div>

          <!-- 透明度浮层 -->
          <div v-if="opacityPanelOpen" class="kivo-popover">
            <label class="kivo-vol-row">
              <span>框不透明 {{ prefs.boxOpacity }}%</span>
              <input v-model.number="prefs.boxOpacity" type="range" min="0" max="100" step="2" />
            </label>
            <div class="kivo-alpha-presets">
              <button
                v-for="preset in [
                  { label: '全透', val: 0 },
                  { label: '通透', val: 30 },
                  { label: '轻纱', val: 60 },
                  { label: '默认', val: 86 },
                  { label: '实底', val: 100 },
                ]"
                :key="preset.val"
                type="button"
                class="kivo-preset-chip"
                :class="{ active: prefs.boxOpacity === preset.val }"
                @click="prefs.boxOpacity = preset.val"
              >
                {{ preset.label }}
              </button>
            </div>
          </div>
        </div>

        <!-- 章节标题过场卡（#title） -->
        <div v-if="currentStep && currentStep.t === 'title'" class="kivo-title-card">
          <span class="kivo-title-kicker">{{ activeGroup.titleZh }}</span>
          <h3>{{ primaryTextFull }}</h3>
          <p v-if="secondTextFull">{{ secondTextFull }}</p>
          <span class="kivo-title-hint">点击继续 ▼</span>
        </div>

        <!-- 居中分支选项（SelectionGroup） -->
        <div v-else-if="currentStep && currentStep.t === 'o'" class="kivo-choices" @click.stop>
          <p class="kivo-choices-kicker">请选择老师的回应</p>
          <button
            v-for="(opt, idx) in currentStep.opts"
            :key="idx"
            type="button"
            class="kivo-choice-btn"
            @click="chooseOption(opt[2])"
          >
            <span class="kivo-choice-num">0{{ idx + 1 }}</span>
            <span class="kivo-choice-texts">
              <strong>
                {{ formatText(prefs.lang === 'ja' ? opt[1] || opt[0] : opt[0] || opt[1]) }}
              </strong>
              <small v-if="prefs.lang === 'zh-ja' && opt[1] && opt[1] !== opt[0]">
                {{ formatText(opt[1]) }}
              </small>
            </span>
          </button>
        </div>

        <!-- 底部蔚蓝档案风磨砂对话框 -->
        <div v-else-if="currentStep" class="kivo-dialog-wrap">
          <div
            class="kivo-dialog-box"
            :class="{
              'is-narration': !currentSpeaker.name,
              'is-glass-light': prefs.boxOpacity < 55,
            }"
          >
            <div v-if="currentSpeaker.name" class="kivo-nameplate">
              <strong>{{ currentSpeaker.name }}</strong>
              <span v-if="currentSpeaker.club" class="kivo-club">{{ currentSpeaker.club }}</span>
              <span v-else-if="currentSpeaker.sub" class="kivo-sub-name">
                / {{ currentSpeaker.sub }}
              </span>
            </div>

            <div class="kivo-text-area" :class="{ 'is-side': prefs.lang === 'side' }">
              <p class="kivo-primary-line">
                <JpInteractiveLine
                  v-if="prefs.jpMode && primaryLang === 'ja' && currentStep.j"
                  :text="formatText(currentStep.j)"
                  :zh="formatText(currentStep.z)"
                  :line-key="stepKey(stepIdx)"
                  :speaker="currentSpeaker.name"
                  :vo="currentVoUrl"
                  :annotation="getStepAnnotation(stepIdx)"
                  :furigana-mode="jpSettings.furiganaMode"
                  :weak-vocab-ids="jpDb.weakVocabIds.value"
                  :saved-vocab-ids="jpDb.savedVocabIds.value"
                  atmosphere="kivotos"
                  @select-token="onSelectJpToken"
                />
                <template v-else>{{ primaryTextShown }}</template>
              </p>

              <template v-if="isBilingual && secondTextFull">
                <p
                  v-if="secondShown"
                  class="kivo-second-line is-toggleable-zh"
                  title="点一下遮住本句中文（快捷键 E）"
                  @click.stop="secondShown = false"
                >
                  <JpInteractiveLine
                    v-if="prefs.jpMode && primaryLang === 'zh' && currentStep.j"
                    :text="formatText(currentStep.j)"
                    :zh="formatText(currentStep.z)"
                    :line-key="stepKey(stepIdx)"
                    :speaker="currentSpeaker.name"
                    :vo="currentVoUrl"
                    :annotation="getStepAnnotation(stepIdx)"
                    :furigana-mode="jpSettings.furiganaMode"
                    :weak-vocab-ids="jpDb.weakVocabIds.value"
                    :saved-vocab-ids="jpDb.savedVocabIds.value"
                    atmosphere="kivotos"
                    @select-token="onSelectJpToken"
                  />
                  <template v-else>{{ secondTextFull }}</template>
                </p>
                <span v-else class="kivo-reveal-hint" @click.stop="secondShown = true">
                  中文已遮住 · 点此或按 E 显示
                </span>
              </template>
            </div>

            <div class="kivo-box-foot">
              <div class="kivo-foot-left" @click.stop>
                <button
                  type="button"
                  class="kivo-mini-btn"
                  :disabled="stepIdx <= 0"
                  @click="prevStep"
                >
                  <ChevronLeft :size="12" />
                  上一句
                </button>
                <JpSpeechBar
                  v-if="prefs.jpMode && currentStep.j"
                  :text="formatText(currentStep.j)"
                  :vo-url="currentVoUrl"
                  :has-annotation="Boolean(getStepAnnotation(stepIdx))"
                  atmosphere="kivotos"
                  compact
                  @open-syntax="openStepSyntax(currentStep, stepIdx)"
                />
                <button
                  v-if="atEnd && activeEpIdx < activeGroup.episodes.length - 1"
                  type="button"
                  class="kivo-mini-btn is-accent"
                  @click="stepEpisode(1)"
                >
                  下一节
                  <ChevronRight :size="12" />
                </button>
              </div>
              <span class="kivo-next-tip">
                <template v-if="atEnd">本节完 · 点击进入下一节</template>
                <template v-else>点击画面 / 空格继续</template>
                <i class="kivo-caret" aria-hidden="true">▼</i>
              </span>
            </div>
          </div>
        </div>

        <span v-if="hideUi" class="kivo-restore-tip">点击任意处恢复对话框（H）</span>
      </template>

      <!-- 对话历史弹层 -->
      <div v-if="logOpen" class="overlay-mask" @click.stop.self="logOpen = false">
        <section class="log-dialog" role="dialog" aria-modal="true" aria-label="本节对话历史">
          <header class="dlg-head">
            <div>
              <span class="dlg-kicker">KIVOTOS DIALOGUE LOG</span>
              <h3>本节对话回顾（点任意一句回跳）</h3>
            </div>
            <button type="button" class="dlg-close" aria-label="关闭历史" @click="logOpen = false">
              <X :size="16" />
            </button>
          </header>
          <div class="cat-list">
            <button
              v-for="row in logEntries"
              :key="row.idx"
              type="button"
              class="log-row"
              :class="{ current: row.idx === stepIdx }"
              @click="gotoStep(row.idx)"
            >
              <span v-if="row.s.spk || row.s.nz" class="log-speaker">
                {{
                  row.s.nz || tables.chars[row.s.spk || '']?.zh || tables.chars[row.s.spk || '']?.ja
                }}
              </span>
              <span class="log-main">{{ formatText(row.s.z || row.s.j) }}</span>
              <span v-if="prefs.lang === 'zh-ja' && row.s.j" class="log-sub">
                {{ formatText(row.s.j) }}
              </span>
            </button>
          </div>
        </section>
      </div>
    </div>

    <!-- ══ 文档流双语对照阅读区（补齐 A6 双模式） ══ -->
    <div v-else ref="docScrollEl" class="kivo-doc-body">
      <p v-if="loadingIndex" class="kivo-state">正在调阅基沃托斯全剧情档案……</p>
      <p v-else-if="indexError" class="kivo-state is-err">{{ indexError }}</p>
      <p v-else-if="loadingStory" class="kivo-state">正在展开双语剧情文档……</p>
      <p v-else-if="storyError" class="kivo-state is-err">{{ storyError }}</p>

      <article v-else-if="activeGroup && activeEpisode && activeStory" class="kivo-doc-canvas">
        <header class="kdoc-head">
          <p class="kdoc-tag">{{ activeGroup.catLabel }} · {{ activeEpisode.code }}</p>
          <h3 class="kdoc-title">{{ activeEpisode.titleZh || activeEpisode.titleJa }}</h3>
          <p
            v-if="activeEpisode.titleJa && activeEpisode.titleJa !== activeEpisode.titleZh"
            class="kdoc-sub"
          >
            {{ activeEpisode.titleJa }}
          </p>
          <p v-if="isBilingual && prefs.hideSecond" class="kdoc-hint">
            已开启「点句展开」：点击任意句子即可展开/收起对照译文。
          </p>
        </header>

        <div class="kdoc-stream" :class="[`layout-${prefs.lang}`]">
          <template v-for="(s, idx) in steps" :key="idx">
            <div v-if="s.t === 'place'" class="kdoc-place">📍 {{ formatText(s.z || s.j) }}</div>

            <div v-else-if="s.t === 'title'" class="kdoc-section-title">
              <strong>{{ primaryTextOf(s) }}</strong>
              <small v-if="secondTextOf(s)">{{ secondTextOf(s) }}</small>
            </div>

            <div v-else-if="s.t === 'o'" class="kdoc-options">
              <span class="kdoc-opt-kicker">分支选项（老师回应）</span>
              <div v-for="(opt, oi) in s.opts" :key="oi" class="kdoc-opt-item">
                <span class="kdoc-opt-num">0{{ oi + 1 }}</span>
                <div>
                  <strong>
                    {{ formatText(primaryLang === 'ja' ? opt[1] || opt[0] : opt[0] || opt[1]) }}
                  </strong>
                  <small v-if="isBilingual && !prefs.hideSecond && opt[1] && opt[1] !== opt[0]">
                    {{ formatText(primaryLang === 'ja' ? opt[0] : opt[1]) }}
                  </small>
                </div>
              </div>
            </div>

            <div
              v-else
              :data-step-key="stepKey(idx)"
              class="kdoc-line"
              :class="{
                'is-branch': Boolean(s.sg),
                'is-clickable': isBilingual && prefs.hideSecond,
                'is-highlight': highlightedStepKey === stepKey(idx),
              }"
              @click="onDocStepClick(idx)"
            >
              <div class="kdoc-grid">
                <div class="kdoc-col is-primary">
                  <div v-if="stepSpeakerMeta(s).name || s.sg || s.vo" class="kdoc-meta">
                    <span v-if="stepSpeakerMeta(s).name" class="kdoc-spk">
                      {{ stepSpeakerMeta(s).name }}
                    </span>
                    <span v-if="stepSpeakerMeta(s).club" class="kdoc-club">
                      {{ stepSpeakerMeta(s).club }}
                    </span>
                    <span v-if="s.sg" class="kdoc-branch-tag">分支 {{ s.sg }}</span>
                    <span v-if="s.vo" class="kdoc-vo-tag">官配原声</span>
                  </div>
                  <p class="kdoc-words">
                    <JpInteractiveLine
                      v-if="prefs.jpMode && primaryLang === 'ja' && s.j"
                      :text="formatText(s.j)"
                      :zh="formatText(s.z)"
                      :line-key="stepKey(idx)"
                      :speaker="stepSpeakerMeta(s).name"
                      :vo="s.vo ? kivotosShardUrl(s.vo) : ''"
                      :annotation="getStepAnnotation(idx)"
                      :furigana-mode="jpSettings.furiganaMode"
                      :weak-vocab-ids="jpDb.weakVocabIds.value"
                      :saved-vocab-ids="jpDb.savedVocabIds.value"
                      atmosphere="kivotos"
                      @select-token="onSelectJpToken"
                    />
                    <template v-else>{{ primaryTextOf(s) }}</template>
                  </p>
                </div>

                <div
                  v-if="isBilingual && secondTextOf(s)"
                  class="kdoc-col is-second is-toggleable-zh"
                  :class="{ 'is-masked': !isDocSecondVisible(idx) }"
                  :title="isDocSecondVisible(idx) ? '点一下遮住本句对照译文' : '点一下显示对照译文'"
                  @click.stop="toggleDocStepSecond(idx)"
                >
                  <template v-if="isDocSecondVisible(idx)">
                    <p class="kdoc-words is-sub">
                      <JpInteractiveLine
                        v-if="prefs.jpMode && primaryLang === 'zh' && s.j"
                        :text="formatText(s.j)"
                        :zh="formatText(s.z)"
                        :line-key="stepKey(idx)"
                        :speaker="stepSpeakerMeta(s).name"
                        :vo="s.vo ? kivotosShardUrl(s.vo) : ''"
                        :annotation="getStepAnnotation(idx)"
                        :furigana-mode="jpSettings.furiganaMode"
                        :weak-vocab-ids="jpDb.weakVocabIds.value"
                        :saved-vocab-ids="jpDb.savedVocabIds.value"
                        atmosphere="kivotos"
                        @select-token="onSelectJpToken"
                      />
                      <template v-else>{{ secondTextOf(s) }}</template>
                    </p>
                  </template>
                  <span v-else class="kdoc-mask-pill">译文已遮住 · 点此显示</span>
                </div>
              </div>

              <div class="kdoc-tools" @click.stop>
                <button
                  v-if="s.j || s.vo"
                  type="button"
                  class="kdoc-tool-btn"
                  :title="s.vo ? '播放官方原声' : '朗读本句日文'"
                  @click="
                    jpSpeech.speakSentence(
                      formatText(s.j),
                      s.vo ? kivotosShardUrl(s.vo) : undefined,
                    )
                  "
                >
                  <Volume2 :size="12" />
                </button>
                <button
                  v-if="prefs.jpMode && getStepAnnotation(idx)"
                  type="button"
                  class="kdoc-tool-btn"
                  title="展开整句文节与语法拆解"
                  @click="openStepSyntax(s, idx)"
                >
                  <Layers :size="12" />
                </button>
                <button
                  type="button"
                  class="kdoc-tool-btn"
                  title="从这一句切入 Spine 剧场模式"
                  @click="enterTheaterAt(idx)"
                >
                  <Clapperboard :size="12" />
                </button>
                <button
                  type="button"
                  class="kdoc-tool-btn"
                  :class="{ active: isStepBookmarked(idx) }"
                  :title="isStepBookmarked(idx) ? '移出语料本' : '收藏到双作语料本'"
                  @click="toggleStepBookmark(s, idx)"
                >
                  <Bookmark :size="12" />
                </button>
              </div>
            </div>
          </template>
        </div>

        <nav class="kdoc-end-nav" aria-label="节末导航">
          <button type="button" class="k-btn" :disabled="activeEpIdx <= 0" @click="stepEpisode(-1)">
            <ChevronLeft :size="14" />
            上一节
          </button>
          <button type="button" class="k-btn" @click="catalogOpen = true">
            <BookOpen :size="13" />
            选篇 / 目录
          </button>
          <button
            type="button"
            class="k-btn is-accent"
            :disabled="activeEpIdx >= activeGroup.episodes.length - 1"
            @click="stepEpisode(1)"
          >
            下一节
            <ChevronRight :size="14" />
          </button>
        </nav>
      </article>
    </div>

    <!-- 底部极简章节条（全屏隐藏） -->
    <footer v-if="activeGroup && activeEpisode && !isFullscreen" class="kivo-foot">
      <div class="foot-progress">
        <span class="foot-pct">
          {{ steps.length <= 1 ? 100 : Math.round((stepIdx / (steps.length - 1)) * 100) }}%
        </span>
        <div class="foot-track">
          <div
            class="foot-fill"
            :style="{
              width: `${steps.length <= 1 ? 100 : Math.round((stepIdx / (steps.length - 1)) * 100)}%`,
            }"
          />
        </div>
      </div>

      <div class="foot-nav">
        <button
          type="button"
          class="k-btn"
          :disabled="activeEpIdx <= 0"
          aria-label="上一节"
          @click="stepEpisode(-1)"
        >
          <ChevronLeft :size="13" />
        </button>
        <span class="foot-pos">{{ activeEpIdx + 1 }} / {{ activeGroup.episodes.length }}</span>
        <button
          type="button"
          class="k-btn"
          :disabled="activeEpIdx >= activeGroup.episodes.length - 1"
          aria-label="下一节"
          @click="stepEpisode(1)"
        >
          <ChevronRight :size="13" />
        </button>
      </div>
    </footer>

    <!-- 全剧情 6 大分类目录弹窗 -->
    <div v-if="catalogOpen" class="overlay-mask" @click.self="catalogOpen = false">
      <section
        class="catalog-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="蔚蓝档案全剧情目录"
      >
        <header class="dlg-head">
          <div>
            <span class="dlg-kicker">KIVOTOS ARCHIVE</span>
            <h3>蔚蓝档案全剧情目录</h3>
          </div>
          <button
            type="button"
            class="dlg-close"
            aria-label="关闭目录"
            @click="catalogOpen = false"
          >
            <X :size="16" />
          </button>
        </header>

        <div v-if="lastProgress" class="resume-bar">
          <div class="resume-info">
            <span class="resume-kicker">上次推到</span>
            <strong>{{ lastProgress.groupTitle }} · {{ lastProgress.episodeTitle }}</strong>
          </div>
          <button
            type="button"
            class="k-btn is-accent"
            @click="openEpisode(lastProgress.groupId, lastProgress.episodeId)"
          >
            继续推剧情
          </button>
        </div>

        <div class="cat-controls">
          <div class="cat-tabs" role="tablist">
            <button
              v-for="tab in CAT_TABS"
              :key="tab.key"
              type="button"
              role="tab"
              class="cat-tab"
              :aria-selected="catalogCat === tab.key && !catalogQuery.trim()"
              :class="{ active: catalogCat === tab.key && !catalogQuery.trim() }"
              @click="catalogCat = tab.key"
            >
              <span>{{ tab.label }}</span>
              <small v-if="index">{{ index.counts[tab.key] || 0 }}</small>
            </button>
          </div>

          <label class="cat-search">
            <Search :size="13" aria-hidden="true" />
            <input
              v-model="catalogQuery"
              type="search"
              placeholder="搜卷名 / 活动 / 社团 / 学生名……"
              aria-label="搜索蔚蓝档案剧情"
            />
          </label>

          <button
            type="button"
            class="cat-tab"
            :class="{ active: beginnerOnly }"
            title="仅筛选难度 ★1~2 的新手友好剧情"
            @click="beginnerOnly = !beginnerOnly"
          >
            新手推荐 ★1~2
          </button>
        </div>

        <div class="cat-list">
          <p v-if="!filteredGroups.length" class="bm-empty">没有找到匹配的剧情篇章</p>
          <article v-for="grp in filteredGroups" :key="grp.id" class="book-acc">
            <button
              type="button"
              class="book-acc-head"
              :class="{ open: expandedGroups.has(grp.id) || Boolean(catalogQuery.trim()) }"
              @click="toggleGroupExpand(grp.id)"
            >
              <div class="book-acc-meta">
                <span v-if="grp.volume" class="book-code">{{ grp.volume }}</span>
                <strong class="book-zh">{{ grp.titleZh }}</strong>
                <span v-if="grp.titleJa && grp.titleJa !== grp.titleZh" class="book-ja">
                  {{ grp.titleJa }}
                </span>
              </div>
              <div class="book-acc-right">
                <span class="book-cnt">{{ grp.episodes.length }} 节</span>
                <ChevronDown
                  :size="14"
                  class="acc-arrow"
                  :class="{ open: expandedGroups.has(grp.id) || Boolean(catalogQuery.trim()) }"
                />
              </div>
            </button>

            <div
              v-if="expandedGroups.has(grp.id) || Boolean(catalogQuery.trim())"
              class="chap-grid"
            >
              <button
                v-for="ep in grp.episodes"
                :key="ep.id"
                type="button"
                class="chap-item"
                :class="{
                  active: activeGroup?.id === grp.id && activeEpisode?.id === ep.id,
                }"
                @click="openEpisode(grp.id, ep.id)"
              >
                <span class="chap-item-tag">{{ ep.code }}</span>
                <span class="chap-item-title">{{ ep.titleZh || ep.titleJa }}</span>
                <span v-if="episodeDifficultyLabel(ep.id)" class="chap-item-diff">
                  {{ episodeDifficultyLabel(ep.id) }}
                </span>
                <span class="chap-item-stat">{{ ep.lines }}句</span>
              </button>
            </div>
          </article>
        </div>

        <footer v-if="index" class="dlg-foot">
          共收录 {{ index.totalGroups }} 篇章 · {{ index.totalEpisodes }} 节全剧情（自有分片仓库托管
          · Spine 4.2 动态演出）
        </footer>
      </section>
    </div>

    <!-- ══ 夏莱氛围：日语查词与句法拆解浮层胶囊 ══ -->
    <JpWordPopover
      v-if="jpPopOpen"
      :open="jpPopOpen"
      :context="jpPopContext"
      :syntax-only="jpPopSyntaxOnly"
      :in-theater="prefs.viewMode === 'galgame'"
      work="kivotos"
      :target="jpCurrentTarget"
      :chapter-title="jpChapterLabel"
      atmosphere="kivotos"
      @close="jpPopOpen = false"
      @jump="handleJpJump"
    />

    <!-- ══ 共享日语学习工作台 ══ -->
    <JpStudyHubModal
      v-if="jpHubOpen"
      :open="jpHubOpen"
      atmosphere="kivotos"
      :current-preview-key="jpPreviewKey"
      :current-chapter-label="jpChapterLabel"
      @close="jpHubOpen = false"
      @jump="handleJpJump"
    />
  </div>
</template>

<style scoped>
.kivotos-reader {
  --t-bg: var(--surface);
  --t-surface: var(--bg-soft);
  --t-ink: var(--ink);
  --t-soft: var(--ink-soft);
  --t-line: var(--line);
  --t-accent: var(--accent);

  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  border-radius: var(--r-card);
  border: 1px solid var(--t-line);
  background: var(--t-bg);
  color: var(--t-ink);
  overflow: hidden;
  box-shadow: var(--shadow);
}

.kivotos-reader:not(.is-doc),
.kivotos-reader.is-fullscreen:not(.is-doc) {
  --bg: var(--reader-night);
  --bg-soft: var(--reader-night-hi);
  --surface: var(--reader-night-hi);
  --ink: var(--accent-ink);
  --ink-soft: var(--reader-night-ink);
  --line: var(--reader-night-line);
  --t-bg: var(--reader-night);
  --t-surface: var(--reader-night-hi);
  --t-ink: var(--accent-ink);
  --t-soft: var(--reader-night-ink);
  --t-line: var(--reader-night-line);
}

.kivotos-reader.is-fullscreen {
  height: 100%;
  max-height: none;
  border-radius: 0;
  border: none;
}

.kivotos-reader:fullscreen {
  height: 100dvh;
}

.kivotos-reader.is-fullscreen .kivo-bar {
  display: none;
}

.kivotos-reader.is-fullscreen .kivo-dialog-wrap {
  width: min(1040px, calc(100% - 48px));
  margin-bottom: 24px;
}

.kivotos-reader.is-fullscreen .kivo-dialog-box {
  padding: 20px 22px 11px;
  min-height: 138px;
  max-height: min(44vh, 270px);
}

.kivotos-reader.is-fullscreen .kivo-hud-top {
  transition:
    opacity 0.32s ease,
    transform 0.32s ease;
}

.kivotos-reader.is-fullscreen .kivo-hud-top.is-fs-hidden {
  opacity: 0;
  transform: translateY(-16px);
  pointer-events: none;
}

.kivotos-reader.is-fullscreen .kivo-stage.is-fs-hud-hidden .kivo-place-banner {
  top: 14px;
}

.kivotos-reader.is-fullscreen .kivo-place-banner {
  transition: top 0.32s ease;
}

.fs-wake-pill {
  position: absolute;
  top: 8px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 25;
  width: 44px;
  height: 5px;
  padding: 0;
  border: none;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--accent-ink) 32%, transparent);
  cursor: pointer;
  transition:
    background-color 0.2s ease,
    width 0.2s ease;
}

.fs-wake-pill:hover {
  width: 60px;
  background: color-mix(in srgb, var(--t-accent) 75%, transparent);
}

:global(html.has-custom-cursor .kivotos-reader.is-fullscreen) {
  cursor: auto !important;
}

:global(html.has-custom-cursor .kivotos-reader.is-fullscreen button),
:global(html.has-custom-cursor .kivotos-reader.is-fullscreen input),
:global(html.has-custom-cursor .kivotos-reader.is-fullscreen .kivo-stage) {
  cursor: pointer !important;
}

/* ── 顶部控制条 ── */
.kivo-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 10px;
  padding: 9px 14px;
  border-bottom: 1px solid var(--t-line);
  background: var(--t-surface);
  flex-shrink: 0;
}

.bar-left,
.bar-right {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  min-width: 0;
}

.bar-left {
  flex: 1 1 240px;
}

.bar-crumb {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  color: var(--t-soft);
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.crumb-book {
  color: var(--t-ink);
  font-weight: 700;
}

.crumb-sep {
  opacity: 0.45;
}

.k-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--t-line);
  background: var(--t-bg);
  color: var(--t-ink);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}

.k-btn:hover:not(:disabled) {
  border-color: var(--t-accent);
  color: var(--t-accent);
}

.k-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.k-btn.is-accent {
  background: var(--t-accent);
  border-color: var(--t-accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.k-btn.is-accent:hover {
  color: var(--accent-ink);
  filter: brightness(1.06);
}

.k-count {
  font-family: var(--font-mono);
  font-size: 10.5px;
  opacity: 0.85;
}

.lang-group {
  display: inline-flex;
  padding: 2px;
  border-radius: var(--r-pill);
  border: 1px solid var(--t-line);
  background: var(--t-bg);
}

.seg-btn {
  border: none;
  background: transparent;
  color: var(--t-soft);
  padding: 4px 8px;
  border-radius: var(--r-pill);
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
}

.seg-btn.active {
  background: var(--t-accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.sensei-input-wrap {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: var(--r-pill);
  border: 1px solid var(--t-line);
  background: var(--t-bg);
  color: var(--t-soft);
  font-size: 11.5px;
}

.sensei-input-wrap input {
  width: 62px;
  border: none;
  background: transparent;
  color: var(--t-ink);
  font-size: 11.5px;
  outline: none;
}

/* ── 主舞台 ── */
.kivo-stage {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  overflow: clip;
  cursor: pointer;
  user-select: none;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  background: var(--reader-night);
}

.kivo-state {
  margin: auto;
  padding: 18px 22px;
  border-radius: var(--r-card);
  background: color-mix(in srgb, var(--t-bg) 88%, transparent);
  color: var(--t-ink);
  font-size: 13.5px;
  z-index: 6;
}

.kivo-state.is-err {
  color: var(--t-accent);
}

.kivo-hud-top {
  position: absolute;
  top: 10px;
  left: 14px;
  right: 14px;
  z-index: 8;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  pointer-events: none;
  transition: opacity 0.25s var(--ease-out);
}

.hud-main-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: nowrap;
  min-width: 0;
  pointer-events: auto;
}

.hud-jp-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
  flex-wrap: nowrap;
  overflow-x: auto;
  scrollbar-width: none;
  pointer-events: auto;
}

.hud-jp-row::-webkit-scrollbar {
  display: none;
}

.kivo-stage.is-ui-hidden .kivo-hud-top,
.kivo-stage.is-ui-hidden .kivo-dialog-wrap {
  opacity: 0;
  pointer-events: none;
}

.kivo-scene-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: min(320px, 34%);
  min-width: 110px;
  flex-shrink: 1;
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid color-mix(in srgb, var(--t-line) 75%, transparent);
  background: color-mix(in srgb, var(--t-bg) 80%, transparent);
  backdrop-filter: blur(10px);
  font-size: 12px;
  color: var(--t-ink);
  white-space: nowrap;
  overflow: hidden;
}

.kivo-scene-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.kivo-sep {
  margin-inline: 4px;
  opacity: 0.55;
}

.kivo-tag-icon {
  color: var(--t-accent);
  flex-shrink: 0;
}

.kivo-vol {
  font-weight: 700;
}

.kivo-counter {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-accent);
  margin-left: 4px;
  flex-shrink: 0;
}

.kivo-hud-actions {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 5px;
  flex-wrap: nowrap;
  flex: 1 1 auto;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.kivo-hud-actions > :first-child {
  margin-left: auto;
}

.kivo-hud-actions > * {
  flex-shrink: 0;
}

.kivo-hud-actions::-webkit-scrollbar {
  display: none;
}

.kivo-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  white-space: nowrap;
  padding: 5px 9px;
  border-radius: var(--r-pill);
  border: 1px solid color-mix(in srgb, var(--t-line) 75%, transparent);
  background: color-mix(in srgb, var(--t-bg) 80%, transparent);
  backdrop-filter: blur(10px);
  color: var(--t-ink);
  font-size: 11.5px;
  cursor: pointer;
}

.kivo-pill:hover,
.kivo-pill.active {
  border-color: var(--t-accent);
  background: var(--t-accent);
  color: var(--accent-ink);
}

.kivo-popover {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: 232px;
  padding: 10px 12px;
  border-radius: var(--r-input);
  border: 1px solid color-mix(in srgb, var(--t-line) 82%, transparent);
  background: color-mix(in srgb, var(--t-bg) 94%, transparent);
  backdrop-filter: blur(14px);
  box-shadow: var(--shadow-lift);
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 12;
}

.kivo-track {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.kivo-track strong {
  color: var(--t-accent);
}

.kivo-vol-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-ink);
}

.kivo-vol-row input[type='range'] {
  width: 116px;
  accent-color: var(--t-accent);
  cursor: pointer;
}

.kivo-alpha-presets {
  display: flex;
  align-items: center;
  gap: 4px;
}

.kivo-preset-chip {
  flex: 1;
  padding: 3px 0;
  border-radius: var(--r-pill);
  border: 1px solid var(--t-line);
  background: transparent;
  color: var(--t-soft);
  font-size: 10.5px;
  cursor: pointer;
}

.kivo-preset-chip:hover,
.kivo-preset-chip.active {
  border-color: var(--t-accent);
  background: var(--t-accent);
  color: var(--accent-ink);
}

.kivo-place-banner {
  align-self: flex-start;
  max-width: min(320px, 100%);
  padding: 4px 14px;
  border-left: 3px solid var(--t-accent);
  border-radius: 0 var(--r-pill) var(--r-pill) 0;
  background: color-mix(in srgb, var(--t-bg) 78%, transparent);
  backdrop-filter: blur(8px);
  font-size: 12px;
  font-weight: 600;
  color: var(--t-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

/* ── 章节标题卡 ── */
.kivo-title-card {
  position: relative;
  z-index: 7;
  margin: auto;
  padding: 26px 36px;
  max-width: min(560px, calc(100% - 32px));
  border-radius: var(--r-card);
  border: 1px solid color-mix(in srgb, var(--t-accent) 45%, var(--t-line));
  background: color-mix(in srgb, var(--t-bg) 88%, transparent);
  backdrop-filter: blur(14px);
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 8px;
  box-shadow: var(--shadow-lift);
}

.kivo-title-kicker {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.12em;
  color: var(--t-accent);
}

.kivo-title-card h3 {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.1rem, 2.5vw, 1.45rem);
  color: var(--t-ink);
}

.kivo-title-card p {
  margin: 0;
  font-size: 13px;
  color: var(--t-soft);
}

.kivo-title-hint {
  margin-top: 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-soft);
}

/* ── 居中选项 ── */
.kivo-choices {
  position: relative;
  z-index: 8;
  margin: auto;
  width: min(560px, calc(100% - 32px));
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
}

.kivo-choices-kicker {
  margin: 0;
  text-align: center;
  font-family: var(--font-mono);
  font-size: 11.5px;
  letter-spacing: 0.08em;
  color: var(--accent-ink);
  text-shadow: 0 1px 6px color-mix(in srgb, var(--reader-night) 90%, transparent);
}

.kivo-choice-btn {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 13px 18px;
  border-radius: var(--r-input);
  border: 1.5px solid color-mix(in srgb, var(--t-accent) 65%, var(--t-line));
  background: color-mix(in srgb, var(--t-bg) 90%, transparent);
  backdrop-filter: blur(12px);
  color: var(--t-ink);
  text-align: left;
  cursor: pointer;
  box-shadow: var(--shadow-lift);
  transition:
    transform var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out);
}

.kivo-choice-btn:hover {
  transform: translateY(-2px);
  border-color: var(--t-accent);
}

.kivo-choice-num {
  font-family: var(--font-mono);
  font-size: 14px;
  font-weight: 700;
  color: var(--t-accent);
  flex-shrink: 0;
}

.kivo-choice-texts {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.kivo-choice-texts strong {
  font-size: 14.5px;
  line-height: 1.4;
}

.kivo-choice-texts small {
  font-size: 12px;
  color: var(--t-soft);
}

/* ── 底部对话框 ── */
.kivo-dialog-wrap {
  position: relative;
  z-index: 6;
  flex-shrink: 0;
  width: min(920px, calc(100% - 28px));
  margin: 0 auto 12px;
  transition: opacity 0.25s var(--ease-out);
}

.kivo-dialog-box {
  position: relative;
  padding: 16px 20px 10px;
  min-height: 112px;
  max-height: 196px;
  border-radius: var(--r-card);
  border: 1.5px solid
    color-mix(
      in srgb,
      color-mix(in srgb, var(--t-accent) 44%, var(--t-line)) var(--kivo-alpha, 86%),
      transparent
    );
  background: color-mix(in srgb, var(--t-bg) var(--kivo-alpha, 86%), transparent);
  backdrop-filter: blur(var(--kivo-blur, 14px));
  box-shadow: var(--shadow-lift);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
}

.kivo-dialog-box.is-glass-light {
  box-shadow: none;
}

.kivo-dialog-box.is-glass-light .kivo-primary-line,
.kivo-dialog-box.is-glass-light .kivo-second-line,
.kivo-dialog-box.is-glass-light .kivo-next-tip {
  color: var(--accent-ink);
  text-shadow:
    0 1px 3px color-mix(in srgb, var(--reader-night) 96%, transparent),
    0 0 10px color-mix(in srgb, var(--reader-night) 90%, transparent);
}

.kivo-dialog-box.is-narration {
  border-style: dashed;
}

.kivo-nameplate {
  position: absolute;
  top: -16px;
  left: 20px;
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
  padding: 3px 15px;
  border-radius: var(--r-pill);
  border: 1px solid var(--t-accent);
  background: var(--t-accent);
  color: var(--accent-ink);
  box-shadow: var(--shadow);
  font-size: 13.5px;
}

.kivo-nameplate strong {
  font-family: var(--font-display);
  letter-spacing: 0.04em;
}

.kivo-club,
.kivo-sub-name {
  font-size: 11.5px;
  opacity: 0.88;
}

.kivo-text-area {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 2px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}

.kivo-primary-line {
  margin: 0;
  font-size: 16.5px;
  line-height: 1.62;
  color: var(--t-ink);
  font-weight: 500;
}

.kivo-second-line {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.52;
  color: var(--t-soft);
}

.kivo-box-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  padding-top: 7px;
  border-top: 1px dashed color-mix(in srgb, var(--t-line) 75%, transparent);
}

.kivo-foot-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.kivo-mini-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--t-line);
  background: var(--t-surface);
  color: var(--t-ink);
  font-size: 11.5px;
  cursor: pointer;
}

.kivo-mini-btn:hover:not(:disabled) {
  border-color: var(--t-accent);
  color: var(--t-accent);
}

.kivo-mini-btn.is-accent {
  background: var(--t-accent);
  border-color: var(--t-accent);
  color: var(--accent-ink);
}

.kivo-mini-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.kivo-next-tip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-soft);
}

.kivo-caret {
  font-style: normal;
  color: var(--t-accent);
}

.kivo-restore-tip {
  position: absolute;
  bottom: 14px;
  right: 16px;
  z-index: 6;
  padding: 4px 12px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--reader-night) 65%, transparent);
  color: var(--accent-ink);
  font-size: 11.5px;
  pointer-events: none;
}

/* ── 底部章节条 ── */
.kivo-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 14px;
  border-top: 1px solid var(--t-line);
  background: var(--t-surface);
  flex-shrink: 0;
}

.foot-progress {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  max-width: 240px;
}

.foot-pct,
.foot-pos {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-soft);
}

.foot-track {
  flex: 1;
  height: 4px;
  border-radius: var(--r-pill);
  background: var(--t-line);
  overflow: hidden;
}

.foot-fill {
  height: 100%;
  background: var(--t-accent);
  transition: width 0.2s var(--ease-out);
}

.foot-nav {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* ── 弹窗共用（目录 & 历史） ── */
.overlay-mask {
  position: absolute;
  inset: 0;
  z-index: 20;
  background: color-mix(in srgb, var(--reader-night) 70%, transparent);
  backdrop-filter: blur(6px);
  display: grid;
  place-items: center;
  padding: 14px;
}

.catalog-dialog,
.log-dialog {
  width: min(720px, 100%);
  height: min(600px, 92%);
  border-radius: var(--r-card);
  border: 1px solid var(--t-line);
  background: var(--t-bg);
  box-shadow: var(--shadow-lift);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.dlg-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--t-line);
  background: var(--t-surface);
}

.dlg-kicker {
  display: block;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.14em;
  color: var(--t-accent);
}

.dlg-head h3 {
  margin: 2px 0 0;
  font-size: 15px;
}

.dlg-close {
  border: 1px solid var(--t-line);
  background: var(--t-bg);
  color: var(--t-ink);
  width: 30px;
  height: 30px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  cursor: pointer;
}

.resume-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 16px;
  border-bottom: 1px dashed var(--t-line);
  background: color-mix(in srgb, var(--t-accent) 9%, var(--t-surface));
}

.resume-info {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.resume-kicker {
  font-size: 10.5px;
  color: var(--t-accent);
}

.resume-info strong {
  font-size: 12.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cat-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--t-line);
}

.cat-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.cat-tab {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--t-line);
  background: var(--t-surface);
  color: var(--t-soft);
  font-size: 12px;
  cursor: pointer;
}

.cat-tab.active {
  background: var(--t-accent);
  border-color: var(--t-accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.cat-tab small {
  font-family: var(--font-mono);
  font-size: 10px;
  opacity: 0.85;
}

.cat-search {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--t-line);
  background: var(--t-surface);
  color: var(--t-soft);
}

.cat-search input {
  border: none;
  background: transparent;
  color: var(--t-ink);
  font-size: 12px;
  width: 180px;
  outline: none;
}

.cat-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.book-acc {
  flex-shrink: 0;
  border: 1px solid var(--t-line);
  border-radius: var(--r-input);
  background: var(--t-surface);
  overflow: hidden;
}

.book-acc-head {
  width: 100%;
  border: none;
  background: transparent;
  padding: 10px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: var(--t-ink);
  cursor: pointer;
  text-align: left;
}

.book-acc-meta {
  display: flex;
  align-items: baseline;
  gap: 7px;
  flex-wrap: wrap;
  min-width: 0;
}

.book-code {
  font-family: var(--font-mono);
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--t-accent) 16%, transparent);
  color: var(--t-accent);
}

.book-zh {
  font-size: 13.5px;
}

.book-ja {
  font-size: 11.5px;
  color: var(--t-soft);
}

.book-acc-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  color: var(--t-soft);
  font-size: 11.5px;
}

.acc-arrow {
  transition: transform 0.2s var(--ease-out);
}

.acc-arrow.open {
  transform: rotate(180deg);
}

.chap-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(195px, 1fr));
  gap: 6px;
  padding: 0 10px 10px;
}

.chap-item {
  border: 1px solid var(--t-line);
  border-radius: var(--r-input);
  background: var(--t-bg);
  padding: 7px 9px;
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--t-ink);
  font-size: 12px;
  cursor: pointer;
  text-align: left;
}

.chap-item:hover,
.chap-item.active {
  border-color: var(--t-accent);
  color: var(--t-accent);
}

.chap-item-tag {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--t-soft);
  flex-shrink: 0;
}

.chap-item-title {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chap-item-stat {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--t-soft);
}

.dlg-foot {
  padding: 8px 14px;
  border-top: 1px solid var(--t-line);
  background: var(--t-surface);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-soft);
}

.bm-empty {
  padding: 36px 14px;
  text-align: center;
  font-size: 12.5px;
  color: var(--t-soft);
}

.log-row {
  flex-shrink: 0;
  width: 100%;
  border: 1px solid var(--t-line);
  border-radius: var(--r-input);
  background: var(--t-surface);
  padding: 9px 12px;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: var(--t-ink);
}

.log-row:hover,
.log-row.current {
  border-color: var(--t-accent);
}

.log-speaker {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--t-accent);
}

.log-main {
  font-size: 13px;
  line-height: 1.5;
}

.log-sub {
  font-size: 12px;
  color: var(--t-soft);
}

/* ── 手机竖屏完整适配 ── */
@media (max-width: 720px) {
  .kivo-bar {
    padding: 7px 10px;
    gap: 8px;
    flex-wrap: nowrap;
  }

  .bar-left {
    flex: 0 0 auto;
  }

  .bar-crumb {
    display: none;
  }

  .bar-right {
    flex: 1;
    min-width: 0;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .bar-right > * {
    flex-shrink: 0;
  }

  .bar-right::-webkit-scrollbar,
  .kivo-hud-actions::-webkit-scrollbar {
    display: none;
  }

  .kivo-hud-top {
    top: 8px;
    left: 8px;
    right: 8px;
    gap: 5px;
  }

  .hud-main-row {
    flex-direction: column;
    align-items: stretch;
    gap: 5px;
  }

  .hud-jp-row {
    justify-content: flex-start;
  }

  .kivo-scene-tag {
    padding: 3px 9px;
    font-size: 11px;
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .kivo-hud-actions {
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    gap: 5px;
    padding-bottom: 2px;
  }

  .kivo-hud-actions > :first-child {
    margin-left: 0;
  }

  .jp-sub-status {
    display: none;
  }

  .kivo-pill {
    flex-shrink: 0;
    white-space: nowrap;
    padding: 4px 8px;
    font-size: 11px;
  }

  .kivo-popover {
    width: min(240px, calc(100% - 8px));
    right: 0;
    top: calc(100% + 6px);
  }

  .kivo-place-banner {
    font-size: 11px;
    padding: 3px 10px;
  }

  .kivo-dialog-wrap {
    width: calc(100% - 14px);
    margin-bottom: max(8px, env(safe-area-inset-bottom));
  }

  .kivo-dialog-box {
    padding: 14px 12px 10px;
    min-height: 116px;
    max-height: 232px;
    max-height: 210px;
    gap: 6px;
  }

  .kivo-nameplate {
    top: -13px;
    left: 12px;
    padding: 2px 11px;
    font-size: 12px;
  }

  .kivo-primary-line {
    font-size: 14.5px;
    line-height: 1.55;
  }

  .kivo-second-line {
    font-size: 12px;
    line-height: 1.45;
  }

  .kivo-choices {
    width: calc(100% - 20px);
    padding: 10px;
  }
}

/* ── 夏莱学院清透蓝氛围：学习模式 + 文档流双语阅读器样式 ────── */
.k-btn.is-jp-toggle.active,
.kivo-pill.is-jp-pill.active {
  border-color: var(--bms-lane-2, #38bdf8);
  background: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 22%, var(--t-surface));
  color: var(--bms-lane-2, #38bdf8);
  font-weight: 600;
}

.k-count.is-jp-due {
  background: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 24%, transparent);
  color: var(--bms-lane-2, #38bdf8);
}

.jp-subbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 5px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--bms-lane-2, #38bdf8) 38%, var(--t-line));
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--bms-lane-2, #38bdf8) 14%, var(--t-surface)),
    var(--t-surface) 65%
  );
  font-size: 11.5px;
}

.jp-sub-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.jp-sub-lbl {
  color: var(--bms-lane-2, #38bdf8);
  font-weight: 600;
  font-size: 11px;
}

.jp-sub-status {
  color: var(--t-soft);
  font-size: 11px;
}

.jp-sub-status.is-ready {
  color: var(--t-ink);
}

.jp-sub-keys {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--t-soft);
}

.kivo-text-area.is-side {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.kivo-reveal-hint {
  display: inline-block;
  align-self: flex-start;
  padding: 2px 10px;
  border-radius: var(--r-pill);
  border: 1px dashed color-mix(in srgb, var(--bms-lane-2, #38bdf8) 55%, transparent);
  font-size: 11.5px;
  color: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 90%, var(--accent-ink));
  cursor: pointer;
}

.kivotos-reader.is-fullscreen.is-doc .kivo-bar {
  display: flex;
}

/* ── 文档流阅读区（A6） ── */
.kivo-doc-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 20px 16px 32px;
  background: var(--t-bg);
}

.kivo-doc-canvas {
  max-width: 820px;
  margin: 0 auto;
}

.kdoc-head {
  padding-bottom: 14px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--t-line);
}

.kdoc-tag {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--bms-lane-2, #38bdf8);
  letter-spacing: 0.08em;
}

.kdoc-title {
  margin-top: 4px;
  font-size: 1.25rem;
  font-weight: 700;
}

.kdoc-sub {
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--t-soft);
}

.kdoc-hint {
  margin-top: 6px;
  font-size: 11.5px;
  color: var(--bms-lane-2, #38bdf8);
}

.kdoc-stream {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.kdoc-place {
  align-self: flex-start;
  padding: 3px 10px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 14%, var(--t-surface));
  color: var(--bms-lane-2, #38bdf8);
  font-size: 11.5px;
  margin: 4px 0;
}

.kdoc-section-title {
  padding: 10px 14px;
  border-radius: 12px;
  border: 1px solid color-mix(in srgb, var(--bms-lane-2, #38bdf8) 32%, var(--t-line));
  background: var(--t-surface);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.kdoc-section-title small {
  color: var(--t-soft);
  font-size: 12px;
}

.kdoc-options {
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px dashed color-mix(in srgb, var(--bms-lane-2, #38bdf8) 45%, var(--t-line));
  background: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 7%, var(--t-surface));
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.kdoc-opt-kicker {
  font-size: 11px;
  color: var(--bms-lane-2, #38bdf8);
  font-weight: 600;
}

.kdoc-opt-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 13px;
}

.kdoc-opt-num {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--bms-lane-2, #38bdf8);
  padding-top: 2px;
}

.kdoc-opt-item small {
  display: block;
  font-size: 11.5px;
  color: var(--t-soft);
}

.kdoc-line {
  position: relative;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid transparent;
  background: color-mix(in srgb, var(--t-surface) 60%, transparent);
  transition:
    border-color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.kdoc-line:hover {
  border-color: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 32%, var(--t-line));
  background: var(--t-surface);
}

.kdoc-line.is-branch {
  margin-left: 16px;
  border-left: 2px solid color-mix(in srgb, var(--bms-lane-2, #38bdf8) 55%, transparent);
}

.kdoc-line.is-clickable {
  cursor: pointer;
}

.kdoc-line.is-highlight {
  border-color: var(--bms-lane-2, #38bdf8);
  background: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 14%, var(--t-surface));
}

.kdoc-grid {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-right: 76px;
}

.kdoc-stream.layout-side .kdoc-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.kdoc-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 3px;
}

.kdoc-spk {
  font-size: 12px;
  font-weight: 700;
  color: var(--bms-lane-2, #38bdf8);
}

.kdoc-club {
  font-size: 10.5px;
  color: var(--t-soft);
}

.kdoc-branch-tag,
.kdoc-vo-tag {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  border: 1px solid color-mix(in srgb, var(--bms-lane-2, #38bdf8) 45%, transparent);
  color: var(--bms-lane-2, #38bdf8);
}

.kdoc-words {
  font-size: 14.5px;
  line-height: 1.75;
}

.kdoc-words.is-sub {
  font-size: 13px;
  color: var(--t-soft);
}

.kdoc-mask-pill {
  display: inline-block;
  padding: 2px 10px;
  border-radius: var(--r-pill);
  border: 1px dashed var(--t-line);
  font-size: 11.5px;
  color: var(--t-soft);
}

.kdoc-tools {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  gap: 4px;
  opacity: 0.35;
  transition: opacity var(--t-fast) var(--ease-out);
}

.kdoc-line:hover .kdoc-tools,
.kdoc-line:focus-within .kdoc-tools {
  opacity: 1;
}

.kdoc-tool-btn {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  border: 1px solid var(--t-line);
  background: var(--t-bg);
  color: var(--t-soft);
}

.kdoc-tool-btn:hover,
.kdoc-tool-btn.active {
  border-color: var(--bms-lane-2, #38bdf8);
  color: var(--bms-lane-2, #38bdf8);
}

.kdoc-end-nav {
  margin-top: 22px;
  padding-top: 14px;
  border-top: 1px solid var(--t-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

@media (max-width: 720px) {
  .hide-sm {
    display: none;
  }

  .kdoc-stream.layout-side .kdoc-grid,
  .kivo-text-area.is-side {
    grid-template-columns: 1fr;
  }

  .kdoc-grid {
    padding-right: 0;
  }

  .kdoc-tools {
    position: static;
    margin-top: 6px;
    opacity: 1;
  }
}

.is-toggleable-zh {
  cursor: pointer;
  border-radius: 6px;
  transition: background-color var(--t-fast) var(--ease-out);
}

.is-toggleable-zh:hover {
  background: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 12%, transparent);
}

.chap-item-diff {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--bms-lane-2, #38bdf8);
  white-space: nowrap;
  flex-shrink: 0;
}
</style>
