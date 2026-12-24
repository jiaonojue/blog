<script setup lang="ts">
/**
 * 摸鱼分区第 8 页「明日方舟」—— 中日双语剧情对照阅读器。
 *
 * 参考泰拉文库（arknights.klusure.com）三区阅读器交互，并完全融入
 * 「回声记录」同人志视觉体系（全部颜色与字体走 tokens.css，零硬编码色）：
 *   · 双语对照全家桶：中上日下 / 日上中下 / 左右并排 / 仅中文 / 仅日文
 *   · 隐藏译文 · 点句展开：摸鱼防剧透/学日语，点任意一句按需展开译文
 *   · 可视化拖拽调宽手柄：拖动右缘调正文总宽、拖动左右栏中线调双栏比例
 *   · 纯文本摸鱼 / 图文并茂一键切换 + 剧情插画灯箱放大
 *   · 三套阅读纸感（同人志暖纸 / 深紫霓虹 / 终端档案）+ 字体/字号/行距调节
 *   · 泰拉文库风目录弹窗（主线 / 活动 / 故事集 + 实时筛选 + 续读卡片）
 *   · 句级书签收藏夹 + 分支选项点击跳转 + 全屏专注阅读 + 本地进度记忆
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
  ArrowLeftRight,
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Copy,
  Eye,
  EyeOff,
  GraduationCap,
  History,
  Image as ImageIcon,
  Layers,
  List,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from '@lucide/vue'
import {
  loadTerraBook,
  loadTerraCast,
  loadTerraIndex,
  pendingTerraTarget,
  terraAssetUrl,
  terraAvgBgUrl,
  terraAvgCharUrl,
  terraAvgCgUrl,
  type TerraBookMeta,
  type TerraBookPayload,
  type TerraCategory,
  type TerraChapter,
  type TerraIndexPayload,
  type TerraItem,
  type TerraLineItem,
} from '@/composables/useTerraLibrary'
import { useTerraAudio } from '@/composables/useTerraAudio'
import { useReaderFullscreen } from '@/composables/useReaderFullscreen'
import { motionEnabled } from '@/composables/useSettings'
import { setMoyuTab } from '@/composables/useMoyuZone'
import {
  computePersonalReadability,
  loadJpDifficultyIndex,
  loadJpTerraChapter,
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

const JpInteractiveLine = defineAsyncComponent(
  () => import('@/components/jp/JpInteractiveLine.vue'),
)
const JpWordPopover = defineAsyncComponent(() => import('@/components/jp/JpWordPopover.vue'))
const JpSpeechBar = defineAsyncComponent(() => import('@/components/jp/JpSpeechBar.vue'))
const JpStudyHubModal = defineAsyncComponent(() => import('@/components/jp/JpStudyHubModal.vue'))

type ViewMode = 'doc' | 'galgame'
type LayoutMode = 'zh-ja' | 'ja-zh' | 'side' | 'zh' | 'ja'
type PaperTheme = 'site' | 'paper' | 'terminal'
type FontChoice = 'body' | 'serif' | 'mono'

interface TerraPrefs {
  viewMode: ViewMode
  layout: LayoutMode
  sidePrimary: 'zh' | 'ja'
  hideSecond: boolean
  showImages: boolean
  paper: PaperTheme
  font: FontChoice
  fontSize: number
  lineHeight: number
  contentWidth: number
  splitRatio: number
  /** 剧场模式对话框背景不透明度（0~100，默认 86） */
  galBoxOpacity: number
  /** 沉浸日语学习模式总开关 */
  jpMode: boolean
}

interface TerraBookmark {
  key: string
  bookId: string
  bookTitle: string
  chapterId: string
  chapterTitle: string
  lineId: string
  speaker?: string
  zh: string
  ja: string
  savedAt: number
}

interface TerraProgress {
  bookId: string
  chapterId: string
  chapterTitle: string
  bookTitle: string
  updatedAt: number
}

const PREFS_KEY = 'site:terra:prefs:v1'
const PROGRESS_KEY = 'site:terra:progress:v1'
const BOOKMARKS_KEY = 'site:terra:bookmarks:v1'

const LAYOUT_OPTIONS: readonly { key: LayoutMode; label: string; short: string }[] = [
  { key: 'zh-ja', label: '中上日下', short: '中/日' },
  { key: 'ja-zh', label: '日上中下', short: '日/中' },
  { key: 'side', label: '左右并排', short: '并排' },
  { key: 'zh', label: '仅中文', short: '仅中' },
  { key: 'ja', label: '仅日文', short: '仅日' },
]

const CAT_TABS: readonly { key: TerraCategory; label: string }[] = [
  { key: 'main', label: '主线剧情' },
  { key: 'event', label: '活动剧情' },
  { key: 'story', label: '故事集' },
]

const FURIGANA_OPTIONS: readonly { key: JpFuriganaMode; label: string }[] = [
  { key: 'all', label: '全标' },
  { key: 'n3plus', label: 'N3+' },
  { key: 'vocab', label: '生词' },
  { key: 'off', label: '隐藏' },
]

const prefs = reactive<TerraPrefs>({
  viewMode: 'doc',
  layout: 'zh-ja',
  sidePrimary: 'zh',
  hideSecond: false,
  showImages: true,
  paper: 'site',
  font: 'body',
  fontSize: 15,
  lineHeight: 1.75,
  contentWidth: 820,
  splitRatio: 50,
  galBoxOpacity: 86,
  jpMode: false,
})

const rootEl = ref<HTMLElement | null>(null)
const scrollEl = ref<HTMLElement | null>(null)
const { isFullscreen, toggleFullscreen } = useReaderFullscreen(rootEl, { portrait: false })

const index = ref<TerraIndexPayload | null>(null)
const loadingIndex = ref(true)
const indexError = ref('')

const activeBook = ref<TerraBookPayload | null>(null)
const activeChapterIdx = ref(0)
const loadingBook = ref(false)
const bookError = ref('')

const catalogOpen = ref(false)
const settingsOpen = ref(false)
const bookmarksOpen = ref(false)
const lightboxSrc = ref('')

/* ── Galgame 剧场模式状态 ─────────────────────────────────── */
const globalCast = ref<Record<string, string>>({})
const galIndex = ref(0)
const galHideUi = ref(false)
const galAuto = ref(false)
const galLogOpen = ref(false)
const galSecondShown = ref(false)
const galShowSprites = ref(true)
const galPlateOverrideIdx = ref<number | null>(null)
const galAudioPanelOpen = ref(false)
const galOpacityPanelOpen = ref(false)
const galTypedLen = ref(9999)
const terraAudio = useTerraAudio()
const jpDb = useJpDb()
const jpSpeech = useJpSpeech()
const jpSection = ref<JpSectionAnnotation | null>(null)
const jpDifficulty = ref<JpDifficultyIndex | null>(null)
const beginnerOnly = ref(false)
const jpPopOpen = ref(false)
const jpPopSyntaxOnly = ref(false)
const jpPopContext = ref<JpSelectedTokenContext | null>(null)
const jpHubOpen = ref(false)
let unregisterJpDucker: (() => void) | null = null
let galTypeTimer = 0
let galAutoTimer = 0

const catalogCat = ref<TerraCategory>('main')
const catalogQuery = ref('')
const expandedBooks = ref<Set<string>>(new Set())

/** 单句译文显隐覆写集合：全显态下记录“单独遮住的句”，全遮态下记录“单独掀开的句” */
const revealedLines = ref<Set<string>>(new Set())
const highlightedLineId = ref('')
const copiedKey = ref('')

const scrollPct = ref(0)
const lastProgress = ref<TerraProgress | null>(null)
const bookmarks = ref<TerraBookmark[]>([])

/* ── 本地持久化读写 ──────────────────────────────────────── */

function loadLocalState(): void {
  if (typeof localStorage === 'undefined') return
  try {
    const rawP = localStorage.getItem(PREFS_KEY)
    if (rawP) {
      const parsed = JSON.parse(rawP) as Partial<TerraPrefs>
      Object.assign(prefs, parsed)
    }
  } catch {
    /* ignore */
  }
  try {
    const rawProg = localStorage.getItem(PROGRESS_KEY)
    if (rawProg) lastProgress.value = JSON.parse(rawProg) as TerraProgress
  } catch {
    /* ignore */
  }
  try {
    const rawBm = localStorage.getItem(BOOKMARKS_KEY)
    if (rawBm) {
      const list = JSON.parse(rawBm) as TerraBookmark[]
      if (Array.isArray(list)) bookmarks.value = list
    }
  } catch {
    /* ignore */
  }
}

function savePrefs(): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    /* ignore */
  }
}

watch(prefs, savePrefs, { deep: true })

function saveProgress(book: TerraBookPayload, chap: TerraChapter): void {
  const prog: TerraProgress = {
    bookId: book.id,
    chapterId: chap.id,
    chapterTitle: chap.titleZh || chap.titleJa,
    bookTitle: book.titleZh,
    updatedAt: Date.now(),
  }
  lastProgress.value = prog
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(prog))
  } catch {
    /* ignore */
  }
}

function saveBookmarks(): void {
  try {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(bookmarks.value.slice(0, 200)))
  } catch {
    /* ignore */
  }
}

/* ── 章节计算与加载 ──────────────────────────────────────── */

const activeChapter = computed<TerraChapter | null>(
  () => activeBook.value?.chapters[activeChapterIdx.value] ?? null,
)

const isBilingual = computed(() => prefs.layout !== 'zh' && prefs.layout !== 'ja')

const catalogBooks = computed<TerraBookMeta[]>(() => {
  if (!index.value) return []
  const q = catalogQuery.value.trim().toLowerCase()
  const base = index.value.books.filter((b) => (q ? true : b.cat === catalogCat.value))
  const byQuery = !q
    ? base
    : base.filter((b) => {
        const bookHit = `${b.code} ${b.titleZh} ${b.titleJa}`.toLowerCase().includes(q)
        if (bookHit) return true
        return b.chapters.some((c) =>
          `${c.tagZh} ${c.tagJa} ${c.titleZh} ${c.titleJa}`.toLowerCase().includes(q),
        )
      })
  if (!beginnerOnly.value || !jpDifficulty.value) return byQuery
  return byQuery.filter((b) =>
    b.chapters.some((c) => {
      const d = jpDifficulty.value?.chapters[`terra:${b.id}:${c.id}`]
      return d && d[3] <= 2
    }),
  )
})

function chapterDifficultyLabel(bookId: string, chapId: string): string {
  const d = jpDifficulty.value?.chapters[`terra:${bookId}:${chapId}`]
  if (!d) return ''
  const stars = '★'.repeat(d[3]) + '☆'.repeat(Math.max(0, 5 - d[3]))
  const pct = computePersonalReadability(d, jpDb.masteredVocabIds.value)
  return `${stars} · 懂${pct}%`
}

watch(catalogOpen, (open) => {
  if (open && !jpDifficulty.value) {
    void loadJpDifficultyIndex().then((d) => {
      jpDifficulty.value = d
    })
  }
})

async function openBookChapter(
  bookId: string,
  chapterId?: string,
  scrollToLineId?: string,
): Promise<void> {
  loadingBook.value = true
  bookError.value = ''
  try {
    const book = await loadTerraBook(bookId)
    activeBook.value = book
    let cIdx = 0
    if (chapterId) {
      const found = book.chapters.findIndex((c) => c.id === chapterId)
      if (found >= 0) cIdx = found
    }
    activeChapterIdx.value = cIdx
    galIndex.value = 0
    galHideUi.value = false
    galLogOpen.value = false
    galPlateOverrideIdx.value = null
    brokenAvgUrls.value = new Set()
    brokenBgUrls.value = new Set()
    stopGalAuto()
    revealedLines.value = new Set()
    catalogOpen.value = false
    bookmarksOpen.value = false
    const chap = book.chapters[cIdx]
    if (chap) {
      saveProgress(book, chap)
      if (scrollToLineId) {
        const lineIdx = chap.items.findIndex((it) => it.t === 'l' && it.id === scrollToLineId)
        if (lineIdx >= 0) galIndex.value = lineIdx
      }
    }

    await nextTick()
    if (prefs.viewMode === 'galgame') {
      startGalTypewriter()
      syncGalProgress()
      syncGalAudio(false)
    } else if (scrollToLineId) {
      jumpToLine(scrollToLineId)
    } else if (scrollEl.value) {
      scrollEl.value.scrollTop = 0
      scrollPct.value = 0
    }
  } catch {
    bookError.value = '该卷剧情加载失败，请检查网络或稍后重试。'
  } finally {
    loadingBook.value = false
  }
}

function stepChapter(delta: number): void {
  const book = activeBook.value
  if (!book) return
  const next = activeChapterIdx.value + delta
  if (next < 0 || next >= book.chapters.length) return
  activeChapterIdx.value = next
  galIndex.value = 0
  galHideUi.value = false
  galLogOpen.value = false
  galPlateOverrideIdx.value = null
  brokenAvgUrls.value = new Set()
  brokenBgUrls.value = new Set()
  stopGalAuto()
  revealedLines.value = new Set()
  const chap = book.chapters[next]
  if (chap) saveProgress(book, chap)
  void nextTick(() => {
    if (prefs.viewMode === 'galgame') {
      startGalTypewriter()
      syncGalProgress()
      syncGalAudio(false)
    } else if (scrollEl.value) {
      scrollEl.value.scrollTop = 0
      scrollPct.value = 0
    }
  })
}

function toggleBookExpand(bookId: string): void {
  const next = new Set(expandedBooks.value)
  if (next.has(bookId)) next.delete(bookId)
  else next.add(bookId)
  expandedBooks.value = next
}

function swapLanguages(): void {
  if (prefs.layout === 'zh-ja') prefs.layout = 'ja-zh'
  else if (prefs.layout === 'ja-zh') prefs.layout = 'zh-ja'
  else if (prefs.layout === 'side') {
    prefs.sidePrimary = prefs.sidePrimary === 'zh' ? 'ja' : 'zh'
  } else if (prefs.layout === 'zh') prefs.layout = 'ja'
  else if (prefs.layout === 'ja') prefs.layout = 'zh'
}

/* ── 点句展开译文 & 分支跳转 & 句级书签 ─────────────────── */

function lineKey(item: TerraLineItem, idx: number): string {
  return item.id || `line-${idx}`
}

function isSecondVisible(key: string): boolean {
  if (!isBilingual.value) return false
  return prefs.hideSecond ? revealedLines.value.has(key) : !revealedLines.value.has(key)
}

