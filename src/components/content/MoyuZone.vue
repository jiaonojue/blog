<script setup lang="ts">
/**
 * 深夜附录（摸鱼分区 2.0）—— 首页正文结束后的「袋とじ」封底夹层与九册宽幕工作台。
 *
 * 【为什么做成吸顶拆封 + 100%全开驻留区】
 *   首页前半程是暖白纸面的同人志正文（文章、中挿插画、卷末四格、空白页）。
 *   如果滚到这里仅仅是换个深色背景，情绪断层感太弱；而如果吸顶跑道太短，
 *   又会出现"滚到能看清时还没完全打开、完全打开时内容已经滚出视口"的毛病。
 *   这里用 210vh 跑道包住 100dvh 的 position: sticky 舞台：
 *     - 滑近贴顶前：封袋微裂、朱砂火漆预热（p: 0 → 0.22）
 *     - 吸顶前 54% 行程：左右暖白封袋纸沿邮票锯齿线彻底掀离，舞台 3D 立正（p: 0.22 → 1）
 *     - 吸顶后 46% 行程：100% 全开舒适驻留区，纸页完全退场、transform 归零（不干扰全屏与弹层）
 *   离开驻留区后无缝衔接深色页脚，彻底告别白底断层。
 *
 * 【为什么坚持懒挂载与零首屏负担】
 *   九册内容都很重（小说、番剧评分、9312 番剧索引、4K BMS、明日方舟与蔚蓝档案双语库）。
 *   全部保持 defineAsyncComponent + IntersectionObserver 提前 400px 触发 + 已访问页挂载，
 *   萤火粒子画布也只在进入本区且动效开启时按帧运转，绝不拖慢首屏。
 */
import {
  ref,
  computed,
  watch,
  nextTick,
  onMounted,
  onUnmounted,
  defineAsyncComponent,
  type Component,
} from 'vue'
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Triangle,
  Music2,
  BookOpen,
  LayoutGrid,
  Orbit,
  Ticket,
  Zap,
  StickyNote,
} from '@lucide/vue'
import {
  MOYU_TABS,
  MOYU_GROUPS,
  MOYU_VISUAL_ORDER,
  moyuActive,
  moyuTab,
  setMoyuTab,
} from '@/composables/useMoyuZone'
import { motionEnabled } from '@/composables/useSettings'
import { damp } from '@/composables/useMotion'
import { loadAnimeIndex, loadLatest } from '@/composables/useAnimeChronicle'

const NovelReader = defineAsyncComponent(() => import('@/components/content/NovelReader.vue'))
const AnimeGacha = defineAsyncComponent(() => import('@/components/content/AnimeGacha.vue'))
const AnimeQuiz = defineAsyncComponent(() => import('@/components/content/AnimeQuiz.vue'))
const AnimeChronicleCard = defineAsyncComponent(
  () => import('@/components/content/AnimeChronicleCard.vue'),
)
const NoteBoard = defineAsyncComponent(() => import('@/components/content/NoteBoard.vue'))
const MangaReader = defineAsyncComponent(() => import('@/components/content/MangaReader.vue'))
const BmsViewer = defineAsyncComponent(() => import('@/components/content/BmsViewer.vue'))
const TerraReader = defineAsyncComponent(() => import('@/components/content/TerraReader.vue'))
const KivotosReader = defineAsyncComponent(() => import('@/components/content/KivotosReader.vue'))

const TAB_ICONS: Record<string, Component> = {
  kivotos: Sparkles,
  arknights: Triangle,
  bms: Music2,
  novel: BookOpen,
  manga: LayoutGrid,
  chronicle: Orbit,
  gacha: Ticket,
  quiz: Zap,
  notes: StickyNote,
}

const root = ref<HTMLElement | null>(null)
const rackScrollEl = ref<HTMLElement | null>(null)
const gliderEl = ref<HTMLElement | null>(null)
const workbenchEl = ref<HTMLElement | null>(null)
const flapLeftEl = ref<HTMLElement | null>(null)
const flapRightEl = ref<HTMLElement | null>(null)
const seamSealEl = ref<HTMLElement | null>(null)
const fukuroEl = ref<HTMLElement | null>(null)
const irisEl = ref<HTMLElement | null>(null)
const canvasEl = ref<HTMLCanvasElement | null>(null)

/** 滚到附近才挂载异步重组件 */
const live = ref(false)
/** 已访问过的页才挂载；年表（index 3）保持原有预挂载习惯 */
const mountedTabs = ref<number[]>([moyuTab.value])
const CHRONICLE_TAB = 3

/** 方案 A 左侧书脊收起/展开 */
const railCollapsed = ref(false)
/** 用户在窄屏手动展开时覆盖自动折起 */
const userExpanded = ref(false)
/** 滚轮入场转场风格：袋とじ裁切掀页 | 暗房光圈 */
const portalMode = ref<'fukuro' | 'iris'>('fukuro')
/** 切页快门扫光与刊号水印动画触发计数器 */
const shutterTick = ref(0)
const shutterFiring = ref(false)

/** 书脊视觉序号（01..09）映射 */
const visualNoByIndex = computed(() => {
  const map: Record<number, string> = {}
  MOYU_VISUAL_ORDER.forEach((tabIndex, pos) => {
    map[tabIndex] = String(pos + 1).padStart(2, '0')
  })
  return map
})

const currentTab = computed(() => MOYU_TABS[moyuTab.value] ?? MOYU_TABS[0]!)
const currentVisualPos = computed(() => {
  const pos = MOYU_VISUAL_ORDER.indexOf(moyuTab.value)
  return pos >= 0 ? pos : 0
})
const currentVisualNo = computed(() => String(currentVisualPos.value + 1).padStart(2, '0'))
const activeToneStyle = computed(() => ({
  '--active-tone': `var(${currentTab.value.toneVar})`,
}))

/** 供模板遍历的 9 个异步面板，保持与 MOYU_TABS 0..8 严格对齐 */
const TAB_COMPONENTS: readonly Component[] = [
  NovelReader,
  AnimeGacha,
  AnimeQuiz,
  AnimeChronicleCard,
  NoteBoard,
  MangaReader,
  BmsViewer,
  TerraReader,
  KivotosReader,
]

function ensureTabMounted(i: number) {
  if (i < 0 || i >= MOYU_TABS.length) return
  if (!mountedTabs.value.includes(i)) mountedTabs.value = [...mountedTabs.value, i]
}

function shouldMountTab(i: number) {
  return live.value && (i === CHRONICLE_TAB || mountedTabs.value.includes(i))
}

function stepVisual(delta: number) {
  const len = MOYU_VISUAL_ORDER.length
  const nextPos = (currentVisualPos.value + delta + len) % len
  const nextIndex = MOYU_VISUAL_ORDER[nextPos]
  if (typeof nextIndex === 'number') setMoyuTab(nextIndex)
}

