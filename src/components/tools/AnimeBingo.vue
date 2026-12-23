<script setup lang="ts">
/**
 * F2 · 二次元浓度 5×5 番剧 Bingo 宾果盘。
 *
 * 6 套主题题面 + 9,312 全库盲盒，支持一键自动点亮你 B4 追番清单 /
 * 174 部评分表里看过的作品；实时检测 12 条 Bingo 连线并支持导出高清 PNG。
 */
import { computed, onMounted, ref } from 'vue'
import { Check, Download, Grid3x3, RotateCcw, Shuffle, Sparkles, Wand2 } from '@lucide/vue'
import { loadBrowse } from '@/composables/useAnimeChronicle'
import {
  coverUrl,
  loadAnimeList,
  normalizeTitle,
  type AnimeEntry,
} from '@/composables/useAnimeList'
import { useBangumiSync } from '@/composables/useBangumiSync'
import { unlockStamp } from '@/composables/useStampBook'
import { withBase } from '@/composables/useContent'
import type { AnimeCard } from '@/types/anime'

type PresetKey = 'top25' | 'decade10' | 'recent20' | 'masters' | 'classic' | 'chaos'

interface BingoCell {
  id?: string
  title: string
  cover: string
  year: number
  studio?: string
}

const PRESETS: readonly { key: PresetKey; label: string; desc: string }[] = [
  { key: 'top25', label: '站主高分 Top 25', desc: '站主 174 部评分表中总分最高的 25 部作品' },
  { key: 'decade10', label: '2010–2019 黄金十年', desc: '2010 年代高口碑与热门代表作' },
  { key: 'recent20', label: '2020–2026 近年热门', desc: '近七年的话题新番巡礼' },
  {
    key: 'masters',
    label: '名社巡礼',
    desc: '京阿尼 / Shaft / 骨头社 / 飞碟社 / MAPPA / 扳机社名作',
  },
  { key: 'classic', label: '经典老番试炼', desc: '2009 年及以前的时代经典' },
  { key: 'chaos', label: '9,312 全库盲盒', desc: '从 9,312 部全库随机抽出 25 部硬核考验' },
]

// 12 条 Bingo 线（5 横 + 5 竖 + 2 斜）
const BINGO_LINES: readonly number[][] = [
  [0, 1, 2, 3, 4],
  [5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14],
  [15, 16, 17, 18, 19],
  [20, 21, 22, 23, 24],
  [0, 5, 10, 15, 20],
  [1, 6, 11, 16, 21],
  [2, 7, 12, 17, 22],
  [3, 8, 13, 18, 23],
  [4, 9, 14, 19, 24],
  [0, 6, 12, 18, 24],
  [4, 6, 12, 16, 20],
]

const MASTER_STUDIOS = [
  'kyoto animation',
  'shaft',
  'bones',
  'ufotable',
  'madhouse',
  'mappa',
  'trigger',
  'wit studio',
  'cloverworks',
]

const { watchlistMap } = useBangumiSync()

const ratedList = ref<AnimeEntry[]>([])
const browseList = ref<AnimeCard[]>([])
const loading = ref(true)
const error = ref('')

const preset = ref<PresetKey>('top25')
const board = ref<BingoCell[]>([])
const checked = ref<boolean[]>(Array.from({ length: 25 }, () => false))
const exporting = ref(false)
const exportMsg = ref('')

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
  }
  return copy
}

function toCellFromRated(e: AnimeEntry): BingoCell {
  return { title: e.name, cover: coverUrl(e), year: e.year }
}

function toCellFromBrowse(c: AnimeCard): BingoCell {
  return {
    id: c.id,
    title: c.title,
    cover: withBase(c.cover),
    year: c.year,
    studio: c.studio,
  }
}