function toggleLineSecond(key: string): void {
  if (!isBilingual.value) return
  const next = new Set(revealedLines.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  revealedLines.value = next
}

function toggleAllSecond(): void {
  prefs.hideSecond = !prefs.hideSecond
  revealedLines.value = new Set()
  galSecondShown.value = !prefs.hideSecond
}

function cycleFuriganaMode(): void {
  const idx = FURIGANA_OPTIONS.findIndex((o) => o.key === jpSettings.furiganaMode)
  jpSettings.furiganaMode = FURIGANA_OPTIONS[(idx + 1) % FURIGANA_OPTIONS.length]!.key
}

const currentFuriganaLabel = computed(
  () => FURIGANA_OPTIONS.find((o) => o.key === jpSettings.furiganaMode)?.label ?? '全标',
)

function onLineClick(item: TerraLineItem, idx: number): void {
  if (!isBilingual.value) return
  if (!prefs.hideSecond && !prefs.jpMode) return
  toggleLineSecond(lineKey(item, idx))
}

function jumpToLine(lineId: string): void {
  if (!lineId || !scrollEl.value) return
  const target = scrollEl.value.querySelector<HTMLElement>(`[data-line-id="${lineId}"]`)
  if (!target) return
  target.scrollIntoView({ behavior: 'smooth', block: 'center' })
  highlightedLineId.value = lineId
  window.setTimeout(() => {
    if (highlightedLineId.value === lineId) highlightedLineId.value = ''
  }, 1600)
}

function bookmarkKey(bookId: string, chapterId: string, lineId: string): string {
  return `${bookId}:${chapterId}:${lineId}`
}

function isBookmarked(item: TerraLineItem, idx: number): boolean {
  if (!activeBook.value || !activeChapter.value) return false
  const k = bookmarkKey(activeBook.value.id, activeChapter.value.id, lineKey(item, idx))
  return bookmarks.value.some((b) => b.key === k)
}

function toggleBookmark(item: TerraLineItem, idx: number): void {
  if (!activeBook.value || !activeChapter.value) return
  const lid = lineKey(item, idx)
  const key = bookmarkKey(activeBook.value.id, activeChapter.value.id, lid)
  const exists = bookmarks.value.findIndex((b) => b.key === key)
  if (exists >= 0) {
    bookmarks.value = bookmarks.value.filter((b) => b.key !== key)
  } else {
    bookmarks.value = [
      {
        key,
        bookId: activeBook.value.id,
        bookTitle: activeBook.value.titleZh,
        chapterId: activeChapter.value.id,
        chapterTitle: activeChapter.value.titleZh || activeChapter.value.titleJa,
        lineId: lid,
        speaker: item.nz || item.nj,
        zh: item.z || '',
        ja: item.j || '',
        savedAt: Date.now(),
      },
      ...bookmarks.value,
    ]
  }
  saveBookmarks()
  // 同步写入双作统一日语语料本
  const target = `${activeBook.value.id}/${activeChapter.value.id}`
  void jpDb.toggleCorpusItem({
    key: `terra:${target}:${lid}`,
    work: 'terra',
    target,
    workTitle: activeBook.value.titleZh,
    chapterTitle: activeChapter.value.titleZh || activeChapter.value.titleJa,
    lineKey: lid,
    speaker: item.nz || item.nj,
    ja: item.j || '',
    zh: item.z || '',
  })
}

/* ── 日语沉浸学习模式控制 ───────────────────────────────── */

const jpCurrentTarget = computed(() =>
  activeBook.value && activeChapter.value ? `${activeBook.value.id}/${activeChapter.value.id}` : '',
)

const jpPreviewKey = computed(() =>
  activeBook.value && activeChapter.value
    ? `terra:${activeBook.value.id}:${activeChapter.value.id}`
    : '',
)

const jpChapterLabel = computed(() =>
  activeBook.value && activeChapter.value
    ? `${activeBook.value.titleZh} · ${activeChapter.value.titleZh || activeChapter.value.titleJa}`
    : '',
)

async function refreshJpAnnotation(): Promise<void> {
  if (!prefs.jpMode || !activeBook.value || !activeChapter.value) {
    jpSection.value = null
    return
  }
  jpSection.value = await loadJpTerraChapter(activeBook.value.id, activeChapter.value.id)
}

function getLineAnnotation(item: TerraLineItem, idx: number): JpLineAnnotation | null {
  if (!jpSection.value) return null
  return jpSection.value.lines[lineKey(item, idx)] ?? null
}

function toggleJpMode(): void {
  prefs.jpMode = !prefs.jpMode
  if (prefs.jpMode) {
    // 默认日上中下：中文默认正常显示在日文下方小字区，点一下可遮住，亦可一键全遮
    if (prefs.layout !== 'ja-zh') {
      prefs.layout = 'ja-zh'
    }
    prefs.hideSecond = false
    revealedLines.value = new Set()
    galSecondShown.value = true
    if (prefs.viewMode === 'galgame') {
      galTypedLen.value = 9999
    }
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

function openLineSyntax(item: TerraLineItem, idx: number): void {
  const ja = item.j || ''
  if (!ja) return
  jpPopSyntaxOnly.value = true
  jpPopContext.value = {
    token: [ja, '', '', 'oth', '', 0, 0],
    tokenIndex: 0,
    lineKey: lineKey(item, idx),
    ja,
    zh: item.z || '',
    speaker: item.nz || item.nj,
    annotation: getLineAnnotation(item, idx),
    anchorRect: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
  }
  jpPopOpen.value = true
}

function handleJpJump(req: JpJumpRequest): void {
  if (req.work === 'terra') {
    const [bookId, chapId] = req.target.split('/')
    if (bookId) void openBookChapter(bookId, chapId, req.lineKey)
  } else {
    requestJpJump(req)
    setMoyuTab(8)
  }
}

watch(
  () => [prefs.jpMode, activeBook.value?.id, activeChapter.value?.id] as const,
  () => {
    jpPopOpen.value = false
    jpSpeech.stop()
    void refreshJpAnnotation()
  },
)

watch(
  pendingJpJump,
  (req) => {
    if (!req || req.work !== 'terra' || !index.value) return
    pendingJpJump.value = null
    handleJpJump(req)
  },
  { immediate: true },
)

function removeBookmark(key: string): void {
  bookmarks.value = bookmarks.value.filter((b) => b.key !== key)
  saveBookmarks()
}

async function copyBilingual(zh: string, ja: string, key: string): Promise<void> {
  const txt = [zh, ja].filter(Boolean).join('\n')
  try {
    await navigator.clipboard.writeText(txt)
    copiedKey.value = key
    window.setTimeout(() => {
      if (copiedKey.value === key) copiedKey.value = ''
    }, 1500)
  } catch {
    /* ignore */
  }
}

/* ── 滚动百分比 ──────────────────────────────────────────── */

function onReaderScroll(): void {
  const el = scrollEl.value
  if (!el) return
  const max = el.scrollHeight - el.clientHeight
  scrollPct.value =
    max <= 0 ? 100 : Math.min(100, Math.max(0, Math.round((el.scrollTop / max) * 100)))
}

/* ── 可视化拖拽手柄：调正文总宽 & 调左右分栏比例 ─────────── */

let dragKind: 'width' | 'split' | null = null
let dragStartX = 0
let dragStartVal = 0

function startDragWidth(e: PointerEvent): void {
  e.preventDefault()
  dragKind = 'width'
  dragStartX = e.clientX
  dragStartVal = prefs.contentWidth
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}

function startDragSplit(e: PointerEvent): void {
  e.preventDefault()
  dragKind = 'split'
  dragStartX = e.clientX
  dragStartVal = prefs.splitRatio
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}

function onDragMove(e: PointerEvent): void {
  if (!dragKind) return
  const dx = e.clientX - dragStartX
  if (dragKind === 'width') {
    // 居中对称缩放，向右拖 1px 增宽 2px
    prefs.contentWidth = Math.max(540, Math.min(1140, Math.round(dragStartVal + dx * 2)))
  } else if (dragKind === 'split') {
    const deltaPct = (dx / Math.max(360, prefs.contentWidth)) * 100
    prefs.splitRatio = Math.max(30, Math.min(70, Math.round(dragStartVal + deltaPct)))
  }
}

function endDrag(): void {
  dragKind = null
}

/* ── 工具辅助：主/对照语言文本映射 ───────────────────────── */

const primaryLang = computed<'zh' | 'ja'>(() => {
  if (prefs.layout === 'ja-zh' || prefs.layout === 'ja') return 'ja'
  if (prefs.layout === 'side') return prefs.sidePrimary
  return 'zh'
})

function primarySpeaker(item: TerraLineItem): string {
  return primaryLang.value === 'ja' ? item.nj || item.nz || '' : item.nz || item.nj || ''
}

function secondSpeaker(item: TerraLineItem): string {
  return primaryLang.value === 'ja' ? item.nz || '' : item.nj || ''
}

function primaryWords(item: TerraLineItem): string {
  return primaryLang.value === 'ja' ? item.j || item.z || '' : item.z || item.j || ''
}

function secondWords(item: TerraLineItem): string {
  return primaryLang.value === 'ja' ? item.z || '' : item.j || ''
}

const contentStyle = computed(() => {
  const alpha = Math.max(0, Math.min(100, Math.round(prefs.galBoxOpacity ?? 86)))
  const blurPx = alpha <= 4 ? 0 : Math.round((alpha / 100) * 14)
  return {
    '--terra-max-w': `${prefs.contentWidth}px`,
    '--terra-font-size': `${prefs.fontSize}px`,
    '--terra-lh': String(prefs.lineHeight),
    '--terra-split': `${prefs.splitRatio}%`,
    '--terra-gal-alpha': `${alpha}%`,
    '--terra-gal-blur': `${blurPx}px`,
    '--terra-font':
      prefs.font === 'serif'
        ? 'var(--font-quote)'
        : prefs.font === 'mono'
          ? 'var(--font-mono)'
          : 'var(--font-body)',
  }
})

/* ── Galgame 剧场引擎：背景插画追溯、逐字打字机、Auto 与回退 ── */

const galItems = computed<TerraItem[]>(() => activeChapter.value?.items ?? [])

const galCurrent = computed<TerraItem | null>(() => galItems.value[galIndex.value] ?? null)

const galCurrentLine = computed<TerraLineItem | null>(() =>
  galCurrent.value && galCurrent.value.t === 'l' ? galCurrent.value : null,
)

/**
 * 模拟官方明日方舟 AVG 引擎状态机（0 -> galIndex 增量重放，< 0.05ms）：
 * 精确还原每一句的官方背景图（bg）、全屏剧情 CG（cg）、三槽位表情差分（ch），
 * 以及当前活跃 BGM 曲目/音量（bgm/bmv）与持续循环的环境音效通道（se/ses）。
 */
const galScriptState = computed(() => {
  const items = galItems.value
  const end = Math.min(galIndex.value, items.length - 1)
  let hasScript = false
  let bg = ''
  let cg = ''
  let ch: [string, string, number][] = []
  let hasBgField = false
  let hasChField = false
  let bgm: [string, string, number] | null = null
  const loops: Record<string, [string, number]> = {}

  for (let i = 0; i <= end; i++) {
    const it = items[i]
    if (!it || it.t !== 'l') continue
    if (it.bg !== undefined) {
      hasScript = true
      hasBgField = true
      bg = it.bg
    }
    if (it.cg !== undefined) {
      hasScript = true
      cg = it.cg
    }
    if (it.ch !== undefined) {
      hasScript = true
      hasChField = true
      ch = it.ch
    }
    if (it.bgm !== undefined) {
      if (it.bgm === '') {
        bgm = null
      } else {
        bgm = [it.bgm[0], it.bgm[1], it.bgm[2]]
      }
    }
    if (it.bmv !== undefined && bgm) {
      bgm = [bgm[0], bgm[1], it.bmv]
    }
    if (it.ses && it.ses.length) {
      for (const chName of it.ses) {
        if (chName === '*') {
          for (const k of Object.keys(loops)) delete loops[k]
        } else {
          delete loops[chName]
        }
      }
    }
    if (it.se && it.se.length) {
      for (const [path, vol, loopFlag, chName] of it.se) {
        if (loopFlag === 1 && path) {
          loops[chName || path] = [path, vol]
        }
      }
    }
  }
  return { hasScript, hasBgField, hasChField, bg, cg, ch, bgm, loops }
})

function syncGalAudio(triggerOneShots: boolean): void {
  if (prefs.viewMode !== 'galgame') return
  const st = galScriptState.value
  const curLine = galCurrentLine.value
  terraAudio.syncState(
    { bgm: st.bgm, loops: st.loops },
    triggerOneShots && curLine?.se ? curLine.se : undefined,
  )
}

/**
 * 当前场景背景图（优先官方逐句脚本 CG / 场景背景，无缝兼容本地 WebP 与手动换景）：
 *   1. 若用户手动点了「换背景」，优先展示所选本卷插画；
 *   2. 若官方脚本当前句激活了全屏 CG（cg），直接展示官方全屏 CG；
 *   3. 若官方脚本当前句存在场景背景（bg），直接展示官方逐句场景背景（街道/走廊/荒野/战壕等）；
 *   4. 否则回退到本节/跨节本地 WebP 插画或模糊卷封面。
 */
const galBackdrop = computed<{ src: string; isCover: boolean; isBlack?: boolean }>(() => {
  const book = activeBook.value
  const plates = book?.plates ?? []
  if (galPlateOverrideIdx.value !== null && plates[galPlateOverrideIdx.value]) {
    return { src: terraAssetUrl(`img/${plates[galPlateOverrideIdx.value]}`), isCover: false }
  }

  const st = galScriptState.value
  if (st.cg) {
    const cgUrl = terraAvgCgUrl(st.cg)
    if (!brokenBgUrls.value.has(cgUrl)) return { src: cgUrl, isCover: false }
  }
  if (st.bg) {
    const bgUrl = terraAvgBgUrl(st.bg)
    if (!brokenBgUrls.value.has(bgUrl)) return { src: bgUrl, isCover: false }
  }
  // 官方脚本明确切黑屏且本句无内联图时，渲染沉静黑幕（不再突兀跳封面）
  const curLine = galCurrentLine.value
  if (st.hasBgField && st.bg === '' && !curLine?.img) {
    return { src: '', isCover: false, isBlack: true }
  }

  const items = galItems.value
  for (let i = Math.min(galIndex.value, items.length - 1); i >= 0; i--) {
    const it = items[i]
    if (it && it.t === 'l' && it.img) {
      return { src: terraAssetUrl(`img/${it.img}`), isCover: false }
    }
  }
  if (book) {
    for (let c = activeChapterIdx.value - 1; c >= 0; c--) {
      const ch = book.chapters[c]
      if (!ch) continue
      for (let i = ch.items.length - 1; i >= 0; i--) {
        const it = ch.items[i]
        if (it && it.t === 'l' && it.img) {
          return { src: terraAssetUrl(`img/${it.img}`), isCover: false }
        }
      }
    }
  }
  if (plates[0]) {
    return { src: terraAssetUrl(`img/${plates[0]}`), isCover: false }
  }
  if (book?.cover) {
    return { src: terraAssetUrl(book.cover), isCover: true }
  }
  return { src: '', isCover: true }
})

function cycleGalPlate(): void {
  const plates = activeBook.value?.plates ?? []
  if (!plates.length) return
  if (galPlateOverrideIdx.value === null) {
    galPlateOverrideIdx.value = 0
  } else {
    galPlateOverrideIdx.value = (galPlateOverrideIdx.value + 1) % plates.length
  }
}

/** 角色本地 WebP 立绘兜底：优先本卷专属服装立绘（book.cast），兜底全库 cast.json */
function resolveSprite(zh?: string, ja?: string): string {
  const bookCast = activeBook.value?.cast
  const candidates = [zh, ja].map((s) => (s || '').trim()).filter(Boolean)
  for (const name of candidates) {
    const hit = bookCast?.[name] ?? globalCast.value[name]
    if (hit) return terraAssetUrl(`img/${hit}`)
  }
  return ''
}

/** 记录外链差分/背景加载失败的 URL，自动平滑回退本地素材避免破图 */
const brokenAvgUrls = ref<Set<string>>(new Set())
const brokenBgUrls = ref<Set<string>>(new Set())

function onSpriteError(src: string): void {
  if (!src || brokenAvgUrls.value.has(src)) return
  const next = new Set(brokenAvgUrls.value)
  next.add(src)
  brokenAvgUrls.value = next
}

function onBgError(src: string): void {
  if (!src || brokenBgUrls.value.has(src)) return
  const next = new Set(brokenBgUrls.value)
  next.add(src)
  brokenBgUrls.value = next
}

interface GalActor {
  key: string
  slot: 'l' | 'm' | 'r'
  name: string
  src: string
  speaking: boolean
}

/**
 * 剧场中层透明立绘排位：
 *   - 优先使用官方脚本逐句注入的左/中/右三槽位与喜怒哀乐表情差分（#1~#12 / $1~$4）及原生 focus；
 *   - 未对齐的 0.3% 极少数章节自动回退本地双人立绘推断引擎。
 */
const galActors = computed<GalActor[]>(() => {
  if (!galShowSprites.value) return []
  const items = galItems.value
  if (!items.length) return []

  const st = galScriptState.value
  // 若正在展示官方全屏剧情 CG，按方舟引擎惯例隐藏立绘避免挡 CG
  if (st.cg) return []

  if (st.hasChField) {
    const out: GalActor[] = []
    for (const [slotRaw, relPath, focusFlag] of st.ch) {
      const slot = slotRaw === 'l' || slotRaw === 'r' ? slotRaw : 'm'
      const remoteUrl = terraAvgCharUrl(relPath)
      const fallbackUrl =
        focusFlag === 1 && galCurrentLine.value
          ? resolveSprite(galCurrentLine.value.nz, galCurrentLine.value.nj)
          : ''
      const src = brokenAvgUrls.value.has(remoteUrl) ? fallbackUrl : remoteUrl
      if (!src) continue
      // key 使用 slot + 角色目录，切表情差分时原地换图不重播入场跳动！
      const charDir = relPath.split('/')[0] || relPath
      out.push({
        key: `${slot}:${charDir}`,
        slot,
        name: charDir,
        src,
        speaking: focusFlag === 1,
      })
    }
    // 非旁白对白行若官方槽位为空或全部加载失败，兜底调用本地 cast 立绘避免立绘莫名消失
    if (!out.length && galCurrentLine.value && galSpeakers.value.main) {
      const fb = resolveSprite(galSpeakers.value.main, galSpeakers.value.sub)
      if (fb) {
        out.push({
          key: `fb:${fb}`,
          slot: 'm',
          name: galSpeakers.value.main,
          src: fb,
          speaking: true,
        })
      }
    }
    return out
  }

  // 兜底：无官方脚本章节使用本地双人立绘引擎
  const speakerOf = (idx: number): { name: string; src: string } | null => {
    const cur = items[idx]
    if (!cur || cur.t !== 'l') return null
    if (cur.nz || cur.nj) {
      const src = resolveSprite(cur.nz, cur.nj)
      return src ? { name: cur.nz || cur.nj || '', src } : null
    }
    if (cur.r) {
      for (let j = idx - 1; j >= 0; j--) {
        const p = items[j]
        if (!p || p.t !== 'l') break
        if (p.nz || p.nj) {
          const src = resolveSprite(p.nz, p.nj)
          return src ? { name: p.nz || p.nj || '', src } : null
        }
        if (!p.r) break
      }
    }
    return null
  }

  const curIdx = Math.min(galIndex.value, items.length - 1)
  const activeSpk = speakerOf(curIdx)

  const seen: GalActor[] = []
  const seenSrc = new Set<string>()
  const lookback = Math.max(0, curIdx - 12)
  for (let i = curIdx; i >= lookback && seen.length < 2; i--) {
    const spk = speakerOf(i)
    if (!spk || seenSrc.has(spk.src)) continue
    seenSrc.add(spk.src)
    seen.push({
      key: spk.src,
      slot: seen.length === 0 ? 'm' : 'r',
      name: spk.name,
      src: spk.src,
      speaking: Boolean(activeSpk && activeSpk.src === spk.src),
    })
  }

  if (seen.length === 2) {
    seen.sort((a, b) => a.key.localeCompare(b.key))
    seen[0]!.slot = 'l'
    seen[1]!.slot = 'r'
  }
  return seen
})

/** 剧场模式静默预加载接下来 3 句的新背景/CG/表情差分，确保点击推进零闪烁 */
const preloadedUrls = new Set<string>()
function preloadUpcomingGalAssets(): void {
  if (typeof Image === 'undefined' || prefs.viewMode !== 'galgame') return
  const items = galItems.value
  const end = Math.min(items.length - 1, galIndex.value + 3)
  const queue: string[] = []
  for (let i = galIndex.value + 1; i <= end; i++) {
    const it = items[i]
    if (!it || it.t !== 'l') continue
    if (it.bg) queue.push(terraAvgBgUrl(it.bg))
    if (it.cg) queue.push(terraAvgCgUrl(it.cg))
    if (it.img) queue.push(terraAssetUrl(`img/${it.img}`))
    if (it.ch) {
      for (const [, relPath] of it.ch) queue.push(terraAvgCharUrl(relPath))
    }
  }
  for (const url of queue) {
    if (!url || preloadedUrls.has(url)) continue
    preloadedUrls.add(url)
    const img = new Image()
    img.src = url
  }
}

/** 当前发言人（若当前句为 repeat 连续发言，自动沿用上一位发言人名牌，符合 VN 习惯） */
const galSpeakers = computed<{ main: string; sub: string }>(() => {
  const cur = galCurrentLine.value
  if (!cur) return { main: '', sub: '' }
  const directMain = primarySpeaker(cur)
  if (directMain) {
    return { main: directMain, sub: secondSpeaker(cur) }
  }
  if (cur.r) {
    const items = galItems.value
    for (let i = galIndex.value - 1; i >= 0; i--) {
      const prev = items[i]
      if (!prev || prev.t !== 'l') break
      const pm = primarySpeaker(prev)
      if (pm) return { main: pm, sub: secondSpeaker(prev) }
      if (!prev.r) break
    }
  }
  return { main: '', sub: '' }
})

const galPrimaryFull = computed(() =>
  galCurrentLine.value ? primaryWords(galCurrentLine.value) : '',
)
const galSecondFull = computed(() =>
  galCurrentLine.value ? secondWords(galCurrentLine.value) : '',
)

const galPrimaryShown = computed(() => {
  const full = galPrimaryFull.value
  if (galTypedLen.value >= full.length) return full
  return full.slice(0, galTypedLen.value)
})

const galIsTyping = computed(
  () => Boolean(galCurrentLine.value) && galTypedLen.value < galPrimaryFull.value.length,
)

const galAtEnd = computed(
  () => galItems.value.length > 0 && galIndex.value >= galItems.value.length - 1,
)

const galLogEntries = computed(() =>
  galItems.value
    .slice(0, galIndex.value + 1)
    .map((item, idx) => ({ item, idx }))
    .filter((x): x is { item: TerraLineItem; idx: number } => x.item.t === 'l'),
)

function clearGalTimers(): void {
  window.clearInterval(galTypeTimer)
  window.clearTimeout(galAutoTimer)
  galTypeTimer = 0
  galAutoTimer = 0
}

function stopGalAuto(): void {
  galAuto.value = false
  window.clearTimeout(galAutoTimer)
  galAutoTimer = 0
}

function syncGalProgress(): void {
  const total = galItems.value.length
  scrollPct.value =
    total <= 1 ? 100 : Math.min(100, Math.round((galIndex.value / (total - 1)) * 100))
}

function scheduleGalAuto(): void {
  window.clearTimeout(galAutoTimer)
  if (!galAuto.value || prefs.viewMode !== 'galgame') return
  if (galCurrent.value?.t === 'o' || galAtEnd.value) {
    galAuto.value = false
    return
  }
  const charCount = galPrimaryFull.value.length
  const waitMs = Math.max(2000, Math.min(5200, 1400 + charCount * 55))
  galAutoTimer = window.setTimeout(() => {
    if (!galAuto.value) return
    galNext(true)
  }, waitMs)
}

function startGalTypewriter(): void {
  clearGalTimers()
  galSecondShown.value = !prefs.hideSecond
  const full = galPrimaryFull.value
  if (prefs.jpMode || !motionEnabled.value || !full || galCurrent.value?.t !== 'l') {
    galTypedLen.value = 9999
    if (galAuto.value) scheduleGalAuto()
    return
  }
  galTypedLen.value = 0
  galTypeTimer = window.setInterval(() => {
    galTypedLen.value += 2
    if (galTypedLen.value >= full.length) {
      galTypedLen.value = full.length
      window.clearInterval(galTypeTimer)
      galTypeTimer = 0
      if (galAuto.value) scheduleGalAuto()
    }
  }, 24)
}

function galGoto(nextIdx: number): void {
  if (!galItems.value.length) return
  galIndex.value = Math.max(0, Math.min(galItems.value.length - 1, nextIdx))
  // 若新句子自身带有新剧情插画或官方场景切换，自动取消手动换景覆盖
  const cur = galItems.value[galIndex.value]
  if (cur && cur.t === 'l' && (cur.img || cur.bg !== undefined || cur.cg !== undefined)) {
    galPlateOverrideIdx.value = null
  }
  galLogOpen.value = false
  syncGalProgress()
  startGalTypewriter()
  preloadUpcomingGalAssets()
  syncGalAudio(true)
  if (prefs.jpMode && cur && cur.t === 'l' && cur.j) {
    jpDb.recordLineRead(cur.j)
  }
}

function galNext(fromAuto = false): void {
  if (galHideUi.value) {
    galHideUi.value = false
    return
  }
  if (!galItems.value.length) return
  if (galCurrent.value?.t === 'o') return
  // 正在打字时点一下先瞬间出全句
  if (galIsTyping.value && !fromAuto) {
    galTypedLen.value = galPrimaryFull.value.length
    window.clearInterval(galTypeTimer)
    galTypeTimer = 0
    if (galAuto.value) scheduleGalAuto()
    return
  }
  // 隐藏译文模式下：如果还没展开译文，点一下先看译文，再点才进下一句
  if (
    !fromAuto &&
    isBilingual.value &&
    prefs.hideSecond &&
    galSecondFull.value &&
    !galSecondShown.value
  ) {
    galSecondShown.value = true
    return
  }
  if (galIndex.value < galItems.value.length - 1) {
    galGoto(galIndex.value + 1)
  } else if (activeBook.value && activeChapterIdx.value < activeBook.value.chapters.length - 1) {
    stepChapter(1)
  } else {
    stopGalAuto()
  }
}

function galPrev(): void {
  stopGalAuto()
  if (galIndex.value > 0) galGoto(galIndex.value - 1)
}

function galChooseOption(targetLineId?: string): void {
  if (targetLineId) {
    const idx = galItems.value.findIndex((it) => it.t === 'l' && it.id === targetLineId)
    if (idx >= 0) {
      galGoto(idx)
      return
    }
  }
  if (galIndex.value < galItems.value.length - 1) galGoto(galIndex.value + 1)
}

function toggleGalAuto(): void {
  galAuto.value = !galAuto.value
  if (galAuto.value && !galIsTyping.value) scheduleGalAuto()
  else if (!galAuto.value) stopGalAuto()
}

function enterGalgameAt(idx?: number): void {
  prefs.viewMode = 'galgame'
  galHideUi.value = false
  if (typeof idx === 'number') galIndex.value = idx
  syncGalProgress()
  startGalTypewriter()
  syncGalAudio(false)
}

function setViewMode(mode: ViewMode): void {
  if (prefs.viewMode === mode) return
  prefs.viewMode = mode
  if (mode === 'galgame') {
    galHideUi.value = false
    syncGalProgress()
    startGalTypewriter()
    preloadUpcomingGalAssets()
    syncGalAudio(false)
  } else {
    stopGalAuto()
    clearGalTimers()
    galAudioPanelOpen.value = false
    galOpacityPanelOpen.value = false
    terraAudio.stopAll(220)
    void nextTick(() => onReaderScroll())
  }
}

watch(
  () => prefs.hideSecond,
  (hidden) => {
    if (prefs.viewMode === 'galgame') galSecondShown.value = !hidden
  },
)

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    if (jpPopOpen.value) jpPopOpen.value = false
    else if (jpHubOpen.value) jpHubOpen.value = false
    else if (lightboxSrc.value) lightboxSrc.value = ''
    else if (galAudioPanelOpen.value) galAudioPanelOpen.value = false
    else if (galOpacityPanelOpen.value) galOpacityPanelOpen.value = false
    else if (galLogOpen.value) galLogOpen.value = false
    else if (galHideUi.value) galHideUi.value = false
    else if (catalogOpen.value) catalogOpen.value = false
    else if (settingsOpen.value) settingsOpen.value = false
    else if (bookmarksOpen.value) bookmarksOpen.value = false
    return
  }

  // Galgame 剧场快捷键（仅在剧场模式、无弹层且不在输入框里响应）
  if (
    prefs.viewMode !== 'galgame' ||
    catalogOpen.value ||
    bookmarksOpen.value ||
    galLogOpen.value ||
    lightboxSrc.value ||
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
    galNext()
  } else if (e.key === 'ArrowLeft' || e.key === 'Backspace') {
    e.preventDefault()
    galPrev()
  } else if (lowKey === 'h') {
    e.preventDefault()
    galHideUi.value = !galHideUi.value
  } else if (lowKey === 'a') {
    e.preventDefault()
    toggleGalAuto()
  } else if (lowKey === 'l') {
    e.preventDefault()
    galLogOpen.value = !galLogOpen.value
  } else if (lowKey === 'm') {
    e.preventDefault()
    toggleGalAudio()
  } else if (lowKey === 'f') {
    e.preventDefault()
    void toggleFullscreen()
  } else if (lowKey === hkToggleZh && isBilingual.value) {
    e.preventDefault()
    if (e.shiftKey) toggleAllSecond()
    else galSecondShown.value = !galSecondShown.value
  } else if (lowKey === hkSpeak && galCurrentLine.value?.j) {
    e.preventDefault()
    void jpSpeech.speakSentence(galCurrentLine.value.j)
  } else if (lowKey === hkBookmark && galCurrentLine.value) {
    e.preventDefault()
    toggleBookmark(galCurrentLine.value, galIndex.value)
  }
}

function toggleGalAudio(): void {
  const st = galScriptState.value
  terraAudio.syncState({ bgm: st.bgm, loops: st.loops })
  terraAudio.toggleEnabled()
  if (!terraAudio.enabled.value) galAudioPanelOpen.value = false
}

function toggleGalAudioPanel(): void {
  galAudioPanelOpen.value = !galAudioPanelOpen.value
  if (galAudioPanelOpen.value) galOpacityPanelOpen.value = false
  wakeFsHud()
}

function toggleGalOpacityPanel(): void {
  galOpacityPanelOpen.value = !galOpacityPanelOpen.value
  if (galOpacityPanelOpen.value) galAudioPanelOpen.value = false
  wakeFsHud()
}

/* ── 全屏模式下顶/底栏小组件 2 秒无操作自动隐退 ── */
const fsHudVisible = ref(true)
const fsHudHovered = ref(false)
let fsHudTimer = 0
let lastFsPointerX = -1
let lastFsPointerY = -1

const fsHudPinned = computed(
  () =>
    galAudioPanelOpen.value ||
    galOpacityPanelOpen.value ||
    galLogOpen.value ||
    catalogOpen.value ||
    bookmarksOpen.value ||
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

function onGalStageClick(e: MouseEvent): void {
  if (isFullscreen.value && !fsHudVisible.value && !galHideUi.value) {
    const el = e.currentTarget as HTMLElement | null
    if (el) {
      const rect = el.getBoundingClientRect()
      const ratioY = (e.clientY - rect.top) / Math.max(1, rect.height)
      // 全屏隐藏态下轻触顶缘 16% 或底缘 12% 唤醒工具栏，点画面中下部正常推台词不挡脸
      if (ratioY <= 0.16 || ratioY >= 0.88) {
        wakeFsHud()
        return
      }
    }
  }
  galNext()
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

watch(pendingTerraTarget, (target) => {
  if (!target || !index.value) return
  void openBookChapter(target.bookId, target.chapterId)
  pendingTerraTarget.value = null
})

onMounted(async () => {
  loadLocalState()
  window.addEventListener('keydown', onKeydown)
  unregisterJpDucker = registerJpBgmDucker((ducked) => terraAudio.setDucked(ducked))
  void loadTerraCast().then((c) => {
    globalCast.value = c
  })
  try {
    const idx = await loadTerraIndex()
    index.value = idx
    if (pendingJpJump.value && pendingJpJump.value.work === 'terra') {
      const j = pendingJpJump.value
      pendingJpJump.value = null
      handleJpJump(j)
    } else if (pendingTerraTarget.value) {
      const t = pendingTerraTarget.value
      pendingTerraTarget.value = null
      await openBookChapter(t.bookId, t.chapterId)
    } else if (lastProgress.value && idx.books.some((b) => b.id === lastProgress.value?.bookId)) {
      await openBookChapter(lastProgress.value.bookId, lastProgress.value.chapterId)
    } else if (idx.books[0]) {
      expandedBooks.value = new Set([idx.books[0].id])
      await openBookChapter(idx.books[0].id, idx.books[0].chapters[0]?.id)
    }
  } catch {
    indexError.value = '明日方舟文库索引加载失败，请确认资源仓已就绪或稍后重试。'
  } finally {
    loadingIndex.value = false
  }
})

onUnmounted(() => {
  clearGalTimers()
  clearFsHudTimer()
  terraAudio.stopAll(0)
  jpSpeech.stop()
  unregisterJpDucker?.()
  unregisterJpDucker = null
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div
    ref="rootEl"
    class="terra-reader"
    :class="[
      `paper-${prefs.paper}`,
      { 'is-fullscreen': isFullscreen, 'is-galgame': prefs.viewMode === 'galgame' },
    ]"
    :style="contentStyle"
  >
    <!-- ══ 顶部工具栏（泰拉文库三区骨架） ══ -->
    <header class="terra-bar">
      <div class="bar-left">
        <button
          type="button"
          class="t-btn is-accent"
          aria-label="打开剧情目录"
          @click="catalogOpen = true"
        >
          <List :size="14" :stroke-width="2" aria-hidden="true" />
          <span>目录</span>
          <small v-if="index" class="t-count">{{ index.totalBooks }}卷</small>
        </button>

        <div v-if="activeBook && activeChapter" class="bar-crumb">
          <span class="crumb-cat">{{ activeBook.catLabel }}</span>
          <span class="crumb-sep">/</span>
          <strong class="crumb-book">{{ activeBook.titleZh }}</strong>
          <span class="crumb-sep">·</span>
          <span class="crumb-chap">{{ activeChapter.titleZh || activeChapter.titleJa }}</span>
        </div>
      </div>

      <div class="bar-right">
        <!-- 沉浸日语学习开关 & 共享工作台 -->
        <button
          type="button"
          class="t-btn is-jp-toggle"
          :class="{ active: prefs.jpMode }"
          title="开启/关闭沉浸式日语学习模式（智能振假名、即点即查、读句复读）"
          @click="toggleJpMode"
        >
          <GraduationCap :size="13" aria-hidden="true" />
          <span>学日语</span>
        </button>

        <button
          type="button"
          class="t-btn is-jp-hub"
          title="打开共享日语工作台（佛系 FSRS 词卡 / 双作语料本 / 预习词包 & 五十音）"
          @click="jpHubOpen = true"
        >
          <Sparkles :size="13" aria-hidden="true" />
          <span class="hide-sm">工作台</span>
          <small v-if="jpDb.chillDueCount.value" class="t-count is-jp-due">
            {{ jpDb.chillDueCount.value > 10 ? '10+' : jpDb.chillDueCount.value }}
          </small>
        </button>

        <!-- 阅读 / Galgame 剧场模式切换 -->
        <div class="layout-group is-mode" role="group" aria-label="阅读与剧场模式切换">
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
            class="seg-btn is-gal-btn"
            :class="{ active: prefs.viewMode === 'galgame' }"
            title="Galgame 剧场模式：CG 作背景，点击逐句推进"
            @click="setViewMode('galgame')"
          >
            <Clapperboard :size="11" aria-hidden="true" />
            剧场
          </button>
        </div>

        <!-- 双语布局胶囊 -->
        <div class="layout-group" role="group" aria-label="双语对照布局">
          <button
            v-for="opt in LAYOUT_OPTIONS"
            :key="opt.key"
            type="button"
            class="seg-btn"
            :class="{ active: prefs.layout === opt.key }"
            :title="opt.label"
            @click="prefs.layout = opt.key"
          >
            {{ opt.short }}
          </button>
        </div>

        <button type="button" class="t-btn" title="互换主读与对照语言" @click="swapLanguages">
          <ArrowLeftRight :size="13" aria-hidden="true" />
        </button>

        <button
          v-if="isBilingual"
          type="button"
          class="t-btn"
          :class="{ active: prefs.hideSecond }"
          title="一键遮住/显示全部对照译文（单句仍可随时点一下切换，快捷键 Shift+E）"
          @click="toggleAllSecond"
        >
          <EyeOff v-if="prefs.hideSecond" :size="13" aria-hidden="true" />
          <Eye v-else :size="13" aria-hidden="true" />
          <span class="hide-sm">{{ prefs.hideSecond ? '全显中文' : '全遮中文' }}</span>
        </button>

        <button
          type="button"
          class="t-btn"
          :class="{ active: prefs.showImages }"
          title="切换纯文本摸鱼模式 / 图文并茂"
          @click="prefs.showImages = !prefs.showImages"
        >
          <ImageIcon :size="13" aria-hidden="true" />
          <span class="hide-sm">{{ prefs.showImages ? '图文' : '纯文' }}</span>
        </button>

        <button
          type="button"
          class="t-btn"
          :class="{ active: bookmarksOpen }"
          title="句子收藏夹"
          @click="bookmarksOpen = !bookmarksOpen"
        >
          <Bookmark :size="13" aria-hidden="true" />
          <small v-if="bookmarks.length" class="t-count">{{ bookmarks.length }}</small>
        </button>

        <button
          type="button"
          class="t-btn"
          :class="{ active: settingsOpen }"
          title="阅读排版设置"
          @click="settingsOpen = !settingsOpen"
        >
          <Settings2 :size="13" aria-hidden="true" />
        </button>

        <button
          type="button"
          class="t-btn"
          :title="isFullscreen ? '退出全屏' : '专注全屏阅读'"
          @click="toggleFullscreen"
        >
          <Minimize2 v-if="isFullscreen" :size="13" aria-hidden="true" />
          <Maximize2 v-else :size="13" aria-hidden="true" />
        </button>
      </div>
    </header>

    <!-- 沉浸日语学习微控制条（仅在开启「学日语」时浮现，罗德岛终端琥珀氛围） -->
    <div v-if="prefs.jpMode && !(isFullscreen && prefs.viewMode === 'galgame')" class="jp-subbar">
      <div class="jp-sub-group">
        <span class="jp-sub-lbl">振假名</span>
        <div class="layout-group" role="group" aria-label="振假名显示档位">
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
          全库 89 卷精标已就绪 · 点词查义/活用/句法（悬停隐藏汉字显读音）
        </template>
        <template v-else>正在载入本节离线精标分片……</template>
      </span>

      <span class="jp-sub-keys hide-sm">点中文遮住 · Shift+E 全遮/全显 · R 读句 · S 收藏</span>
    </div>

    <!-- 排版设置浮条 -->
    <div v-if="settingsOpen" class="settings-strip">
      <div class="set-group">
        <span class="set-label">纸感外观</span>
        <button
          type="button"
          class="seg-btn"
          :class="{ active: prefs.paper === 'site' }"
          @click="prefs.paper = 'site'"
        >
          跟随全站
        </button>
        <button
          type="button"
          class="seg-btn"
          :class="{ active: prefs.paper === 'paper' }"
          @click="prefs.paper = 'paper'"
        >
          书卷暖纸
        </button>
        <button
          type="button"
          class="seg-btn"
          :class="{ active: prefs.paper === 'terminal' }"
          @click="prefs.paper = 'terminal'"
        >
          终端档案
        </button>
      </div>

      <div class="set-group">
        <span class="set-label">字体</span>
        <button
          type="button"
          class="seg-btn"
          :class="{ active: prefs.font === 'body' }"
          @click="prefs.font = 'body'"
        >
          黑体
        </button>
        <button
          type="button"
          class="seg-btn"
          :class="{ active: prefs.font === 'serif' }"
          @click="prefs.font = 'serif'"
        >
          文楷书卷
        </button>
        <button
          type="button"
          class="seg-btn"
          :class="{ active: prefs.font === 'mono' }"
          @click="prefs.font = 'mono'"
        >
          等宽档案
        </button>
      </div>

      <label class="set-slider">
        <span>字号 {{ prefs.fontSize }}px</span>
        <input v-model.number="prefs.fontSize" type="range" min="13" max="22" step="1" />
      </label>

      <label class="set-slider">
        <span>行距 {{ prefs.lineHeight.toFixed(2) }}</span>
        <input v-model.number="prefs.lineHeight" type="range" min="1.45" max="2.2" step="0.05" />
      </label>

      <label class="set-slider">
        <span>宽度 {{ prefs.contentWidth }}px</span>
        <input v-model.number="prefs.contentWidth" type="range" min="540" max="1140" step="20" />
      </label>

      <label class="set-slider">
        <span>框不透明 {{ prefs.galBoxOpacity }}%</span>
        <input v-model.number="prefs.galBoxOpacity" type="range" min="0" max="100" step="2" />
      </label>
    </div>

    <!-- ══ Galgame 视觉小说剧场舞台 ══ -->
    <div
      v-if="prefs.viewMode === 'galgame'"
      class="gal-stage"
      :class="{ 'is-ui-hidden': galHideUi }"
      @click="onGalStageClick"
      @pointermove="onFsStagePointerMove"
    >
      <p v-if="loadingIndex" class="terra-state">正在调阅明日方舟双语档案索引……</p>
      <p v-else-if="indexError" class="terra-state is-err">{{ indexError }}</p>
      <p v-else-if="loadingBook" class="terra-state">正在切入场景……</p>
      <p v-else-if="bookError" class="terra-state is-err">{{ bookError }}</p>

      <template v-else-if="activeBook && activeChapter">
        <!-- 全幅动态背景插画层（带平滑淡入淡出） -->
        <div class="gal-bg-layer" aria-hidden="true">
          <Transition name="cg-fade">
            <img
              v-if="galBackdrop.src"
              :key="galBackdrop.src"
              :src="galBackdrop.src"
              alt=""
              class="gal-bg-img"
              :class="{ 'is-cover-blur': galBackdrop.isCover }"
              @error="onBgError(galBackdrop.src)"
            />
          </Transition>
          <div class="gal-bg-vignette" />
        </div>

        <!-- 中层：角色透明立绘舞台（位于背景 CG 之上、文字对话框之下，支持左/中/右三槽位表情差分） -->
        <div
          v-if="galActors.length"
          class="gal-sprite-stage"
          :class="{ 'is-dual': galActors.length === 2, 'is-trio': galActors.length >= 3 }"
          aria-hidden="true"
        >
          <TransitionGroup name="sprite-pop">
            <div
              v-for="actor in galActors"
              :key="actor.key"
              class="gal-sprite-slot"
              :class="[
                `slot-${actor.slot}`,
                { 'is-speaking': actor.speaking, 'is-dim': !actor.speaking },
              ]"
            >
              <img
                :src="actor.src"
                :alt="actor.name"
                class="gal-sprite-img"
                draggable="false"
                @error="onSpriteError(actor.src)"
              />
            </div>
          </TransitionGroup>
        </div>

        <!-- 全屏隐藏态顶部极淡唤醒手柄（移动端/触摸屏可点顶部唤出） -->
        <button
          v-if="isFullscreen && !fsHudVisible && !galHideUi"
          type="button"
          class="fs-wake-pill"
          aria-label="展开全屏控制栏"
          @click.stop="wakeFsHud"
        />

        <!-- 顶部极简浮层信息条（主行 + 学习模式专属行，绝不挤爆单行或裁切按钮） -->
        <div
          class="gal-hud-top"
          :class="{ 'is-fs-hidden': isFullscreen && !fsHudVisible }"
          @click.stop="wakeFsHud"
          @pointerdown="wakeFsHud"
          @mouseenter="onFsHudHover(true)"
          @mouseleave="onFsHudHover(false)"
        >
          <div class="hud-main-row">
            <div class="gal-scene-tag">
              <span class="gal-scene-title">
                <strong class="gal-vol">{{ activeBook.titleZh }}</strong>
                <span class="gal-sep">·</span>
                <span>{{ activeChapter.titleZh || activeChapter.titleJa }}</span>
              </span>
              <span class="gal-counter">
                {{ galIndex + 1 }} / {{ Math.max(1, galItems.length) }}
              </span>
            </div>

            <div class="gal-hud-actions">
              <div class="gal-audio-wrap">
                <button
                  type="button"
                  class="gal-pill"
                  :class="{ active: terraAudio.enabled.value }"
                  title="开启/关闭剧情 BGM 与音效（快捷键 M，默认静音不自动播音）"
                  @click="toggleGalAudio"
                >
                  <Volume2 v-if="terraAudio.enabled.value" :size="12" aria-hidden="true" />
                  <VolumeX v-else :size="12" aria-hidden="true" />
                  <span>{{ terraAudio.enabled.value ? '声音开' : '静音' }}</span>
                </button>
                <button
                  v-if="terraAudio.enabled.value"
                  type="button"
                  class="gal-pill"
                  :class="{ active: galAudioPanelOpen }"
                  title="调节 BGM 与音效音量"
                  @click="toggleGalAudioPanel"
                >
                  <SlidersHorizontal :size="12" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                class="gal-pill"
                :class="{ active: galAuto }"
                title="自动播放（快捷键 A）"
                @click="toggleGalAuto"
              >
                <Pause v-if="galAuto" :size="12" aria-hidden="true" />
                <Play v-else :size="12" aria-hidden="true" />
                <span>{{ galAuto ? '暂停自动' : '自动' }}</span>
              </button>
              <button
                type="button"
                class="gal-pill"
                title="查看本节对话历史（快捷键 L）"
                @click="galLogOpen = true"
              >
                <History :size="12" aria-hidden="true" />
                <span>历史</span>
              </button>
              <button
                v-if="activeBook.plates && activeBook.plates.length > 1"
                type="button"
                class="gal-pill"
                title="切换本卷其他场景插画背景"
                @click="cycleGalPlate"
              >
                <ImageIcon :size="12" aria-hidden="true" />
                <span>换背景</span>
              </button>
              <button
                type="button"
                class="gal-pill"
                :class="{ active: galShowSprites }"
                title="显示 / 隐藏人物立绘"
                @click="galShowSprites = !galShowSprites"
              >
                <span>{{ galShowSprites ? '立绘开' : '立绘关' }}</span>
              </button>
              <div class="gal-audio-wrap">
                <button
                  type="button"
                  class="gal-pill"
                  :class="{ active: galOpacityPanelOpen }"
                  title="自定义对话框背景不透明度（0%~100%）"
                  @click="toggleGalOpacityPanel"
                >
                  <span>透明 {{ prefs.galBoxOpacity }}%</span>
                </button>
              </div>

              <button
                type="button"
                class="gal-pill"
                title="隐藏对话框纯赏背景插画（快捷键 H）"
                @click="galHideUi = true"
              >
                <EyeOff :size="12" aria-hidden="true" />
                <span>纯赏CG</span>
              </button>
              <button
                v-if="isFullscreen"
                type="button"
                class="gal-pill"
                title="全屏内打开剧情目录"
                @click="catalogOpen = true"
              >
                <List :size="12" aria-hidden="true" />
                <span>目录</span>
              </button>
              <button
                v-if="galCurrentLine && !prefs.jpMode"
                type="button"
                class="gal-pill"
                :class="{ active: isBookmarked(galCurrentLine, galIndex) }"
                title="收藏当前双语句子（快捷键 S）"
                @click="toggleBookmark(galCurrentLine, galIndex)"
              >
                <Bookmark :size="12" aria-hidden="true" />
              </button>
              <button
                type="button"
                class="gal-pill"
                :class="{ active: isFullscreen }"
                :title="isFullscreen ? '退出全屏（快捷键 F / Esc）' : '沉浸式全屏剧场（快捷键 F）'"
                @click="toggleFullscreen"
              >
                <Minimize2 v-if="isFullscreen" :size="12" aria-hidden="true" />
                <Maximize2 v-else :size="12" aria-hidden="true" />
                <span>{{ isFullscreen ? '退出全屏' : '全屏' }}</span>
              </button>
            </div>
          </div>

          <!-- 全屏学习模式专属第二行控制条（独立分行，绝不撑爆主行或把按钮挤出屏幕） -->
          <div v-if="isFullscreen && prefs.jpMode" class="hud-jp-row">
            <button
              type="button"
              class="gal-pill is-jp-pill active"
              title="退出沉浸日语学习模式"
              @click="toggleJpMode"
            >
              <GraduationCap :size="12" aria-hidden="true" />
              <span>学习中</span>
            </button>
            <button
              type="button"
              class="gal-pill"
              title="切换振假名档位（全标 / N3+ / 生词 / 隐藏）"
              @click="cycleFuriganaMode"
            >
              <span>振假名:{{ currentFuriganaLabel }}</span>
            </button>
            <button
              v-if="isBilingual"
              type="button"
              class="gal-pill"
              :class="{ active: prefs.hideSecond }"
              title="一键遮住/显示全部句子的中文译文（快捷键 Shift+E）"
              @click="toggleAllSecond"
            >
              <EyeOff v-if="prefs.hideSecond" :size="12" aria-hidden="true" />
              <Eye v-else :size="12" aria-hidden="true" />
              <span>{{ prefs.hideSecond ? '全显中文' : '全遮中文' }}</span>
            </button>
            <button type="button" class="gal-pill" title="打开日语工作台" @click="jpHubOpen = true">
              <Sparkles :size="12" aria-hidden="true" />
              <span>工作台</span>
            </button>
            <button
              v-if="galCurrentLine"
              type="button"
              class="gal-pill"
              :class="{ active: isBookmarked(galCurrentLine, galIndex) }"
              title="收藏当前双语句子（快捷键 S）"
              @click="toggleBookmark(galCurrentLine, galIndex)"
            >
              <Bookmark :size="12" aria-hidden="true" />
              <span>收藏</span>
            </button>
          </div>

          <!-- 浮层提升到 .gal-hud-top 子级，防止手机端 .gal-hud-actions 横向滚动裁切 -->
          <div v-if="galAudioPanelOpen && terraAudio.enabled.value" class="gal-audio-popover">
            <p class="gal-audio-track">
              <span>当前 BGM：</span>
              <strong>{{ terraAudio.currentTrackLabel.value || '无配乐' }}</strong>
            </p>
            <label class="gal-vol-row">
              <span>BGM {{ Math.round(terraAudio.bgmVolume.value * 100) }}%</span>
              <input
                v-model.number="terraAudio.bgmVolume.value"
                type="range"
                min="0"
                max="1"
                step="0.05"
              />
            </label>
            <label class="gal-vol-row">
              <span>音效 {{ Math.round(terraAudio.sfxVolume.value * 100) }}%</span>
              <input
                v-model.number="terraAudio.sfxVolume.value"
                type="range"
                min="0"
                max="1"
                step="0.05"
              />
            </label>
          </div>

          <div v-if="galOpacityPanelOpen" class="gal-audio-popover">
            <label class="gal-vol-row">
              <span>框不透明 {{ prefs.galBoxOpacity }}%</span>
              <input v-model.number="prefs.galBoxOpacity" type="range" min="0" max="100" step="2" />
            </label>
            <div class="gal-alpha-presets">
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
                class="gal-preset-chip"
                :class="{ active: prefs.galBoxOpacity === preset.val }"
                @click="prefs.galBoxOpacity = preset.val"
              >
                {{ preset.label }}
              </button>
            </div>
          </div>
        </div>

        <!-- 居中分支回应选项（经典 Galgame 长条选项） -->
        <div v-if="galCurrent && galCurrent.t === 'o'" class="gal-choices-overlay" @click.stop>
          <p class="gal-choices-kicker">请选择博士的回应</p>
          <button
            v-for="(opt, oIdx) in galCurrent.opts"
            :key="oIdx"
            type="button"
            class="gal-choice-btn"
            @click="galChooseOption(opt.to)"
          >
            <span class="gal-choice-num">{{ opt.n || `0${oIdx + 1}` }}</span>
            <span class="gal-choice-texts">
              <strong>{{ primaryLang === 'ja' ? opt.j || opt.z : opt.z || opt.j }}</strong>
              <small v-if="isBilingual && !prefs.hideSecond">
                {{ primaryLang === 'ja' ? opt.z : opt.j }}
              </small>
            </span>
          </button>
        </div>

        <!-- 底部磨砂 Galgame 对话框 -->
        <div v-else-if="galCurrentLine" class="gal-dialog-wrap">
          <div
            class="gal-dialog-box"
            :class="{
              'is-narration': !galSpeakers.main,
              'is-glass-light': prefs.galBoxOpacity < 55,
            }"
          >
            <!-- 左上悬浮角色名牌 -->
            <div v-if="galSpeakers.main" class="gal-nameplate">
              <strong>{{ galSpeakers.main }}</strong>
              <span v-if="isBilingual && galSpeakers.sub && galSpeakers.sub !== galSpeakers.main">
                / {{ galSpeakers.sub }}
              </span>
            </div>

            <!-- 双语台词正文 -->
            <div class="gal-text-area" :class="[`gal-layout-${prefs.layout}`]">
              <p class="gal-primary-line">
                <JpInteractiveLine
                  v-if="prefs.jpMode && primaryLang === 'ja' && galCurrentLine.j"
                  :text="galCurrentLine.j"
                  :zh="galCurrentLine.z || ''"
                  :line-key="lineKey(galCurrentLine, galIndex)"
                  :speaker="galSpeakers.main"
                  :annotation="getLineAnnotation(galCurrentLine, galIndex)"
                  :furigana-mode="jpSettings.furiganaMode"
                  :weak-vocab-ids="jpDb.weakVocabIds.value"
                  :saved-vocab-ids="jpDb.savedVocabIds.value"
                  atmosphere="terra"
                  @select-token="onSelectJpToken"
                />
                <template v-else>{{ galPrimaryShown }}</template>
              </p>

              <template v-if="isBilingual && galSecondFull">
                <p
                  v-if="galSecondShown"
                  class="gal-second-line is-toggleable-zh"
                  title="点一下遮住本句中文（快捷键 E）"
                  @click.stop="galSecondShown = false"
                >
                  <JpInteractiveLine
                    v-if="prefs.jpMode && primaryLang === 'zh' && galCurrentLine.j"
                    :text="galCurrentLine.j"
                    :zh="galCurrentLine.z || ''"
                    :line-key="lineKey(galCurrentLine, galIndex)"
                    :speaker="galSpeakers.main"
                    :annotation="getLineAnnotation(galCurrentLine, galIndex)"
                    :furigana-mode="jpSettings.furiganaMode"
                    :weak-vocab-ids="jpDb.weakVocabIds.value"
                    :saved-vocab-ids="jpDb.savedVocabIds.value"
                    atmosphere="terra"
                    @select-token="onSelectJpToken"
                  />
                  <template v-else>{{ galSecondFull }}</template>
                </p>
                <span v-else class="gal-reveal-hint" @click.stop="galSecondShown = true">
                  中文已遮住 · 点此或按 E 显示
                </span>
              </template>
            </div>

            <!-- 对话框底缘控制条 -->
            <div class="gal-box-foot">
              <div class="gal-foot-left" @click.stop>
                <button
                  type="button"
                  class="gal-mini-btn"
                  :disabled="galIndex <= 0"
                  @click="galPrev"
                >
                  <ChevronLeft :size="12" />
                  上一句
                </button>
                <JpSpeechBar
                  v-if="prefs.jpMode && galCurrentLine.j"
                  :text="galCurrentLine.j"
                  :has-annotation="Boolean(getLineAnnotation(galCurrentLine, galIndex))"
                  atmosphere="terra"
                  compact
                  @open-syntax="openLineSyntax(galCurrentLine, galIndex)"
                />
                <button
                  v-if="galAtEnd && activeChapterIdx < activeBook.chapters.length - 1"
                  type="button"
                  class="gal-mini-btn is-accent"
                  @click="stepChapter(1)"
                >
                  进入下一节
                  <ChevronRight :size="12" />
                </button>
              </div>

              <span class="gal-next-indicator">
                <template v-if="galAtEnd">本节完 · 点击进入下一节</template>
                <template v-else>点击画面 / 空格继续</template>
                <i class="gal-caret" aria-hidden="true">▼</i>
              </span>
            </div>
          </div>
        </div>

        <!-- 隐藏 UI 模式下的极淡恢复提示 -->
        <span v-if="galHideUi" class="gal-restore-tip">点击任意处恢复对话框（H）</span>
      </template>

      <!-- 对话历史回顾弹层（Log） -->
      <div v-if="galLogOpen" class="overlay-mask" @click.stop.self="galLogOpen = false">
        <section class="log-dialog" role="dialog" aria-modal="true" aria-label="本节对话历史">
          <header class="dlg-head">
            <div>
              <span class="dlg-kicker">DIALOGUE LOG</span>
              <h3>本节对话回顾（点任意一句可回跳）</h3>
            </div>
            <button
              type="button"
              class="dlg-close"
              aria-label="关闭历史回顾"
              @click="galLogOpen = false"
            >
              <X :size="16" />
            </button>
          </header>
          <div class="cat-list">
            <button
              v-for="row in galLogEntries"
              :key="row.idx"
              type="button"
              class="log-row"
              :class="{ current: row.idx === galIndex }"
              @click="galGoto(row.idx)"
            >
              <span v-if="primarySpeaker(row.item)" class="log-speaker">
                {{ primarySpeaker(row.item) }}
              </span>
              <span class="log-main">{{ primaryWords(row.item) }}</span>
              <small v-if="isBilingual && secondWords(row.item)" class="log-sub">
                {{ secondWords(row.item) }}
              </small>
            </button>
          </div>
        </section>
      </div>
    </div>

    <!-- ══ 正文滚动阅读区（文档模式） ══ -->
    <div v-else ref="scrollEl" class="terra-body" @scroll.passive="onReaderScroll">
      <p v-if="loadingIndex" class="terra-state">正在调阅明日方舟双语档案索引……</p>
      <p v-else-if="indexError" class="terra-state is-err">{{ indexError }}</p>
      <p v-else-if="loadingBook" class="terra-state">正在翻开这一卷……</p>
      <p v-else-if="bookError" class="terra-state is-err">{{ bookError }}</p>

      <article v-else-if="activeBook && activeChapter" class="chapter-canvas">
        <!-- 右缘可视化拖拽调宽手柄 -->
        <div
          class="width-handle"
          title="左右拖动调整正文阅读宽度"
          @pointerdown="startDragWidth"
          @pointermove="onDragMove"
          @pointerup="endDrag"
          @pointercancel="endDrag"
        >
          <span aria-hidden="true">⋮</span>
        </div>

        <!-- 章节扉页头 -->
        <header class="chap-head">
          <p class="chap-tag">
            <span v-if="prefs.paper === 'terminal'" class="term-code">
              FILE // {{ activeBook.code }}-{{ String(activeChapterIdx + 1).padStart(2, '0') }} ·
            </span>
            <span v-if="primaryLang === 'zh'">
              {{ activeChapter.tagZh || activeBook.catLabel }}
            </span>
            <span v-else>
              {{ activeChapter.tagJa || activeChapter.tagZh || activeBook.catLabel }}
            </span>
            <span
              v-if="
                isBilingual && activeChapter.tagJa && activeChapter.tagJa !== activeChapter.tagZh
              "
              class="chap-tag-sub"
            >
              / {{ primaryLang === 'zh' ? activeChapter.tagJa : activeChapter.tagZh }}
            </span>
          </p>
          <h3 class="chap-title">
            {{
              primaryLang === 'zh'
                ? activeChapter.titleZh
                : activeChapter.titleJa || activeChapter.titleZh
            }}
          </h3>
          <p
            v-if="
              isBilingual &&
              activeChapter.titleJa &&
              activeChapter.titleJa !== activeChapter.titleZh
            "
            class="chap-title-sub"
          >
            {{ primaryLang === 'zh' ? activeChapter.titleJa : activeChapter.titleZh }}
          </p>
          <p v-if="isBilingual && prefs.hideSecond" class="hide-hint">
            已开启「隐藏对照译文」：点击任意句子即可展开/收起对照语。
          </p>
        </header>

        <!-- 左右并排模式顶部标尺 + 中线比例拖动手柄 -->
        <div v-if="prefs.layout === 'side'" class="side-ruler">
          <span>
            {{ prefs.sidePrimary === 'zh' ? '简体中文' : '日本語' }} ({{ prefs.splitRatio }}%)
          </span>
          <button
            type="button"
            class="split-handle"
            title="左右拖动调整双栏宽度比例"
            @pointerdown="startDragSplit"
            @pointermove="onDragMove"
            @pointerup="endDrag"
            @pointercancel="endDrag"
          >
            ⋮ 拖动调比例
          </button>
          <span>
            {{ prefs.sidePrimary === 'zh' ? '日本語' : '简体中文' }} ({{ 100 - prefs.splitRatio }}%)
          </span>
        </div>

        <!-- 剧情正文流 -->
        <div class="story-stream" :class="[`layout-${prefs.layout}`]">
          <template v-for="(item, idx) in activeChapter.items" :key="idx">
            <!-- 分支回应选项 -->
            <div v-if="item.t === 'o'" class="options-block" role="group" aria-label="剧情回应选项">
              <p class="options-kicker">博士的回应选项（点击跳转对应回应）</p>
              <button
                v-for="(opt, oIdx) in item.opts"
                :key="oIdx"
                type="button"
                class="option-card"
                @click="opt.to && jumpToLine(opt.to)"
              >
                <span class="opt-num">{{ opt.n || `0${oIdx + 1}` }}</span>
                <span class="opt-texts">
                  <span class="opt-main">
                    {{ primaryLang === 'ja' ? opt.j || opt.z : opt.z || opt.j }}
                  </span>
                  <span v-if="isBilingual && !prefs.hideSecond" class="opt-sub">
                    {{ primaryLang === 'ja' ? opt.z : opt.j }}
                  </span>
                </span>
              </button>
            </div>

            <!-- 普通对白 / 旁白行 -->
            <div
              v-else
              :data-line-id="lineKey(item, idx)"
              class="story-line"
              :class="{
                'is-speech': Boolean(item.s || item.nz || item.nj),
                'is-repeat': Boolean(item.r),
                'is-clickable': isBilingual && prefs.hideSecond,
                'is-revealed':
                  isBilingual && prefs.hideSecond && isSecondVisible(lineKey(item, idx)),
                'is-highlight': highlightedLineId === lineKey(item, idx),
              }"
              @click="onLineClick(item, idx)"
            >
              <!-- 行内插画 -->
              <figure v-if="prefs.showImages && item.img" class="line-figure" @click.stop>
                <img
                  :src="terraAssetUrl(`img/${item.img}`)"
                  :alt="`${activeChapter.titleZh} 插图`"
                  loading="lazy"
                  decoding="async"
                  @click="lightboxSrc = terraAssetUrl(`img/${item.img}`)"
                />
              </figure>

              <!-- 句块网格（上下或左右并排） -->
              <div class="line-grid">
                <div class="lang-col is-primary">
                  <span v-if="primarySpeaker(item)" class="speaker-tag">
                    {{ primarySpeaker(item) }}
                  </span>
                  <p class="words-text">
                    <JpInteractiveLine
                      v-if="prefs.jpMode && primaryLang === 'ja' && item.j"
                      :text="item.j"
                      :zh="item.z || ''"
                      :line-key="lineKey(item, idx)"
                      :speaker="item.nz || item.nj || ''"
                      :annotation="getLineAnnotation(item, idx)"
                      :furigana-mode="jpSettings.furiganaMode"
                      :weak-vocab-ids="jpDb.weakVocabIds.value"
                      :saved-vocab-ids="jpDb.savedVocabIds.value"
                      atmosphere="terra"
                      @select-token="onSelectJpToken"
                    />
                    <template v-else>{{ primaryWords(item) }}</template>
                  </p>
                </div>

                <div
                  v-if="isBilingual && secondWords(item)"
                  class="lang-col is-second is-toggleable-zh"
                  :class="{ 'is-masked': !isSecondVisible(lineKey(item, idx)) }"
                  :title="
                    isSecondVisible(lineKey(item, idx))
                      ? '点一下遮住本句对照译文'
                      : '点一下显示对照译文'
                  "
                  @click.stop="toggleLineSecond(lineKey(item, idx))"
                >
                  <template v-if="isSecondVisible(lineKey(item, idx))">
                    <span v-if="secondSpeaker(item)" class="speaker-tag is-sub">
                      {{ secondSpeaker(item) }}
                    </span>
                    <p class="words-text is-sub">
                      <JpInteractiveLine
                        v-if="prefs.jpMode && primaryLang === 'zh' && item.j"
                        :text="item.j"
                        :zh="item.z || ''"
                        :line-key="lineKey(item, idx)"
                        :speaker="item.nz || item.nj || ''"
                        :annotation="getLineAnnotation(item, idx)"
                        :furigana-mode="jpSettings.furiganaMode"
                        :weak-vocab-ids="jpDb.weakVocabIds.value"
                        :saved-vocab-ids="jpDb.savedVocabIds.value"
                        atmosphere="terra"
                        @select-token="onSelectJpToken"
                      />
                      <template v-else>{{ secondWords(item) }}</template>
                    </p>
                  </template>
                  <span v-else class="mask-pill">译文已遮住 · 点此显示</span>
                </div>
              </div>

              <!-- 悬停句级操作（朗读 / 句法 / 从此处进剧场 / 收藏 / 复制） -->
              <div class="line-tools" @click.stop>
                <button
                  v-if="prefs.jpMode && item.j"
                  type="button"
                  class="line-tool-btn"
                  title="朗读本句日文"
                  @click="jpSpeech.speakSentence(item.j)"
                >
                  <Volume2 :size="12" :stroke-width="2" />
                </button>
                <button
                  v-if="prefs.jpMode && getLineAnnotation(item, idx)"
                  type="button"
                  class="line-tool-btn"
                  title="展开整句文节与语法拆解"
                  @click="openLineSyntax(item, idx)"
                >
                  <Layers :size="12" :stroke-width="2" />
                </button>
                <button
                  type="button"
                  class="line-tool-btn"
                  title="从这一句切入 Galgame 剧场模式"
                  @click="enterGalgameAt(idx)"
                >
                  <Clapperboard :size="12" :stroke-width="2" />
                </button>
                <button
                  type="button"
                  class="line-tool-btn"
                  :class="{ active: isBookmarked(item, idx) }"
                  :title="isBookmarked(item, idx) ? '取消句级书签' : '收藏这句双语台词'"
                  @click="toggleBookmark(item, idx)"
                >
                  <Bookmark :size="12" :stroke-width="2" />
                </button>
                <button
                  type="button"
                  class="line-tool-btn"
                  title="复制双语文本"
                  @click="copyBilingual(item.z || '', item.j || '', lineKey(item, idx))"
                >
                  <Check v-if="copiedKey === lineKey(item, idx)" :size="12" />
                  <Copy v-else :size="12" />
                </button>
              </div>
            </div>
          </template>
        </div>

        <!-- 节末翻页卡 -->
        <nav class="chap-end-nav" aria-label="章节翻页">
          <button
            type="button"
            class="end-btn"
            :disabled="activeChapterIdx <= 0"
            @click="stepChapter(-1)"
          >
            <ChevronLeft :size="15" aria-hidden="true" />
            <span>上一节</span>
          </button>
          <button type="button" class="end-btn" @click="catalogOpen = true">
            <BookOpen :size="14" aria-hidden="true" />
            <span>选卷 / 目录</span>
          </button>
          <button
            type="button"
            class="end-btn is-next"
            :disabled="activeChapterIdx >= activeBook.chapters.length - 1"
            @click="stepChapter(1)"
          >
            <span>下一节</span>
            <ChevronRight :size="15" aria-hidden="true" />
          </button>
        </nav>
      </article>
    </div>

    <!-- ══ 底部细条状态栏（全屏无操作 2 秒后自动隐退） ══ -->
    <footer
      class="terra-foot"
      :class="{ 'is-fs-hidden': isFullscreen && !fsHudVisible }"
      @pointerdown="wakeFsHud"
      @mouseenter="onFsHudHover(true)"
      @mouseleave="onFsHudHover(false)"
    >
      <div class="foot-progress">
        <span class="pct-num">{{ scrollPct }}%</span>
        <div class="pct-track">
          <div class="pct-fill" :style="{ width: `${scrollPct}%` }" />
        </div>
      </div>

      <div v-if="activeBook" class="foot-pager">
        <button
          type="button"
          class="pager-btn"
          :disabled="activeChapterIdx <= 0"
          aria-label="上一节"
          @click="stepChapter(-1)"
        >
          <ChevronLeft :size="14" />
        </button>
        <span class="pager-num">{{ activeChapterIdx + 1 }} / {{ activeBook.chapters.length }}</span>
        <button
          type="button"
          class="pager-btn"
          :disabled="activeChapterIdx >= activeBook.chapters.length - 1"
          aria-label="下一节"
          @click="stepChapter(1)"
        >
          <ChevronRight :size="14" />
        </button>
      </div>
    </footer>

    <!-- ══ 泰拉文库风格目录弹窗 ══ -->
    <div v-if="catalogOpen" class="overlay-mask" @click.self="catalogOpen = false">
      <section class="catalog-dialog" role="dialog" aria-modal="true" aria-label="明日方舟剧情目录">
        <header class="dlg-head">
          <div>
            <span class="dlg-kicker">ARKNIGHTS BILINGUAL ARCHIVE</span>
            <h3>明日方舟 · 中日双语剧情目录</h3>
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

        <!-- 顶部续读卡片 -->
        <button
          v-if="lastProgress"
          type="button"
          class="resume-banner"
          @click="openBookChapter(lastProgress.bookId, lastProgress.chapterId)"
        >
          <BookOpen :size="14" aria-hidden="true" />
          <span>
            继续当前阅读：
            <strong>{{ lastProgress.bookTitle }}</strong>
            ·
            {{ lastProgress.chapterTitle }}
          </span>
        </button>

        <div class="cat-toolbar">
          <div class="cat-tabs" role="tablist">
            <button
              v-for="c in CAT_TABS"
              :key="c.key"
              type="button"
              role="tab"
              class="cat-tab"
              :class="{ active: catalogCat === c.key && !catalogQuery.trim() }"
              @click="
                () => {
                  catalogCat = c.key
                  catalogQuery = ''
                }
              "
            >
              {{ c.label }}
              <small v-if="index">
                {{ index.books.filter((b) => b.cat === c.key).length }}
              </small>
            </button>
          </div>

          <label class="cat-search">
            <Search :size="13" aria-hidden="true" />
            <input v-model="catalogQuery" type="search" placeholder="搜卷名 / 日文名 / 章节标题…" />
          </label>

          <button
            type="button"
            class="cat-tab"
            :class="{ active: beginnerOnly }"
            title="仅筛选难度 ★1~2 的入门友好章节"
            @click="beginnerOnly = !beginnerOnly"
          >
            新手推荐 ★1~2
          </button>
        </div>

        <div class="cat-list">
          <div v-for="book in catalogBooks" :key="book.id" class="book-acc">
            <button
              type="button"
              class="book-row"
              :class="{ active: activeBook?.id === book.id }"
              @click="toggleBookExpand(book.id)"
            >
              <img
                v-if="book.cover"
                :src="terraAssetUrl(book.cover)"
                :alt="book.titleZh"
                class="book-thumb"
                width="36"
                height="50"
                loading="lazy"
              />
              <div class="book-meta">
                <strong>
                  <span class="book-code">{{ book.code }}</span>
                  {{ book.titleZh }}
                </strong>
                <small>{{ book.titleJa }}</small>
              </div>
              <span class="book-count">{{ book.chapterCount }} 节</span>
              <ChevronDown
                :size="15"
                class="book-chev"
                :class="{ open: expandedBooks.has(book.id) || Boolean(catalogQuery.trim()) }"
              />
            </button>

            <div
              v-if="expandedBooks.has(book.id) || Boolean(catalogQuery.trim())"
              class="chap-sublist"
            >
              <button
                v-for="ch in book.chapters"
                :key="ch.id"
                type="button"
                class="chap-item"
                :class="{
                  current: activeBook?.id === book.id && activeChapter?.id === ch.id,
                }"
                @click="openBookChapter(book.id, ch.id)"
              >
                <span class="chap-item-tag">{{ ch.tagZh || '剧情' }}</span>
                <span class="chap-item-title">{{ ch.titleZh || ch.titleJa }}</span>
                <small v-if="chapterDifficultyLabel(book.id, ch.id)" class="chap-item-diff">
                  {{ chapterDifficultyLabel(book.id, ch.id) }}
                </small>
                <small class="chap-item-stat">{{ ch.lines }}句</small>
              </button>
            </div>
          </div>
        </div>

        <footer v-if="index" class="dlg-foot">
          当前文库共收录 {{ index.totalBooks }} 卷 · {{ index.totalChapters }} 节双语剧情 ·
          {{ index.totalImages }} 张去重插图
        </footer>
      </section>
    </div>

    <!-- ══ 句级书签收藏夹侧栏 ══ -->
    <div v-if="bookmarksOpen" class="overlay-mask is-right" @click.self="bookmarksOpen = false">
      <aside class="bm-drawer" role="dialog" aria-modal="true" aria-label="双语句子收藏夹">
        <header class="dlg-head">
          <div>
            <span class="dlg-kicker">SAVED LINES</span>
            <h3>双语句子收藏夹 ({{ bookmarks.length }})</h3>
          </div>
          <button
            type="button"
            class="dlg-close"
            aria-label="关闭收藏夹"
            @click="bookmarksOpen = false"
          >
            <X :size="16" />
          </button>
        </header>

        <div class="bm-list">
          <p v-if="!bookmarks.length" class="bm-empty">
            悬停阅读区任意一句台词，点右侧书签图标即可把喜欢的双语句子存进这里。
          </p>
          <article v-for="bm in bookmarks" :key="bm.key" class="bm-card">
            <div class="bm-meta">
              <button
                type="button"
                class="bm-jump"
                @click="openBookChapter(bm.bookId, bm.chapterId, bm.lineId)"
              >
                {{ bm.bookTitle }} · {{ bm.chapterTitle }}
              </button>
              <button
                type="button"
                class="bm-del"
                aria-label="删除收藏"
                @click="removeBookmark(bm.key)"
              >
                <Trash2 :size="12" />
              </button>
            </div>
            <p v-if="bm.speaker" class="bm-speaker">{{ bm.speaker }}</p>
            <p class="bm-zh">{{ bm.zh }}</p>
            <p v-if="bm.ja" class="bm-ja">{{ bm.ja }}</p>
          </article>
        </div>
      </aside>
    </div>

    <!-- ══ 插画放大灯箱 ══ -->
    <div v-if="lightboxSrc" class="overlay-mask" @click="lightboxSrc = ''">
      <img :src="lightboxSrc" alt="剧情插图大图" class="lightbox-img" />
    </div>

    <!-- ══ 日语查词与句法拆解浮层胶囊 ══ -->
    <JpWordPopover
      v-if="jpPopOpen"
      :open="jpPopOpen"
      :context="jpPopContext"
      :syntax-only="jpPopSyntaxOnly"
      :in-theater="prefs.viewMode === 'galgame'"
      work="terra"
      :target="jpCurrentTarget"
      :chapter-title="jpChapterLabel"
      atmosphere="terra"
      @close="jpPopOpen = false"
      @jump="handleJpJump"
    />

    <!-- ══ 共享日语学习工作台 ══ -->
    <JpStudyHubModal
      v-if="jpHubOpen"
      :open="jpHubOpen"
      atmosphere="terra"
      :current-preview-key="jpPreviewKey"
      :current-chapter-label="jpChapterLabel"
      @close="jpHubOpen = false"
      @jump="handleJpJump"
    />
  </div>
