<script setup lang="ts">
/**
 * 4K BMS 查谱与下落游玩器 —— 摸鱼分区第 7 页。
 *
 * 【视觉与风格】
 *   沿用「回声记录」的同人志暗场卡片语言：圆角胶囊分段切换、
 *   手写/展示字体标题、等宽字数据标尺、全部颜色从 tokens.css 读取
 *   （连 Canvas 四轨音符与判定线也走计算样式令牌）。
 *
 * 【站内红线】
 *   · 绝不自动播放音频：进入下落预览默认暂停，需用户点「播放」或按空格才开动。
 *   · 切离本页签、滑出摸鱼分区、或卸载组件时立刻停帧并暂停音频。
 *   · 1470 张谱面走 data-repo/bms/ 按需分片，536 首音频走方案 A1 双音频仓，
 *     并支持挂载本机 audio/ 目录零延迟游玩。
 */
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import {
  ArrowDownUp,
  Download,
  FolderInput,
  FolderOpen,
  Gamepad2,
  Maximize2,
  Minimize2,
  Music2,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  RotateCcw,
  Search,
  Volume2,
  X,
} from '@lucide/vue'
import { moyuActive, moyuTab } from '@/composables/useMoyuZone'
import { unlockStamp } from '@/composables/useStampBook'
import {
  loadBmsIndex,
  loadParsedChart,
  localAudioCount,
  pendingBmsFile,
  registerLocalAudioFiles,
  registerLocalChart,
  resolveChartAudio,
} from '@/composables/useBmsLibrary'
import {
  HOTKEY_ACTIONS,
  HOTKEY_LABELS,
  JUDGE_GOOD,
  JUDGE_GREAT,
  JUDGE_PERFECT,
  LANE_GAP,
  LANE_W,
  PAD_BOT,
  PAD_TOP,
  TPM,
  assignGamepad,
  assignHotkey,
  assignKeyboard,
  clamp,
  cloneDefaultBind,
  collectAutoHits,
  createGamepadState,
  createMinimapCache,
  drawHoverOverlay,
  drawMinimap,
  drawPreviewFrame,
  exportChartPng,
  fmtNum,
  fmtTime,
  fmtTimeMs,
  keyName,
  loadBind,
  maxPpmFor,
  padName,
  paintOverviewChart,
  pollGamepadEdges,
  readBmsPalette,
  saveBind,
  type BmsChart,
  type BmsChartMeta,
  type BmsDirection,
  type BmsHotkeyAction,
  type BmsHoverTarget,
  type BmsOverviewLayout,
  type BmsPlayState,
  type BmsThemePalette,
  type BmsViewMode,
  type MinimapCache,
} from '@/lib/bms'

/** 本页在 MOYU_TABS 里的下标，用来在切走页签时自动静音停帧 */
const BMS_TAB_INDEX = 6

/* ── DOM 引用 ───────────────────────────────────────────── */
const rootEl = ref<HTMLElement | null>(null)
const stageEl = ref<HTMLElement | null>(null)
const scrollWrapEl = ref<HTMLElement | null>(null)
const chartCanvasEl = ref<HTMLCanvasElement | null>(null)
const hoverCanvasEl = ref<HTMLCanvasElement | null>(null)
const minimapEl = ref<HTMLCanvasElement | null>(null)
const previewWrapEl = ref<HTMLElement | null>(null)
const previewCanvasEl = ref<HTMLCanvasElement | null>(null)
const listWrapEl = ref<HTMLElement | null>(null)
const fileInputEl = ref<HTMLInputElement | null>(null)
const audioFileInputEl = ref<HTMLInputElement | null>(null)
const audioDirInputEl = ref<HTMLInputElement | null>(null)

/* ── 曲库状态 & 虚拟滚动 ────────────────────────────────── */
const charts = shallowRef<BmsChartMeta[]>([])
const loadingIndex = ref(true)
const indexError = ref('')
const loadingChart = ref(false)
const activeChart = shallowRef<BmsChart | null>(null)
const curIndex = ref(-1)
let selectToken = 0

const searchQuery = ref('')
const diffFilter = ref<'ALL' | 'NM' | 'HD' | 'MX'>('ALL')
const starFilter = ref('ALL')

const starLevels = computed(() => {
  const set = new Set<number>()
  for (const c of charts.value) {
    if (c.level > 0) set.add(c.level)
  }
  return Array.from(set).sort((a, b) => a - b)
})

const filteredIndices = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const out: number[] = []
  const list = charts.value
  for (let i = 0; i < list.length; i++) {
    const c = list[i]!
    if (diffFilter.value !== 'ALL' && c.diff !== diffFilter.value) continue
    if (starFilter.value !== 'ALL' && String(c.level) !== starFilter.value) continue
    if (q && !`${c.title} ${c.artist} ${c.file}`.toLowerCase().includes(q)) continue
    out.push(i)
  }
  return out
})

/** 虚拟列表：1470 条只渲染视口内约 18~24 行，切筛选零卡顿 */
const ROW_H = 54
const listScrollTop = ref(0)
const listViewportH = ref(420)

const virtualRows = computed(() => {
  const total = filteredIndices.value.length
  const start = Math.max(0, Math.floor(listScrollTop.value / ROW_H) - 4)
  const visibleCount = Math.ceil(listViewportH.value / ROW_H) + 10
  const end = Math.min(total, start + visibleCount)
  const items: { chartIdx: number; top: number; meta: BmsChartMeta }[] = []
  for (let pos = start; pos < end; pos++) {
    const chartIdx = filteredIndices.value[pos]!
    items.push({ chartIdx, top: pos * ROW_H, meta: charts.value[chartIdx]! })
  }
  return items
})

const virtualTotalH = computed(() => filteredIndices.value.length * ROW_H)

function onListScroll() {
  if (listWrapEl.value) listScrollTop.value = listWrapEl.value.scrollTop
}

/* ── 视图 & 布局状态 ────────────────────────────────────── */
const mode = ref<BmsViewMode>('overview')
const dir = ref<BmsDirection>('down')
const fit = ref(true)
const ppm = ref(20)
const maxPpm = computed(() => maxPpmFor(activeChart.value))
const sidebarOpen = ref(true)
const isFullscreen = ref(false)
const draggingFile = ref(false)
const exporting = ref(false)
const statusText = ref('选中左侧曲目即可查谱或游玩；支持拖拽本地 .bms / 音频文件。')

let layout: BmsOverviewLayout | null = null
let hoverTarget: BmsHoverTarget | null = null
let minimapCache: MinimapCache | null = null
let paletteCache: BmsThemePalette | null = null
let ovHoverRaf = 0
let mmRaf = 0
let zoomRaf = 0
let zoomPending = 20
let zoomIdleTimer = 0
let resizeTimer = 0

function getPalette(refresh = false): BmsThemePalette {
  if (!paletteCache || refresh) {
    paletteCache = readBmsPalette(rootEl.value)
  }
  return paletteCache
}

/* ── 下落预览 & 手动游玩状态 ────────────────────────────── */
const play = reactive<BmsPlayState>({
  t: 0,
  playing: false,
  speed: 1,
  rate: 1,
  loopA: null,
  loopB: null,
  combo: 0,
  maxCombo: 0,
  flash: [],
  finished: false,
  manual: false,
  judge: { perfect: 0, great: 0, good: 0, miss: 0, score: 0 },
  lastJudge: null,
})

const loopInputA = ref('')
const loopInputB = ref('')

const activeLoopRange = computed(() => {
  const c = activeChart.value
  if (!c || play.loopA === null || play.loopB === null || play.loopB < play.loopA) return null
  const a = clamp(play.loopA, 1, c.measureCount)
  const b = clamp(play.loopB, a, c.measureCount)
  return {
    a,
    b,
    tStart: c.timeAtTick((a - 1) * TPM),
    tEnd: Math.min(c.totalTime, c.timeAtTick(b * TPM)),
  }
})

const seekProgress = ref(0)
const timeDisplay = ref('0:00 / 0:00')
let draggingSeek = false
let lastTs = 0
let previewRaf = 0
let previewW = 0
let previewH = 0

/* ── 按键绑定 & 手柄 ────────────────────────────────────── */
const bind = reactive(loadBind())
const bindModalOpen = ref(false)
const bindTarget = ref<number | null>(null)
const hotkeyTarget = ref<BmsHotkeyAction | null>(null)
const gp = createGamepadState()
const padConnected = ref(false)
const padInfoText = ref('')
const pressedTouch = reactive([false, false, false, false])

function refreshPadLabel() {
  padConnected.value = gp.connected
  padInfoText.value = gp.connected
    ? `已连接：${gp.id}${gp.mapping === 'standard' ? ' · 标准布局' : ' · 非标准布局'}`
    : '未检测到手柄 —— 先按一下手柄任意键激活（浏览器要求），再点「重设」。'
}

/* ── 音频控制（绝不自动播放）────────────────────────────── */
let audioEl: HTMLAudioElement | null = null
let audioObjUrl: string | null = null
const audioLoaded = ref(false)
const audioName = ref('')
const audioTriedKey = ref('')
let audioSyncedOnLoad = false
const audioStatus = ref('音频：待机')
const audioVolume = ref(80)
const audioOffset = ref(0)

function ensureAudioEl(): HTMLAudioElement {
  if (!audioEl) {
    const a = document.createElement('audio')
    a.preload = 'metadata'
    a.crossOrigin = 'anonymous'
    a.addEventListener('error', () => {
      audioLoaded.value = false
      audioStatus.value = audioName.value
        ? '音频：未找到（可挂本地音频目录或加载单曲）'
        : '音频：本曲无音频包'
    })
    a.addEventListener('canplay', () => {
      audioLoaded.value = true
      audioStatus.value = `音频：${audioName.value}`
      if (mode.value === 'preview' && !audioSyncedOnLoad) {
        audioSyncedOnLoad = true
        syncAudio(true)
      }
    })
    audioEl = a
  }
  return audioEl
}