function buildBoard(key: PresetKey): void {
  preset.value = key
  checked.value = Array.from({ length: 25 }, () => false)
  exportMsg.value = ''

  let pool: BingoCell[]
  if (key === 'top25') {
    pool = [...ratedList.value]
      .sort((a, b) => b.score - a.score)
      .slice(0, 25)
      .map(toCellFromRated)
  } else if (key === 'decade10') {
    const r = ratedList.value.filter((x) => x.year >= 2010 && x.year <= 2019).map(toCellFromRated)
    const b = browseList.value
      .filter((x) => x.year >= 2010 && x.year <= 2019 && x.hasRatings)
      .map(toCellFromBrowse)
    pool = shuffle(r.length >= 25 ? r : [...r, ...b])
  } else if (key === 'recent20') {
    const r = ratedList.value.filter((x) => x.year >= 2020).map(toCellFromRated)
    const b = browseList.value.filter((x) => x.year >= 2020).map(toCellFromBrowse)
    const seen = new Set(r.map((x) => normalizeTitle(x.title)))
    const extra = shuffle(b.filter((x) => !seen.has(normalizeTitle(x.title)))).slice(0, 40)
    pool = shuffle([...r, ...extra])
  } else if (key === 'masters') {
    const b = browseList.value
      .filter((x) => MASTER_STUDIOS.some((st) => (x.studio || '').toLowerCase().includes(st)))
      .sort((a, b2) => Number(b2.hasRatings) - Number(a.hasRatings))
    const prioritized = b.filter((x) => x.hasRatings)
    const rest = shuffle(b.filter((x) => !x.hasRatings)).slice(0, 60)
    pool = shuffle([...prioritized, ...rest]).map(toCellFromBrowse)
  } else if (key === 'classic') {
    const r = ratedList.value.filter((x) => x.year <= 2009).map(toCellFromRated)
    const b = browseList.value.filter((x) => x.year <= 2009).map(toCellFromBrowse)
    pool = shuffle(r.length >= 25 ? r : [...r, ...shuffle(b).slice(0, 50)])
  } else {
    pool = shuffle(browseList.value).slice(0, 25).map(toCellFromBrowse)
  }

  // 去重补齐 25 格
  const unique: BingoCell[] = []
  const seen = new Set<string>()
  for (const item of pool) {
    const k = normalizeTitle(item.title)
    if (!k || seen.has(k)) continue
    seen.add(k)
    unique.push(item)
    if (unique.length >= 25) break
  }
  board.value = unique
}

const winningLines = computed(() =>
  BINGO_LINES.filter((line) => line.every((idx) => checked.value[idx])),
)

const winningCellSet = computed(() => {
  const s = new Set<number>()
  for (const line of winningLines.value) {
    for (const idx of line) s.add(idx)
  }
  return s
})

const checkedCount = computed(() => checked.value.filter(Boolean).length)

const rankBadge = computed(() => {
  const n = checkedCount.value
  const lines = winningLines.value.length
  if (n === 25) return '满贯殿堂 · 二次元活字典'
  if (lines >= 3 || n >= 18) return '浓度爆表 · 资深婆罗门'
  if (lines >= 1 || n >= 12) return '达标 Bingo · 核心补番党'
  if (n >= 6) return '轻度巡礼 · 入坑有成'
  return '初探片场 · 欢迎入坑'
})

function toggleCell(idx: number): void {
  const next = [...checked.value]
  next[idx] = !next[idx]
  checked.value = next
  if (winningLines.value.length >= 1) {
    unlockStamp('bingo-line')
  }
}

function autoFillWatched(includeWatchlistOnly = false): void {
  const wlTitles = new Set<string>()
  const wlIds = new Set<string>()
  for (const e of Object.values(watchlistMap.value)) {
    if (e.type === 2 || e.type === 3) {
      if (e.id) wlIds.add(e.id)
      wlTitles.add(normalizeTitle(e.title))
    }
  }
  const ratedTitles = includeWatchlistOnly
    ? new Set<string>()
    : new Set(ratedList.value.map((x) => normalizeTitle(x.name)))

  checked.value = board.value.map((cell) => {
    const k = normalizeTitle(cell.title)
    return (cell.id ? wlIds.has(cell.id) : false) || wlTitles.has(k) || ratedTitles.has(k)
  })
  if (winningLines.value.length >= 1) {
    unlockStamp('bingo-line')
  }
}

function clearChecks(): void {
  checked.value = Array.from({ length: 25 }, () => false)
}