</template>

<style scoped>
.terra-reader {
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

.terra-reader.paper-paper {
  --t-bg: var(--reader-paper);
  --t-surface: var(--reader-paper-hi);
  --t-ink: var(--reader-ink);
  --t-soft: var(--reader-ink-soft);
  --t-line: var(--reader-line);
  --t-accent: var(--reader-accent);
}

.terra-reader.paper-terminal {
  --t-bg: var(--reader-night);
  --t-surface: var(--reader-night-hi);
  --t-ink: var(--reader-night-ink);
  --t-soft: var(--reader-night-soft);
  --t-line: var(--reader-night-line);
  --t-accent: var(--local-ink);
}

.terra-reader.is-galgame,
.terra-reader.is-fullscreen.is-galgame {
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

.terra-reader.is-fullscreen {
  height: 100%;
  max-height: none;
  border-radius: 0;
  border: none;
}

.terra-reader:fullscreen {
  height: 100dvh;
}

.terra-reader.is-fullscreen.is-galgame .terra-bar,
.terra-reader.is-fullscreen.is-galgame .settings-strip {
  display: none;
}

.terra-reader.is-fullscreen.is-galgame .gal-sprite-slot {
  height: min(92%, 860px);
}

.terra-reader.is-fullscreen.is-galgame .gal-sprite-img {
  max-width: min(46vw, 620px);
}

.terra-reader.is-fullscreen.is-galgame .gal-dialog-wrap {
  width: min(1040px, calc(100% - 48px));
  margin-bottom: 24px;
}

.terra-reader.is-fullscreen.is-galgame .gal-dialog-box {
  padding: 20px 22px 11px;
  min-height: 140px;
  max-height: min(44vh, 270px);
}

.terra-reader.is-fullscreen.is-galgame .gal-hud-top {
  transition:
    opacity 0.32s ease,
    transform 0.32s ease;
}

.terra-reader.is-fullscreen.is-galgame .gal-hud-top.is-fs-hidden {
  opacity: 0;
  transform: translateY(-16px);
  pointer-events: none;
}

.terra-reader.is-fullscreen.is-galgame .terra-foot {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 26;
  background: color-mix(in srgb, var(--t-surface) 82%, transparent);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  transition:
    opacity 0.32s ease,
    transform 0.32s ease;
}

.terra-reader.is-fullscreen.is-galgame .terra-foot.is-fs-hidden {
  opacity: 0;
  transform: translateY(16px);
  pointer-events: none;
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

:global(html.has-custom-cursor .terra-reader.is-fullscreen) {
  cursor: auto !important;
}

:global(html.has-custom-cursor .terra-reader.is-fullscreen button),
:global(html.has-custom-cursor .terra-reader.is-fullscreen input),
:global(html.has-custom-cursor .terra-reader.is-fullscreen .gal-stage) {
  cursor: pointer !important;
}

/* ── 顶部控制条 ── */
.terra-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--t-line);
  background: var(--t-surface);
  flex-wrap: wrap;
}

.bar-left,
.bar-right {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex-wrap: wrap;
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

.t-btn {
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

.t-btn:hover,
.t-btn.active {
  border-color: var(--t-accent);
  color: var(--t-accent);
}

.t-btn.is-accent {
  background: var(--t-accent);
  border-color: var(--t-accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.t-btn.is-accent:hover {
  color: var(--accent-ink);
  filter: brightness(1.06);
}

.t-count {
  font-family: var(--font-mono);
  font-size: 10.5px;
  opacity: 0.85;
}

.layout-group {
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

/* ── 排版设置条 ── */
.settings-strip {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  padding: 9px 14px;
  border-bottom: 1px dashed var(--t-line);
  background: var(--t-surface);
  font-size: 12px;
}

.set-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.set-label {
  color: var(--t-soft);
  font-size: 11.5px;
}

.set-slider {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--t-soft);
  font-family: var(--font-mono);
  font-size: 11px;
}

.set-slider input {
  width: 82px;
  accent-color: var(--t-accent);
}

/* ── 正文阅读区 ── */
.terra-body {
  flex: 1;
  overflow-y: auto;
  padding: 24px 20px 44px;
  scroll-behavior: smooth;
}

.terra-state {
  padding: 64px 16px;
  text-align: center;
  font-size: 13.5px;
  color: var(--t-soft);
}

.terra-state.is-err {
  color: var(--stamp-ink);
}

.chapter-canvas {
  position: relative;
  width: min(100%, var(--terra-max-w, 820px));
  margin: 0 auto;
  font-family: var(--terra-font, var(--font-body));
}

.width-handle {
  position: absolute;
  top: 0;
  right: -18px;
  bottom: 0;
  width: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: ew-resize;
  color: var(--t-soft);
  opacity: 0.28;
  transition: opacity var(--t-fast) var(--ease-out);
  user-select: none;
}

.width-handle:hover {
  opacity: 1;
  color: var(--t-accent);
}

.chap-head {
  text-align: center;
  padding-bottom: 20px;
  margin-bottom: 22px;
  border-bottom: 1px dashed var(--t-line);
}

.chap-tag {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--t-accent);
  letter-spacing: 0.06em;
}

.term-code {
  opacity: 0.8;
}

.chap-tag-sub {
  color: var(--t-soft);
}

.chap-title {
  margin: 8px 0 4px;
  font-family: var(--font-display);
  font-size: 26px;
  line-height: 1.3;
  color: var(--t-ink);
}

.chap-title-sub {
  margin: 0;
  font-size: 14px;
  color: var(--t-soft);
}

.hide-hint {
  margin: 10px auto 0;
  display: inline-block;
  padding: 3px 12px;
  border-radius: var(--r-pill);
  background: var(--t-surface);
  border: 1px solid var(--t-line);
  font-size: 11.5px;
  color: var(--t-soft);
}

/* ── 左右分栏拖拽标尺 ── */
.side-ruler {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px;
  margin-bottom: 14px;
  border-radius: var(--r-input);
  border: 1px solid var(--t-line);
  background: var(--t-surface);
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--t-soft);
}

.split-handle {
  border: 1px dashed var(--t-line);
  background: var(--t-bg);
  color: var(--t-accent);
  padding: 2px 10px;
  border-radius: var(--r-pill);
  font-size: 11px;
  cursor: ew-resize;
  user-select: none;
}

/* ── 剧情句块 ── */
.story-stream {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.story-line {
  position: relative;
  padding: 10px 38px 10px 14px;
  border-radius: var(--r-input);
  border: 1px solid transparent;
  transition:
    background var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out);
}

.story-line:hover {
  background: color-mix(in srgb, var(--t-surface) 72%, transparent);
  border-color: var(--t-line);
}

.story-line.is-repeat {
  margin-top: -4px;
  padding-top: 6px;
}

.story-line.is-clickable {
  cursor: pointer;
}

.story-line.is-highlight {
  border-color: var(--t-accent);
  background: color-mix(in srgb, var(--t-accent) 12%, var(--t-surface));
}

.line-figure {
  margin: 0 0 12px;
  border-radius: var(--r-input);
  overflow: hidden;
  border: 1px solid var(--t-line);
  background: var(--t-surface);
}

.line-figure img {
  display: block;
  width: 100%;
  max-height: 440px;
  object-fit: contain;
  cursor: zoom-in;
}

.line-grid {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.story-stream.layout-side .line-grid {
  display: grid;
  grid-template-columns: minmax(0, var(--terra-split, 50%)) minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}

.story-stream.layout-side .lang-col.is-second {
  padding-left: 16px;
  border-left: 1px dashed var(--t-line);
}

.lang-col {
  min-width: 0;
}

.speaker-tag {
  display: inline-block;
  margin-bottom: 2px;
  margin-right: 7px;
  padding: 1px 7px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--t-accent) 13%, var(--t-surface));
  color: var(--t-accent);
  font-size: 12px;
  font-weight: 700;
}

.speaker-tag.is-sub {
  background: var(--t-surface);
  color: var(--t-soft);
  font-weight: 600;
}

.words-text {
  margin: 0;
  font-size: var(--terra-font-size, 15px);
  line-height: var(--terra-lh, 1.75);
  color: var(--t-ink);
  word-break: break-word;
}

.words-text.is-sub {
  font-size: calc(var(--terra-font-size, 15px) * 0.92);
  color: var(--t-soft);
}

.mask-pill {
  display: inline-block;
  padding: 2px 10px;
  border-radius: var(--r-pill);
  border: 1px dashed var(--t-line);
  font-size: 11px;
  color: var(--t-soft);
  opacity: 0.72;
}

.line-tools {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  opacity: 0;
  transition: opacity var(--t-fast) var(--ease-out);
}

.story-line:hover .line-tools,
.line-tools:focus-within {
  opacity: 1;
}

.line-tool-btn {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid var(--t-line);
  background: var(--t-bg);
  color: var(--t-soft);
  display: grid;
  place-items: center;
  cursor: pointer;
}

.line-tool-btn:hover,
.line-tool-btn.active {
  border-color: var(--t-accent);
  color: var(--t-accent);
}

/* ── 分支回应选项 ── */
.options-block {
  margin: 10px 0;
  padding: 12px 14px;
  border-radius: var(--r-input);
  border: 1px dashed color-mix(in srgb, var(--t-accent) 45%, var(--t-line));
  background: color-mix(in srgb, var(--t-accent) 6%, var(--t-surface));
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.options-kicker {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-accent);
}

.option-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 9px;
  border: 1px solid var(--t-line);
  background: var(--t-bg);
  color: var(--t-ink);
  text-align: left;
  cursor: pointer;
  transition: border-color var(--t-fast) var(--ease-out);
}

.option-card:hover {
  border-color: var(--t-accent);
}

.opt-num {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 700;
  color: var(--t-accent);
  flex-shrink: 0;
}

.opt-texts {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.opt-main {
  font-size: 14px;
  font-weight: 600;
}

.opt-sub {
  font-size: 12.5px;
  color: var(--t-soft);
}

/* ── 节末翻页 ── */
.chap-end-nav {
  margin-top: 32px;
  padding-top: 18px;
  border-top: 1px dashed var(--t-line);
  display: flex;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.end-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  border-radius: var(--r-pill);
  border: 1px solid var(--t-line);
  background: var(--t-surface);
  color: var(--t-ink);
  font-size: 13px;
  cursor: pointer;
}

.end-btn:hover:not(:disabled) {
  border-color: var(--t-accent);
  color: var(--t-accent);
}

.end-btn.is-next:not(:disabled) {
  background: var(--t-accent);
  border-color: var(--t-accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.end-btn.is-next:hover:not(:disabled) {
  color: var(--accent-ink);
  filter: brightness(1.06);
}

.end-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

/* ── 底部状态栏 ── */
.terra-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 8px 14px;
  border-top: 1px solid var(--t-line);
  background: var(--t-surface);
}

.foot-progress {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 10px;
}

.pct-num {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--t-soft);
  min-width: 34px;
}

.pct-track {
  flex: 1;
  max-width: 240px;
  height: 5px;
  border-radius: var(--r-pill);
  background: var(--t-bg);
  overflow: hidden;
}

.pct-fill {
  height: 100%;
  background: var(--t-accent);
  transition: width 0.12s linear;
}

.foot-pager {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.pager-btn {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1px solid var(--t-line);
  background: var(--t-bg);
  color: var(--t-ink);
  display: grid;
  place-items: center;
  cursor: pointer;
}

.pager-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.pager-num {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--t-soft);
  min-width: 48px;
  text-align: center;
}

/* ── 目录 & 收藏夹弹层 ── */
.overlay-mask {
  position: absolute;
  inset: 0;
  z-index: 30;
  background: color-mix(in srgb, var(--bg) 62%, transparent);
  backdrop-filter: blur(6px);
  display: grid;
  place-items: center;
  padding: 16px;
}

.overlay-mask.is-right {
  display: flex;
  justify-content: flex-end;
  padding: 0;
}

.catalog-dialog {
  width: min(720px, 100%);
  height: min(620px, 90%);
  max-height: 92%;
  border-radius: var(--r-card);
  border: 1px solid var(--t-line);
  background: var(--t-bg);
  box-shadow: var(--shadow-lift);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.bm-drawer {
  width: min(400px, 92%);
  height: 100%;
  border-left: 1px solid var(--t-line);
  background: var(--t-bg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.dlg-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--t-line);
}

.dlg-kicker {
  display: block;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.08em;
  color: var(--t-accent);
}

.dlg-head h3 {
  margin: 2px 0 0;
  font-family: var(--font-display);
  font-size: 18px;
  color: var(--t-ink);
}

.dlg-close {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1px solid var(--t-line);
  background: var(--t-surface);
  color: var(--t-soft);
  display: grid;
  place-items: center;
  cursor: pointer;
}

.resume-banner {
  margin: 10px 14px 0;
  padding: 9px 12px;
  border-radius: var(--r-input);
  border: 1px solid color-mix(in srgb, var(--t-accent) 45%, var(--t-line));
  background: color-mix(in srgb, var(--t-accent) 10%, var(--t-surface));
  color: var(--t-ink);
  font-size: 12.5px;
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  cursor: pointer;
}

.cat-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  border-bottom: 1px solid var(--t-line);
}

.cat-tabs {
  display: flex;
  gap: 6px;
}

.cat-tab {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 11px;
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

.cat-search {
  flex: 1 1 180px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--t-line);
  background: var(--t-surface);
  color: var(--t-soft);
}

.cat-search input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--t-ink);
  font-size: 12px;
  outline: none;
}

