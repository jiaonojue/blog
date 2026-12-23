/**
 * BMS Canvas 2D 渲染引擎：全谱总览、独立悬停叠加层、离屏缓存缩略图、
 * 下落预览/游玩画面、以及联网/本地双通道查谱图 PNG 导出。
 *
 * 所有界面与画布配色统一经 readBmsPalette() 从 tokens.css 读取，
 * 自动贴合「回声记录」的摸鱼暗场 / Daylight / Neon 主题。
 */
import {
  GUTTER,
  LANE_GAP,
  LANE_W,
  PAD_BOT,
  PAD_TOP,
  RIGHT_PAD,
  TPM,
  clamp,
  fmtNum,
  fmtTime,
  fmtTimeMs,
} from './parser'
import type {
  BmsBindings,
  BmsChart,
  BmsDirection,
  BmsHoverTarget,
  BmsOverviewLayout,
  BmsPlayState,
  BmsThemePalette,
} from './types'

/* ── 色彩工具：把 CSS 颜色字符串转成带透明度的 rgba ────────── */

function withAlpha(color: string, alpha: number): string {
  const s = color.trim()
  if (s.startsWith('#')) {
    const hex = s.slice(1)
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((ch) => ch + ch)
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

function laneColor(palette: BmsThemePalette, i: number): string {
  return palette.lanes[i % palette.lanes.length]!
}

function roundRect(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2)
  c.beginPath()
  c.moveTo(x + rr, y)
  c.arcTo(x + w, y, x + w, y + h, rr)
  c.arcTo(x + w, y + h, x, y + h, rr)
  c.arcTo(x, y + h, x, y, rr)
  c.arcTo(x, y, x + w, y, rr)
  c.closePath()
}

/** 从容器元素的计算样式读取 tokens.css 色彩与字体令牌 */
export function readBmsPalette(el: HTMLElement | null): BmsThemePalette {
  const cs = el && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null
  const pick = (name: string, fallback: string) => cs?.getPropertyValue(name).trim() || fallback
  return {
    stage: pick('--bms-stage', pick('--bg', '#0e0c16')),
    stageTop: pick('--bms-stage-top', pick('--surface', '#1a1728')),
    stageBot: pick('--bms-stage-bot', pick('--bg', '#0e0c16')),
    surface: pick('--surface', '#1a1728'),
    ink: pick('--ink', '#f1edff'),
    inkSoft: pick('--ink-soft', '#a49bbd'),
    line: pick('--line', '#2c2742'),
    accent: pick('--accent', '#ff5c9a'),
    bpmMark: pick('--bms-bpm', '#ffc46b'),
    lanes: [
      pick('--bms-lane-1', '#ff6fa3'),
      pick('--bms-lane-2', '#6cd4ff'),
      pick('--bms-lane-3', '#ffc46b'),
      pick('--bms-lane-4', '#b894ff'),
    ],
    judge: {
      PERFECT: pick('--bms-judge-perfect', '#ffc46b'),
      GREAT: pick('--bms-judge-great', '#6ee7b0'),
      GOOD: pick('--bms-judge-good', '#6cd4ff'),
      MISS: pick('--bms-judge-miss', '#ff6b8a'),
    },
    fontDisplay: pick('--font-display', 'system-ui, sans-serif'),
    fontBody: pick('--font-body', 'system-ui, sans-serif'),
    fontMono: pick('--font-mono', 'ui-monospace, Consolas, monospace'),
  }
}

/* ── 全谱总览绘制 ───────────────────────────────────────── */

export function paintOverviewChart(
  c: CanvasRenderingContext2D,
  W: number,
  H: number,
  dpr: number,
  chart: BmsChart,
  ppm: number,
  dir: BmsDirection,
  palette: BmsThemePalette,
): BmsOverviewLayout {
  const n = Math.max(1, chart.lanes.length)
  const chartW = n * LANE_W + (n - 1) * LANE_GAP
  const laneX = Math.round(GUTTER + Math.max(0, (W - GUTTER - RIGHT_PAD - chartW) / 2))
  const up = dir === 'up'
  const mc = chart.measureCount
  const yOf = (tick: number) =>
    up ? PAD_TOP + (mc - tick / TPM) * ppm : PAD_TOP + (tick / TPM) * ppm

  c.fillStyle = palette.stage
  c.fillRect(0, 0, W, H)

  // 轨道底槽
  for (let i = 0; i < n; i++) {
    const x = laneX + i * (LANE_W + LANE_GAP)
    c.fillStyle = withAlpha(palette.ink, 0.032)
    roundRect(c, x, PAD_TOP - 8, LANE_W, H - PAD_TOP - PAD_BOT + 16, 10)
    c.fill()
  }

  // 小节线、节拍线与左侧标尺
  const every = ppm >= 13 ? 1 : ppm >= 7 ? 2 : 4
  for (let m = 0; m < mc; m++) {
    const y = yOf(m * TPM)
    const yTop = up ? y - ppm : y
    if (m % 2 === 1) {
      c.fillStyle = withAlpha(palette.ink, 0.022)
      c.fillRect(laneX - 5, yTop, chartW + 10, ppm)
    }
    c.strokeStyle = withAlpha(palette.inkSoft, 0.28)
    c.lineWidth = 1
    c.beginPath()
    c.moveTo(laneX - 5, Math.round(y) + 0.5)
    c.lineTo(laneX + chartW + 5, Math.round(y) + 0.5)
    c.stroke()

    if (ppm >= 38) {
      c.strokeStyle = withAlpha(palette.inkSoft, 0.1)
      for (let b = 1; b < 4; b++) {
        const yy = yTop + (b * ppm) / 4
        c.beginPath()
        c.moveTo(laneX, Math.round(yy) + 0.5)
        c.lineTo(laneX + chartW, Math.round(yy) + 0.5)
        c.stroke()
      }
    }

    if (m % every === 0) {
      const off = up ? -Math.max(5, Math.min(ppm / 2, 9)) : Math.max(5, Math.min(ppm / 2, 9))
      c.fillStyle = palette.inkSoft
      c.font = `10.5px ${palette.fontMono}`
      c.textAlign = 'right'
      c.textBaseline = 'middle'
      c.fillText(`m.${String(m + 1).padStart(3, '0')}`, GUTTER - 10, y + off)
      if (ppm >= 16) {
        c.fillStyle = withAlpha(palette.inkSoft, 0.62)
        c.font = `9.5px ${palette.fontMono}`
        c.fillText(fmtTime(chart.timeAtTick(m * TPM)), GUTTER - 10, y + (up ? -18 : 18))
      }
    }
  }

  // 变速标记
  for (const chg of chart.bpmChanges) {
    const y = yOf(chg.tick)
    c.strokeStyle = withAlpha(palette.bpmMark, 0.52)
    c.setLineDash([4, 4])
    c.lineWidth = 1
    c.beginPath()
    c.moveTo(laneX, Math.round(y) + 0.5)
    c.lineTo(laneX + chartW, Math.round(y) + 0.5)
    c.stroke()
    c.setLineDash([])
    c.fillStyle = palette.bpmMark
    c.font = `600 10.5px ${palette.fontMono}`
    c.textAlign = 'left'
    c.textBaseline = 'middle'
    c.fillText(`♩=${fmtNum(chg.bpm)}`, laneX + chartW + 8, y)
  }

  // 音符与长条
  const hh = Math.max(3, Math.min(ppm * 0.24, 11))
  const longFill = chart.lanes.map((_, i) => withAlpha(laneColor(palette, i), 0.3))
  const longStroke = chart.lanes.map((_, i) => withAlpha(laneColor(palette, i), 0.84))

  for (let i = 0; i < chart.lanes.length; i++) {
    const x = laneX + i * (LANE_W + LANE_GAP)
    const col = laneColor(palette, i)
    const lf = longFill[i]!
    const ls = longStroke[i]!
    for (const note of chart.lanes[i]!.notes) {
      const y1 = yOf(note.tick)
      if (note.end > 0) {
        const y2 = yOf(note.end)
        const top = Math.min(y1, y2)
        const bh = Math.max(3, Math.abs(y2 - y1))
        c.fillStyle = lf
        roundRect(c, x + 9, top, LANE_W - 18, bh, 4)
        c.fill()
        c.strokeStyle = ls
        c.lineWidth = 1
        roundRect(c, x + 9, top, LANE_W - 18, bh, 4)
        c.stroke()
      }
      c.fillStyle = col
      roundRect(c, x + 4, y1 - hh / 2, LANE_W - 8, hh, 2.5)
      c.fill()
    }
  }

  const ruleY = yOf(mc * TPM)
  c.strokeStyle = withAlpha(palette.inkSoft, 0.28)
  c.beginPath()
  c.moveTo(laneX - 5, Math.round(ruleY) + 0.5)
  c.lineTo(laneX + chartW + 5, Math.round(ruleY) + 0.5)
  c.stroke()

  return { laneX, chartW, W, H, dpr, yOf }
}

/* ── 独立悬停高亮层（不重绘整张大画布）───────────────────── */

export function drawHoverOverlay(
  hoverCanvas: HTMLCanvasElement,
  chart: BmsChart | null,
  hover: BmsHoverTarget | null,
  layout: BmsOverviewLayout | null,
  ppm: number,
  palette: BmsThemePalette,
): void {
  if (!chart || !hover || !layout || !chart.lanes[hover.lane]) {
    hoverCanvas.style.display = 'none'
    return
  }
  const hctx = hoverCanvas.getContext('2d')
  if (!hctx) return

  const x = layout.laneX + hover.lane * (LANE_W + LANE_GAP)
  const hh = Math.max(3, Math.min(ppm * 0.24, 11))
  const note = hover.note
  const y1 = layout.yOf(note.tick)
  let top = y1 - hh / 2 - 2
  let bot = y1 + hh / 2 + 2
  let longTop = 0
  let longH = 0

  if (note.end > 0) {
    const y2 = layout.yOf(note.end)
    longTop = Math.min(y1, y2)
    longH = Math.max(3, Math.abs(y2 - y1))
    top = Math.min(top, longTop - 2)
    bot = Math.max(bot, longTop + longH + 2)
  }

  const left = x + 2
  const width = LANE_W - 4
  const height = Math.max(1, bot - top)
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const pw = Math.max(1, Math.ceil(width * dpr))
  const ph = Math.max(1, Math.ceil(height * dpr))

  if (hoverCanvas.width !== pw) hoverCanvas.width = pw
  if (hoverCanvas.height !== ph) hoverCanvas.height = ph
  hoverCanvas.style.display = 'block'
  hoverCanvas.style.left = `${left}px`
  hoverCanvas.style.top = `${top}px`
  hoverCanvas.style.width = `${width}px`
  hoverCanvas.style.height = `${height}px`

  hctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  hctx.clearRect(0, 0, width, height)
  hctx.lineWidth = 1.5
  if (note.end > 0) {
    hctx.fillStyle = withAlpha(palette.ink, 0.16)
    roundRect(hctx, 7, longTop - top, LANE_W - 18, longH, 4)
    hctx.fill()
    hctx.strokeStyle = palette.ink
    roundRect(hctx, 7, longTop - top, LANE_W - 18, longH, 4)
    hctx.stroke()
  }
  hctx.strokeStyle = palette.ink
  roundRect(hctx, 2, y1 - hh / 2 - top, LANE_W - 8, hh, 3)
  hctx.stroke()
}

/* ── 离屏缓存缩略图 ─────────────────────────────────────── */

export interface MinimapCache {
  canvas: HTMLCanvasElement
  key: string
}

export function createMinimapCache(): MinimapCache {
  return {
    canvas: document.createElement('canvas'),
    key: '',
  }
}

export function drawMinimap(
  minimap: HTMLCanvasElement,
  cache: MinimapCache,
  chart: BmsChart | null,
  dir: BmsDirection,
  scrollWrap: HTMLElement,
  palette: BmsThemePalette,
  loopRange?: { a: number; b: number } | null,
): void {
  const stageH = Math.max(1, minimap.clientHeight)
  const W = Math.max(40, minimap.clientWidth || 64)
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const pw = Math.round(W * dpr)
  const ph = Math.max(1, Math.round(stageH * dpr))
  const key = `${chart ? chart.uid : 'none'}|${pw}x${ph}|${dir}|${palette.stage}|${palette.accent}`

  if (key !== cache.key || cache.canvas.width !== pw || cache.canvas.height !== ph) {
    cache.canvas.width = pw
    cache.canvas.height = ph
    const g = cache.canvas.getContext('2d')
    if (g) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, W, stageH)
      g.fillStyle = palette.stage
      roundRect(g, 2, 2, W - 4, stageH - 4, 10)
      g.fill()
      g.strokeStyle = palette.line
      g.lineWidth = 1
      roundRect(g, 2.5, 2.5, W - 5, stageH - 5, 10)
      g.stroke()

      if (chart) {
        const top = 10
        const bot = stageH - 10
        const H2 = Math.max(1, bot - top)
        const n = Math.max(1, chart.lanes.length)
        // 右侧预留 14px 给 NPS 按键密度波形曲线
        const npsW = W >= 52 ? 14 : 0
        const lanesAreaW = W - 12 - npsW
        const lw = Math.max(3, Math.floor((lanesAreaW - (n - 1) * 2) / n))
        const gap = 2
        const x0 = Math.round(6 + Math.max(0, (lanesAreaW - (n * lw + (n - 1) * gap)) / 2))
        const yOf = (tick: number) =>
          dir === 'up'
            ? top + (chart.measureCount - tick / TPM) * (H2 / chart.measureCount)
            : top + (tick / TPM) * (H2 / chart.measureCount)

        for (let i = 0; i < chart.lanes.length; i++) {
          const x = x0 + i * (lw + gap)
          g.fillStyle = withAlpha(palette.ink, 0.045)
          g.fillRect(x, top, lw, H2)
          g.fillStyle = laneColor(palette, i)
          for (const note of chart.lanes[i]!.notes) {
            const y1 = yOf(note.tick)
            const y2 = note.end > 0 ? yOf(note.end) : y1
            g.globalAlpha = note.end > 0 ? 0.72 : 0.9
            g.fillRect(x, Math.min(y1, y2), lw, Math.max(1, Math.abs(y2 - y1) + 1))
          }
          g.globalAlpha = 1
        }

        // 右侧 NPS 密度波形曲线：爆发难点段一目了然
        if (npsW > 0 && chart.npsCurve.length > 0 && chart.totalTime > 0) {
          const baseRight = W - 5
          const maxBarW = npsW - 2
          g.beginPath()
          const bins = chart.npsCurve
          for (let s = 0; s < bins.length; s++) {
            const tMid = Math.min(chart.totalTime, s + 0.5)
            const tick = chart.tickAtTime(tMid)
            const yy = clamp(yOf(tick), top, bot)
            const ratio = clamp((bins[s] ?? 0) / Math.max(6, chart.peakNps), 0, 1)
            const xPt = baseRight - ratio * maxBarW
            if (s === 0) {
              g.moveTo(baseRight, yy)
              g.lineTo(xPt, yy)
            } else {
              g.lineTo(xPt, yy)
            }
            if (s === bins.length - 1) {
              g.lineTo(baseRight, yy)
            }
          }
          g.closePath()
          g.fillStyle = withAlpha(palette.accent, 0.32)
          g.fill()
          g.strokeStyle = withAlpha(palette.accent, 0.85)
          g.lineWidth = 1
          g.stroke()
        }
      }
    }
    cache.key = key
  }

  if (minimap.width !== pw) minimap.width = pw
  if (minimap.height !== ph) minimap.height = ph
  const mctx = minimap.getContext('2d')
  if (!mctx) return

  mctx.setTransform(1, 0, 0, 1, 0, 0)
  mctx.clearRect(0, 0, pw, ph)
  mctx.drawImage(cache.canvas, 0, 0)
  mctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  if (!chart) return
  const top = 10
  const bot = stageH - 10
  const H2 = Math.max(1, bot - top)

  // A-B 区间练谱高亮带
  if (loopRange && loopRange.b > loopRange.a) {
    const rA = clamp((loopRange.a - 1) / chart.measureCount, 0, 1)
    const rB = clamp(loopRange.b / chart.measureCount, 0, 1)
    const y1 = dir === 'up' ? top + (1 - rB) * H2 : top + rA * H2
    const y2 = dir === 'up' ? top + (1 - rA) * H2 : top + rB * H2
    mctx.fillStyle = withAlpha(palette.bpmMark, 0.2)
    mctx.fillRect(3, y1, W - 6, Math.max(3, y2 - y1))
    mctx.strokeStyle = withAlpha(palette.bpmMark, 0.9)
    mctx.lineWidth = 1
    mctx.strokeRect(3.5, y1 + 0.5, W - 7, Math.max(3, y2 - y1))
  }
  const sh = scrollWrap.scrollHeight
  const ch = scrollWrap.clientHeight
  if (sh > ch + 2) {
    const r1 = scrollWrap.scrollTop / sh
    const r2 = (scrollWrap.scrollTop + ch) / sh
    const vy = top + r1 * H2
    const vh = Math.max(6, (r2 - r1) * H2)
    mctx.fillStyle = withAlpha(palette.accent, 0.18)
    roundRect(mctx, 4, vy, W - 8, vh, 4)
    mctx.fill()
    mctx.strokeStyle = withAlpha(palette.accent, 0.88)
    mctx.lineWidth = 1.2
    roundRect(mctx, 4.5, vy + 0.5, W - 9, vh - 1, 4)
    mctx.stroke()
  }
}