/* ── 空闲预热（沿用既有策略，零首屏抢占） ── */
let chronicleWarmed = false
function warmChronicle() {
  if (chronicleWarmed || typeof window === 'undefined') return
  chronicleWarmed = true
  const idle = (cb: () => void) => {
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void
    }
    if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(cb, { timeout: 2500 })
    else window.setTimeout(cb, 1200)
  }
  idle(() => {
    void import('@/pages/AnimeChronicle.vue')
    void loadAnimeIndex()
    void loadLatest()
    void import('@/components/content/NoteBoard.vue')
  })
}

watch(
  live,
  (on) => {
    if (on) warmChronicle()
  },
  { immediate: true },
)

/* ── 左侧书脊弹簧滑块定位（基于 offsetTop，免疫 3D 透视缩放偏差） ── */
function syncGlider() {
  const scrollBox = rackScrollEl.value
  const glider = gliderEl.value
  if (!scrollBox || !glider) return
  const activeBtn = scrollBox.querySelector<HTMLElement>(`.spine-btn[data-tab="${moyuTab.value}"]`)
  if (!activeBtn) return
  let top = 0
  let node: HTMLElement | null = activeBtn
  while (node && node !== scrollBox) {
    top += node.offsetTop
    node = node.offsetParent as HTMLElement | null
  }
  glider.style.transform = `translate3d(0, ${top}px, 0)`
  glider.style.height = `${activeBtn.offsetHeight}px`
}

function toggleRail() {
  railCollapsed.value = !railCollapsed.value
  userExpanded.value = !railCollapsed.value
  const t0 = performance.now()
  const follow = (now: number) => {
    syncGlider()
    if (now - t0 < 380) requestAnimationFrame(follow)
  }
  requestAnimationFrame(follow)
}

/* ── 滚轮驱动「袋とじ / 暗房光圈」零重排纯 GPU 合成插值（180Hz 帧率无关阻尼） ── */
let cachedRunwayTop = 0
let cachedRunwayHeight = 0
let cachedVh = 900
let targetSp = 0
let smoothSp = 0
let portalLastTime = 0
let scrollWind = 0
let lastScrollY = 0
let portalRaf = 0
let shutterTimer = 0
let lastZoneActive = false

/** 仅在挂载、尺寸变化、进出边界时量一次几何，滚动热路径完全零 getBoundingClientRect */
function measureGeometry() {
  const el = root.value
  if (!el || typeof window === 'undefined') return
  cachedVh = window.innerHeight || 900
  const rect = el.getBoundingClientRect()
  cachedRunwayTop = rect.top + window.scrollY
  cachedRunwayHeight = el.offsetHeight
}

function measureScrollProgress() {
  if (typeof window === 'undefined') return
  if (!cachedRunwayHeight) measureGeometry()
  const rectTop = cachedRunwayTop - window.scrollY
  const travel = Math.max(1, cachedRunwayHeight - cachedVh)

  // 减少动效或窄高非吸顶模式：直接 100% 展开
  if (!motionEnabled.value || travel < 80) {
    targetSp = 1
    return
  }

  if (rectTop > 0) {
    // 阶段 1：滑近贴顶前，从露出 45% 到顶边贴齐预开 0 → 0.22
    const pre = Math.max(0, Math.min(1, (cachedVh * 0.55 - rectTop) / (cachedVh * 0.55)))
    targetSp = pre * 0.22
  } else {
    // 阶段 2：已 100% 吸顶；前 54% 行程迅速完全打开，后 46% 行程稳锁 1.00 全开驻留
    const stickyScrolled = -rectTop
    const openSpan = travel * 0.54
    const p = 0.22 + Math.min(1, stickyScrolled / Math.max(1, openSpan)) * 0.78
    targetSp = Math.max(0, Math.min(1, p))
  }
}

/** 平滑滚动到 100% 全开且吸顶正中的驻留区 */
function jumpToFullyOpenStage(behavior: ScrollBehavior = 'smooth') {
  if (typeof window === 'undefined') return
  measureGeometry()
  const travel = Math.max(0, cachedRunwayHeight - cachedVh)
  const targetY = Math.round(cachedRunwayTop + travel * 0.72)
  window.scrollTo({ top: targetY, behavior })
}

let fukuroHidden = false
let irisHidden = true
let workbenchFlat = false

function applyPortalVisual(p: number) {
  const wb = workbenchEl.value
  const fukuro = fukuroEl.value
  const iris = irisEl.value
  const fl = flapLeftEl.value
  const fr = flapRightEl.value
  const seal = seamSealEl.value

  const noMotion = !motionEnabled.value
  const effectiveP = noMotion ? 1 : p

  if (portalMode.value === 'fukuro') {
    const hideFukuro = effectiveP >= 0.99
    if (fukuro && hideFukuro !== fukuroHidden) {
      fukuro.style.visibility = hideFukuro ? 'hidden' : 'visible'
      fukuroHidden = hideFukuro
    }
    if (iris && !irisHidden) {
      iris.style.visibility = 'hidden'
      irisHidden = true
    }
    if (!hideFukuro && fl && fr) {
      const easeP = 1 - Math.pow(1 - Math.min(1, effectiveP * 1.12), 2.4)
      const shift = easeP * 138
      const tilt = easeP * 6.5
      const flapFade = effectiveP > 0.8 ? Math.max(0, 1 - (effectiveP - 0.8) / 0.16) : 1
      fl.style.transform = `translate3d(${(-shift).toFixed(2)}%, ${(-easeP * 8).toFixed(2)}%, 0) rotate(${(-tilt).toFixed(2)}deg)`
      fr.style.transform = `translate3d(${shift.toFixed(2)}%, ${(-easeP * 8).toFixed(2)}%, 0) rotate(${tilt.toFixed(2)}deg)`
      fl.style.opacity = flapFade.toFixed(3)
      fr.style.opacity = flapFade.toFixed(3)
    }
    if (!hideFukuro && seal) {
      const sealP = Math.min(1, effectiveP * 2.5)
      seal.style.opacity = Math.max(0, 1 - sealP).toFixed(3)
      seal.style.pointerEvents = sealP > 0.8 ? 'none' : 'auto'
      seal.style.transform = `translate3d(-50%, -50%, 0) scale(${(1 - sealP * 0.32).toFixed(3)}) rotate(${(sealP * 20).toFixed(1)}deg)`
    }
  } else {
    if (fukuro && !fukuroHidden) {
      fukuro.style.visibility = 'hidden'
      fukuroHidden = true
    }
    const hideIris = effectiveP >= 0.98
    if (iris) {
      if (hideIris !== irisHidden) {
        iris.style.visibility = hideIris ? 'hidden' : 'visible'
        irisHidden = hideIris
      }
      if (!hideIris) {
        // 纯 GPU transform scale + opacity 替代昂贵的逐帧 mask-image 重绘
        const easeP = 1 - Math.pow(1 - Math.min(1, effectiveP * 1.08), 2.2)
        iris.style.transform = `scale(${(1 + easeP * 2.2).toFixed(3)})`
        iris.style.opacity = Math.max(0, 1 - easeP * 1.15).toFixed(3)
      }
    }
  }

  if (wb) {
    // 100% 全开后清除 transform，零合成层残留、不干扰原生 :fullscreen 与定位弹窗
    if (noMotion || effectiveP >= 0.995) {
      if (!workbenchFlat) {
        wb.style.transform = 'none'
        wb.style.opacity = '1'
        workbenchFlat = true
        if (moyuActive.value && motionEnabled.value) startParticles()
      }
    } else {
      workbenchFlat = false
      // 拆封动画期间暂停粒子画布，把全部 180Hz GPU 合成带宽留给顺滑掀页
      stopParticles()
      const stageP = Math.max(0, Math.min(1, (effectiveP - 0.08) / 0.84))
      const stageEase = 1 - Math.pow(1 - stageP, 2.6)
      const scale = 0.955 + stageEase * 0.045
      const yOff = (1 - stageEase) * 28
      wb.style.transform = `translate3d(0, ${yOff.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`
      wb.style.opacity = (0.38 + stageEase * 0.62).toFixed(3)
    }
  }
}