.cat-list,
.bm-list {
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

.book-row {
  width: 100%;
  border: none;
  background: transparent;
  padding: 8px 11px;
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--t-ink);
  text-align: left;
  cursor: pointer;
}

.book-row.active {
  background: color-mix(in srgb, var(--t-accent) 9%, var(--t-surface));
}

.book-thumb {
  border-radius: 4px;
  object-fit: cover;
  border: 1px solid var(--t-line);
  flex-shrink: 0;
}

.book-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.book-meta strong {
  font-size: 13.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.book-code {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-accent);
  margin-right: 5px;
}

.book-meta small {
  font-size: 11px;
  color: var(--t-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.book-count {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-soft);
  flex-shrink: 0;
}

.book-chev {
  color: var(--t-soft);
  transition: transform var(--t-fast) var(--ease-out);
}

.book-chev.open {
  transform: rotate(180deg);
}

.chap-sublist {
  border-top: 1px dashed var(--t-line);
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  background: var(--t-bg);
}

.chap-item {
  width: 100%;
  border: none;
  border-radius: 7px;
  background: transparent;
  padding: 6px 9px;
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--t-ink);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}

.chap-item:hover {
  background: var(--t-surface);
}

.chap-item.current {
  background: color-mix(in srgb, var(--t-accent) 14%, var(--t-surface));
  color: var(--t-accent);
  font-weight: 700;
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
  font-size: 10.5px;
  color: var(--t-soft);
}