/* ── 下落预览 & 手动游玩帧绘制 ───────────────────────────── */

export function drawPreviewFrame(
  pctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  chart: BmsChart,
  play: BmsPlayState,
  bindings: BmsBindings,
  formatPad: (btn: number) => string,
  formatKey: (code: string) => string,
  palette: BmsThemePalette,
): void {
  const g = pctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, palette.stageTop)
  g.addColorStop(0.65, palette.stage)
  g.addColorStop(1, palette.stageBot)
  pctx.fillStyle = g
  pctx.fillRect(0, 0, W, H)

  const n = Math.max(1, chart.lanes.length)
  const laneW = Math.min(92, Math.max(44, Math.floor((W - 64) / n) - 8))
  const gap = 6
  const totalW = n * laneW + (n - 1) * gap
  const x0 = Math.round((W - totalW) / 2)
  const judgeY = H - (H < 430 ? 64 : 84)
  const travel = Math.max(120, judgeY - 22)
  const approach = 1.5 / play.speed
  const pxPerSec = travel / approach
  const cur = play.t
  const nowMs = performance.now()

  // 轨道底槽、击打光柱（Keybeam）与判定槽
  for (let i = 0; i < n; i++) {
    const x = x0 + i * (laneW + gap)
    const col = laneColor(palette, i)
    pctx.fillStyle = withAlpha(palette.ink, i % 2 === 0 ? 0.032 : 0.02)
    pctx.fillRect(x, 0, laneW, judgeY)
    pctx.strokeStyle = withAlpha(palette.line, 0.72)
    pctx.lineWidth = 1
    pctx.beginPath()
    pctx.moveTo(x + 0.5, 0)
    pctx.lineTo(x + 0.5, judgeY)
    pctx.moveTo(x + laneW - 0.5, 0)
    pctx.lineTo(x + laneW - 0.5, judgeY)
    pctx.stroke()

    const flashTs = play.flash[i]
    const flashAge = flashTs === undefined ? 99 : (nowMs - flashTs) / 1000
    const fl = clamp(1 - flashAge / 0.2, 0, 1)

    // 渐变按键光柱：从判定线往上平滑消散，更有音游打击张力
    if (fl > 0) {
      const beamH = Math.min(judgeY, 220)
      const beam = pctx.createLinearGradient(0, judgeY, 0, judgeY - beamH)
      beam.addColorStop(0, withAlpha(col, 0.36 * fl))
      beam.addColorStop(0.45, withAlpha(col, 0.14 * fl))
      beam.addColorStop(1, withAlpha(col, 0))
      pctx.fillStyle = beam
      pctx.fillRect(x + 1, judgeY - beamH, laneW - 2, beamH)
    }

    // 判定槽
    pctx.fillStyle = withAlpha(col, 0.12 + 0.5 * fl)
    roundRect(pctx, x + 3, judgeY - 7, laneW - 6, 14, 5)
    pctx.fill()
    pctx.strokeStyle = withAlpha(col, 0.65 + 0.35 * fl)
    pctx.lineWidth = 1.5
    roundRect(pctx, x + 3, judgeY - 7, laneW - 6, 14, 5)
    pctx.stroke()
  }

  // 音符绘制时间窗
  const winLo = cur - 32 / pxPerSec
  const winHi = cur + (judgeY + 32) / pxPerSec

  // 随谱滚动的小节线与拍线（用二分定位首条可见小节，变速曲同样严丝合缝）
  let loM = 0
  let hiM = chart.measureCount
  while (loM < hiM) {
    const mid = (loM + hiM) >> 1
    if (chart.timeAtTick((mid + 1) * TPM) < winLo) loM = mid + 1
    else hiM = mid
  }
  for (let m = loM; m <= chart.measureCount; m++) {
    const tMeas = chart.timeAtTick(m * TPM)
    if (tMeas > winHi) break
    if (tMeas >= winLo) {
      const my = judgeY - (tMeas - cur) * pxPerSec
      if (my >= 0 && my <= judgeY) {
        pctx.strokeStyle = withAlpha(palette.inkSoft, 0.26)
        pctx.lineWidth = 1.2
        pctx.beginPath()
        pctx.moveTo(x0, Math.round(my) + 0.5)
        pctx.lineTo(x0 + totalW, Math.round(my) + 0.5)
        pctx.stroke()
      }
    }
    // 1/4 小节拍线
    for (let b = 1; b < 4; b++) {
      const tBeat = chart.timeAtTick(m * TPM + b * 48)
      if (tBeat < winLo || tBeat > winHi) continue
      const by = judgeY - (tBeat - cur) * pxPerSec
      if (by >= 0 && by <= judgeY) {
        pctx.strokeStyle = withAlpha(palette.inkSoft, 0.09)
        pctx.lineWidth = 1
        pctx.beginPath()
        pctx.moveTo(x0, Math.round(by) + 0.5)
        pctx.lineTo(x0 + totalW, Math.round(by) + 0.5)
        pctx.stroke()
      }
    }
  }

  for (let i = 0; i < chart.lanes.length; i++) {
    const x = x0 + i * (laneW + gap)
    const col = laneColor(palette, i)
    for (const note of chart.lanes[i]!.notes) {
      const tS = note.time
      if (tS > winHi) break
      if (play.manual && note.state === 'hit') continue

      if (note.end > 0) {
        const tE = note.endTime
        if (tE < winLo) continue
        const yHead = judgeY - (tS - cur) * pxPerSec
        const yTail = judgeY - (tE - cur) * pxPerSec
        if (yHead < -30 || yTail > judgeY + 30) continue
        const yH = Math.min(yHead, judgeY)
        const yT = yTail
        if (yH - yT > 1) {
          pctx.fillStyle = withAlpha(col, 0.28)
          roundRect(pctx, x + 10, yT, laneW - 20, yH - yT, 6)
          pctx.fill()
          // 长条中芯亮线 + 尾帽
          pctx.fillStyle = withAlpha(palette.ink, 0.24)
          pctx.fillRect(x + laneW / 2 - 2, yT + 3, 4, Math.max(0, yH - yT - 6))
          pctx.strokeStyle = withAlpha(col, 0.84)
          pctx.lineWidth = 1.5
          roundRect(pctx, x + 10, yT, laneW - 20, yH - yT, 6)
          pctx.stroke()
          pctx.fillStyle = withAlpha(col, 0.92)
          roundRect(pctx, x + 8, yT - 2, laneW - 16, 5, 2.5)
          pctx.fill()
        }
        if (yHead > -30) {
          const hy = Math.min(yHead, judgeY)
          pctx.fillStyle = col
          roundRect(pctx, x + 4, hy - 8, laneW - 8, 16, 5)
          pctx.fill()
          pctx.fillStyle = withAlpha(palette.ink, 0.44)
          roundRect(pctx, x + 8, hy - 5.5, laneW - 16, 3.5, 2)
          pctx.fill()
          pctx.fillStyle = 'rgba(0,0,0,0.22)'
          roundRect(pctx, x + 6, hy + 4.5, laneW - 12, 2.5, 1.5)
          pctx.fill()
        }
      } else {
        if (tS < winLo) continue
        const y = judgeY - (tS - cur) * pxPerSec
        if (y < -30 || y > judgeY + 30) continue
        pctx.fillStyle = col
        roundRect(pctx, x + 4, y - 8, laneW - 8, 16, 5)
        pctx.fill()
        pctx.fillStyle = withAlpha(palette.ink, 0.44)
        roundRect(pctx, x + 8, y - 5.5, laneW - 16, 3.5, 2)
        pctx.fill()
        pctx.fillStyle = 'rgba(0,0,0,0.22)'
        roundRect(pctx, x + 6, y + 4.5, laneW - 12, 2.5, 1.5)
        pctx.fill()
      }
    }
  }

  // 判定线（樱粉光晕 + 亮白芯线）
  pctx.strokeStyle = withAlpha(palette.accent, 0.36)
  pctx.lineWidth = 6
  pctx.beginPath()
  pctx.moveTo(x0 - 10, judgeY + 0.5)
  pctx.lineTo(x0 + totalW + 10, judgeY + 0.5)
  pctx.stroke()
  pctx.strokeStyle = withAlpha(palette.ink, 0.9)
  pctx.lineWidth = 2
  pctx.beginPath()
  pctx.moveTo(x0 - 10, judgeY + 0.5)
  pctx.lineTo(x0 + totalW + 10, judgeY + 0.5)
  pctx.stroke()

  // 命中光环与放射火花（叠在判定线上方，打击感清脆）
  for (let i = 0; i < n; i++) {
    const flashTs = play.flash[i]
    if (flashTs === undefined) continue
    const age = (nowMs - flashTs) / 1000
    if (age < 0 || age >= 0.22) continue
    const t = age / 0.22
    const alpha = 1 - t
    const cx = x0 + i * (laneW + gap) + laneW / 2
    const col = laneColor(palette, i)
    const rx = laneW * (0.34 + 0.36 * t)
    const ry = 8 + 12 * t
    pctx.strokeStyle = withAlpha(col, 0.78 * alpha)
    pctx.lineWidth = 2 * alpha
    pctx.beginPath()
    pctx.ellipse(cx, judgeY, rx, ry, 0, 0, Math.PI * 2)
    pctx.stroke()

    // 四颗向斜上方散开的轻火花
    pctx.fillStyle = withAlpha(palette.ink, 0.9 * alpha)
    for (let k = 0; k < 4; k++) {
      const ang = -Math.PI * (0.18 + k * 0.21)
      const dist = 10 + 28 * t
      const sx = cx + Math.cos(ang) * dist
      const sy = judgeY + Math.sin(ang) * dist * 0.85
      pctx.beginPath()
      pctx.arc(sx, sy, Math.max(1, 2.4 * alpha), 0, Math.PI * 2)
      pctx.fill()
    }
  }

  // COMBO & 判定文字
  pctx.textAlign = 'center'
  pctx.textBaseline = 'middle'
  if (play.combo > 1 && !play.finished) {
    pctx.fillStyle = withAlpha(palette.ink, 0.92)
    pctx.font = `700 32px ${palette.fontDisplay}`
    pctx.fillText(String(play.combo), W / 2, 74)
    pctx.fillStyle = withAlpha(palette.inkSoft, 0.9)
    pctx.font = `600 10.5px ${palette.fontMono}`
    pctx.fillText('COMBO', W / 2, 102)
  }

  if (play.manual && play.lastJudge && !play.finished) {
    const age = (nowMs - play.lastJudge.ts) / 1000
    if (age < 0.45) {
      const a = clamp(1 - age / 0.45, 0, 1)
      pctx.globalAlpha = a
      pctx.fillStyle = palette.judge[play.lastJudge.text]
      pctx.font = `800 20px ${palette.fontMono}`
      pctx.fillText(play.lastJudge.text, W / 2, judgeY - 58)
      pctx.globalAlpha = 1
    }
  }

  // 角落 HUD（使用精确 bpmAtTime；窄屏收进顶部细栏，避免压到音符与进度条）
  const narrow = W < 520
  if (narrow) {
    pctx.fillStyle = withAlpha(palette.surface, 0.88)
    pctx.fillRect(0, 0, W, 26)
    pctx.strokeStyle = withAlpha(palette.line, 0.85)
    pctx.lineWidth = 1
    pctx.beginPath()
    pctx.moveTo(0, 26.5)
    pctx.lineTo(W, 26.5)
    pctx.stroke()

    pctx.textAlign = 'left'
    pctx.textBaseline = 'middle'
    pctx.font = `600 10.5px ${palette.fontMono}`
    if (play.manual) {
      const judged = play.judge.perfect + play.judge.great + play.judge.good + play.judge.miss
      const acc = judged ? (play.judge.score / (judged * 1000)) * 100 : 100
      pctx.fillStyle = palette.ink
      pctx.fillText(`SCR ${play.judge.score} · ${acc.toFixed(1)}% · M${play.judge.miss}`, 10, 13)
    } else {
      pctx.fillStyle = withAlpha(palette.inkSoft, 0.92)
      pctx.fillText('AUTO PLAY', 10, 13)
    }

    pctx.textAlign = 'right'
    pctx.fillStyle = palette.bpmMark
    pctx.fillText(`BPM ${fmtNum(chart.bpmAtTime(cur))}`, W - 10, 13)
  } else {
    pctx.textAlign = 'left'
    pctx.fillStyle = play.manual ? palette.bpmMark : withAlpha(palette.inkSoft, 0.9)
    pctx.font = `600 11px ${palette.fontMono}`
    pctx.fillText(play.manual ? 'MANUAL PLAY' : 'AUTO PLAY', 14, 20)

    if (play.manual) {
      const judged = play.judge.perfect + play.judge.great + play.judge.good + play.judge.miss
      const acc = judged ? (play.judge.score / (judged * 1000)) * 100 : 100
      pctx.fillStyle = withAlpha(palette.ink, 0.92)
      pctx.font = `700 14px ${palette.fontMono}`
      pctx.fillText(`SCORE ${String(play.judge.score).padStart(7, '0')}`, 14, 40)
      pctx.fillStyle = withAlpha(palette.inkSoft, 0.92)
      pctx.font = `600 11px ${palette.fontMono}`
      pctx.fillText(`ACC ${acc.toFixed(2)}%`, 14, 58)
    }

    pctx.textAlign = 'right'
    pctx.fillStyle = palette.bpmMark
    pctx.font = `600 11px ${palette.fontMono}`
    const rateTag = play.rate !== 1 ? ` · 曲速 ${play.rate}×` : ''
    const loopTag =
      play.loopA !== null && play.loopB !== null && play.loopB >= play.loopA
        ? ` · 区间 m.${play.loopA}–${play.loopB}`
        : ''
    pctx.fillText(`BPM ${fmtNum(chart.bpmAtTime(cur))}${rateTag}${loopTag}`, W - 14, 20)
  }

  pctx.textAlign = 'right'
  pctx.fillStyle = withAlpha(palette.ink, 0.88)
  pctx.font = `600 11px ${palette.fontMono}`
  pctx.fillText(`${fmtTimeMs(cur)} / ${fmtTime(chart.totalTime)}`, W - 14, H - 12)

  // 未播放且刚开始时的温和提示（遵守不自动播放红线）
  if (!play.playing && !play.finished && cur <= 0.01) {
    const bw = Math.min(276, W - 40)
    const bh = 46
    const bx = (W - bw) / 2
    const by = judgeY * 0.48 - bh / 2
    pctx.fillStyle = withAlpha(palette.surface, 0.9)
    roundRect(pctx, bx, by, bw, bh, 999)
    pctx.fill()
    pctx.strokeStyle = withAlpha(palette.accent, 0.65)
    pctx.lineWidth = 1.2
    roundRect(pctx, bx, by, bw, bh, 999)
    pctx.stroke()
    pctx.textAlign = 'center'
    pctx.textBaseline = 'middle'
    pctx.fillStyle = palette.ink
    pctx.font = `600 12.5px ${palette.fontBody}`
    pctx.fillText('点「播放」或按空格开始下落', W / 2, by + bh / 2)
  }

  // 手动模式：轨道下方键位提示与（宽屏）判定统计
  if (play.manual) {
    pctx.textAlign = 'center'
    pctx.textBaseline = 'middle'
    for (let i = 0; i < Math.min(4, n); i++) {
      const x = x0 + i * (laneW + gap) + laneW / 2
      pctx.fillStyle = withAlpha(laneColor(palette, i), 0.88)
      pctx.font = `600 10px ${palette.fontMono}`
      const kb = formatKey(bindings.keyboard[i]!)
      const gp = formatPad(bindings.gamepad[i]!)
      pctx.fillText(laneW >= 68 ? `${kb} · ${gp}` : kb, x, judgeY + 20)
    }

    if (!narrow) {
      const j = play.judge
      pctx.textAlign = 'left'
      pctx.font = `600 10.5px ${palette.fontMono}`
      pctx.fillStyle = palette.judge.PERFECT
      pctx.fillText(`P ${j.perfect}`, 14, H - 36)
      pctx.fillStyle = palette.judge.GREAT
      pctx.fillText(`G ${j.great}`, 14, H - 20)
      pctx.fillStyle = palette.judge.GOOD
      pctx.fillText(`Gd ${j.good}`, 62, H - 20)
      pctx.fillStyle = palette.judge.MISS
      pctx.fillText(`M ${j.miss}`, 110, H - 20)
    }
  }

  // 底部进度细条
  const prog = chart.totalTime > 0 ? clamp(cur / chart.totalTime, 0, 1) : 0
  pctx.fillStyle = withAlpha(palette.ink, 0.1)
  pctx.fillRect(x0, H - 24, totalW, 3)
  pctx.fillStyle = palette.accent
  pctx.fillRect(x0, H - 24, totalW * prog, 3)

  // 手动结算面板
  if (play.finished && play.manual) {
    const j = play.judge
    const judged = j.perfect + j.great + j.good + j.miss
    const acc = judged ? (j.score / (judged * 1000)) * 100 : 100
    const pw = Math.min(400, W - 48)
    const ph = 232
    const px = (W - pw) / 2
    const py = (H - ph) / 2 - 10
    pctx.fillStyle = withAlpha(palette.surface, 0.96)
    roundRect(pctx, px, py, pw, ph, 18)
    pctx.fill()
    pctx.strokeStyle = withAlpha(palette.accent, 0.6)
    pctx.lineWidth = 1.5
    roundRect(pctx, px, py, pw, ph, 18)
    pctx.stroke()

    pctx.textAlign = 'center'
    pctx.textBaseline = 'middle'
    pctx.fillStyle = palette.ink
    pctx.font = `700 18px ${palette.fontDisplay}`
    pctx.fillText('RESULT · 演奏结算', W / 2, py + 32)
    pctx.fillStyle = palette.accent
    pctx.font = `700 32px ${palette.fontMono}`
    pctx.fillText(String(j.score), W / 2, py + 76)
    pctx.fillStyle = palette.inkSoft
    pctx.font = `600 12px ${palette.fontMono}`
    pctx.fillText(
      `ACC ${acc.toFixed(2)}%   MAX COMBO ${play.maxCombo}   JUDGED ${judged}`,
      W / 2,
      py + 106,
    )

    const parts: [string, number, string][] = [
      ['PERFECT', j.perfect, palette.judge.PERFECT],
      ['GREAT', j.great, palette.judge.GREAT],
      ['GOOD', j.good, palette.judge.GOOD],
      ['MISS', j.miss, palette.judge.MISS],
    ]
    const cw = pw / 4
    parts.forEach(([label, count, color], k) => {
      const cx = px + cw * k + cw / 2
      pctx.fillStyle = color
      pctx.font = `700 17px ${palette.fontMono}`
      pctx.fillText(String(count), cx, py + 144)
      pctx.fillStyle = palette.inkSoft
      pctx.font = `600 9.5px ${palette.fontMono}`
      pctx.fillText(label, cx, py + 164)
    })

    pctx.fillStyle = palette.inkSoft
    pctx.font = `11px ${palette.fontBody}`
    pctx.fillText('点「重播」或按空格再来一局', W / 2, py + ph - 22)
    pctx.textAlign = 'left'
    pctx.textBaseline = 'alphabetic'
  }
}