function tickPortal(now: number) {
  const dt = portalLastTime ? Math.min(48, now - portalLastTime) : 16
  portalLastTime = now

  if (!motionEnabled.value) {
    smoothSp = targetSp
  } else {
    // 时间步长归一化指数阻尼：60Hz / 120Hz / 180Hz 体感速度完全一致且丝滑
    smoothSp = damp(smoothSp, targetSp, dt, targetSp >= 0.999 ? 0.00001 : 0.00005)
    if (Math.abs(targetSp - smoothSp) < 0.0025) smoothSp = targetSp
  }

  applyPortalVisual(smoothSp)
  if (Math.abs(targetSp - smoothSp) > 0.0025) {
    portalRaf = requestAnimationFrame(tickPortal)
  } else {
    portalRaf = 0
    portalLastTime = 0
  }
}

function kickPortal() {
  measureScrollProgress()
  if (!portalRaf) {
    portalLastTime = 0
    portalRaf = requestAnimationFrame(tickPortal)
  }
}

/* ── 深夜暗房萤火墨尘画布（仅在全开静止驻留 + 开动效 + 桌面宽屏运转；零帧内 DOM 读取） ── */
interface Mote {
  x: number
  y: number
  r: number
  vy: number
  phase: number
  tint: 'sky' | 'rose'
}

let motes: Mote[] = []
let moteRaf = 0
let moteCtx: CanvasRenderingContext2D | null = null
let moteLastTime = 0
let canvasW = 0
let canvasH = 0
let cachedSkyColor = '#6cd4ff'
let cachedRoseColor = '#ff5c9a'
let canvasResizeObserver: ResizeObserver | null = null

function refreshMoteColors() {
  const el = canvasEl.value
  if (!el) return
  const styles = getComputedStyle(el)
  cachedSkyColor = styles.getPropertyValue('--moyu-tone-sky').trim() || '#6cd4ff'
  cachedRoseColor = styles.getPropertyValue('--moyu-tone-rose').trim() || '#ff5c9a'
}

function startParticles() {
  if (moteRaf || typeof window === 'undefined') return
  if (!motionEnabled.value || !moyuActive.value || !live.value || !workbenchFlat) return
  if (window.innerWidth < 768) return
  const canvas = canvasEl.value
  if (!canvas) return
  if (!moteCtx) moteCtx = canvas.getContext('2d')
  if (!moteCtx) return

  if (!canvasW || !canvasH) {
    canvasW = canvas.clientWidth || window.innerWidth
    canvasH = canvas.clientHeight || window.innerHeight
    canvas.width = canvasW
    canvas.height = canvasH
  }
  refreshMoteColors()

  if (!motes.length) {
    motes = Array.from({ length: 22 }, () => ({
      x: Math.random() * canvasW,
      y: Math.random() * canvasH,
      r: 1 + Math.random() * 1.9,
      vy: 12 + Math.random() * 20, // px/s，与 180Hz 帧率解耦
      phase: Math.random() * Math.PI * 2,
      tint: Math.random() > 0.45 ? 'sky' : 'rose',
    }))
  }

  moteLastTime = 0
  const loop = (now: number) => {
    const c = moteCtx
    if (!c || !motionEnabled.value || !moyuActive.value || !workbenchFlat || !canvasW || !canvasH) {
      moteRaf = 0
      return
    }
    const dt = Math.min(0.05, moteLastTime ? (now - moteLastTime) / 1000 : 0.016)
    moteLastTime = now
    const t = now * 0.001

    c.clearRect(0, 0, canvasW, canvasH)
    scrollWind *= Math.pow(0.08, dt)

    for (const m of motes) {
      m.y -= (m.vy + Math.abs(scrollWind) * 28) * dt
      m.x += (Math.sin(t + m.phase) * 14 + scrollWind * 18) * dt

      if (m.y < -10) {
        m.y = canvasH + 10
        m.x = Math.random() * canvasW
      }
      if (m.x < -10) m.x = canvasW + 10
      if (m.x > canvasW + 10) m.x = -10

      const alpha = 0.2 + 0.3 * Math.sin(t * 1.5 + m.phase)
      c.globalAlpha = Math.max(0, alpha)
      c.fillStyle = m.tint === 'sky' ? cachedSkyColor : cachedRoseColor
      c.beginPath()
      c.arc(m.x, m.y, m.r, 0, Math.PI * 2)
      c.fill()
    }
    c.globalAlpha = 1
    moteRaf = requestAnimationFrame(loop)
  }

  moteRaf = requestAnimationFrame(loop)
}

function stopParticles() {
  if (moteRaf) {
    cancelAnimationFrame(moteRaf)
    moteRaf = 0
  }
}

/* ── 视口激活检测（热路径纯算术零 DOM 读取） ── */
let observer: IntersectionObserver | null = null
let zoneObserver: IntersectionObserver | null = null
let rackResizeObserver: ResizeObserver | null = null
let rootResizeObserver: ResizeObserver | null = null
let fallback = 0
let zoneSnapRaf = 0

function syncActiveFast() {
  if (typeof window === 'undefined') return
  if (!cachedRunwayHeight) measureGeometry()
  const rectTop = cachedRunwayTop - window.scrollY
  const rectBottom = rectTop + cachedRunwayHeight
  const mid = cachedVh * 0.5
  const active = rectTop <= mid && rectBottom >= mid
  if (active !== lastZoneActive) {
    lastZoneActive = active
    moyuActive.value = active
  }
  kickPortal()
}

function onScroll() {
  if (typeof window !== 'undefined') {
    const y = window.scrollY
    scrollWind = Math.max(-3.2, Math.min(3.2, (y - lastScrollY) * 0.035))
    lastScrollY = y
  }
  syncActiveFast()
}

function onResize() {
  measureGeometry()
  syncActiveFast()
  requestAnimationFrame(syncGlider)
}

function onHashChange() {
  measureGeometry()
  syncActiveFast()
  if (typeof window !== 'undefined' && window.location.hash === '#moyu') {
    live.value = true
    window.setTimeout(() => jumpToFullyOpenStage('smooth'), 40)
  }
}