.dlg-foot {
  padding: 9px 14px;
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

.bm-card {
  flex-shrink: 0;
  padding: 10px 12px;
  border-radius: var(--r-input);
  border: 1px solid var(--t-line);
  background: var(--t-surface);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.bm-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.bm-jump {
  border: none;
  background: transparent;
  padding: 0;
  font-size: 11.5px;
  color: var(--t-accent);
  cursor: pointer;
  text-align: left;
}

.bm-jump:hover {
  text-decoration: underline;
}

.bm-del {
  border: none;
  background: transparent;
  color: var(--t-soft);
  cursor: pointer;
}

.bm-speaker {
  margin: 0;
  font-size: 11px;
  font-weight: 700;
  color: var(--t-soft);
}

.bm-zh {
  margin: 0;
  font-size: 13px;
  color: var(--t-ink);
}

.bm-ja {
  margin: 0;
  font-size: 12px;
  color: var(--t-soft);
}

.lightbox-img {
  max-width: 92%;
  max-height: 90%;
  border-radius: var(--r-input);
  box-shadow: var(--shadow-lift);
  cursor: zoom-out;
}

@media (max-width: 720px) {
  .hide-sm {
    display: none;
  }

  .story-stream.layout-side .line-grid {
    grid-template-columns: 1fr;
    gap: 6px;
  }

  .story-stream.layout-side .lang-col.is-second {
    padding-left: 0;
    border-left: none;
  }

  .width-handle {
    display: none;
  }
}

/* ── Galgame 剧场模式样式（严格基于 tokens.css 与 --t-* 令牌） ── */
.seg-btn.is-gal-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.gal-stage {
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
  background: var(--bg);
  font-family: var(--terra-font, var(--font-body));
}

.gal-bg-layer {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--reader-night);
}

.gal-bg-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 30%;
  transition: transform 0.6s var(--ease-out);
}