function releaseAudioUrl() {
  if (audioObjUrl) {
    URL.revokeObjectURL(audioObjUrl)
    audioObjUrl = null
  }
}

function loadAudioForCurrent(forceReload = false) {
  const chart = activeChart.value
  if (!chart) return
  const resolved = resolveChartAudio(chart)
  const key = `${resolved.kind}:${resolved.name}:${resolved.url ?? ''}`
  if (!forceReload && audioTriedKey.value === key && audioLoaded.value) {
    syncAudio(true)
    return
  }

  const a = ensureAudioEl()
  a.pause()
  releaseAudioUrl()
  audioLoaded.value = false
  audioSyncedOnLoad = false
  audioName.value = resolved.name
  audioTriedKey.value = key

  if (resolved.kind === 'none') {
    a.removeAttribute('src')
    audioStatus.value =
      chart.meta?.audioSource === '' && !resolved.name
        ? '音频：本曲无官方音频包'
        : '音频：未配置（点「挂目录」或「加载音频」）'
    return
  }

  if (resolved.kind === 'local' && resolved.file) {
    audioObjUrl = URL.createObjectURL(resolved.file)
    a.src = audioObjUrl
    audioStatus.value = `本地音频：加载中… ${resolved.name}`
  } else if (resolved.kind === 'remote' && resolved.url) {
    a.src = resolved.url
    audioStatus.value = `音频加载中… ${resolved.name}`
  }
  a.volume = audioVolume.value / 100
  a.load()
}

function openSingleAudioFile(file: File) {
  const a = ensureAudioEl()
  a.pause()
  releaseAudioUrl()
  audioObjUrl = URL.createObjectURL(file)
  audioName.value = file.name
  audioTriedKey.value = `single:${file.name}:${file.size}`
  audioLoaded.value = false
  audioSyncedOnLoad = false
  a.src = audioObjUrl
  a.volume = audioVolume.value / 100
  a.load()
  audioStatus.value = `本地音频：${file.name}`
  statusText.value = `已载入音频文件：${file.name}`
}

function applyAudioPlaybackRate(a: HTMLAudioElement) {
  const r = clamp(play.rate, 0.25, 2)
  if (Math.abs(a.playbackRate - r) > 0.005) a.playbackRate = r
  // 变速不变调：0.5× / 0.75× 慢练时不变成怪声低音
  const ext = a as unknown as Record<string, unknown>
  if ('preservesPitch' in ext) ext.preservesPitch = true
  else if ('webkitPreservesPitch' in ext) ext.webkitPreservesPitch = true
}

function syncAudio(force = false) {
  const a = audioEl
  if (!a || !audioLoaded.value || a.readyState < 2) return
  const v = audioVolume.value / 100
  if (Math.abs(a.volume - v) > 0.01) a.volume = v
  applyAudioPlaybackRate(a)
  if (play.playing && !play.finished && mode.value === 'preview') {
    if (a.paused) a.play().catch(() => {})
  } else if (!a.paused) {
    a.pause()
  }
  if (force) {
    try {
      a.currentTime = Math.max(0, play.t - audioOffset.value / 1000)
    } catch {
      /* 音频未就绪时忽略 seek */
    }
  }
}

function setPlaybackRate(r: number) {
  play.rate = r
  if (audioEl) applyAudioPlaybackRate(audioEl)
  statusText.value =
    r === 1
      ? '曲速已恢复 1× 原速。'
      : `曲速已设为 ${r}×（音频与音符下落同步放慢/加速，变速不变调；可搭配「流速」调节音符间距）。`
  if (mode.value === 'preview') renderPreviewOnce()
}

/* ── A-B 小节区间循环练癖器 ─────────────────────────────── */

function applyLoopInputs() {
  const c = activeChart.value
  if (!c) return
  const a = parseInt(loopInputA.value, 10)
  const b = parseInt(loopInputB.value, 10)
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    play.loopA = null
    play.loopB = null
    requestMinimapPaint()
    return
  }
  const sa = clamp(Math.min(a, b), 1, c.measureCount)
  const sb = clamp(Math.max(a, b), sa, c.measureCount)
  play.loopA = sa
  play.loopB = sb
  loopInputA.value = String(sa)
  loopInputB.value = String(sb)
  const tStart = c.timeAtTick((sa - 1) * TPM)
  if (mode.value === 'preview' && (play.t < tStart || play.t > c.timeAtTick(sb * TPM))) {
    seekTo(tStart)
    renderPreviewOnce()
  }
  requestMinimapPaint()
  statusText.value = `已开启区间循环练谱：第 ${sa} ~ ${sb} 小节（到达第 ${sb} 小节末自动跳回重练）`
}

function markLoopPoint(which: 'A' | 'B') {
  const c = activeChart.value
  if (!c) return
  const curMeas = clamp(Math.floor(c.tickAtTime(play.t) / TPM) + 1, 1, c.measureCount)
  if (which === 'A') {
    loopInputA.value = String(curMeas)
    if (!loopInputB.value || Number(loopInputB.value) < curMeas) {
      loopInputB.value = String(Math.min(c.measureCount, curMeas + 4))
    }
  } else {
    loopInputB.value = String(curMeas)
    if (!loopInputA.value || Number(loopInputA.value) > curMeas) {
      loopInputA.value = String(Math.max(1, curMeas - 4))
    }
  }
  applyLoopInputs()
}

function clearLoopRange() {
  play.loopA = null
  play.loopB = null
  loopInputA.value = ''
  loopInputB.value = ''
  requestMinimapPaint()
  if (mode.value === 'preview') renderPreviewOnce()
  statusText.value = '已关闭 A–B 区间循环。'
}

function resetLoopWindowNotes(tStart: number, tEnd: number) {
  const c = activeChart.value
  if (!c) return
  for (const lane of c.lanes) {
    for (const note of lane.notes) {
      if (note.time >= tStart - 0.02 && note.time <= tEnd + 0.02) {
        note.state = 0
      }
    }
  }
}

/* ── 挂载本地 audio/ 目录（File System Access API + 回退） ── */

interface DirHandleLike {
  values: () => AsyncIterable<{ kind: string; getFile?: () => Promise<File> }>
}

async function mountAudioFolder() {
  const win = window as Window & { showDirectoryPicker?: () => Promise<DirHandleLike> }
  if (typeof win.showDirectoryPicker === 'function') {
    try {
      const handle = await win.showDirectoryPicker()
      const files: File[] = []
      for await (const entry of handle.values()) {
        if (entry.kind === 'file' && typeof entry.getFile === 'function') {
          files.push(await entry.getFile())
        }
      }
      const added = registerLocalAudioFiles(files)
      statusText.value =
        added > 0
          ? `已挂载本地音频目录：共 ${localAudioCount.value} 首（本次新增 ${added} 首），零延迟直读。`
          : '所选目录里没有找到 .ogg / .mp3 / .wav 音频文件。'
      if (added > 0 && mode.value === 'preview') loadAudioForCurrent(true)
      return
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
    }
  }
  audioDirInputEl.value?.click()
}

function onAudioDirPicked(e: Event) {
  const input = e.target as HTMLInputElement
  if (!input.files?.length) return
  const added = registerLocalAudioFiles(Array.from(input.files))
  input.value = ''
  statusText.value =
    added > 0
      ? `已挂载本地音频目录：共 ${localAudioCount.value} 首（本次新增 ${added} 首）。`
      : '所选目录里没有找到音频文件。'
  if (added > 0 && mode.value === 'preview') loadAudioForCurrent(true)
}

/* ── 头部展示信息 ───────────────────────────────────────── */

const chartMetaSummary = computed(() => {
  const c = activeChart.value
  if (!c) return null
  const bpmSeq = c.segs.map((s) => fmtNum(s.bpm))
  const bpmText =
    bpmSeq.length > 4
      ? `${bpmSeq[0]}→…→${bpmSeq[bpmSeq.length - 1]} (${bpmSeq.length - 1}变速)`
      : bpmSeq.join('→')
  return {
    diff: c.meta?.diff || `${c.lanes.length}K`,
    level: c.meta?.level || Number(c.level) || 0,
    bpmText,
    notes: c.noteCount,
    longs: c.longCount,
    dur: fmtTime(c.totalTime),
    measures: c.measureCount,
    peakNps: c.peakNps,
  }
})

/* ── 总览绘制与交互 ─────────────────────────────────────── */

function hideHoverLayer() {
  if (hoverCanvasEl.value) hoverCanvasEl.value.style.display = 'none'
}

function requestHoverPaint() {
  if (ovHoverRaf) return
  ovHoverRaf = requestAnimationFrame(() => {
    ovHoverRaf = 0
    if (mode.value === 'overview' && hoverCanvasEl.value) {
      drawHoverOverlay(
        hoverCanvasEl.value,
        activeChart.value,
        hoverTarget,
        layout,
        ppm.value,
        getPalette(),
      )
    }
  })
}

function requestMinimapPaint() {
  if (mmRaf) return
  mmRaf = requestAnimationFrame(() => {
    mmRaf = 0
    if (mode.value === 'overview' && minimapEl.value && scrollWrapEl.value && minimapCache) {
      drawMinimap(
        minimapEl.value,
        minimapCache,
        activeChart.value,
        dir.value,
        scrollWrapEl.value,
        getPalette(),
        activeLoopRange.value,
      )
    }
  })
}