function onKey(e: KeyboardEvent) {
  if (!moyuActive.value || moyuTab.value === 6) return
  const target = e.target as HTMLElement | null
  if (
    target &&
    target.closest('.reader, .bms-viewer, .terra-reader, .kivotos-reader, input, textarea, select')
  )
    return
  if (e.key === 'ArrowRight') {
    e.preventDefault()
    stepVisual(1)
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    stepVisual(-1)
  }
}

watch(
  moyuActive,
  (on) => {
    if (typeof document === 'undefined') return
    // 短暂挂载 data-zone-snap 抑制 <html> 5 个 @property 变量对全站 2500+ 节点连续 61 帧的插值重绘风暴
    const html = document.documentElement
    html.dataset.zoneSnap = '1'
    if (on) {
      html.dataset.zone = 'moyu'
      if (workbenchFlat) startParticles()
      requestAnimationFrame(syncGlider)
    } else {
      delete html.dataset.zone
      stopParticles()
    }
    if (zoneSnapRaf) cancelAnimationFrame(zoneSnapRaf)
    zoneSnapRaf = requestAnimationFrame(() => {
      zoneSnapRaf = requestAnimationFrame(() => {
        zoneSnapRaf = 0
        delete html.dataset.zoneSnap
      })
    })
  },
  { immediate: true },
)

watch(portalMode, () => {
  applyPortalVisual(smoothSp)
})

watch(motionEnabled, () => {
  measureScrollProgress()
  smoothSp = targetSp
  applyPortalVisual(smoothSp)
  if (motionEnabled.value && moyuActive.value) startParticles()
  else stopParticles()
})

watch(moyuTab, (i) => {
  ensureTabMounted(i)
  void nextTick(() => syncGlider())

  // 触发快门扫光与刊号水印微动效
  if (motionEnabled.value) {
    shutterTick.value += 1
    shutterFiring.value = false
    window.clearTimeout(shutterTimer)
    requestAnimationFrame(() => {
      shutterFiring.value = true
      shutterTimer = window.setTimeout(() => {
        shutterFiring.value = false
      }, 480)
    })
  }

  // 若用户在封袋未开全状态下从外部（如 FabMenu / NavDock）点了栏目，自动带进 100% 全开驻留区
  if (moyuActive.value && targetSp < 0.95) {
    jumpToFullyOpenStage('smooth')
  }
})

onMounted(() => {
  const node = root.value
  if (!node) return
  lastScrollY = window.scrollY
  measureGeometry()

  // 提前 1400px 触发异步组件加载，避免刚滚到袋とじ拆封瞬间才下载解析 JS 卡住动画
  const rect = node.getBoundingClientRect()
  if (rect.top < window.innerHeight + 1400) {
    live.value = true
  } else {
    observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return
        live.value = true
        observer?.disconnect()
        observer = null
      },
      { rootMargin: '1400px' },
    )
    observer.observe(node)
  }

  syncActiveFast()
  smoothSp = targetSp
  applyPortalVisual(smoothSp)
  void nextTick(() => syncGlider())

  if (typeof ResizeObserver !== 'undefined') {
    if (rackScrollEl.value) {
      rackResizeObserver = new ResizeObserver(() => {
        syncGlider()
      })
      rackResizeObserver.observe(rackScrollEl.value)
    }
    if (canvasEl.value) {
      canvasResizeObserver = new ResizeObserver((entries) => {
        const box = entries[0]?.contentRect
        if (!box || !canvasEl.value) return
        canvasW = Math.round(box.width)
        canvasH = Math.round(box.height)
        canvasEl.value.width = canvasW
        canvasEl.value.height = canvasH
      })
      canvasResizeObserver.observe(canvasEl.value)
    }
    rootResizeObserver = new ResizeObserver(() => {
      measureGeometry()
    })
    rootResizeObserver.observe(node)
  }
  if (typeof document !== 'undefined' && 'fonts' in document) {
    void document.fonts.ready.then(() => {
      measureGeometry()
      syncGlider()
    })
  }

  if (window.location.hash === '#moyu') {
    live.value = true
    window.setTimeout(() => jumpToFullyOpenStage('auto'), 60)
  }

  zoneObserver = new IntersectionObserver(
    () => {
      measureGeometry()
      syncActiveFast()
    },
    { threshold: [0, 0.15, 0.35, 0.5, 0.75] },
  )
  zoneObserver.observe(node)

  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onResize, { passive: true })
  window.addEventListener('hashchange', onHashChange)
  window.addEventListener('keydown', onKey)

  fallback = window.setTimeout(() => {
    live.value = true
  }, 8000)
})

onUnmounted(() => {
  observer?.disconnect()
  observer = null
  zoneObserver?.disconnect()
  zoneObserver = null
  rackResizeObserver?.disconnect()
  rackResizeObserver = null
  canvasResizeObserver?.disconnect()
  canvasResizeObserver = null
  rootResizeObserver?.disconnect()
  rootResizeObserver = null
  window.clearTimeout(fallback)
  window.clearTimeout(shutterTimer)
  if (portalRaf) cancelAnimationFrame(portalRaf)
  if (zoneSnapRaf) cancelAnimationFrame(zoneSnapRaf)
  stopParticles()
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('hashchange', onHashChange)
  window.removeEventListener('keydown', onKey)
  moyuActive.value = false
  if (typeof document !== 'undefined') {
    delete document.documentElement.dataset.zone
    delete document.documentElement.dataset.zoneSnap
  }
})
</script>