.gal-bg-img.is-cover-blur {
  filter: blur(10px) brightness(0.68);
  transform: scale(1.08);
}

.gal-bg-vignette {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    to bottom,
    color-mix(in srgb, var(--reader-night) 52%, transparent) 0%,
    transparent 34%,
    color-mix(in srgb, var(--reader-night) 35%, transparent) 66%,
    color-mix(in srgb, var(--reader-night) 86%, transparent) 100%
  );
  pointer-events: none;
}

.cg-fade-enter-active,
.cg-fade-leave-active {
  transition: opacity 0.45s var(--ease-out);
}

.cg-fade-enter-from,
.cg-fade-leave-to {
  opacity: 0;
}

/* ── 中层人物透明立绘（背景之上、对话框之下） ── */
.gal-sprite-stage {
  position: absolute;
  inset: 0;
  z-index: 3;
  pointer-events: none;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: clamp(20px, 6vw, 110px);
  padding: 28px 24px 0;
  overflow: hidden;
}

.gal-sprite-slot {
  position: relative;
  height: min(88%, 590px);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  transform-origin: bottom center;
  transition:
    transform 0.32s var(--ease-out),
    filter 0.32s var(--ease-out),
    opacity 0.32s var(--ease-out);
}

.gal-sprite-slot.is-speaking {
  z-index: 2;
  transform: translateY(0) scale(1.03);
  filter: drop-shadow(0 12px 26px color-mix(in srgb, var(--reader-night) 65%, transparent));
}