function layoutOverview(fast = false) {
  const chart = activeChart.value
  const canvas = chartCanvasEl.value
  const stage = stageEl.value
  const scrollWrap = scrollWrapEl.value
  if (!chart || !canvas || !stage || !scrollWrap || mode.value !== 'overview') return

  const palette = getPalette(true)
  const mmW = minimapEl.value?.clientWidth || 52
  const W = Math.max(260, stage.clientWidth - mmW)
  const stageH = Math.max(200, stage.clientHeight)
  const maxP = maxPpmFor(chart)

  if (fit.value) {
    ppm.value = clamp((stageH - PAD_TOP - PAD_BOT) / chart.measureCount, 3, 60)
  }
  ppm.value = clamp(ppm.value, 3, maxP)

  const H = Math.ceil(PAD_TOP + PAD_BOT + chart.measureCount * ppm.value)
  let dpr = Math.min(window.devicePixelRatio || 1, 2, 32000 / H)
  if (fast) dpr = Math.max(0.35, dpr * 0.5)

  const pw = Math.round(W * dpr)
  const ph = Math.round(H * dpr)
  if (canvas.width !== pw) canvas.width = pw
  if (canvas.height !== ph) canvas.height = ph
  canvas.style.width = `${W}px`
  canvas.style.height = `${H}px`

  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  layout = paintOverviewChart(ctx, W, H, dpr, chart, ppm.value, dir.value, palette)

  if (hoverCanvasEl.value) {
    drawHoverOverlay(hoverCanvasEl.value, chart, hoverTarget, layout, ppm.value, palette)
  }
  if (minimapEl.value && minimapCache) {
    drawMinimap(
      minimapEl.value,
      minimapCache,
      chart,
      dir.value,
      scrollWrap,
      palette,
      activeLoopRange.value,
    )
  }
}

function onChartMouseMove(e: MouseEvent) {
  const chart = activeChart.value
  const canvas = chartCanvasEl.value
  if (!chart || !canvas || mode.value !== 'overview' || !layout) return

  const rect = canvas.getBoundingClientRect()
  const x = e.clientX - rect.left
  const y = e.clientY - rect.top
  const li = Math.floor((x - layout.laneX) / (LANE_W + LANE_GAP))
  const localX = x - layout.laneX - li * (LANE_W + LANE_GAP)

  if (li < 0 || li >= chart.lanes.length || localX > LANE_W) {
    // 修复原版 bug：移出轨道仅隐藏独立叠加层，不重绘整张大画布
    if (hoverTarget) {
      hoverTarget = null
      hideHoverLayer()
    }
    return
  }

  const tick =
    dir.value === 'up'
      ? (chart.measureCount - (y - PAD_TOP) / ppm.value) * TPM
      : ((y - PAD_TOP) / ppm.value) * TPM
  const tol = Math.max((10 / ppm.value) * TPM, 4)
  let best = null as (typeof chart.lanes)[number]['notes'][number] | null
  let bestD = Infinity

  for (const note of chart.lanes[li]!.notes) {
    let d: number
    if (note.end > 0) {
      d =
        tick >= note.tick - tol && tick <= note.end + tol
          ? 0
          : Math.min(Math.abs(tick - note.tick), Math.abs(tick - note.end))
    } else {
      d = Math.abs(tick - note.tick)
    }
    if (d < bestD) {
      bestD = d
      best = note
    }
  }

  let nextHover: BmsHoverTarget | null = null
  if (best && bestD <= tol) {
    nextHover = { lane: li, note: best }
    const m = Math.floor(best.tick / TPM) + 1
    const beat = (best.tick % TPM) / 48 + 1
    const kind =
      best.end > 0
        ? `长条 ${Math.round(best.end - best.tick)} tick（${best.endTime.toFixed(2)}s 结束）`
        : '单点'
    statusText.value = `第 ${m} 小节 · 第 ${beat.toFixed(2)} 拍 · 轨道 ${li + 1}（频道 ${chart.lanes[li]!.ch}）· ${kind} · ${fmtTimeMs(best.time)}`
  }

  const changed =
    Boolean(nextHover) !== Boolean(hoverTarget) ||
    Boolean(
      nextHover &&
      hoverTarget &&
      (nextHover.lane !== hoverTarget.lane || nextHover.note !== hoverTarget.note),
    )
  hoverTarget = nextHover
  if (changed) requestHoverPaint()
}

function onChartMouseLeave() {
  if (hoverTarget) {
    hoverTarget = null
    hideHoverLayer()
  }
}

function onChartPointerDown(e: PointerEvent) {
  if (e.pointerType === 'touch' && mode.value === 'overview') {
    onChartMouseMove(e)
  }
}

function minimapJump(clientY: number) {
  const mm = minimapEl.value
  const sw = scrollWrapEl.value
  if (!activeChart.value || mode.value !== 'overview' || !mm || !sw) return
  const rect = mm.getBoundingClientRect()
  const y = clientY - rect.top
  const top = 10
  const H2 = Math.max(1, rect.height - 20)
  let ratio = clamp((y - top) / H2, 0, 1)
  if (dir.value === 'up') ratio = 1 - ratio
  const sh = sw.scrollHeight
  const ch = sw.clientHeight
  if (sh > ch + 2) sw.scrollTop = clamp(ratio * sh - ch / 2, 0, sh - ch)
}

function onMinimapPointerDown(e: PointerEvent) {
  e.preventDefault()
  minimapJump(e.clientY)
  const move = (ev: PointerEvent) => minimapJump(ev.clientY)
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function onZoomInput(e: Event) {
  fit.value = false
  zoomPending = Number((e.target as HTMLInputElement).value)
  ppm.value = zoomPending
  if (!zoomRaf) {
    zoomRaf = requestAnimationFrame(() => {
      zoomRaf = 0
      ppm.value = zoomPending
      layoutOverview(true)
    })
  }
  window.clearTimeout(zoomIdleTimer)
  zoomIdleTimer = window.setTimeout(() => layoutOverview(false), 160)
}

function fitOverview() {
  fit.value = true
  if (scrollWrapEl.value) {
    scrollWrapEl.value.scrollTop = dir.value === 'up' ? scrollWrapEl.value.scrollHeight : 0
  }
  layoutOverview(false)
}

function toggleDirection() {
  dir.value = dir.value === 'down' ? 'up' : 'down'
  layoutOverview(false)
  if (scrollWrapEl.value) {
    scrollWrapEl.value.scrollTop = dir.value === 'up' ? scrollWrapEl.value.scrollHeight : 0
  }
  requestMinimapPaint()
}

/* ── 下落预览 & 手动游玩引擎 ────────────────────────────── */

function resizePreview() {
  const wrap = previewWrapEl.value
  const canvas = previewCanvasEl.value
  if (!wrap || !canvas) return
  const W = Math.max(200, wrap.clientWidth)
  const H = Math.max(200, wrap.clientHeight)
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.round(W * dpr)
  canvas.height = Math.round(H * dpr)
  const ctx = canvas.getContext('2d')
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0)
  previewW = W
  previewH = H
}

function stopPreviewLoop() {
  play.playing = false
  if (audioEl && !audioEl.paused) audioEl.pause()
  if (previewRaf) {
    cancelAnimationFrame(previewRaf)
    previewRaf = 0
  }
}

function resetPlayState() {
  play.t = 0
  play.combo = 0
  play.maxCombo = 0
  play.flash = []
  play.finished = false
  play.judge = { perfect: 0, great: 0, good: 0, miss: 0, score: 0 }
  play.lastJudge = null
  seekProgress.value = 0
  if (audioEl && audioLoaded.value) {
    try {
      audioEl.currentTime = Math.max(0, -audioOffset.value / 1000)
    } catch {
      /* ignore */
    }
  }
  if (activeChart.value) {
    for (const lane of activeChart.value.lanes) {
      for (const note of lane.notes) note.state = 0
    }
    timeDisplay.value = `0:00 / ${fmtTime(activeChart.value.totalTime)}`
  }
}

function seekTo(t: number) {
  const chart = activeChart.value
  if (!chart) return
  play.t = clamp(t, 0, chart.totalTime)
  play.finished = false
  play.lastJudge = null
  if (audioEl && audioLoaded.value) {
    try {
      audioEl.currentTime = Math.max(0, play.t - audioOffset.value / 1000)
    } catch {
      /* ignore */
    }
  }
  for (const lane of chart.lanes) {
    for (const note of lane.notes) {
      note.state = play.manual && note.time < play.t - JUDGE_GOOD ? 'skip' : 0
    }
  }
}

function manualPress(laneIdx: number) {
  if (mode.value !== 'preview' || !play.manual || !play.playing || play.finished) return
  const chart = activeChart.value
  const lane = chart?.lanes[laneIdx]
  if (!lane) return

  // 按当前曲速倍率折算真实反应窗口（保证 0.5× 慢练时依然是 ±45/90/160ms 真实手感）
  const rateScale = clamp(play.rate, 0.25, 2)
  const wGood = JUDGE_GOOD * rateScale
  const wGreat = JUDGE_GREAT * rateScale
  const wPerf = JUDGE_PERFECT * rateScale

  let best = null as (typeof lane.notes)[number] | null
  let bestD = Infinity
  for (const note of lane.notes) {
    if (note.state) continue
    const d = note.time - play.t
    if (d < -wGood) continue
    if (d > wGood) break
    if (Math.abs(d) < bestD) {
      bestD = Math.abs(d)
      best = note
    }
  }
  if (!best) return

  best.state = 'hit'
  let jd: 'PERFECT' | 'GREAT' | 'GOOD'
  let add: number
  if (bestD <= wPerf) {
    jd = 'PERFECT'
    play.judge.perfect++
    add = 1000
  } else if (bestD <= wGreat) {
    jd = 'GREAT'
    play.judge.great++
    add = 700
  } else {
    jd = 'GOOD'
    play.judge.good++
    add = 400
  }
  play.judge.score += add
  play.combo++
  play.maxCombo = Math.max(play.maxCombo, play.combo)
  play.flash[laneIdx] = performance.now()
  play.lastJudge = { text: jd, ts: performance.now(), lane: laneIdx }
}

