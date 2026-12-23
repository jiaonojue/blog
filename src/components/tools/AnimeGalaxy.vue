<script setup lang="ts">
/**
 * E3 · 二次元星图（动漫制作社 × 个人观影宇宙）。
 *
 * 把全库 9,312 部动漫按制作社聚合成 24 个主星系团 + 外环独立星带，
 * 自动联动站主 174 部评分表与 B4 Bangumi 追番清单，点亮你看过的星辰。
 * 纯 Canvas 2D 按需重绘（静止 0 CPU 占用），支持拖拽平移、滚轮缩放、
 * 点击星系聚焦、悬停详情与直跳 /anime/:id。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Compass, Eye, Maximize2, RotateCcw, Search, Sparkles, ZoomIn, ZoomOut } from '@lucide/vue'
import { loadBrowse } from '@/composables/useAnimeChronicle'
import { loadAnimeList, normalizeTitle } from '@/composables/useAnimeList'
import { useBangumiSync, watchTypeLabel } from '@/composables/useBangumiSync'
import { unlockStamp } from '@/composables/useStampBook'
import { withBase } from '@/composables/useContent'
import { resolvedTheme } from '@/composables/useSettings'
import type { AnimeCard } from '@/types/anime'

type StarKind = 'supernova' | 'watched' | 'watching' | 'unseen'

interface StarNode {
  card: AnimeCard
  x: number
  y: number
  r: number
  kind: StarKind
  studioIdx: number
  score10?: number
  watchLabel?: string
}

interface StudioCluster {
  name: string
  cx: number
  cy: number
  radius: number
  total: number
  lit: number
}

const router = useRouter()
const { watchlistMap } = useBangumiSync()

const canvasRef = ref<HTMLCanvasElement | null>(null)
const hostRef = ref<HTMLElement | null>(null)

const loading = ref(true)
const error = ref('')
const filterMode = ref<'all' | 'lit'>('all')
const searchStudio = ref('')
const activeClusterIdx = ref<number | null>(null)

const clusters = ref<StudioCluster[]>([])
const stars = ref<StarNode[]>([])
const hoveredStar = ref<StarNode | null>(null)
const hoverPos = ref({ x: 0, y: 0 })

// 视口变换（世界坐标 -> 画布中心偏移）
const cam = { x: 0, y: 0, scale: 0.72 }
let dragging = false
let dragMoved = false
let dragStart = { x: 0, y: 0, cx: 0, cy: 0 }
let paintRaf = 0

function withAlpha(color: string, alpha: number): string {
  const s = color.trim()
  if (s.startsWith('#')) {
    const hex = s.slice(1)
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((c) => c + c)
            .join('')
        : hex
    const n = parseInt(full.slice(0, 6), 16)
    if (Number.isFinite(n)) {
      return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
    }
  }
  const m = s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/)
  if (m) return `rgba(${m[1]},${m[2]},${m[3]},${alpha})`
  return s
}

function readPalette() {
  const cs = getComputedStyle(hostRef.value ?? document.documentElement)
  const get = (k: string, fb: string) => cs.getPropertyValue(k).trim() || fb
  return {
    bg: get('--bg', '#0b0a12'),
    bgSoft: get('--bg-soft', '#12101c'),
    surface: get('--surface', '#171426'),
    ink: get('--ink', '#f3efff'),
    inkSoft: get('--ink-soft', '#a79fbe'),
    line: get('--line', '#2a2440'),
    accent: get('--accent', '#ff4d9d'),
    localInk: get('--local-ink', '#4ec499'),
    stampInk: get('--stamp-ink', '#c93c56'),
    fontDisplay: get('--font-display', 'sans-serif'),
    fontMono: get('--font-mono', 'monospace'),
  }
}

const litTotal = computed(() => stars.value.filter((s) => s.kind !== 'unseen').length)

const topMasteryStudios = computed(() =>
  clusters.value
    .map((c, idx) => ({ ...c, idx, pct: c.total ? Math.round((c.lit / c.total) * 100) : 0 }))
    .filter((c) => c.name !== '独立 / 其他制作社')
    .sort((a, b) => b.lit - a.lit || b.total - a.total)
    .slice(0, 10),
)

const matchingClusters = computed(() => {
  const q = searchStudio.value.trim().toLowerCase()
  if (!q) return []
  return clusters.value
    .map((c, idx) => ({ ...c, idx }))
    .filter((c) => c.name.toLowerCase().includes(q))
    .slice(0, 8)
})

function buildGalaxy(all: AnimeCard[], ratedScoreMap: Map<string, number>): void {
  const wl = watchlistMap.value
  // 按制作社分组
  const byStudio = new Map<string, AnimeCard[]>()
  for (const card of all) {
    const key = (card.studio || '').trim() || '__OTHER__'
    const arr = byStudio.get(key)
    if (arr) arr.push(card)
    else byStudio.set(key, [card])
  }

  // 选出前 24 个大制作社作为主星系团
  const ranked = [...byStudio.entries()]
    .filter(([k]) => k !== '__OTHER__')
    .sort((a, b) => b[1].length - a[1].length)

  const mainStudios = ranked.slice(0, 24)
  const mainSet = new Set(mainStudios.map(([k]) => k))
  const others: AnimeCard[] = []
  for (const [k, arr] of byStudio.entries()) {
    if (!mainSet.has(k)) others.push(...arr)
  }

  const nextClusters: StudioCluster[] = []
  const nextStars: StarNode[] = []

  const classify = (card: AnimeCard): { kind: StarKind; score10?: number; watchLabel?: string } => {
    const wlEntry = wl[card.id]
    const normScore = ratedScoreMap.get(normalizeTitle(card.title))
    const score = card.score10 ?? normScore
    if (wlEntry) {
      const watchLabel = `${watchTypeLabel(wlEntry.type)} · 第${wlEntry.epStatus}话`
      if (wlEntry.type === 3 || wlEntry.type === 1) {
        return { kind: 'watching', score10: score, watchLabel }
      }
      if (wlEntry.type === 2) {
        return {
          kind: score && score >= 8.5 ? 'supernova' : 'watched',
          score10: score,
          watchLabel,
        }
      }
    }
    if (score !== undefined) {
      return { kind: score >= 8.5 ? 'supernova' : 'watched', score10: score }
    }
    return { kind: 'unseen' }
  }

  // 两圈排布 24 个主星系（内圈 8 个超大社，外圈 16 个名社）
  mainStudios.forEach(([studioName, items], idx) => {
    const inner = idx < 8
    const ringCount = inner ? 8 : 16
    const ringIdx = inner ? idx : idx - 8
    const ringRadius = inner ? 240 : 510
    const angle = (ringIdx / ringCount) * Math.PI * 2 + (inner ? -0.35 : 0.12)
    const cx = Math.cos(angle) * ringRadius
    const cy = Math.sin(angle) * ringRadius

    const sorted = [...items].sort((a, b) => a.year - b.year)
    const clusterRadius = Math.max(42, Math.min(92, Math.sqrt(sorted.length) * 6.4))
    let lit = 0

    sorted.forEach((card, i) => {
      const golden = i * 2.3999632
      const ratio = Math.sqrt((i + 1) / (sorted.length + 1))
      const dist = ratio * clusterRadius
      const x = cx + Math.cos(golden) * dist
      const y = cy + Math.sin(golden) * dist
      const cls = classify(card)
      if (cls.kind !== 'unseen') lit += 1
      const r =
        cls.kind === 'supernova'
          ? 3.8
          : cls.kind === 'watching'
            ? 3.2
            : cls.kind === 'watched'
              ? 2.8
              : 1.5
      nextStars.push({
        card,
        x,
        y,
        r,
        kind: cls.kind,
        studioIdx: idx,
        score10: cls.score10,
        watchLabel: cls.watchLabel,
      })
    })

    nextClusters.push({
      name: studioName,
      cx,
      cy,
      radius: clusterRadius,
      total: sorted.length,
      lit,
    })
  })

  // 外环独立星带
  const otherIdx = nextClusters.length
  let otherLit = 0
  others.forEach((card, i) => {
    const angle = (i / Math.max(1, others.length)) * Math.PI * 2 + (card.year % 7) * 0.04
    const band = 670 + ((i * 37) % 140)
    const x = Math.cos(angle) * band
    const y = Math.sin(angle) * band
    const cls = classify(card)
    if (cls.kind !== 'unseen') otherLit += 1
    nextStars.push({
      card,
      x,
      y,
      r: cls.kind === 'supernova' ? 3.4 : cls.kind === 'unseen' ? 1.15 : 2.5,
      kind: cls.kind,
      studioIdx: otherIdx,
      score10: cls.score10,
      watchLabel: cls.watchLabel,
    })
  })

  nextClusters.push({
    name: '独立 / 其他制作社',
    cx: 0,
    cy: 0,
    radius: 740,
    total: others.length,
    lit: otherLit,
  })

  clusters.value = nextClusters
  stars.value = nextStars
}

function requestPaint(): void {
  if (paintRaf) return
  paintRaf = requestAnimationFrame(() => {
    paintRaf = 0
    draw()
  })
}

function draw(): void {
  const cv = canvasRef.value
  if (!cv) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = Math.max(300, cv.clientWidth || 720)
  const h = Math.max(360, cv.clientHeight || 520)
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr)
    cv.height = Math.round(h * dpr)
  }
  const ctx = cv.getContext('2d')
  if (!ctx) return

  const pal = readPalette()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  // 背景渐变
  const bgGrad = ctx.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, Math.max(w, h) * 0.72)
  bgGrad.addColorStop(0, pal.surface)
  bgGrad.addColorStop(1, pal.bg)
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, w, h)

  ctx.save()
  ctx.translate(w / 2 + cam.x, h / 2 + cam.y)
  ctx.scale(cam.scale, cam.scale)

  // 同心轨道参考环
  ctx.strokeStyle = withAlpha(pal.line, 0.55)
  ctx.lineWidth = 1 / cam.scale
  ctx.setLineDash([6 / cam.scale, 8 / cam.scale])
  for (const r of [240, 510, 740]) {
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.setLineDash([])

  // 制作社星云底晕
  clusters.value.forEach((c, idx) => {
    if (c.name === '独立 / 其他制作社') return
    const focused = activeClusterIdx.value === idx
    const g = ctx.createRadialGradient(c.cx, c.cy, 4, c.cx, c.cy, c.radius * 1.18)
    const glowCol = c.lit > 0 ? pal.accent : pal.inkSoft
    g.addColorStop(0, withAlpha(glowCol, focused ? 0.24 : c.lit > 0 ? 0.13 : 0.05))
    g.addColorStop(1, withAlpha(glowCol, 0))
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(c.cx, c.cy, c.radius * 1.18, 0, Math.PI * 2)
    ctx.fill()

    if (focused) {
      ctx.strokeStyle = withAlpha(pal.accent, 0.65)
      ctx.lineWidth = 1.6 / cam.scale
      ctx.beginPath()
      ctx.arc(c.cx, c.cy, c.radius * 1.08, 0, Math.PI * 2)
      ctx.stroke()
    }
  })

  // 绘制 9,312 颗星点（先画暗星，再画亮星确保高亮不被压住）
  const onlyLit = filterMode.value === 'lit'
  if (!onlyLit) {
    ctx.fillStyle = withAlpha(pal.inkSoft, 0.28)
    ctx.beginPath()
    for (const s of stars.value) {
      if (s.kind !== 'unseen') continue
      if (activeClusterIdx.value !== null && s.studioIdx !== activeClusterIdx.value) continue
      ctx.moveTo(s.x + s.r, s.y)
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2)
    }
    ctx.fill()
  }

  for (const s of stars.value) {
    if (s.kind === 'unseen') continue
    const dimmed = activeClusterIdx.value !== null && s.studioIdx !== activeClusterIdx.value
    const col = s.kind === 'watching' ? pal.localInk : pal.accent
    const alpha = dimmed ? 0.22 : 1
    const rad = s.r / Math.max(0.7, Math.min(1.6, cam.scale * 0.85))

    if (s.kind === 'supernova' && !dimmed) {
      ctx.fillStyle = withAlpha(col, 0.26)
      ctx.beginPath()
      ctx.arc(s.x, s.y, rad * 2.4, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = withAlpha(col, alpha)
    ctx.beginPath()
    ctx.arc(s.x, s.y, rad, 0, Math.PI * 2)
    ctx.fill()
  }

  // 悬停星点高亮外环
  if (hoveredStar.value) {
    const hs = hoveredStar.value
    ctx.strokeStyle = pal.ink
    ctx.lineWidth = 2 / cam.scale
    ctx.beginPath()
    ctx.arc(hs.x, hs.y, Math.max(6, hs.r * 2.2) / Math.max(0.7, cam.scale * 0.8), 0, Math.PI * 2)
    ctx.stroke()
  }

  // 制作社标签
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const fontSize = Math.max(10, Math.min(14, 12 / Math.pow(cam.scale, 0.35)))
  ctx.font = `700 ${fontSize}px ${pal.fontMono}`
  clusters.value.forEach((c, idx) => {
    if (c.name === '独立 / 其他制作社') return
    const focused = activeClusterIdx.value === idx
    ctx.fillStyle = focused
      ? pal.accent
      : c.lit > 0
        ? withAlpha(pal.ink, 0.9)
        : withAlpha(pal.inkSoft, 0.72)
    ctx.fillText(c.name, c.cx, c.cy - c.radius - 10 / cam.scale)
  })

  ctx.restore()
}

function screenToWorld(clientX: number, clientY: number): { wx: number; wy: number } {
  const cv = canvasRef.value
  if (!cv) return { wx: 0, wy: 0 }
  const rect = cv.getBoundingClientRect()
  const sx = clientX - rect.left
  const sy = clientY - rect.top
  return {
    wx: (sx - rect.width / 2 - cam.x) / cam.scale,
    wy: (sy - rect.height / 2 - cam.y) / cam.scale,
  }
}

function hitTest(clientX: number, clientY: number): StarNode | null {
  const { wx, wy } = screenToWorld(clientX, clientY)
  const tol = 12 / cam.scale
  const tol2 = tol * tol
  const onlyLit = filterMode.value === 'lit'
  let best: StarNode | null = null
  let bestD2 = tol2
  for (const s of stars.value) {
    if (onlyLit && s.kind === 'unseen') continue
    if (activeClusterIdx.value !== null && s.studioIdx !== activeClusterIdx.value) continue
    const dx = s.x - wx
    const dy = s.y - wy
    const d2 = dx * dx + dy * dy
    // 优先命中亮星
    const weight = s.kind === 'unseen' ? 1.4 : 0.75
    if (d2 * weight < bestD2) {
      bestD2 = d2 * weight
      best = s
    }
  }
  return best
}

function onPointerDown(e: PointerEvent): void {
  dragging = true
  dragMoved = false
  dragStart = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}

function onPointerMove(e: PointerEvent): void {
  const cv = canvasRef.value
  if (!cv) return
  if (dragging) {
    const dx = e.clientX - dragStart.x
    const dy = e.clientY - dragStart.y
    if (Math.hypot(dx, dy) > 4) dragMoved = true
    cam.x = dragStart.cx + dx
    cam.y = dragStart.cy + dy
    hoveredStar.value = null
    requestPaint()
    return
  }
  const rect = cv.getBoundingClientRect()
  hoverPos.value = { x: e.clientX - rect.left, y: e.clientY - rect.top }
  const hit = hitTest(e.clientX, e.clientY)
  if (hit !== hoveredStar.value) {
    hoveredStar.value = hit
    requestPaint()
  }
}

function onPointerUp(e: PointerEvent): void {
  const wasDrag = dragMoved
  dragging = false
  if (wasDrag) return

  const hit = hitTest(e.clientX, e.clientY)
  if (hit) {
    unlockStamp('star-explorer')
    void router.push(`/anime/${hit.card.id}`)
    return
  }

  // 点击星系圈附近聚焦该制作社
  const { wx, wy } = screenToWorld(e.clientX, e.clientY)
  const hitCluster = clusters.value.findIndex(
    (c) => c.name !== '独立 / 其他制作社' && Math.hypot(wx - c.cx, wy - c.cy) <= c.radius * 1.15,
  )
  if (hitCluster >= 0) {
    focusCluster(hitCluster)
  } else if (activeClusterIdx.value !== null) {
    activeClusterIdx.value = null
    requestPaint()
  }
}

function onWheel(e: WheelEvent): void {
  e.preventDefault()
  const factor = e.deltaY < 0 ? 1.14 : 0.88
  const nextScale = Math.max(0.32, Math.min(4.2, cam.scale * factor))
  const cv = canvasRef.value
  if (cv) {
    const rect = cv.getBoundingClientRect()
    const mx = e.clientX - rect.left - rect.width / 2
    const my = e.clientY - rect.top - rect.height / 2
    const ratio = nextScale / cam.scale
    cam.x = mx - (mx - cam.x) * ratio
    cam.y = my - (my - cam.y) * ratio
  }
  cam.scale = nextScale
  requestPaint()
}

function focusCluster(idx: number): void {
  const c = clusters.value[idx]
  if (!c) return
  activeClusterIdx.value = idx
  cam.scale = c.name === '独立 / 其他制作社' ? 0.52 : 2.1
  cam.x = -c.cx * cam.scale
  cam.y = -c.cy * cam.scale
  unlockStamp('star-explorer')
  requestPaint()
}

function resetView(): void {
  activeClusterIdx.value = null
  cam.x = 0
  cam.y = 0
  cam.scale = 0.72
  requestPaint()
}

function zoomBy(factor: number): void {
  cam.scale = Math.max(0.32, Math.min(4.2, cam.scale * factor))
  requestPaint()
}

let browseCache: AnimeCard[] = []
let ratedMapCache = new Map<string, number>()

watch([filterMode, resolvedTheme], () => requestPaint())
watch(
  watchlistMap,
  () => {
    if (browseCache.length) {
      buildGalaxy(browseCache, ratedMapCache)
      requestPaint()
    }
  },
  { deep: true },
)

function onResize(): void {
  requestPaint()
}

onMounted(async () => {
  window.addEventListener('resize', onResize, { passive: true })
  try {
    const [all, rated] = await Promise.all([loadBrowse(), loadAnimeList().catch(() => [])])
    browseCache = all
    ratedMapCache = new Map(rated.map((r) => [normalizeTitle(r.name), r.score / 1800]))
    buildGalaxy(all, ratedMapCache)
    loading.value = false
    await nextTick()
    requestPaint()
  } catch {
    error.value = '动漫总目数据加载失败，请稍后刷新重试。'
    loading.value = false
  }
})

onUnmounted(() => {
  window.removeEventListener('resize', onResize)
  if (paintRaf) cancelAnimationFrame(paintRaf)
})
</script>

<template>
  <div ref="hostRef" class="galaxy-wrap">
    <p v-if="loading" class="galaxy-state">正在测绘 9,312 部作品的二次元制作社星系……</p>
    <p v-else-if="error" class="galaxy-state is-error">{{ error }}</p>

    <template v-else>
      <div class="galaxy-top">
        <div class="galaxy-kpis">
          <span class="kpi-pill">
            <Sparkles :size="13" :stroke-width="2" aria-hidden="true" />
            已点亮
            <strong>{{ litTotal }}</strong>
            / {{ stars.length }} 颗星
          </span>
          <span class="legend-dot is-accent">评分 / 看过</span>
          <span class="legend-dot is-local">追番在看 / 想看</span>
          <span class="legend-dot is-dim">未探索星域</span>
        </div>

        <div class="galaxy-ctrls">
          <div class="studio-search">
            <Search :size="13" aria-hidden="true" />
            <input
              v-model="searchStudio"
              type="text"
              placeholder="定位制作社（如 Kyoto / Shaft）…"
              aria-label="定位制作社"
            />
            <div v-if="matchingClusters.length" class="search-drop">
              <button
                v-for="c in matchingClusters"
                :key="c.name"
                type="button"
                @click="
                  () => {
                    focusCluster(c.idx)
                    searchStudio = ''
                  }
                "
              >
                <span>{{ c.name }}</span>
                <small>{{ c.lit }} / {{ c.total }}</small>
              </button>
            </div>
          </div>

          <button
            type="button"
            class="ctrl-btn"
            :class="{ active: filterMode === 'lit' }"
            @click="filterMode = filterMode === 'lit' ? 'all' : 'lit'"
          >
            <Eye :size="13" aria-hidden="true" />
            {{ filterMode === 'lit' ? '显示全部星域' : '仅看已点亮' }}
          </button>
          <button type="button" class="ctrl-btn" aria-label="放大星图" @click="zoomBy(1.25)">
            <ZoomIn :size="13" />
          </button>
          <button type="button" class="ctrl-btn" aria-label="缩小星图" @click="zoomBy(0.8)">
            <ZoomOut :size="13" />
          </button>
          <button type="button" class="ctrl-btn" @click="resetView">
            <RotateCcw :size="13" aria-hidden="true" />
            全景
          </button>
        </div>
      </div>

      <!-- Canvas 星图主舞台 -->
      <div class="stage-box">
        <canvas
          ref="canvasRef"
          class="galaxy-canvas"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointerleave="hoveredStar = null"
          @wheel="onWheel"
        />

        <span v-if="activeClusterIdx !== null" class="focus-badge">
          <Compass :size="12" aria-hidden="true" />
          聚焦：{{ clusters[activeClusterIdx]?.name }}（{{ clusters[activeClusterIdx]?.lit }} /
          {{ clusters[activeClusterIdx]?.total }}）
          <button type="button" @click="resetView">退出聚焦</button>
        </span>

        <span class="stage-hint">
          <Maximize2 :size="11" aria-hidden="true" />
          拖拽平移 · 滚轮缩放 · 点击星系聚焦 · 点击星点直达作品档案
        </span>

        <!-- 悬停作品浮卡 -->
        <div
          v-if="hoveredStar"
          class="star-tip"
          :style="{
            left: `${Math.min(Math.max(12, hoverPos.x + 14), 520)}px`,
            top: `${Math.max(12, hoverPos.y - 16)}px`,
          }"
        >
          <img
            :src="withBase(hoveredStar.card.cover)"
            :alt="hoveredStar.card.title"
            width="44"
            height="62"
          />
          <div class="tip-info">
            <strong>{{ hoveredStar.card.title }}</strong>
            <span>{{ hoveredStar.card.year }} · {{ hoveredStar.card.studio || '独立制作' }}</span>
            <small v-if="hoveredStar.score10" class="is-score">
              站主评分 {{ hoveredStar.score10.toFixed(1) }}
            </small>
            <small v-if="hoveredStar.watchLabel" class="is-watch">
              {{ hoveredStar.watchLabel }}
            </small>
          </div>
        </div>
      </div>

      <!-- 制作社制霸度排行榜 -->
      <section class="mastery-box" aria-label="制作社制霸进度">
        <h3 class="mastery-title">制作社星系制霸榜（点卡片飞跃聚焦）</h3>
        <div class="mastery-grid">
          <button
            v-for="st in topMasteryStudios"
            :key="st.name"
            type="button"
            class="mastery-card"
            :class="{ active: activeClusterIdx === st.idx }"
            @click="focusCluster(st.idx)"
          >
            <div class="mastery-head">
              <strong class="mastery-name">{{ st.name }}</strong>
              <span class="mastery-num">{{ st.lit }} / {{ st.total }}</span>
            </div>
            <div class="mastery-track">
              <div class="mastery-fill" :style="{ width: `${Math.max(4, st.pct)}%` }" />
            </div>
          </button>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.galaxy-wrap {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.galaxy-state {
  padding: 40px 16px;
  text-align: center;
  font-size: 13.5px;
  color: var(--ink-soft);
}

.galaxy-state.is-error {
  color: var(--accent);
}

.galaxy-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.galaxy-kpis,
.galaxy-ctrls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.kpi-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  font-size: 12px;
  color: var(--ink-soft);
}

.kpi-pill strong {
  color: var(--accent);
  font-family: var(--font-mono);
}

.legend-dot {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.legend-dot::before {
  content: '';
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.legend-dot.is-accent::before {
  background: var(--accent);
}

.legend-dot.is-local::before {
  background: var(--local-ink);
}

.legend-dot.is-dim::before {
  background: var(--ink-soft);
  opacity: 0.45;
}

.studio-search {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
}

.studio-search input {
  width: 170px;
  border: none;
  background: transparent;
  color: var(--ink);
  font-size: 12px;
  outline: none;
}

.search-drop {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  z-index: 20;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-lift);
  overflow: hidden;
}

.search-drop button {
  width: 100%;
  display: flex;
  justify-content: space-between;
  padding: 7px 11px;
  border: none;
  background: transparent;
  color: var(--ink);
  font-size: 12px;
  cursor: pointer;
}

.search-drop button:hover {
  background: var(--bg-soft);
  color: var(--accent);
}

.ctrl-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12px;
  cursor: pointer;
}

.ctrl-btn:hover,
.ctrl-btn.active {
  border-color: var(--accent);
  color: var(--accent);
}

.stage-box {
  position: relative;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  overflow: hidden;
  background: var(--bg);
}

.galaxy-canvas {
  display: block;
  width: 100%;
  height: 520px;
  cursor: grab;
  touch-action: none;
}

.galaxy-canvas:active {
  cursor: grabbing;
}

.focus-badge {
  position: absolute;
  top: 12px;
  left: 12px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 12px;
  border-radius: var(--r-pill);
  border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--line));
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  backdrop-filter: blur(6px);
  font-size: 12px;
  color: var(--ink);
}

.focus-badge button {
  border: none;
  background: transparent;
  color: var(--accent);
  font-size: 11.5px;
  cursor: pointer;
  padding: 0;
  text-decoration: underline;
}

.stage-hint {
  position: absolute;
  bottom: 10px;
  left: 12px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--surface) 78%, transparent);
  font-size: 11px;
  color: var(--ink-soft);
  pointer-events: none;
}

.star-tip {
  position: absolute;
  z-index: 15;
  pointer-events: none;
  display: flex;
  gap: 10px;
  padding: 8px 10px;
  max-width: 260px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-lift);
}

.star-tip img {
  border-radius: 5px;
  object-fit: cover;
  flex-shrink: 0;
}

.tip-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.tip-info strong {
  font-size: 13px;
  color: var(--ink);
  line-height: 1.3;
}

.tip-info span {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
}

.tip-info small {
  font-size: 11px;
  font-weight: 600;
}

.tip-info small.is-score {
  color: var(--accent);
}

.tip-info small.is-watch {
  color: var(--local-ink);
}

.mastery-box {
  border-top: 1px dashed var(--line);
  padding-top: 16px;
}

.mastery-title {
  margin: 0 0 10px;
  font-family: var(--font-display);
  font-size: 16px;
  color: var(--ink);
}

.mastery-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
  gap: 10px;
}

.mastery-card {
  border: 1px solid var(--line);
  border-radius: var(--r-input);
  background: var(--bg-soft);
  padding: 10px 12px;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 7px;
  transition: border-color var(--t-fast) var(--ease-out);
}

.mastery-card:hover,
.mastery-card.active {
  border-color: var(--accent);
}

.mastery-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
}

.mastery-name {
  font-size: 12.5px;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mastery-num {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
  flex-shrink: 0;
}

.mastery-track {
  height: 6px;
  border-radius: var(--r-pill);
  background: var(--surface);
  overflow: hidden;
}

.mastery-fill {
  height: 100%;
  border-radius: var(--r-pill);
  background: var(--accent);
}

@media (max-width: 640px) {
  .galaxy-canvas {
    height: 400px;
  }
}
</style>