.gal-sprite-slot.is-dim {
  z-index: 1;
  transform: translateY(10px) scale(0.94);
  filter: brightness(0.62) saturate(0.85)
    drop-shadow(0 8px 18px color-mix(in srgb, var(--reader-night) 55%, transparent));
}

.gal-sprite-img {
  height: 100%;
  width: auto;
  max-width: min(44vw, 440px);
  object-fit: contain;
  object-position: bottom center;
  display: block;
}

.gal-sprite-stage.is-dual .gal-sprite-img {
  max-width: min(40vw, 390px);
}

.gal-sprite-stage.is-trio {
  gap: clamp(6px, 2vw, 32px);
}

.gal-sprite-stage.is-trio .gal-sprite-img {
  max-width: min(30vw, 310px);
}

.sprite-pop-enter-active,
.sprite-pop-leave-active {
  transition:
    opacity 0.28s var(--ease-out),
    transform 0.28s var(--ease-out);
}

.sprite-pop-enter-from,
.sprite-pop-leave-to {
  opacity: 0;
  transform: translateY(18px) scale(0.95);
}

.gal-hud-top {
  position: absolute;
  top: 10px;
  left: 14px;
  right: 14px;
  z-index: 6;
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

.gal-stage.is-ui-hidden .gal-hud-top,
.gal-stage.is-ui-hidden .gal-dialog-wrap {
  opacity: 0;
  pointer-events: none;
}

.gal-scene-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: min(320px, 34%);
  min-width: 110px;
  flex-shrink: 1;
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid color-mix(in srgb, var(--t-line) 75%, transparent);
  background: color-mix(in srgb, var(--t-bg) 78%, transparent);
  backdrop-filter: blur(10px);
  font-size: 12px;
  color: var(--t-ink);
  white-space: nowrap;
  overflow: hidden;
}