function checkManualMisses() {
  const chart = activeChart.value
  if (!chart) return
  const wGood = JUDGE_GOOD * clamp(play.rate, 0.25, 2)
  for (let i = 0; i < chart.lanes.length; i++) {
    for (const note of chart.lanes[i]!.notes) {
      if (note.state) continue
      if (play.t > note.time + wGood) {
        note.state = 'miss'
        play.judge.miss++
        play.combo = 0
        play.lastJudge = { text: 'MISS', ts: performance.now(), lane: i }
      }
    }
  }
}

function renderPreviewOnce() {
  const chart = activeChart.value
  const canvas = previewCanvasEl.value
  if (!chart || !canvas || mode.value !== 'preview') return
  const pctx = canvas.getContext('2d')
  if (!pctx) return

  drawPreviewFrame(
    pctx,
    previewW || canvas.clientWidth,
    previewH || canvas.clientHeight,
    chart,
    play,
    bind,
    (b) => padName(b, gp.mapping),
    keyName,
    getPalette(),
  )

  const prog = chart.totalTime > 0 ? clamp(play.t / chart.totalTime, 0, 1) : 0
  timeDisplay.value = `${fmtTime(play.t)} / ${fmtTime(chart.totalTime)}`
  if (!draggingSeek) seekProgress.value = Math.round(prog * 1000)
}

function loopPreview() {
  if (mode.value !== 'preview') {
    previewRaf = 0
    return
  }
  const now = performance.now()
  let dt = (now - lastTs) / 1000
  lastTs = now
  if (dt > 0.1) dt = 0.1

  const { changedConnection, edges } = pollGamepadEdges(gp)
  if (changedConnection) refreshPadLabel()
  if (edges.length) {
    if (bindTarget.value !== null) {
      const note = assignGamepad(bind, bindTarget.value, edges[0]!)
      statusText.value = `轨道 ${bindTarget.value + 1} ← 手柄 ${padName(edges[0]!, gp.mapping)}${note}`
      bindTarget.value = null
    } else if (play.manual && play.playing && activeChart.value && !bindModalOpen.value) {
      const n = Math.min(4, activeChart.value.lanes.length)
      for (let lane = 0; lane < n; lane++) {
        if (edges.includes(bind.gamepad[lane]!)) manualPress(lane)
      }
    }
  }

  if (play.playing && activeChart.value) {
    const prev = play.t
    const a = audioEl
    const useAudioClock =
      audioLoaded.value &&
      a &&
      a.readyState >= 2 &&
      !a.paused &&
      !a.ended &&
      (!a.duration || a.currentTime < a.duration - 0.05)

    if (useAudioClock) {
      applyAudioPlaybackRate(a)
      play.t = Math.min(a.currentTime + audioOffset.value / 1000, activeChart.value.totalTime)
    } else {
      // 无音频时按 play.rate 同步推进谱面时钟，保证慢速模式下落与节拍真正变慢
      play.t += dt * play.rate
    }

    // A-B 小节区间循环：到达终点自动无缝跳回起点重练
    const lr = activeLoopRange.value
    if (lr && lr.tEnd > lr.tStart + 0.2 && play.t >= lr.tEnd) {
      play.t = lr.tStart
      resetLoopWindowNotes(lr.tStart, lr.tEnd)
      syncAudio(true)
      renderPreviewOnce()
      previewRaf = requestAnimationFrame(loopPreview)
      return
    }

    if (play.t >= activeChart.value.totalTime) {
      play.t = activeChart.value.totalTime
      play.playing = false
      play.finished = true
    }

    if (play.manual) {
      checkManualMisses()
    } else {
      const hits = collectAutoHits(activeChart.value, prev, play.t)
      const hitNow = performance.now()
      for (const h of hits) {
        play.flash[h.lane] = hitNow
        play.combo++
        play.maxCombo = Math.max(play.maxCombo, play.combo)
      }
    }
  }

  syncAudio(false)
  renderPreviewOnce()

  // 暂停且无弹窗捕获手柄时不再空转 rAF，省电
  if (play.playing || bindModalOpen.value) {
    previewRaf = requestAnimationFrame(loopPreview)
  } else {
    previewRaf = 0
  }
}

function ensurePreviewRunning() {
  lastTs = performance.now()
  if (!previewRaf) previewRaf = requestAnimationFrame(loopPreview)
}

function togglePlay() {
  if (mode.value !== 'preview' || !activeChart.value) return
  if (play.finished) {
    resetPlayState()
    play.playing = true
  } else {
    play.playing = !play.playing
  }
  syncAudio(play.playing)
  statusText.value = play.playing
    ? `正在${play.manual ? '手动游玩' : '自动演示'}：${activeChart.value.title}`
    : `已暂停：${activeChart.value.title}`
  if (play.playing) ensurePreviewRunning()
  else renderPreviewOnce()
}

function restartPreview() {
  if (mode.value !== 'preview' || !activeChart.value) return
  resetPlayState()
  play.playing = true
  syncAudio(true)
  statusText.value = `已重播（${play.manual ? '手动游玩' : '自动演示'}）：${activeChart.value.title}`
  ensurePreviewRunning()
}

function setPlayManual(manual: boolean) {
  if (mode.value !== 'preview' || !activeChart.value) return
  play.manual = manual
  resetPlayState()
  // 切换模式后先暂停等待点击/空格，避免未准备好就掉音符或自动发声
  play.playing = false
  syncAudio(true)
  if (manual) {
    const kb = bind.keyboard.map(keyName).join(' / ')
    const gpNames = bind.gamepad.map((b) => padName(b, gp.mapping)).join(' / ')
    statusText.value = `手动游玩就绪：键盘 ${kb}，手柄 ${gpNames}（点「播放」或按空格开始，长条只需打头）`
  } else {
    statusText.value = '自动演示就绪：点「播放」或按空格开始。'
  }
  renderPreviewOnce()
}

function switchMode(next: BmsViewMode) {
  if (mode.value === next) return
  mode.value = next
  if (next === 'preview') {
    unlockStamp('bms-first')
    stopPreviewLoop()
    play.manual = false
    resetPlayState()
    hideHoverLayer()
    void nextTick(() => {
      resizePreview()
      refreshPadLabel()
      loadAudioForCurrent()
      renderPreviewOnce()
      statusText.value = '已进入下落预览（默认静音待机）：点「播放」或按空格开始下落。'
    })
  } else {
    stopPreviewLoop()
    bindModalOpen.value = false
    void nextTick(() => layoutOverview(false))
  }
}

function onSeekInput(e: Event) {
  const chart = activeChart.value
  if (!chart) return
  draggingSeek = true
  const val = Number((e.target as HTMLInputElement).value)
  seekProgress.value = val
  seekTo((val / 1000) * chart.totalTime)
  renderPreviewOnce()
}

function onSeekChange() {
  draggingSeek = false
  lastTs = performance.now()
}

function onVolumeInput(e: Event) {
  audioVolume.value = Number((e.target as HTMLInputElement).value)
  if (audioEl) audioEl.volume = audioVolume.value / 100
}

function onOffsetInput(e: Event) {
  audioOffset.value = Number((e.target as HTMLInputElement).value)
  syncAudio(true)
}

/* ── 选歌 & 导出 PNG & 打开本地文件 ─────────────────────── */

async function selectChart(index: number) {
  if (!charts.value.length) return
  const safeIdx = clamp(index, 0, charts.value.length - 1)
  const token = ++selectToken
  const prev = curIndex.value

  stopPreviewLoop()
  bindModalOpen.value = false
  play.manual = false
  curIndex.value = safeIdx
  loadingChart.value = true
  statusText.value = '正在加载谱面分片…'

  try {
    const meta = charts.value[safeIdx]!
    const chart = await loadParsedChart(meta)
    if (token !== selectToken) return
    activeChart.value = chart
    fit.value = true
    hoverTarget = null
    play.loopA = null
    play.loopB = null
    loopInputA.value = ''
    loopInputB.value = ''
    mode.value = 'overview'
    resetPlayState()
    await nextTick()
    layoutOverview(false)
    if (scrollWrapEl.value) {
      scrollWrapEl.value.scrollTop = dir.value === 'up' ? scrollWrapEl.value.scrollHeight : 0
    }
    requestMinimapPaint()
    if (window.innerWidth < 860) sidebarOpen.value = false
    statusText.value = `已载入：${chart.title}（${chart.noteCount} 音符 · ${chart.longCount} 长条）。悬停音符查看明细，点右侧缩略图跳转。`
  } catch (err) {
    if (token === selectToken) {
      curIndex.value = prev
      statusText.value = `谱面加载失败：${err instanceof Error ? err.message : String(err)}`
    }
  } finally {
    if (token === selectToken) loadingChart.value = false
  }
}

async function handleExportPng() {
  const chart = activeChart.value
  if (!chart || exporting.value) return
  exporting.value = true
  statusText.value = '正在生成查谱图 PNG（优先联网导出，失败自动回退本地）…'
  try {
    const lv = String(chart.meta?.level || chart.level || '?')
    const { filename, mode: exportMode } = await exportChartPng(chart, lv, true)
    statusText.value =
      exportMode === 'online'
        ? `已联网导出查谱长条图：${filename}`
        : `已本地绘制并导出查谱图：${filename}`
  } catch (err) {
    statusText.value = `导出失败：${err instanceof Error ? err.message : String(err)}`
  } finally {
    exporting.value = false
  }
}