<template>
  <section
    id="moyu"
    ref="root"
    class="moyu"
    :class="{ 'is-static-motion': !motionEnabled }"
    :style="activeToneStyle"
    aria-labelledby="moyu-title"
    data-pagefind-ignore
  >
    <div class="portal-sticky">
      <!-- 深夜同人志暗房底层：静态暗房氛围 + 制图网格 + 萤火粒子 + 印刷套准十字标 -->
      <div class="night-atelier" aria-hidden="true">
        <div class="atelier-grid" />
        <canvas ref="canvasEl" class="ambient-canvas" />
        <span class="crop-mark cm-tl" />
        <span class="crop-mark cm-tr" />
        <span class="crop-mark cm-bl" />
        <span class="crop-mark cm-br" />
      </div>

      <!-- 转场层 1：袋とじ（左右暖白封袋纸页沿邮票锯齿中缝向两侧 3D 掀开） -->
      <div ref="fukuroEl" class="fukuro-curtain" aria-hidden="true">
        <div ref="flapLeftEl" class="paper-flap paper-flap--left">
          <span class="flap-vertical-note">回声記録 · 表紙裏封緘 · ここから深夜付録</span>
        </div>
        <div ref="flapRightEl" class="paper-flap paper-flap--right">
          <span class="flap-vertical-note">袋とじ付録 · 九冊収録 · 夜間閲覧専用</span>
        </div>
        <button
          ref="seamSealEl"
          type="button"
          class="seam-seal"
          title="继续下滑，或直接点击火漆印一键直达深夜附录"
          @click="jumpToFullyOpenStage('smooth')"
        >
          <span class="wax-badge">
            <strong>秘</strong>
            <span>B-SIDE</span>
          </span>
          <span class="seam-caption">✂ 继续下滑或点此拆开深夜附录</span>
        </button>
      </div>

      <!-- 转场层 2：暗房光圈（Iris 备选转场） -->
      <div ref="irisEl" class="iris-curtain" aria-hidden="true">
        <span class="wax-badge">
          <strong>夜</strong>
          <span>IRIS</span>
        </span>
      </div>

      <!-- 方案 A 宽幕工作台：左侧可折叠同人志书脊匣 + 右侧沉浸宽幕舞台 -->
      <div ref="workbenchEl" class="moyu-workbench">
        <div class="atelier-topbar">
          <div class="atb-left">
            <span class="atb-pulse">SIDE-B // AFTER-HOURS APPENDIX</span>
            <span class="atb-sep" aria-hidden="true">·</span>
            <span class="atb-meta">九册摸鱼附录 · 宽幕暗房工作台</span>
          </div>
          <div class="atb-right">
            <div class="portal-switch" role="group" aria-label="入场转场风格">
              <button
                type="button"
                class="ps-btn"
                :class="{ 'is-active': portalMode === 'fukuro' }"
                @click="portalMode = 'fukuro'"
              >
                裁切掀页
              </button>
              <button
                type="button"
                class="ps-btn"
                :class="{ 'is-active': portalMode === 'iris' }"
                @click="portalMode = 'iris'"
              >
                暗房光圈
              </button>
            </div>
            <span class="atb-hint">← / → 切册</span>
          </div>
        </div>

        <div
          class="shell-a"
          :class="{ 'is-collapsed': railCollapsed, 'user-expanded': userExpanded }"
        >
          <!-- 左侧：实体同人志书脊抽屉架 -->
          <aside class="spine-rack" aria-label="摸鱼附录九册书脊">
            <div class="rack-header">
              <div class="rack-brand">
                <span class="rack-eyebrow">APPENDIX SLIPCASE</span>
                <h2 id="moyu-title" class="rack-title">深夜附录 · 九册</h2>
              </div>
              <button
                type="button"
                class="rack-toggle"
                :aria-label="railCollapsed ? '展开左侧书脊架' : '收起左侧书脊架'"
                :title="railCollapsed ? '展开书脊架' : '收起书脊架（舞台更宽）'"
                @click="toggleRail"
              >
                <ChevronRight
                  v-if="railCollapsed"
                  :size="15"
                  :stroke-width="2"
                  aria-hidden="true"
                />
                <ChevronLeft v-else :size="15" :stroke-width="2" aria-hidden="true" />
              </button>
            </div>

            <nav ref="rackScrollEl" class="rack-scroll" aria-label="摸鱼分区栏目">
              <div ref="gliderEl" class="spine-glider" aria-hidden="true" />
              <div class="rack-groups">
                <div v-for="group in MOYU_GROUPS" :key="group.name" class="spine-group">
                  <div class="grp-caption">
                    <span>{{ group.name }}</span>
                    <span>0{{ group.indices.length }}</span>
                  </div>
                  <button
                    v-for="tabIdx in group.indices"
                    :key="MOYU_TABS[tabIdx]!.key"
                    type="button"
                    class="spine-btn"
                    :class="{ 'is-active': moyuTab === tabIdx }"
                    :data-tab="tabIdx"
                    :style="{ '--tone': `var(${MOYU_TABS[tabIdx]!.toneVar})` }"
                    :aria-current="moyuTab === tabIdx ? 'true' : undefined"
                    :title="`${visualNoByIndex[tabIdx]} · ${MOYU_TABS[tabIdx]!.label} — ${MOYU_TABS[tabIdx]!.sub}`"
                    @click="setMoyuTab(tabIdx)"
                  >
                    <span class="spine-emblem" aria-hidden="true">
                      <component
                        :is="TAB_ICONS[MOYU_TABS[tabIdx]!.key]"
                        :size="14"
                        :stroke-width="1.85"
                      />
                      <span class="spine-no">{{ visualNoByIndex[tabIdx] }}</span>
                    </span>
                    <span class="spine-body">
                      <span class="spine-row1">
                        <span class="spine-name">{{ MOYU_TABS[tabIdx]!.label }}</span>
                        <span class="spine-chip">{{ MOYU_TABS[tabIdx]!.chip }}</span>
                      </span>
                      <span class="spine-sub">{{ MOYU_TABS[tabIdx]!.sub }}</span>
                    </span>
                  </button>
                </div>
              </div>
            </nav>

            <div class="rack-footer">
              <span class="rack-foot-hint">抽拉选册</span>
              <span>{{ currentVisualNo }} / 0{{ MOYU_TABS.length }}</span>
            </div>
          </aside>

          <!-- 右侧：宽幕主舞台（托管全部 9 个既有异步组件） -->
          <div class="stage-frame">
            <header class="stage-bar">
              <div class="sb-left">
                <span class="sb-folio">VOL.{{ currentVisualNo }}</span>
                <span class="sb-title">{{ currentTab.label }}</span>
                <span class="sb-divider" aria-hidden="true">/</span>
                <span class="sb-context">{{ currentTab.unit }} · {{ currentTab.sub }}</span>
              </div>
              <div class="sb-right">
                <button
                  type="button"
                  class="sb-step"
                  aria-label="上一册附录"
                  title="上一册"
                  @click="stepVisual(-1)"
                >
                  <ArrowLeft :size="14" :stroke-width="2" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="sb-step"
                  aria-label="下一册附录"
                  title="下一册"
                  @click="stepVisual(1)"
                >
                  <ArrowRight :size="14" :stroke-width="2" aria-hidden="true" />
                </button>
              </div>
            </header>

            <div class="stage-body">
              <div
                class="shutter-wipe"
                :class="{ 'is-firing': shutterFiring }"
                aria-hidden="true"
              />
              <div :key="shutterTick" class="folio-watermark" aria-hidden="true">
                {{ currentVisualNo }}
              </div>

              <div
                v-for="(Comp, idx) in TAB_COMPONENTS"
                :key="MOYU_TABS[idx]!.key"
                v-show="moyuTab === idx"
                class="stage-pane"
                :class="{ 'is-entered': moyuTab === idx }"
              >
                <div v-if="shouldMountTab(idx)" class="page-fill">
                  <component :is="Comp" />
                </div>
                <span v-else class="moyu-skeleton" aria-hidden="true" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
/* ═══════════════════════════════════════════════════════════════
 *  跑道与吸顶舞台：零 overflow:hidden 祖先干扰，保证 100% 稳定吸顶
 * ═══════════════════════════════════════════════════════════════ */
.moyu {
  position: relative;
  margin-top: 48px;
  height: 210vh;
  background: var(--moyu-atelier-bg);
  overflow: visible;
  isolation: isolate;
  --sp: 0;
}

.moyu.is-static-motion {
  height: auto;
  min-height: 100dvh;
}