/* ── 查谱图 PNG 导出（联网 APbot.top 优先，离线自动回退本地绘制）── */

function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
}

export function renderLocalChartPng(chart: BmsChart, levelLabel: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const TRACK_H = 240
    const TOP = 26
    const BOT = 40
    const LABEL_W = 76
    const LEFT = 20
    const n = Math.min(4, Math.max(1, chart.lanes.length))
    const measures = Math.max(1, chart.measureCount)
    const ppq = clamp(Math.round(8000 / measures), 28, 110)
    const x0 = LEFT + LABEL_W
    const W = x0 + measures * ppq + 40
    const H = TOP + n * TRACK_H + BOT

    const off = document.createElement('canvas')
    off.width = W
    off.height = H
    const o = off.getContext('2d')
    if (!o) {
      reject(new Error('无法创建导出画布'))
      return
    }

    o.fillStyle = '#000000'
    o.fillRect(0, 0, W, H)
    const tx = (tick: number) => x0 + (tick / TPM) * ppq
    const gridBottom = TOP + n * TRACK_H

    o.lineWidth = 1
    o.strokeStyle = '#404040'
    o.beginPath()
    for (let t = 0; t <= measures * TPM; t += 12) {
      const x = Math.round(tx(t)) + 0.5
      o.moveTo(x, 0)
      o.lineTo(x, gridBottom)
    }
    o.stroke()

    o.strokeStyle = '#595959'
    o.beginPath()
    for (let t = 0; t <= measures * TPM; t += 48) {
      const x = Math.round(tx(t)) + 0.5
      o.moveTo(x, 0)
      o.lineTo(x, gridBottom)
    }
    o.stroke()

    o.strokeStyle = '#FEFEFE'
    o.lineWidth = 2
    o.beginPath()
    for (let m = 0; m <= measures; m++) {
      const x = Math.round(tx(m * TPM)) + 0.5
      o.moveTo(x, 0)
      o.lineTo(x, gridBottom)
    }
    o.stroke()

    o.lineWidth = 2
    o.strokeStyle = '#FEFEFE'
    o.beginPath()
    for (let i = 0; i <= n; i++) {
      const y = TOP + i * TRACK_H + 0.5
      o.moveTo(0, y)
      o.lineTo(W, y)
    }
    o.stroke()

    o.fillStyle = '#808080'
    o.fillRect(LEFT, TOP, LABEL_W, n * TRACK_H)
    o.strokeStyle = '#FEFEFE'
    o.lineWidth = 2
    o.strokeRect(LEFT, TOP, LABEL_W, n * TRACK_H)
    o.fillStyle = '#FEFEFE'
    o.font = '700 66px "Segoe UI", system-ui, sans-serif'
    o.textAlign = 'center'
    o.textBaseline = 'middle'
    for (let i = 0; i < n; i++) {
      const yTop = TOP + (n - 1 - i) * TRACK_H
      o.fillText(String(i + 1), LEFT + LABEL_W / 2, yTop + TRACK_H / 2)
    }

    const shortW = Math.max(12, ppq / 8)
    for (let i = 0; i < n; i++) {
      const yTop = TOP + (n - 1 - i) * TRACK_H
      for (const note of chart.lanes[i]!.notes) {
        const x1 = tx(note.tick)
        if (note.end > 0) {
          const x2 = tx(note.end)
          o.fillStyle = '#0080FF'
          o.fillRect(x1, yTop + 16, Math.max(2, x2 - x1), TRACK_H - 32)
          o.strokeStyle = '#BFE0FF'
          o.lineWidth = 2
          o.strokeRect(x1, yTop + 16, Math.max(2, x2 - x1), TRACK_H - 32)
        } else {
          o.fillStyle = '#0080FF'
          o.fillRect(x1, yTop + TRACK_H / 2 - 10, shortW, 20)
          o.strokeStyle = '#BFE0FF'
          o.lineWidth = 1
          o.strokeRect(x1, yTop + TRACK_H / 2 - 10, shortW, 20)
        }
      }
    }

    o.fillStyle = '#99D599'
    o.fillRect(0, gridBottom + 2, W, 3)
    o.fillStyle = '#C5C5C5'
    o.font = '13px ui-monospace, Consolas, monospace'
    o.textAlign = 'left'
    o.textBaseline = 'alphabetic'
    o.fillText(
      `${chart.title} · ${chart.artist || ''} · [4B ${levelLabel || '?'}] · ${chart.noteCount} notes · DJMAX RESPECT`,
      14,
      H - 12,
    )

    off.toBlob((blob) => {
      if (!blob) {
        reject(new Error('本地生成 PNG 失败'))
        return
      }
      resolve(URL.createObjectURL(blob))
    }, 'image/png')
  })
}