function handleLocalBmsFiles(fileList: FileList | File[]) {
  const files = Array.from(fileList)
  const audio = files.find((f) => /\.(ogg|mp3|wav|m4a|flac|webm)$/i.test(f.name))
  if (audio) {
    openSingleAudioFile(audio)
    return
  }
  const bmsFile = files.find((f) => /\.(bms|bme|bml|pms|txt)$/i.test(f.name) || f.size > 0)
  if (!bmsFile) return

  const reader = new FileReader()
  reader.onload = () => {
    const text = String(reader.result || '')
    const { meta, chart } = registerLocalChart(text, bmsFile.name)
    charts.value = [...charts.value, meta]
    const idx = charts.value.length - 1
    stopPreviewLoop()
    curIndex.value = idx
    activeChart.value = chart
    fit.value = true
    hoverTarget = null
    play.loopA = null
    play.loopB = null
    loopInputA.value = ''
    loopInputB.value = ''
    mode.value = 'overview'
    resetPlayState()
    void nextTick(() => {
      layoutOverview(false)
      if (scrollWrapEl.value) scrollWrapEl.value.scrollTop = 0
      requestMinimapPaint()
    })
    statusText.value = `已打开本地谱面：${bmsFile.name}（${chart.noteCount} 音符，${chart.longCount} 长条）`
  }
  reader.readAsText(bmsFile, 'utf-8')
}

function onPickBmsFile(e: Event) {
  const input = e.target as HTMLInputElement
  if (input.files?.length) handleLocalBmsFiles(input.files)
  input.value = ''
}

function onPickAudioFile(e: Event) {
  const input = e.target as HTMLInputElement
  if (input.files?.[0]) openSingleAudioFile(input.files[0])
  input.value = ''
}

function onDropFiles(e: DragEvent) {
  draggingFile.value = false
  if (e.dataTransfer?.files?.length) handleLocalBmsFiles(e.dataTransfer.files)
}

/* ── 全屏切换（桌面保持宽屏，不强锁竖屏）─────────────────── */

function syncFullscreen() {
  if (typeof document === 'undefined') return
  isFullscreen.value = document.fullscreenElement === rootEl.value
  window.setTimeout(() => {
    if (mode.value === 'overview') layoutOverview(false)
    else {
      resizePreview()
      renderPreviewOnce()
    }
    if (listWrapEl.value) listViewportH.value = listWrapEl.value.clientHeight || 420
  }, 60)
}

async function toggleFullscreen() {
  const el = rootEl.value
  if (!el || typeof document === 'undefined') return
  try {
    if (document.fullscreenElement === el) await document.exitFullscreen()
    else if (typeof el.requestFullscreen === 'function') await el.requestFullscreen()
  } catch {
    /* 浏览器拒绝全屏时静默忽略 */
  }
}

/* ── 键位弹窗与键盘事件 ─────────────────────────────────── */

function openBindModal() {
  bindTarget.value = null
  hotkeyTarget.value = null
  bindModalOpen.value = true
  refreshPadLabel()
  if (mode.value === 'preview') ensurePreviewRunning()
}

function closeBindModal() {
  bindTarget.value = null
  hotkeyTarget.value = null
  bindModalOpen.value = false
}

function resetBindings() {
  const def = cloneDefaultBind()
  bind.gamepad = def.gamepad
  bind.keyboard = def.keyboard
  bind.hotkeys = def.hotkeys
  saveBind(bind)
  bindTarget.value = null
  hotkeyTarget.value = null
  statusText.value = '已恢复默认绑定：轨道 D / F / J / K，快捷键 空格 / R / ← / → / M'
}

function onTouchLaneDown(lane: number, e: PointerEvent) {
  e.preventDefault()
  pressedTouch[lane] = true
  manualPress(lane)
}

function onTouchLaneUp(lane: number, e: PointerEvent) {
  e.preventDefault()
  pressedTouch[lane] = false
}

/** 只有当前位于摸鱼分区查谱页或全屏状态时才响应全局快捷键 */
function isViewerActive(): boolean {
  if (isFullscreen.value) return true
  return moyuActive.value && moyuTab.value === BMS_TAB_INDEX
}

function onKeydown(e: KeyboardEvent) {
  if (!isViewerActive()) return
  const target = e.target as HTMLElement | null
  if (target && /INPUT|TEXTAREA|SELECT/.test(target.tagName)) return

  if (hotkeyTarget.value) {
    e.preventDefault()
    if (e.code === 'Escape') {
      hotkeyTarget.value = null
      return
    }
    if (e.repeat) return
    const action = hotkeyTarget.value
    const note = assignHotkey(bind, action, e.code)
    hotkeyTarget.value = null
    statusText.value = `【${HOTKEY_LABELS[action]}】← ${keyName(e.code)}${note}`
    return
  }

  if (bindTarget.value !== null) {
    e.preventDefault()
    if (e.code === 'Escape') {
      bindTarget.value = null
      return
    }
    if (e.repeat) return
    const lane = bindTarget.value
    const note = assignKeyboard(bind, lane, e.code)
    bindTarget.value = null
    statusText.value = `轨道 ${lane + 1} ← 键盘 ${keyName(e.code)}${note}`
    return
  }

  if (bindModalOpen.value) {
    if (e.code === 'Escape') closeBindModal()
    return
  }

  if (mode.value === 'preview' && play.manual && play.playing && !e.repeat && activeChart.value) {
    const lane = bind.keyboard.indexOf(e.code)
    if (lane >= 0 && lane < Math.min(4, activeChart.value.lanes.length)) {
      e.preventDefault()
      manualPress(lane)
      return
    }
  }

  if (e.repeat) return
  const hk = bind.hotkeys
  if (e.code === hk.pause && mode.value === 'preview') {
    e.preventDefault()
    togglePlay()
    return
  }
  if (e.code === hk.restart && mode.value === 'preview') {
    e.preventDefault()
    restartPreview()
    return
  }
  if (e.code === hk.mode && mode.value === 'preview') {
    e.preventDefault()
    setPlayManual(!play.manual)
    return
  }
  if (e.code === hk.prev || e.code === hk.next) {
    const vis = filteredIndices.value
    if (!vis.length) return
    e.preventDefault()
    const pos = vis.indexOf(curIndex.value)
    const nextPos = clamp(pos < 0 ? 0 : pos + (e.code === hk.next ? 1 : -1), 0, vis.length - 1)
    void selectChart(vis[nextPos]!)
  }
}

/* ── 生命周期 & 离场自动停帧静音 ─────────────────────────── */

watch([moyuTab, moyuActive], ([tab, active]) => {
  if (isFullscreen.value) return
  if (tab !== BMS_TAB_INDEX || !active) {
    stopPreviewLoop()
  }
})

async function consumePendingBms() {
  const target = pendingBmsFile.value
  if (!target || !charts.value.length) return
  const norm = target.toLowerCase()
  const idx = charts.value.findIndex(
    (c) => c.file.toLowerCase() === norm || c.file.toLowerCase().replace(/\.bms$/, '') === norm,
  )
  pendingBmsFile.value = null
  if (idx >= 0) await selectChart(idx)
}

watch(pendingBmsFile, () => {
  void consumePendingBms()
})

watch(filteredIndices, () => {
  if (listWrapEl.value) {
    listWrapEl.value.scrollTop = 0
    listScrollTop.value = 0
  }
})

function onResize() {
  window.clearTimeout(resizeTimer)
  resizeTimer = window.setTimeout(() => {
    if (listWrapEl.value) listViewportH.value = listWrapEl.value.clientHeight || 420
    if (mode.value === 'overview') layoutOverview(false)
    else {
      resizePreview()
      renderPreviewOnce()
    }
  }, 80)
}

function onGamepadEvent() {
  pollGamepadEdges(gp)
  refreshPadLabel()
}

let themeObserver: MutationObserver | null = null

onMounted(async () => {
  minimapCache = createMinimapCache()
  sidebarOpen.value = window.innerWidth >= 860
  if (listWrapEl.value) listViewportH.value = listWrapEl.value.clientHeight || 420

  window.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onResize)
  window.addEventListener('gamepadconnected', onGamepadEvent)
  window.addEventListener('gamepaddisconnected', onGamepadEvent)
  document.addEventListener('fullscreenchange', syncFullscreen)

  // 切换主题 / 进出摸鱼区时刷新画布色板
  themeObserver = new MutationObserver(() => {
    paletteCache = null
    if (mode.value === 'overview') layoutOverview(false)
    else renderPreviewOnce()
  })
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-zone'],
  })

  try {
    const payload = await loadBmsIndex()
    charts.value = payload.charts
    loadingIndex.value = false
    if (payload.charts.length > 0) {
      if (pendingBmsFile.value) await consumePendingBms()
      else await selectChart(0)
    }
  } catch (err) {
    loadingIndex.value = false
    indexError.value = err instanceof Error ? err.message : '曲库索引加载失败'
    statusText.value = '曲库索引暂未就绪，可直接拖入本地 .bms 文件体验查谱与游玩。'
  }
})

onUnmounted(() => {
  stopPreviewLoop()
  releaseAudioUrl()
  themeObserver?.disconnect()
  if (ovHoverRaf) cancelAnimationFrame(ovHoverRaf)
  if (mmRaf) cancelAnimationFrame(mmRaf)
  if (zoomRaf) cancelAnimationFrame(zoomRaf)
  window.clearTimeout(zoomIdleTimer)
  window.clearTimeout(resizeTimer)
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('gamepadconnected', onGamepadEvent)
  window.removeEventListener('gamepaddisconnected', onGamepadEvent)
  document.removeEventListener('fullscreenchange', syncFullscreen)
})
</script>