.portal-sticky {
  position: sticky;
  top: 0;
  height: 100dvh;
  width: 100%;
  /* 底部为 NavDock（高 54px + 距底 16px）预留 80px 净空，绝不遮挡舞台 */
  padding: 14px 0 80px;
  overflow: hidden;
  overflow: clip;
  background: var(--moyu-atelier-bg);
  color: var(--ink);
  display: flex;
  align-items: center;
  justify-content: center;
}

.moyu.is-static-motion .portal-sticky {
  position: relative;
  height: auto;
  min-height: 100dvh;
  padding-block: 32px 86px;
}

/* ── 暗房环境底层（全走 tokens.css 令牌，零硬编码色值） ── */
.night-atelier {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  contain: strict;
  background:
    radial-gradient(
      ellipse 64% 54% at 84% 12%,
      color-mix(in srgb, var(--moyu-tone-rose) 16%, transparent),
      transparent 68%
    ),
    radial-gradient(
      ellipse 58% 54% at 12% 88%,
      color-mix(in srgb, var(--moyu-tone-sky) 13%, transparent),
      transparent 68%
    ),
    linear-gradient(180deg, var(--moyu-atelier-bg) 0%, var(--moyu-atelier-deep) 100%);
}

.atelier-grid {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(
      to right,
      color-mix(in srgb, var(--moyu-line-hi) 30%, transparent) 1px,
      transparent 1px
    ),
    linear-gradient(
      to bottom,
      color-mix(in srgb, var(--moyu-line-hi) 30%, transparent) 1px,
      transparent 1px
    );
  background-size: 52px 52px;
  mask-image: radial-gradient(ellipse 88% 76% at 50% 50%, black 12%, transparent 88%);
  -webkit-mask-image: radial-gradient(ellipse 88% 76% at 50% 50%, black 12%, transparent 88%);
}

.ambient-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

/* 四角印刷套准十字标（トンボ） */
.crop-mark {
  position: absolute;
  width: 16px;
  height: 16px;
  opacity: 0.44;
}

.crop-mark::before,
.crop-mark::after {
  content: '';
  position: absolute;
  background: var(--moyu-line-hi);
}

.crop-mark::before {
  width: 100%;
  height: 1px;
  top: 50%;
  left: 0;
}

.crop-mark::after {
  height: 100%;
  width: 1px;
  left: 50%;
  top: 0;
}

.cm-tl {
  top: 12px;
  left: 16px;
}

.cm-tr {
  top: 12px;
  right: 16px;
}

.cm-bl {
  bottom: 12px;
  left: 16px;
}

.cm-br {
  bottom: 12px;
  right: 16px;
}

/* ── 转场遮罩：袋とじ 左右暖白封袋纸 + 邮票锯齿孔 + 火漆朱印 ── */
.fukuro-curtain,
.iris-curtain {
  position: absolute;
  inset: 0;
  z-index: 30;
  pointer-events: none;
  overflow: hidden;
}

.iris-curtain {
  visibility: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--moyu-flap-bg);
  will-change: transform, opacity;
  contain: layout paint style;
}

.paper-flap {
  position: absolute;
  top: -6%;
  bottom: -6%;
  width: 54%;
  background: radial-gradient(circle at 50% 40%, var(--moyu-flap-hi), var(--moyu-flap-bg) 78%);
  color: var(--moyu-flap-ink);
  display: flex;
  align-items: center;
  will-change: transform, opacity;
  contain: layout paint style;
}

.paper-flap--left {
  left: -2%;
  justify-content: flex-end;
  padding-right: 48px;
  border-right: 2px dashed var(--moyu-flap-line);
  transform-origin: left top;
}

.paper-flap--right {
  right: -2%;
  justify-content: flex-start;
  padding-left: 48px;
  border-left: 2px dashed var(--moyu-flap-line);
  transform-origin: right top;
}

/* 纯线性渐变边缘阴影替代 60px 高斯 box-shadow，零 GPU 模糊开销 */
.paper-flap--left::before,
.paper-flap--right::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  width: 38px;
  pointer-events: none;
}

.paper-flap--left::before {
  right: -38px;
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--moyu-atelier-deep) 68%, transparent),
    transparent
  );
}

.paper-flap--right::before {
  left: -38px;
  background: linear-gradient(
    270deg,
    color-mix(in srgb, var(--moyu-atelier-deep) 68%, transparent),
    transparent
  );
}

.paper-flap--left::after,
.paper-flap--right::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  width: 14px;
  background-image: radial-gradient(circle, var(--moyu-flap-hole) 3px, transparent 3.5px);
  background-size: 14px 18px;
  pointer-events: none;
}

.paper-flap--left::after {
  right: 6px;
}

.paper-flap--right::after {
  left: 6px;
}

.flap-vertical-note {
  writing-mode: vertical-rl;
  font-family: var(--font-quote);
  font-size: 13px;
  letter-spacing: 0.32em;
  opacity: 0.75;
  user-select: none;
}

.seam-seal {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 35;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  pointer-events: auto;
  will-change: transform, opacity;
}

.wax-badge {
  width: 82px;
  height: 82px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, var(--moyu-seal-bg), var(--moyu-seal-deep) 85%);
  border: 2px solid color-mix(in srgb, var(--moyu-seal-ink) 55%, transparent);
  box-shadow:
    0 12px 30px color-mix(in srgb, var(--moyu-seal-deep) 55%, transparent),
    inset 0 0 0 5px color-mix(in srgb, var(--moyu-seal-ink) 16%, transparent);
  color: var(--moyu-seal-ink);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  font-family: var(--font-quote);
  transition: transform var(--t-fast) var(--ease-spring);
}

.seam-seal:hover .wax-badge {
  transform: scale(1.06) rotate(-4deg);
}

.wax-badge strong {
  font-size: 24px;
  line-height: 1;
}

.wax-badge span {
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.16em;
  margin-top: 4px;
  opacity: 0.92;
}

.seam-caption {
  padding: 4px 14px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--moyu-flap-hi) 92%, transparent);
  border: 1px solid var(--moyu-flap-line);
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.14em;
  color: var(--moyu-seal-bg);
  white-space: nowrap;
}

/* ═══════════════════════════════════════════════════════════════
 *  方案 A 宽幕工作台：突破 1200px 限制至 1600px × 860px
 * ═══════════════════════════════════════════════════════════════ */
.moyu-workbench {
  position: relative;
  z-index: 10;
  width: min(1600px, calc(100vw - 32px));
  height: clamp(560px, calc(100dvh - 102px), 860px);
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: var(--ink);
  will-change: transform, opacity;
  contain: layout style;
}

.atelier-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 4px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
  letter-spacing: 0.08em;
  flex-shrink: 0;
}

.atb-left,
.atb-right {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.atb-pulse {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--active-tone);
  font-weight: 600;
  white-space: nowrap;
}

.atb-pulse::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--active-tone);
  box-shadow: 0 0 10px var(--active-tone);
  animation: liveBlink 2.2s infinite ease-in-out;
}