export async function exportChartPng(
  chart: BmsChart,
  levelLabel: string,
  preferOnline = true,
): Promise<{ filename: string; mode: 'online' | 'local' }> {
  const fname = `${(chart.filename || 'chart').replace(/\.(bms|bme|bml|pms|txt)$/i, '')}.png`

  if (preferOnline && chart.rawText) {
    try {
      const fd = new FormData()
      fd.append(
        'file',
        new Blob([chart.rawText], { type: 'text/plain' }),
        chart.filename || 'chart.bms',
      )
      fd.append('mode', 'bms')
      fd.append('P1', 'true')
      fd.append('randomCode', '1234567')
      fd.append('scale', '1.0')
      fd.append('longMode', 'false')
      fd.append('no_soflan', 'false')
      const res = await fetch('https://APbot.top/api/api/bms-chart', {
        method: 'POST',
        body: fd,
        signal: AbortSignal.timeout(15_000),
      })
      if (res.ok) {
        const d = (await res.json()) as { image?: string }
        if (d.image) {
          triggerDownload(`data:image/png;base64,${d.image}`, fname)
          return { filename: fname, mode: 'online' }
        }
      }
    } catch {
      /* 联网失败或超时，自动退回本地绘制 */
    }
  }

  const blobUrl = await renderLocalChartPng(chart, levelLabel)
  triggerDownload(blobUrl, fname)
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 2500)
  return { filename: fname, mode: 'local' }
}