<template>
  <div
    ref="rootEl"
    class="bms-viewer"
    :class="{ 'is-fullscreen': isFullscreen, 'is-dragging': draggingFile }"
    @dragenter.prevent="draggingFile = true"
    @dragover.prevent
    @dragleave.self="draggingFile = false"
    @drop.prevent="onDropFiles"
  >
    <!-- 左侧曲库列表（窄屏变为抽屉，桌面也可折叠给谱面让位） -->
    <aside class="bms-aside" :class="{ 'is-open': sidebarOpen }" aria-label="4K 谱面曲库">
      <div class="aside-head">
        <div>
          <p class="aside-kicker">DJMAX 4K · BMS</p>
          <p class="aside-count">{{ filteredIndices.length }} / {{ charts.length }} 张谱面</p>
        </div>
        <button
          type="button"
          class="icon-btn aside-close"
          aria-label="收起曲库列表"
          @click="sidebarOpen = false"
        >
          <X :size="15" :stroke-width="2" />
        </button>
      </div>

      <div class="aside-search">
        <Search :size="13" class="search-ico" aria-hidden="true" />
        <input
          v-model="searchQuery"
          type="search"
          class="search-input"
          placeholder="搜索曲名 / 曲师 / 文件名…"
          aria-label="搜索谱面"
        />
      </div>

      <div class="aside-filters">
        <div class="chip-row" role="group" aria-label="难度筛选">
          <button
            v-for="d in ['ALL', 'NM', 'HD', 'MX'] as const"
            :key="d"
            type="button"
            class="chip"
            :class="{ 'is-on': diffFilter === d }"
            @click="diffFilter = d"
          >
            {{ d === 'ALL' ? '全部' : d }}
          </button>
        </div>
        <select v-model="starFilter" class="star-select" aria-label="按星级筛选">
          <option value="ALL">全星级</option>
          <option v-for="lv in starLevels" :key="lv" :value="String(lv)">{{ lv }}★</option>
        </select>
      </div>

      <div ref="listWrapEl" class="aside-list" @scroll.passive="onListScroll">
        <div v-if="loadingIndex" class="list-empty">正在读取 4K 谱面索引…</div>
        <div v-else-if="indexError && !charts.length" class="list-empty">
          <p>{{ indexError }}</p>
          <p class="list-tip">把 .bms 拖进来也能直接查谱游玩</p>
        </div>
        <div v-else-if="!filteredIndices.length" class="list-empty">没有匹配的谱面</div>
        <div v-else class="virtual-spacer" :style="{ height: `${virtualTotalH}px` }">
          <button
            v-for="row in virtualRows"
            :key="row.meta.file"
            type="button"
            class="song-item"
            :class="{ 'is-active': row.chartIdx === curIndex }"
            :style="{ transform: `translateY(${row.top}px)` }"
            @click="void selectChart(row.chartIdx)"
          >
            <span class="song-top">
              <span class="song-title">{{ row.meta.title }}</span>
              <span v-if="row.meta.level" class="song-lv">{{ row.meta.level }}★</span>
              <span v-if="row.meta.diff" class="diff-badge" :class="`diff-${row.meta.diff}`">
                {{ row.meta.diff }}
              </span>
            </span>
            <span class="song-sub">
              {{ row.meta.artist || '—' }} · {{ row.meta.notes }} 键 · {{ fmtTime(row.meta.dur) }}
              <span v-if="!row.meta.audio && !row.meta.localText" class="no-audio-tag">无音</span>
            </span>
          </button>
        </div>
      </div>
    </aside>

    <!-- 窄屏遮罩 -->
    <div v-if="sidebarOpen" class="aside-mask" @click="sidebarOpen = false" />

    <!-- 右侧主工作区 -->
    <div class="bms-main">
      <!-- 顶部主栏 -->
      <header class="bms-topbar">
        <button
          type="button"
          class="icon-btn"
          :title="sidebarOpen ? '收起曲库' : '展开曲库'"
          :aria-label="sidebarOpen ? '收起曲库' : '展开曲库'"
          @click="sidebarOpen = !sidebarOpen"
        >
          <PanelLeftClose v-if="sidebarOpen" :size="15" />
          <PanelLeftOpen v-else :size="15" />
        </button>

        <div class="song-head">
          <div class="song-head-line">
            <h3 class="cur-title">{{ activeChart?.title || '4K BMS 查谱台' }}</h3>
            <span
              v-if="chartMetaSummary"
              class="diff-badge"
              :class="`diff-${chartMetaSummary.diff}`"
            >
              4B {{ chartMetaSummary.diff }}
            </span>
            <span v-if="chartMetaSummary?.level" class="star-pill">
              {{ chartMetaSummary.level }}★
            </span>
          </div>
          <p v-if="chartMetaSummary" class="cur-meta">
            {{ activeChart?.artist || '未知曲师' }} · BPM {{ chartMetaSummary.bpmText }} ·
            {{ chartMetaSummary.notes }} 键（长条 {{ chartMetaSummary.longs }}）·
            {{ chartMetaSummary.dur }}
          </p>
        </div>

        <div class="top-actions">
          <div class="pill-seg" role="tablist" aria-label="视图模式">
            <button
              type="button"
              class="seg-btn"
              :class="{ 'is-on': mode === 'overview' }"
              @click="switchMode('overview')"
            >
              全谱总览
            </button>
            <button
              type="button"
              class="seg-btn"
              :class="{ 'is-on': mode === 'preview' }"
              @click="switchMode('preview')"
            >
              下落游玩
            </button>
          </div>

          <button
            v-if="mode === 'overview'"
            type="button"
            class="pill-btn"
            :disabled="!activeChart || exporting"
            title="导出查谱长条图（优先联网生成，离线自动本地绘制）"
            @click="void handleExportPng()"
          >
            <Download :size="13" />
            <span>{{ exporting ? '导出中…' : '导出PNG' }}</span>
          </button>

          <button
            type="button"
            class="pill-btn"
            title="打开本地 .bms / .bme / .pms 文件"
            @click="fileInputEl?.click()"
          >
            <FolderOpen :size="13" />
            <span>打开BMS</span>
          </button>
          <input
            ref="fileInputEl"
            type="file"
            accept=".bms,.bme,.bml,.pms,.txt"
            hidden
            @change="onPickBmsFile"
          />

          <button
            type="button"
            class="icon-btn"
            :title="isFullscreen ? '退出全屏' : '全屏查谱 / 游玩'"
            :aria-label="isFullscreen ? '退出全屏' : '全屏查谱'"
            @click="void toggleFullscreen()"
          >
            <Minimize2 v-if="isFullscreen" :size="15" />
            <Maximize2 v-else :size="15" />
          </button>
        </div>
      </header>

      <!-- 全谱总览控制条 -->
      <div v-if="mode === 'overview'" class="subbar">
        <label class="zoom-ctl">
          <span>缩放</span>
          <input
            type="range"
            :min="3"
            :max="maxPpm"
            :step="1"
            :value="Math.round(ppm)"
            @input="onZoomInput"
          />
          <span class="mono-val">{{ ppm.toFixed(0) }}px{{ fit ? '·适' : '' }}</span>
        </label>
        <button type="button" class="mini-btn" @click="fitOverview">适应全谱</button>
        <button type="button" class="mini-btn" @click="toggleDirection">
          <ArrowDownUp :size="12" />
          <span>{{ dir === 'up' ? '从下往上' : '从上往下' }}</span>
        </button>
        <span v-if="chartMetaSummary" class="sub-stat">
          {{ chartMetaSummary.measures }} 小节 · 峰值 {{ chartMetaSummary.peakNps }} 键/秒
        </span>
      </div>

      <!-- 主画布舞台 -->
      <div ref="stageEl" class="bms-stage">
        <div v-if="loadingChart" class="stage-loading">正在解析谱面…</div>

        <!-- 全谱总览 -->
        <template v-if="mode === 'overview'">
          <div ref="scrollWrapEl" class="scroll-wrap" @scroll.passive="requestMinimapPaint">
            <canvas
              ref="chartCanvasEl"
              class="chart-canvas"
              @mousemove="onChartMouseMove"
              @mouseleave="onChartMouseLeave"
              @pointerdown="onChartPointerDown"
            />
            <canvas ref="hoverCanvasEl" class="hover-canvas" />
          </div>
          <canvas
            ref="minimapEl"
            class="minimap"
            aria-label="全谱缩略图"
            @pointerdown="onMinimapPointerDown"
          />
        </template>

        <!-- 下落预览 / 手动游玩 -->
        <div v-else ref="previewWrapEl" class="preview-wrap">
          <canvas ref="previewCanvasEl" class="preview-canvas" />
        </div>
      </div>

      <!-- 下落模式控制栏 -->
      <div v-if="mode === 'preview'" class="preview-bar">
        <div class="bar-row">
          <button type="button" class="pill-btn is-accent" @click="togglePlay">
            <Pause v-if="play.playing" :size="13" />
            <Play v-else :size="13" />
            <span>{{ play.playing ? '暂停' : '播放' }}</span>
          </button>
          <button type="button" class="mini-btn" title="重播" @click="restartPreview">
            <RotateCcw :size="12" />
            <span>重播</span>
          </button>

          <div class="pill-seg small">
            <button
              type="button"
              class="seg-btn"
              :class="{ 'is-on': !play.manual }"
              @click="setPlayManual(false)"
            >
              自动
            </button>
            <button
              type="button"
              class="seg-btn"
              :class="{ 'is-on': play.manual }"
              @click="setPlayManual(true)"
            >
              手动
            </button>
          </div>

          <button
            type="button"
            class="mini-btn"
            :class="{ 'is-local': padConnected }"
            @click="openBindModal"
          >
            <Gamepad2 :size="12" />
            <span>键位</span>
          </button>

          <div class="ctl-group" title="曲速：音频与音符下落同步放慢/加快（变速不变调）">
            <span class="ctl-tag">曲速</span>
            <div class="pill-seg small" aria-label="曲速倍率">
              <button
                v-for="rt in [0.5, 0.75, 1, 1.25]"
                :key="rt"
                type="button"
                class="seg-btn"
                :class="{ 'is-on': play.rate === rt }"
                @click="setPlaybackRate(rt)"
              >
                {{ rt }}×
              </button>
            </div>
          </div>

          <div class="ctl-group" title="流速：只拉开音符在屏幕上的纵向间距，看清密集谱">
            <span class="ctl-tag">流速</span>
            <div class="pill-seg small" aria-label="读谱流速">
              <button
                v-for="sp in [1, 1.5, 2, 2.5]"
                :key="sp"
                type="button"
                class="seg-btn"
                :class="{ 'is-on': play.speed === sp }"
                @click="play.speed = sp"
              >
                {{ sp }}×
              </button>
            </div>
          </div>

          <input
            type="range"
            class="seek-slider"
            min="0"
            max="1000"
            :value="seekProgress"
            aria-label="播放进度"
            @input="onSeekInput"
            @change="onSeekChange"
          />
          <span class="mono-val time-readout">{{ timeDisplay }}</span>
        </div>

        <div class="bar-row audio-row">
          <button
            type="button"
            class="mini-btn"
            title="加载单首音频"
            @click="audioFileInputEl?.click()"
          >
            <Music2 :size="12" />
            <span>选音频</span>
          </button>
          <input
            ref="audioFileInputEl"
            type="file"
            accept="audio/*,.ogg,.mp3,.wav"
            hidden
            @change="onPickAudioFile"
          />

          <button
            type="button"
            class="mini-btn"
            :class="{ 'is-local': localAudioCount > 0 }"
            title="选择本机 4K_全谱_BMS/audio 目录，直接离线零延迟播放全部 536 首"
            @click="void mountAudioFolder()"
          >
            <FolderInput :size="12" />
            <span>{{ localAudioCount > 0 ? `已挂 ${localAudioCount} 首` : '挂音频目录' }}</span>
          </button>
          <input
            ref="audioDirInputEl"
            type="file"
            webkitdirectory
            multiple
            hidden
            @change="onAudioDirPicked"
          />

          <span class="audio-pill" :class="{ 'is-ready': audioLoaded }">{{ audioStatus }}</span>

          <label class="range-pair" title="音量">
            <Volume2 :size="12" />
            <input
              type="range"
              min="0"
              max="100"
              :value="audioVolume"
              class="mini-range"
              @input="onVolumeInput"
            />
          </label>

          <label class="range-pair" title="音频偏移（毫秒）">
            <span>偏移</span>
            <input
              type="range"
              min="-2000"
              max="2000"
              step="10"
              :value="audioOffset"
              class="mini-range"
              @input="onOffsetInput"
            />
            <span class="mono-val">{{ audioOffset }}ms</span>
          </label>

          <!-- A-B 小节区间循环练谱器 -->
          <div class="loop-box" title="A-B 小节区间无限循环单练">
            <span class="ctl-tag">区间</span>
            <button type="button" class="mini-btn" @click="markLoopPoint('A')">设A</button>
            <input
              v-model="loopInputA"
              type="number"
              min="1"
              :max="activeChart?.measureCount || 999"
              placeholder="A"
              class="loop-input"
              aria-label="循环起始小节"
              @change="applyLoopInputs"
            />
            <span>~</span>
            <input
              v-model="loopInputB"
              type="number"
              min="1"
              :max="activeChart?.measureCount || 999"
              placeholder="B"
              class="loop-input"
              aria-label="循环结束小节"
              @change="applyLoopInputs"
            />
            <button type="button" class="mini-btn" @click="markLoopPoint('B')">设B</button>
            <button
              v-if="activeLoopRange"
              type="button"
              class="mini-btn is-local"
              @click="clearLoopRange"
            >
              清除 m.{{ activeLoopRange.a }}–{{ activeLoopRange.b }}
            </button>
          </div>
        </div>
      </div>

      <!-- 手机 / 触摸 4 键虚拟按键（仅手动游玩显示） -->
      <div v-if="mode === 'preview' && play.manual" class="touch-lanes" aria-label="4K 触摸轨道">
        <button
          v-for="lane in [0, 1, 2, 3]"
          :key="lane"
          type="button"
          class="touch-pad"
          :class="[`lane-${lane + 1}`, { 'is-pressed': pressedTouch[lane] }]"
          @pointerdown="onTouchLaneDown(lane, $event)"
          @pointerup="onTouchLaneUp(lane, $event)"
          @pointercancel="onTouchLaneUp(lane, $event)"
          @pointerleave="onTouchLaneUp(lane, $event)"
        >
          {{ lane + 1 }} · {{ keyName(bind.keyboard[lane]!) }}
        </button>
      </div>

      <!-- 底部状态栏 -->
      <footer class="bms-foot">{{ statusText }}</footer>
    </div>

    <!-- 拖拽提示罩 -->
    <div v-if="draggingFile" class="drop-veil">松开鼠标，打开 BMS 谱面或音频文件</div>

    <!-- 键位绑定弹窗 -->
    <div v-if="bindModalOpen" class="modal-mask" @mousedown.self="closeBindModal">
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="按键绑定">
        <div class="modal-head">
          <h4>按键绑定（轨道 + 快捷键）</h4>
          <button type="button" class="icon-btn" aria-label="关闭" @click="closeBindModal">
            <X :size="15" />
          </button>
        </div>

        <p class="pad-banner" :class="{ 'is-on': padConnected }">{{ padInfoText }}</p>

        <div class="bind-list">
          <div
            v-for="lane in [0, 1, 2, 3]"
            :key="lane"
            class="bind-row"
            :class="{ 'is-capturing': bindTarget === lane }"
          >
            <span class="lane-dot" :class="`dot-${lane + 1}`" />
            <span class="bind-label">轨道 {{ lane + 1 }}</span>
            <span class="bind-val">
              {{
                bindTarget === lane
                  ? '请按下手柄按键或键盘键…'
                  : `手柄 ${padName(bind.gamepad[lane]!, gp.mapping)} · 键盘 ${keyName(bind.keyboard[lane]!)}`
              }}
            </span>
            <button
              type="button"
              class="mini-btn"
              @click="
                () => {
                  hotkeyTarget = null
                  bindTarget = lane
                }
              "
            >
              重设
            </button>
          </div>
        </div>

        <p class="bind-section">全局快捷键</p>
        <div class="bind-list">
          <div
            v-for="action in HOTKEY_ACTIONS"
            :key="action"
            class="bind-row"
            :class="{ 'is-capturing': hotkeyTarget === action }"
          >
            <span class="bind-label wide">{{ HOTKEY_LABELS[action] }}</span>
            <span class="bind-val">
              {{
                hotkeyTarget === action
                  ? '请按下键盘键…（Esc 取消）'
                  : keyName(bind.hotkeys[action])
              }}
            </span>
            <button
              type="button"
              class="mini-btn"
              @click="
                () => {
                  bindTarget = null
                  hotkeyTarget = action
                }
              "
            >
              重设
            </button>
          </div>
        </div>

        <div class="modal-actions">
          <button type="button" class="mini-btn" @click="resetBindings">恢复默认</button>
          <button type="button" class="pill-btn is-accent" @click="closeBindModal">完成</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.bms-viewer {
  position: relative;
  display: flex;
  height: 100%;
  width: 100%;
  overflow: hidden;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  color: var(--ink);
  box-shadow: var(--shadow);
  font-family: var(--font-body);
}