function loadCorsImg(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

function rrect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

async function exportBingoPng(): Promise<void> {
  exporting.value = true
  exportMsg.value = '正在绘制 1200×1460 Bingo 战绩图…'
  try {
    const W = 1200
    const H = 1460
    const cv = document.createElement('canvas')
    cv.width = W
    cv.height = H
    const ctx = cv.getContext('2d')
    if (!ctx) throw new Error('Canvas 不可用')

    const cs = getComputedStyle(document.documentElement)
    const get = (k: string, fb: string) => cs.getPropertyValue(k).trim() || fb
    const bg = get('--bg', '#fff8f4')
    const bgSoft = get('--bg-soft', '#fdefe9')
    const surface = get('--surface', '#ffffff')
    const ink = get('--ink', '#211c22')
    const inkSoft = get('--ink-soft', '#6b6270')
    const line = get('--line', '#eadfd8')
    const accent = get('--accent', '#ff5c8a')
    const stampInk = get('--stamp-ink', '#c93c56')
    const fontDisplay = get('--font-display', 'sans-serif')
    const fontBody = get('--font-body', 'sans-serif')

    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)

    rrect(ctx, 28, 28, W - 56, H - 56, 26)
    ctx.fillStyle = surface
    ctx.fill()
    ctx.strokeStyle = line
    ctx.lineWidth = 2
    ctx.stroke()

    const presetInfo = PRESETS.find((p) => p.key === preset.value)
    ctx.fillStyle = accent
    rrect(ctx, 64, 64, 178, 30, 15)
    ctx.fill()
    ctx.fillStyle = surface
    ctx.font = `700 14px ${fontBody}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('ANIME 5×5 BINGO', 64 + 89, 79)

    ctx.textAlign = 'left'
    ctx.fillStyle = ink
    ctx.font = `700 42px ${fontDisplay}`
    ctx.fillText(`二次元浓度宾果 · ${presetInfo?.label ?? ''}`, 64, 140)

    ctx.fillStyle = inkSoft
    ctx.font = `400 20px ${fontBody}`
    ctx.fillText(
      `点亮 ${checkedCount.value} / 25 部 · 连线 ${winningLines.value.length} 条 · ${rankBadge.value}`,
      64,
      184,
    )

    const imgs = await Promise.all(board.value.map((c) => loadCorsImg(c.cover)))

    const padX = 64
    const topY = 224
    const gap = 14
    const cellW = Math.floor((W - padX * 2 - gap * 4) / 5)
    const cellH = 220

    board.value.forEach((cell, i) => {
      const col = i % 5
      const row = Math.floor(i / 5)
      const x = padX + col * (cellW + gap)
      const y = topY + row * (cellH + gap)
      const isChecked = checked.value[i]
      const isWin = winningCellSet.value.has(i)
      const img = imgs[i]

      ctx.save()
      rrect(ctx, x, y, cellW, cellH, 14)
      ctx.clip()

      ctx.fillStyle = bgSoft
      ctx.fillRect(x, y, cellW, cellH)

      const imgH = cellH - 46
      if (img) {
        const ir = img.width / img.height
        const cr = cellW / imgH
        let sx = 0
        let sy = 0
        let sw = img.width
        let sh = img.height
        if (ir > cr) {
          sw = img.height * cr
          sx = (img.width - sw) / 2
        } else {
          sh = img.width / cr
          sy = (img.height - sh) / 2
        }
        ctx.drawImage(img, sx, sy, sw, sh, x, y, cellW, imgH)
      }

      if (isChecked) {
        ctx.fillStyle = 'rgba(201, 60, 86, 0.22)'
        ctx.fillRect(x, y, cellW, imgH)

        // 朱红圆章
        ctx.save()
        ctx.translate(x + cellW / 2, y + imgH / 2)
        ctx.rotate(-0.18)
        ctx.strokeStyle = stampInk
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.arc(0, 0, 34, 0, Math.PI * 2)
        ctx.stroke()
        ctx.fillStyle = surface
        ctx.beginPath()
        ctx.arc(0, 0, 29, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = stampInk
        ctx.font = `700 20px ${fontDisplay}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('已看', 0, 2)
        ctx.restore()
      }

      ctx.fillStyle = surface
      ctx.fillRect(x, y + imgH, cellW, 46)
      ctx.fillStyle = ink
      ctx.font = `700 14px ${fontBody}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      let t = cell.title
      while (t.length > 2 && ctx.measureText(t).width > cellW - 14) t = t.slice(0, -1)
      if (t !== cell.title) t += '…'
      ctx.fillText(t, x + cellW / 2, y + imgH + 23)
      ctx.restore()

      rrect(ctx, x, y, cellW, cellH, 14)
      ctx.strokeStyle = isWin ? stampInk : isChecked ? accent : line
      ctx.lineWidth = isWin ? 3.5 : isChecked ? 2 : 1.2
      ctx.stroke()
    })

    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = inkSoft
    ctx.font = `400 15px ${fontBody}`
    ctx.fillText(`回声记录 · 番剧 Bingo · ${new Date().toISOString().slice(0, 10)}`, W - 64, H - 52)

    const blob = await new Promise<Blob | null>((resolve) => cv.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('生成 PNG 失败')
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `anime-bingo-${preset.value}-${new Date().toISOString().slice(0, 10)}.png`
    a.click()
    URL.revokeObjectURL(url)
    exportMsg.value = 'Bingo 战绩图已下载！'
  } catch (err) {
    exportMsg.value = err instanceof Error ? err.message : '导出失败'
  } finally {
    exporting.value = false
  }
}

onMounted(async () => {
  try {
    const [rated, browse] = await Promise.all([loadAnimeList().catch(() => []), loadBrowse()])
    ratedList.value = rated
    browseList.value = browse
    buildBoard('top25')
  } catch {
    error.value = '番剧数据加载失败，请稍后重试。'
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="bingo-wrap">
    <p v-if="loading" class="bingo-state">正在抽取 5×5 番剧宾果题面……</p>
    <p v-else-if="error" class="bingo-state is-error">{{ error }}</p>

    <template v-else>
      <header class="bingo-head">
        <div class="preset-row" role="tablist" aria-label="选择宾果主题">
          <button
            v-for="p in PRESETS"
            :key="p.key"
            type="button"
            role="tab"
            class="preset-btn"
            :class="{ active: preset === p.key }"
            :aria-selected="preset === p.key"
            @click="buildBoard(p.key)"
          >
            {{ p.label }}
          </button>
        </div>
        <p class="preset-desc">{{ PRESETS.find((p) => p.key === preset)?.desc }}</p>
      </header>

      <div class="bingo-bar">
        <div class="bingo-stats">
          <span class="stat-pill">
            <Grid3x3 :size="13" aria-hidden="true" />
            已看
            <strong>{{ checkedCount }}</strong>
            / 25
          </span>
          <span class="stat-pill" :class="{ 'is-bingo': winningLines.length > 0 }">
            <Sparkles :size="13" aria-hidden="true" />
            Bingo 连线
            <strong>{{ winningLines.length }}</strong>
            条
          </span>
          <span class="rank-pill">{{ rankBadge }}</span>
        </div>

        <div class="bingo-actions">
          <button type="button" class="act-btn" @click="autoFillWatched(true)">
            <Wand2 :size="13" aria-hidden="true" />
            用我的追番自动勾选
          </button>
          <button type="button" class="act-btn" @click="autoFillWatched(false)">
            含站主评分全勾选
          </button>
          <button type="button" class="act-btn" @click="buildBoard(preset)">
            <Shuffle :size="13" aria-hidden="true" />
            换一盘
          </button>
          <button type="button" class="act-btn" @click="clearChecks">
            <RotateCcw :size="13" aria-hidden="true" />
            清空
          </button>
          <button
            type="button"
            class="act-btn is-primary"
            :disabled="exporting"
            @click="exportBingoPng"
          >
            <Download :size="13" aria-hidden="true" />
            {{ exporting ? '绘制中…' : '导出战绩图 PNG' }}
          </button>
        </div>
      </div>

      <p v-if="exportMsg" class="export-tip">{{ exportMsg }}</p>

      <div class="bingo-grid">
        <button
          v-for="(cell, idx) in board"
          :key="`${cell.title}-${idx}`"
          type="button"
          class="bingo-cell"
          :class="{
            'is-checked': checked[idx],
            'is-win': winningCellSet.has(idx),
          }"
          :aria-pressed="checked[idx]"
          @click="toggleCell(idx)"
        >
          <div class="cell-cover">
            <img :src="cell.cover" :alt="cell.title" loading="lazy" decoding="async" />
            <span v-if="checked[idx]" class="cell-stamp" aria-hidden="true">
              <Check :size="18" :stroke-width="2.6" />
              <span>已看</span>
            </span>
          </div>
          <div class="cell-foot">
            <span class="cell-title" :title="cell.title">{{ cell.title }}</span>
            <small class="cell-year">{{ cell.year }}</small>
          </div>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.bingo-wrap {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.bingo-state {
  padding: 36px 16px;
  text-align: center;
  font-size: 13.5px;
  color: var(--ink-soft);
}

.bingo-state.is-error {
  color: var(--accent);
}

.preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.preset-btn {
  padding: 6px 13px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
  font-size: 12.5px;
  cursor: pointer;
}

.preset-btn.active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.preset-desc {
  margin: 8px 0 0;
  font-size: 12.5px;
  color: var(--ink-soft);
}

.bingo-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.bingo-stats,
.bingo-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.stat-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  font-size: 12px;
  color: var(--ink-soft);
}

.stat-pill strong {
  color: var(--ink);
  font-family: var(--font-mono);
}

.stat-pill.is-bingo {
  border-color: var(--stamp-ink);
  background: color-mix(in srgb, var(--stamp-ink) 12%, var(--surface));
  color: var(--stamp-ink);
}

.stat-pill.is-bingo strong {
  color: var(--stamp-ink);
}

.rank-pill {
  padding: 5px 11px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--local-ink) 14%, var(--surface));
  color: var(--local-ink);
  font-size: 12px;
  font-weight: 700;
}

.act-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12px;
  cursor: pointer;
}

.act-btn:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent);
}

.act-btn.is-primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.act-btn.is-primary:hover:not(:disabled) {
  color: var(--accent-ink);
  filter: brightness(1.07);
}

.export-tip {
  margin: 0;
  font-size: 12px;
  color: var(--local-ink);
}

.bingo-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
}

.bingo-cell {
  border: 1.5px solid var(--line);
  border-radius: var(--r-input);
  background: var(--bg-soft);
  padding: 0;
  overflow: hidden;
  cursor: pointer;
  text-align: left;
  display: flex;
  flex-direction: column;
  transition:
    transform var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out),
    box-shadow var(--t-fast) var(--ease-out);
}

.bingo-cell:hover {
  transform: translateY(-2px);
  border-color: var(--accent);
}

.bingo-cell.is-checked {
  border-color: var(--accent);
}

.bingo-cell.is-win {
  border-color: var(--stamp-ink);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--stamp-ink) 32%, transparent);
}

.cell-cover {
  position: relative;
  width: 100%;
  aspect-ratio: 7 / 9;
  overflow: hidden;
  background: var(--surface);
}

.cell-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.cell-stamp {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  background: color-mix(in srgb, var(--stamp-ink) 26%, transparent);
}

.cell-stamp > * {
  position: relative;
}

.cell-stamp::before {
  content: '';
  position: absolute;
  width: 58px;
  height: 58px;
  border-radius: 50%;
  border: 2.5px solid var(--stamp-ink);
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  transform: rotate(-10deg);
}

.cell-stamp svg,
.cell-stamp span {
  color: var(--stamp-ink);
  font-family: var(--font-display);
  font-size: 12px;
  font-weight: 700;
}

.cell-foot {
  padding: 6px 8px;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px;
  background: var(--surface);
}

.cell-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cell-year {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink-soft);
  flex-shrink: 0;
}

@media (max-width: 720px) {
  .bingo-grid {
    gap: 6px;
  }

  .cell-foot {
    padding: 4px 5px;
  }

  .cell-year {
    display: none;
  }
}
</style>