.gal-scene-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gal-sep {
  margin-inline: 4px;
  opacity: 0.55;
}

.gal-vol {
  font-weight: 700;
}

.gal-audio-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.gal-audio-popover {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: 224px;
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

.gal-audio-track {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.gal-audio-track strong {
  color: var(--t-accent);
  font-weight: 600;
}

.gal-vol-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-ink);
}

.gal-vol-row input[type='range'] {
  width: 116px;
  accent-color: var(--t-accent);
  cursor: pointer;
}

.gal-alpha-presets {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.gal-preset-chip {
  flex: 1;
  padding: 3px 0;
  border-radius: var(--r-pill);
  border: 1px solid var(--t-line);
  background: transparent;
  color: var(--t-soft);
  font-size: 10.5px;
  cursor: pointer;
  transition:
    border-color var(--t-fast) var(--ease-out),
    background var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.gal-preset-chip:hover,
.gal-preset-chip.active {
  border-color: var(--t-accent);
  background: var(--t-accent);
  color: var(--accent-ink);
}

.gal-counter {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-accent);
  margin-left: 4px;
  flex-shrink: 0;
}

.gal-hud-actions {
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

.gal-hud-actions > :first-child {
  margin-left: auto;
}

.gal-hud-actions > * {
  flex-shrink: 0;
}

.gal-hud-actions::-webkit-scrollbar {
  display: none;
}

.gal-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  white-space: nowrap;
  padding: 5px 9px;
  border-radius: var(--r-pill);
  border: 1px solid color-mix(in srgb, var(--t-line) 75%, transparent);
  background: color-mix(in srgb, var(--t-bg) 78%, transparent);
  backdrop-filter: blur(10px);
  color: var(--t-ink);
  font-size: 11.5px;
  cursor: pointer;
}

.gal-pill:hover,
.gal-pill.active {
  border-color: var(--t-accent);
  background: var(--t-accent);
  color: var(--accent-ink);
}

/* ── 中央 Galgame 选项层 ── */
.gal-choices-overlay {
  position: relative;
  z-index: 8;
  margin: auto;
  width: min(560px, calc(100% - 32px));
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
}

.gal-choices-kicker {
  margin: 0 0 2px;
  text-align: center;
  font-family: var(--font-mono);
  font-size: 11.5px;
  letter-spacing: 0.08em;
  color: var(--accent-ink);
  text-shadow: 0 1px 6px color-mix(in srgb, var(--reader-night) 90%, transparent);
}

.gal-choice-btn {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 13px 18px;
  border-radius: var(--r-input);
  border: 1.5px solid color-mix(in srgb, var(--t-accent) 65%, var(--t-line));
  background: color-mix(in srgb, var(--t-bg) 88%, transparent);
  backdrop-filter: blur(12px);
  color: var(--t-ink);
  text-align: left;
  cursor: pointer;
  box-shadow: var(--shadow-lift);
  transition:
    transform var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out),
    background var(--t-fast) var(--ease-out);
}

.gal-choice-btn:hover {
  transform: translateY(-2px);
  border-color: var(--t-accent);
  background: var(--t-bg);
}

.gal-choice-num {
  font-family: var(--font-mono);
  font-size: 15px;
  font-weight: 700;
  color: var(--t-accent);
  flex-shrink: 0;
}

.gal-choice-texts {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.gal-choice-texts strong {
  font-size: 15px;
  line-height: 1.4;
}

.gal-choice-texts small {
  font-size: 12.5px;
  color: var(--t-soft);
}

/* ── 底部磨砂对话框 ── */
.gal-dialog-wrap {
  position: relative;
  z-index: 6;
  flex-shrink: 0;
  width: min(920px, calc(100% - 28px));
  margin: 0 auto 12px;
  transition: opacity 0.25s var(--ease-out);
}

.gal-dialog-box {
  position: relative;
  padding: 16px 20px 10px;
  min-height: 112px;
  max-height: 196px;
  border-radius: var(--r-card);
  border: 1.5px solid
    color-mix(
      in srgb,
      color-mix(in srgb, var(--t-accent) 42%, var(--t-line)) var(--terra-gal-alpha, 86%),
      transparent
    );
  background: color-mix(in srgb, var(--t-bg) var(--terra-gal-alpha, 86%), transparent);
  backdrop-filter: blur(var(--terra-gal-blur, 14px));
  box-shadow: var(--shadow-lift);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 9px;
  transition:
    background 0.16s var(--ease-out),
    border-color 0.16s var(--ease-out);
}

.gal-dialog-box.is-glass-light {
  box-shadow: none;
}

.gal-dialog-box.is-glass-light .gal-primary-line,
.gal-dialog-box.is-glass-light .gal-second-line,
.gal-dialog-box.is-glass-light .gal-next-indicator {
  color: var(--accent-ink);
  text-shadow:
    0 1px 3px color-mix(in srgb, var(--reader-night) 96%, transparent),
    0 0 10px color-mix(in srgb, var(--reader-night) 90%, transparent);
}

.gal-dialog-box.is-narration {
  border-style: dashed;
  border-color: color-mix(in srgb, var(--t-line) 85%, transparent);
}

.gal-nameplate {
  position: absolute;
  top: -16px;
  left: 20px;
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 3px 15px;
  border-radius: var(--r-pill);
  border: 1px solid var(--t-accent);
  background: var(--t-accent);
  color: var(--accent-ink);
  box-shadow: var(--shadow);
  font-size: 13.5px;
}

.gal-nameplate strong {
  font-family: var(--font-display);
  letter-spacing: 0.04em;
}

.gal-nameplate span {
  font-size: 11.5px;
  opacity: 0.88;
}

.gal-text-area {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 2px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}

.gal-text-area.gal-layout-side {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
  align-items: start;
}

.gal-primary-line {
  margin: 0;
  font-size: calc(var(--terra-font-size, 15px) + 2px);
  line-height: 1.65;
  color: var(--t-ink);
  font-weight: 500;
}

.gal-second-line {
  margin: 0;
  font-size: var(--terra-font-size, 15px);
  line-height: 1.6;
  color: var(--t-soft);
}

.gal-reveal-hint {
  display: inline-block;
  align-self: flex-start;
  padding: 2px 10px;
  border-radius: var(--r-pill);
  border: 1px dashed var(--t-line);
  font-size: 11.5px;
  color: var(--t-soft);
}

.gal-box-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  padding-top: 8px;
  border-top: 1px dashed color-mix(in srgb, var(--t-line) 75%, transparent);
}

.gal-foot-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.gal-mini-btn {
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

.gal-mini-btn:hover:not(:disabled) {
  border-color: var(--t-accent);
  color: var(--t-accent);
}

.gal-mini-btn.is-accent {
  background: var(--t-accent);
  border-color: var(--t-accent);
  color: var(--accent-ink);
}

.gal-mini-btn.is-accent:hover {
  color: var(--accent-ink);
  filter: brightness(1.06);
}

.gal-mini-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.gal-next-indicator {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--t-soft);
}

.gal-caret {
  font-style: normal;
  color: var(--t-accent);
  animation: gal-bob 1.1s ease-in-out infinite;
}

@keyframes gal-bob {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(3px);
  }
}

.gal-restore-tip {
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

.log-dialog {
  width: min(640px, 100%);
  height: min(560px, 88%);
  border-radius: var(--r-card);
  border: 1px solid var(--t-line);
  background: var(--t-bg);
  box-shadow: var(--shadow-lift);
  display: flex;
  flex-direction: column;
  overflow: hidden;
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

@media (max-width: 720px) {
  .terra-bar {
    padding: 7px 10px;
    gap: 8px;
    flex-wrap: nowrap;
  }

  .bar-left {
    flex-shrink: 0;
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
  .gal-hud-actions::-webkit-scrollbar {
    display: none;
  }

  .gal-hud-top {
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

  .gal-scene-tag {
    padding: 3px 9px;
    font-size: 11px;
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .gal-hud-actions {
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    gap: 5px;
    padding-bottom: 2px;
  }

  .gal-hud-actions > :first-child {
    margin-left: 0;
  }

  .jp-sub-status {
    display: none;
  }

  .gal-dialog-box {
    padding: 14px 12px 10px;
    min-height: 116px;
    max-height: 232px;
    gap: 6px;
  }

  .gal-pill {
    flex-shrink: 0;
    white-space: nowrap;
    padding: 4px 8px;
    font-size: 11px;
  }

  .gal-audio-popover {
    width: min(240px, calc(100% - 8px));
    right: 0;
    top: calc(100% + 6px);
  }

  .gal-sprite-stage {
    padding: 64px 4px 128px;
    gap: 2px;
  }

  .gal-sprite-slot {
    height: min(92%, 340px);
  }

  .gal-sprite-img {
    max-width: 78vw;
  }

  .gal-sprite-stage.is-dual .gal-sprite-img {
    max-width: 49vw;
  }

  .gal-sprite-stage.is-trio .gal-sprite-img {
    max-width: 34vw;
  }

  .gal-dialog-wrap {
    width: calc(100% - 14px);
    margin-bottom: max(8px, env(safe-area-inset-bottom));
  }

  .gal-text-area.gal-layout-side {
    grid-template-columns: 1fr;
    gap: 6px;
  }

  .gal-dialog-box {
    padding: 15px 13px 8px;
    min-height: 116px;
    max-height: 210px;
    gap: 6px;
  }

  .gal-nameplate {
    top: -13px;
    left: 12px;
    padding: 2px 11px;
    font-size: 12px;
  }

  .gal-primary-line {
    font-size: 14.5px;
    line-height: 1.55;
  }

  .gal-second-line {
    font-size: 12px;
    line-height: 1.45;
  }

  .gal-choices-overlay {
    width: calc(100% - 20px);
    padding: 10px;
  }
}

/* ── 罗德岛终端氛围：沉浸日语学习模式样式 ──────────────────── */
.t-btn.is-jp-hub {
  color: var(--t-ink);
  border-color: color-mix(in srgb, var(--bms-bpm, #f59e0b) 42%, var(--t-line));
}

.t-btn.is-jp-toggle.active,
.gal-pill.is-jp-pill.active {
  border-color: var(--bms-bpm, #f59e0b);
  background: color-mix(in srgb, var(--bms-bpm, #f59e0b) 22%, var(--t-surface));
  color: var(--bms-bpm, #f59e0b);
  font-weight: 600;
}

.t-count.is-jp-due {
  background: color-mix(in srgb, var(--bms-bpm, #f59e0b) 24%, transparent);
  color: var(--bms-bpm, #f59e0b);
}

.jp-subbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 5px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--bms-bpm, #f59e0b) 35%, var(--t-line));
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--bms-bpm, #f59e0b) 12%, var(--t-surface)),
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
  color: var(--bms-bpm, #f59e0b);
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

.is-toggleable-zh {
  cursor: pointer;
  border-radius: 6px;
  transition: background-color var(--t-fast) var(--ease-out);
}

.is-toggleable-zh:hover {
  background: color-mix(in srgb, var(--bms-bpm, #f59e0b) 10%, transparent);
}

.chap-item-diff {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--bms-bpm, #f59e0b);
  white-space: nowrap;
  flex-shrink: 0;
}
</style>