.bms-viewer.is-fullscreen {
  border-radius: 0;
  border: 0;
  background: var(--bg);
}

/* ── 左侧曲库 ───────────────────────────────────────────── */
.bms-aside {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 0;
  min-width: 0;
  overflow: hidden;
  background: color-mix(in srgb, var(--bg-soft) 94%, transparent);
  border-right: 0 solid var(--line);
  transition:
    width var(--t-base) var(--ease-out),
    border-color var(--t-base) var(--ease-out);
}

.bms-aside.is-open {
  width: 248px;
  min-width: 248px;
  border-right-width: 1px;
}

.aside-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 12px 8px;
}

.aside-kicker {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.16em;
  color: var(--accent);
}

.aside-count {
  margin-top: 2px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
}

.aside-close {
  display: none;
}

.aside-search {
  position: relative;
  margin: 0 10px 8px;
}

.search-ico {
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--ink-soft);
  pointer-events: none;
}

.search-input {
  width: 100%;
  padding: 6px 10px 6px 28px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  color: var(--ink);
  font-size: 12px;
  outline: none;
  transition: border-color var(--t-fast) var(--ease-out);
}

.search-input:focus {
  border-color: var(--accent);
}

.aside-filters {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px 8px;
}

.chip-row {
  display: flex;
  flex: 1;
  gap: 2px;
  padding: 2px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 72%, transparent);
}

.chip {
  flex: 1;
  padding: 3px 0;
  border-radius: var(--r-pill);
  font-size: 10.5px;
  color: var(--ink-soft);
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.chip.is-on {
  background: var(--accent);
  color: var(--accent-ink);
}

.star-select {
  max-width: 72px;
  padding: 4px 6px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  color: var(--ink-soft);
  font-family: var(--font-mono);
  font-size: 11px;
  outline: none;
}

.aside-list {
  flex: 1;
  overflow-y: auto;
  padding: 2px 8px 10px;
}

.virtual-spacer {
  position: relative;
  width: 100%;
}

.song-item {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 50px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  padding: 0 9px;
  border-radius: var(--r-input);
  border: 1px solid transparent;
  text-align: left;
  color: var(--ink);
  transition:
    background-color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out);
}

.song-item:hover {
  background: color-mix(in srgb, var(--surface) 85%, transparent);
}

.song-item.is-active {
  background: color-mix(in srgb, var(--accent-soft) 78%, var(--surface));
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
}