@keyframes liveBlink {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.4;
    transform: scale(0.8);
  }
}

.atb-meta {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.portal-switch {
  display: inline-flex;
  padding: 2px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 72%, transparent);
  gap: 2px;
}

.ps-btn {
  padding: 2px 9px;
  border-radius: var(--r-pill);
  font-size: 10.5px;
  color: var(--ink-soft);
  transition:
    color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
  white-space: nowrap;
}

.ps-btn:hover {
  color: var(--ink);
}

.ps-btn.is-active {
  background: color-mix(in srgb, var(--active-tone) 24%, var(--moyu-surface-hi));
  color: var(--ink);
  font-weight: 600;
}

.atb-hint {
  white-space: nowrap;
  opacity: 0.76;
}

/* 主网格 */
.shell-a {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 242px minmax(0, 1fr);
  gap: 12px;
  transition: grid-template-columns 340ms var(--ease-out);
}

.shell-a.is-collapsed {
  grid-template-columns: 74px minmax(0, 1fr);
}

/* ── 左侧：同人志书脊抽屉架 ── */
.spine-rack {
  position: relative;
  display: flex;
  flex-direction: column;
  border-radius: 18px;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--surface) 96%, var(--moyu-atelier-bg)),
    color-mix(in srgb, var(--bg-soft) 98%, var(--moyu-atelier-deep))
  );
  border: 1px solid var(--line);
  box-shadow:
    var(--shadow),
    inset 0 1px 0 color-mix(in srgb, var(--ink) 6%, transparent);
  overflow: hidden;
  contain: layout paint style;
}

.rack-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 12px 10px 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
}

.rack-brand {
  min-width: 0;
  overflow: hidden;
}

.rack-eyebrow {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.18em;
  color: var(--accent);
  display: block;
}

.rack-title {
  font-family: var(--font-quote);
  font-size: 15.5px;
  font-weight: 700;
  color: var(--ink);
  letter-spacing: 0.04em;
  margin-top: 2px;
  white-space: nowrap;
}

.rack-toggle {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid var(--moyu-line-hi);
  background: color-mix(in srgb, var(--moyu-atelier-bg) 72%, transparent);
  color: var(--ink-soft);
  display: grid;
  place-items: center;
  flex-shrink: 0;
  transition:
    color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out),
    transform var(--t-fast) var(--ease-spring);
}

.rack-toggle:hover {
  color: var(--ink);
  border-color: var(--active-tone);
  transform: scale(1.06);
}

.shell-a.is-collapsed .rack-brand,
.shell-a.is-collapsed .grp-caption,
.shell-a.is-collapsed .spine-body,
.shell-a.is-collapsed .rack-foot-hint {
  display: none;
}

.shell-a.is-collapsed .rack-header {
  justify-content: center;
  padding: 12px 8px 10px;
}

.rack-scroll {
  position: relative;
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 9px;
  scrollbar-width: none;
}

.rack-scroll::-webkit-scrollbar {
  display: none;
}

.rack-groups {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.spine-glider {
  position: absolute;
  left: 9px;
  right: 9px;
  top: 0;
  height: 48px;
  border-radius: 12px;
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--active-tone) 22%, var(--moyu-surface-hi)),
    color-mix(in srgb, var(--active-tone) 7%, var(--surface))
  );
  border: 1px solid color-mix(in srgb, var(--active-tone) 52%, transparent);
  box-shadow:
    var(--shadow),
    inset 3px 0 0 var(--active-tone);
  pointer-events: none;
  z-index: 0;
  transition:
    transform 360ms var(--ease-spring),
    height 260ms var(--ease-out),
    border-color 280ms linear;
}

.spine-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
  position: relative;
  z-index: 1;
}

.grp-caption {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 8px 3px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.14em;
  color: var(--moyu-ink-dim);
}

.spine-btn {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 9px 7px 10px;
  border-radius: 12px;
  text-align: left;
  transition:
    transform 240ms var(--ease-spring),
    background-color 180ms ease;
}

.spine-btn::before {
  content: '';
  position: absolute;
  left: 3px;
  top: 24%;
  bottom: 24%;
  width: 2.5px;
  border-radius: var(--r-pill);
  background: var(--tone);
  opacity: 0.46;
  transition:
    opacity 220ms ease,
    top 220ms var(--ease-spring),
    bottom 220ms var(--ease-spring);
}

.spine-btn:hover {
  transform: translateX(4px);
  background: color-mix(in srgb, var(--ink) 4%, transparent);
}

.spine-btn:hover::before {
  opacity: 1;
  top: 16%;
  bottom: 16%;
}

.spine-btn.is-active {
  transform: translateX(2px);
}

.spine-btn.is-active::before {
  opacity: 0;
}

.shell-a.is-collapsed .spine-btn {
  justify-content: center;
  padding: 9px 4px;
}

.shell-a.is-collapsed .spine-btn:hover,
.shell-a.is-collapsed .spine-btn.is-active {
  transform: none;
}

.spine-emblem {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--ink) 10%, transparent);
  background: color-mix(in srgb, var(--moyu-atelier-bg) 72%, transparent);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--ink-soft);
  transition:
    background-color 220ms ease,
    color 220ms ease,
    transform 240ms var(--ease-spring),
    box-shadow 240ms ease;
}

.spine-no {
  font-family: var(--font-mono);
  font-size: 8px;
  letter-spacing: 0.05em;
  opacity: 0.68;
  line-height: 1;
  margin-top: 2px;
}

.spine-btn.is-active .spine-emblem {
  background: var(--tone);
  border-color: var(--tone);
  color: var(--moyu-atelier-bg);
  box-shadow: 0 0 14px color-mix(in srgb, var(--tone) 45%, transparent);
  transform: rotate(-3deg) scale(1.04);
}

.spine-btn.is-active .spine-no {
  opacity: 0.92;
  font-weight: 700;
}

.spine-body {
  min-width: 0;
  flex: 1;
}

.spine-row1 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.spine-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1.25;
}

.spine-chip {
  font-family: var(--font-mono);
  font-size: 9px;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid color-mix(in srgb, var(--tone) 38%, transparent);
  background: color-mix(in srgb, var(--tone) 12%, transparent);
  color: var(--tone);
  white-space: nowrap;
}

.spine-sub {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  line-height: 1.3;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rack-footer {
  padding: 8px 14px;
  border-top: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
  background: color-mix(in srgb, var(--moyu-atelier-deep) 60%, transparent);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
}

.shell-a.is-collapsed .rack-footer {
  justify-content: center;
  padding: 8px 4px;
}

/* ── 右侧：宽幕主舞台框架 ── */
.stage-frame {
  position: relative;
  display: flex;
  flex-direction: column;
  border-radius: 18px;
  background: var(--surface);
  color: var(--ink);
  border: 1px solid color-mix(in srgb, var(--active-tone) 26%, var(--line));
  box-shadow:
    var(--shadow-lift),
    0 0 56px -16px color-mix(in srgb, var(--active-tone) 22%, transparent),
    inset 0 1px 0 color-mix(in srgb, var(--ink) 7%, transparent);
  overflow: hidden;
  min-width: 0;
  transition:
    border-color 300ms ease,
    box-shadow 360ms ease;
}

.stage-frame::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  background: linear-gradient(
    90deg,
    transparent 0%,
    var(--active-tone) 36%,
    var(--accent) 72%,
    transparent 100%
  );
  z-index: 20;
  opacity: 0.85;
}