.song-top {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.song-title {
  flex: 1;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.song-lv {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
}

.song-sub {
  font-size: 10.5px;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.no-audio-tag {
  margin-left: 4px;
  padding: 0 4px;
  border-radius: 4px;
  border: 1px solid var(--line);
  font-size: 9.5px;
}

.diff-badge {
  padding: 1px 6px;
  border-radius: var(--r-pill);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  border: 1px solid var(--line);
  color: var(--ink-soft);
}

.diff-NM {
  color: var(--bms-diff-nm);
  border-color: color-mix(in srgb, var(--bms-diff-nm) 42%, transparent);
  background: color-mix(in srgb, var(--bms-diff-nm) 14%, transparent);
}

.diff-HD {
  color: var(--bms-diff-hd);
  border-color: color-mix(in srgb, var(--bms-diff-hd) 42%, transparent);
  background: color-mix(in srgb, var(--bms-diff-hd) 14%, transparent);
}

.diff-MX {
  color: var(--bms-diff-mx);
  border-color: color-mix(in srgb, var(--bms-diff-mx) 42%, transparent);
  background: color-mix(in srgb, var(--bms-diff-mx) 14%, transparent);
}

.star-pill {
  padding: 1px 6px;
  border-radius: var(--r-pill);
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--bms-bpm);
  background: color-mix(in srgb, var(--bms-bpm) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--bms-bpm) 38%, transparent);
}

.list-empty {
  padding: 18px 10px;
  text-align: center;
  font-size: 12px;
  color: var(--ink-soft);
}

.list-tip {
  margin-top: 6px;
  font-family: var(--font-quote);
  font-size: 11px;
}

.aside-mask {
  display: none;
}

/* ── 主工作区 ───────────────────────────────────────────── */
.bms-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.bms-topbar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 76%, transparent);
  flex-wrap: wrap;
}

.song-head {
  flex: 1;
  min-width: 150px;
  overflow: hidden;
}

.song-head-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.cur-title {
  font-family: var(--font-display);
  font-size: 15px;
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cur-meta {
  margin-top: 2px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.top-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

/* ── 胶囊按钮体系（与站内一致） ──────────────────────────── */
.pill-seg {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg-soft) 86%, transparent);
}

.seg-btn {
  padding: 4px 11px;
  border-radius: var(--r-pill);
  font-size: 11.5px;
  color: var(--ink-soft);
  white-space: nowrap;
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.pill-seg.small .seg-btn {
  padding: 3px 8px;
  font-size: 11px;
}

.seg-btn:hover {
  color: var(--ink);
}

.seg-btn.is-on {
  background: var(--accent);
  color: var(--accent-ink);
}

.pill-btn,
.mini-btn,
.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 84%, transparent);
  color: var(--ink);
  white-space: nowrap;
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.pill-btn {
  padding: 5px 11px;
  font-size: 11.5px;
}

.pill-btn.is-accent {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}

.mini-btn {
  padding: 3px 9px;
  font-size: 11px;
  color: var(--ink-soft);
}

.mini-btn.is-local {
  color: var(--local-ink);
  border-color: color-mix(in srgb, var(--local-ink) 45%, transparent);
  background: color-mix(in srgb, var(--local-soft) 70%, transparent);
}

.icon-btn {
  width: 30px;
  height: 30px;
  color: var(--ink-soft);
}

.pill-btn:hover:not(:disabled),
.mini-btn:hover:not(:disabled),
.icon-btn:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--ink);
}

.pill-btn.is-accent:hover:not(:disabled) {
  color: var(--accent-ink);
  filter: brightness(1.06);
}

.pill-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

/* ── 总览副栏 ───────────────────────────────────────────── */
.subbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg-soft) 72%, transparent);
  flex-wrap: wrap;
}

.zoom-ctl {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--ink-soft);
}

.zoom-ctl input[type='range'] {
  width: 96px;
  accent-color: var(--accent);
}

.mono-val {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
}

.sub-stat {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
}

/* ── 主画布舞台 ─────────────────────────────────────────── */
.bms-stage {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  background: var(--bms-stage);
}

.stage-loading {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--bms-stage) 82%, transparent);
  font-family: var(--font-quote);
  font-size: 13px;
  color: var(--ink-soft);
}

.scroll-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  overflow-x: hidden;
}

.chart-canvas {
  display: block;
}

.hover-canvas {
  position: absolute;
  left: 0;
  top: 0;
  pointer-events: none;
  display: none;
  z-index: 2;
}

.minimap {
  flex: 0 0 64px;
  width: 64px;
  height: 100%;
  cursor: pointer;
  display: block;
}

.preview-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
}

.preview-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

/* ── 下落模式控制栏 ─────────────────────────────────────── */
.preview-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 7px 12px;
  border-top: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 84%, transparent);
}

.bar-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.seek-slider {
  flex: 1;
  min-width: 90px;
  accent-color: var(--accent);
}

.time-readout {
  min-width: 82px;
  text-align: right;
}

.audio-row {
  font-size: 11px;
  color: var(--ink-soft);
}

.audio-pill {
  max-width: 240px;
  padding: 2px 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg-soft) 80%, transparent);
  font-size: 10.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.audio-pill.is-ready {
  color: var(--local-ink);
  border-color: color-mix(in srgb, var(--local-ink) 40%, transparent);
  background: color-mix(in srgb, var(--local-soft) 72%, transparent);
}

.range-pair {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  color: var(--ink-soft);
}

.mini-range {
  width: 68px;
  accent-color: var(--accent);
}

.ctl-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.ctl-tag {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink-soft);
}

.loop-box {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}

.loop-input {
  width: 44px;
  padding: 2px 5px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 10.5px;
  text-align: center;
  outline: none;
}

.loop-input:focus {
  border-color: var(--accent);
}

/* ── 触摸 4 键 ──────────────────────────────────────────── */
.touch-lanes {
  display: none;
  gap: 6px;
  padding: 8px 10px calc(8px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg-soft) 92%, transparent);
}

.touch-pad {
  flex: 1;
  height: 54px;
  border-radius: var(--r-input);
  border: 2px solid var(--line);
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 700;
  touch-action: none;
  user-select: none;
  transition: transform 80ms var(--ease-out);
}

.touch-pad.lane-1 {
  border-color: color-mix(in srgb, var(--bms-lane-1) 60%, transparent);
}
.touch-pad.lane-2 {
  border-color: color-mix(in srgb, var(--bms-lane-2) 60%, transparent);
}
.touch-pad.lane-3 {
  border-color: color-mix(in srgb, var(--bms-lane-3) 60%, transparent);
}
.touch-pad.lane-4 {
  border-color: color-mix(in srgb, var(--bms-lane-4) 60%, transparent);
}

.touch-pad.is-pressed {
  transform: scale(0.95);
  background: var(--accent-soft);
}

/* ── 底部状态栏 ─────────────────────────────────────────── */
.bms-foot {
  padding: 5px 12px;
  border-top: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg-soft) 84%, transparent);
  font-family: var(--font-quote);
  font-size: 11px;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ── 拖拽罩 & 键位弹窗 ──────────────────────────────────── */
.drop-veil {
  position: absolute;
  inset: 8px;
  z-index: 30;
  display: grid;
  place-items: center;
  border-radius: calc(var(--r-card) - 6px);
  border: 2px dashed var(--accent);
  background: color-mix(in srgb, var(--bg) 86%, transparent);
  font-family: var(--font-display);
  font-size: 18px;
  color: var(--ink);
  pointer-events: none;
}

.modal-mask {
  position: fixed;
  inset: 0;
  z-index: var(--z-drawer);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  overflow-y: auto;
  padding: 16px;
  background: color-mix(in srgb, var(--bg) 76%, transparent);
  backdrop-filter: blur(8px);
}

.bms-viewer.is-fullscreen .modal-mask {
  position: absolute;
}

.modal-card {
  width: min(500px, 100%);
  margin: auto 0;
  padding: 12px 15px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-lift);
}

.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.modal-head h4 {
  font-family: var(--font-display);
  font-size: 14.5px;
}

.pad-banner {
  padding: 5px 9px;
  margin-bottom: 8px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  font-size: 11px;
  color: var(--ink-soft);
  line-height: 1.4;
}

.pad-banner.is-on {
  color: var(--local-ink);
  border-color: color-mix(in srgb, var(--local-ink) 40%, transparent);
  background: color-mix(in srgb, var(--local-soft) 72%, transparent);
}

.bind-section {
  margin: 8px 0 5px;
  padding-top: 7px;
  border-top: 1px solid var(--line);
  font-size: 10.5px;
  font-weight: 600;
  color: var(--ink-soft);
}

.bind-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.bind-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 9px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.bind-row.is-capturing {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent-soft) 65%, var(--bg-soft));
}

.lane-dot {
  width: 9px;
  height: 9px;
  border-radius: 3px;
  flex: 0 0 9px;
}
.dot-1 {
  background: var(--bms-lane-1);
}
.dot-2 {
  background: var(--bms-lane-2);
}
.dot-3 {
  background: var(--bms-lane-3);
}
.dot-4 {
  background: var(--bms-lane-4);
}

.bind-label {
  width: 48px;
  font-size: 12px;
  font-weight: 600;
  flex: 0 0 auto;
}

.bind-label.wide {
  width: 112px;
}

.bind-val {
  flex: 1;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}

/* ── 窄屏与触控设备适配 ─────────────────────────────────── */
@media (max-width: 859px) {
  .bms-aside {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 25;
    width: min(82%, 280px);
    min-width: 0;
    transform: translateX(-104%);
    border-right: 1px solid var(--line);
    box-shadow: var(--shadow-lift);
    transition: transform var(--t-base) var(--ease-out);
  }

  .bms-aside.is-open {
    width: min(82%, 280px);
    min-width: 0;
    transform: translateX(0);
  }

  .aside-close {
    display: inline-flex;
  }

  .aside-mask {
    display: block;
    position: absolute;
    inset: 0;
    z-index: 20;
    background: color-mix(in srgb, var(--bg) 62%, transparent);
  }

  .minimap {
    flex-basis: 38px;
    width: 38px;
  }

  .preview-bar {
    gap: 5px;
    padding: 6px 10px;
  }

  .bar-row {
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .bar-row::-webkit-scrollbar {
    display: none;
  }

  .bar-row > * {
    flex-shrink: 0;
  }

  .seek-slider {
    min-width: 110px;
    flex: 1 0 110px;
  }

  .touch-lanes {
    display: flex;
    padding: 6px 8px calc(6px + env(safe-area-inset-bottom));
  }

  .touch-pad {
    height: 46px;
  }
}

@media (pointer: coarse) {
  .touch-lanes {
    display: flex;
  }
}
</style>