.stage-bar {
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 14px;
  background: color-mix(in srgb, var(--moyu-atelier-bg) 84%, transparent);
  border-bottom: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
  flex-shrink: 0;
}

.sb-left {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.sb-folio {
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  padding: 2px 8px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--active-tone) 18%, transparent);
  border: 1px solid color-mix(in srgb, var(--active-tone) 50%, transparent);
  color: var(--active-tone);
  white-space: nowrap;
}

.sb-title {
  font-family: var(--font-quote);
  font-size: 14.5px;
  font-weight: 700;
  color: var(--ink);
  white-space: nowrap;
}

.sb-divider {
  color: var(--moyu-ink-dim);
}

.sb-context {
  font-size: 12px;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sb-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.sb-step {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 76%, transparent);
  color: var(--ink-soft);
  display: grid;
  place-items: center;
  transition:
    color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out),
    transform var(--t-fast) var(--ease-spring);
}

.sb-step:hover {
  color: var(--active-tone);
  border-color: var(--active-tone);
  transform: translateY(-1px);
}

.stage-body {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.shutter-wipe {
  position: absolute;
  inset: 0;
  z-index: 18;
  pointer-events: none;
  background: linear-gradient(
    105deg,
    transparent 0%,
    color-mix(in srgb, var(--active-tone) 16%, transparent) 48%,
    color-mix(in srgb, var(--ink) 10%, transparent) 52%,
    transparent 100%
  );
  transform: translateX(-110%);
}

.shutter-wipe.is-firing {
  animation: shutterSweep 460ms var(--ease-out);
}

@keyframes shutterSweep {
  0% {
    transform: translateX(-105%);
    opacity: 1;
  }
  100% {
    transform: translateX(115%);
    opacity: 0;
  }
}

.folio-watermark {
  position: absolute;
  right: 18px;
  top: 4px;
  font-family: var(--font-mono);
  font-size: clamp(64px, 8vw, 116px);
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.05em;
  color: transparent;
  -webkit-text-stroke: 1px color-mix(in srgb, var(--ink) 7%, transparent);
  pointer-events: none;
  user-select: none;
  z-index: 1;
  animation: watermarkFade 720ms var(--ease-out) both;
}

@keyframes watermarkFade {
  0% {
    opacity: 0;
    transform: translateX(22px);
  }
  35% {
    opacity: 0.9;
    transform: translateX(0);
  }
  100% {
    opacity: 0.14;
    transform: translateX(0);
  }
}

.stage-pane {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 2;
  contain: layout style;
}

.stage-pane.is-entered {
  animation: paneRise 320ms var(--ease-out) both;
}

@keyframes paneRise {
  from {
    opacity: 0.25;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.page-fill {
  width: 100%;
  height: 100%;
}

.page-fill > * {
  height: 100%;
}

.moyu-skeleton {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 12px;
  border: 1px dashed var(--line);
  background: color-mix(in srgb, var(--surface) 60%, transparent);
}

/* ── 中窄屏（721px–1040px）：书脊自动折成 74px 细图标柱，最大化保留舞台宽 ── */
@media (max-width: 1040px) and (min-width: 721px) {
  .shell-a:not(.user-expanded) {
    grid-template-columns: 74px minmax(0, 1fr);
  }

  .shell-a:not(.user-expanded) .rack-brand,
  .shell-a:not(.user-expanded) .grp-caption,
  .shell-a:not(.user-expanded) .spine-body,
  .shell-a:not(.user-expanded) .rack-foot-hint {
    display: none;
  }

  .shell-a:not(.user-expanded) .rack-header {
    justify-content: center;
    padding: 12px 8px 10px;
  }

  .shell-a:not(.user-expanded) .spine-btn {
    justify-content: center;
    padding: 9px 4px;
  }

  .shell-a:not(.user-expanded) .rack-footer {
    justify-content: center;
    padding: 8px 4px;
  }
}

/* ── 移动端（<= 720px）：书脊折成顶部单行流畅横滑条，舞台占满余下视口 ── */
@media (max-width: 720px) {
  .moyu {
    margin-top: 32px;
    height: 185vh;
  }

  .portal-sticky {
    padding: 8px 0 74px;
  }

  .moyu-workbench {
    width: calc(100vw - 16px);
    height: calc(100dvh - 88px);
    gap: 6px;
  }

  .atb-meta,
  .atb-sep,
  .atb-hint,
  .sb-context,
  .sb-divider {
    display: none;
  }

  .shell-a,
  .shell-a.is-collapsed {
    grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 6px;
  }

  .spine-rack {
    border-radius: 14px;
  }

  .rack-header,
  .rack-footer,
  .grp-caption,
  .spine-sub,
  .spine-chip,
  .spine-glider {
    display: none;
  }

  .rack-scroll {
    padding: 5px 6px;
    overflow-x: auto;
    overflow-y: hidden;
  }

  .rack-groups,
  .spine-group {
    flex-direction: row;
    gap: 4px;
  }

  .spine-btn {
    width: auto;
    padding: 5px 9px;
    gap: 7px;
    white-space: nowrap;
  }

  .spine-btn::before {
    display: none;
  }

  .spine-btn:hover,
  .spine-btn.is-active {
    transform: none;
  }

  .spine-btn.is-active {
    background: color-mix(in srgb, var(--tone) 22%, var(--moyu-surface-hi));
    border: 1px solid color-mix(in srgb, var(--tone) 55%, transparent);
  }

  .spine-emblem {
    width: 24px;
    height: 24px;
    border-radius: 7px;
  }

  .spine-no {
    display: none;
  }

  .spine-name {
    font-size: 12px;
  }

  .stage-frame {
    border-radius: 14px;
  }

  .stage-bar {
    height: 36px;
    padding: 0 10px;
  }

  .flap-vertical-note {
    display: none;
  }
}

/* ── 减少动效降级 ── */
@media (prefers-reduced-motion: reduce) {
  .moyu {
    height: auto;
    min-height: 100dvh;
  }

  .portal-sticky {
    position: relative;
    height: auto;
    min-height: 100dvh;
  }

  .fukuro-curtain,
  .iris-curtain {
    display: none;
  }

  .atb-pulse::before,
  .shutter-wipe.is-firing,
  .folio-watermark,
  .stage-pane.is-entered {
    animation: none;
  }
}

[data-motion='off'] .fukuro-curtain,
[data-motion='off'] .iris-curtain {
  display: none;
}

[data-motion='off'] .atb-pulse::before,
[data-motion='off'] .shutter-wipe.is-firing,
[data-motion='off'] .folio-watermark,
[data-motion='off'] .stage-pane.is-entered {
  animation: none;
}
</style>
