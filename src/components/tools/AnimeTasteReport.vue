<script setup lang="ts">
/**
 * 番剧口味基因报告 & 生涯九宫格海报生成器（B2）。
 *
 * 上半部分：基于 174 部已评分作品即时计算七维均值、严苛/宽容维度、
 * 年代分布与口味标签。
 * 下半部分：可自定义 3×3 生涯九宫格，支持从评分表或 9,312 部全库挑选，
 * 并纯前端 Canvas 2D 导出 1200×1500 高清主题海报 PNG。
 */
import { computed, onMounted, ref } from 'vue'
import { Download, Grid3x3, Search, Shuffle, Sparkles, Wand2, X } from '@lucide/vue'
import { DIMENSIONS, coverUrl, loadAnimeList, type AnimeEntry } from '@/composables/useAnimeList'
import { loadBrowse } from '@/composables/useAnimeChronicle'
import { unlockStamp } from '@/composables/useStampBook'
import { withBase } from '@/composables/useContent'
import type { AnimeCard } from '@/types/anime'

const GRID_STORAGE_KEY = 'site:anime:grid9:v1'

interface GridSlot {
  label: string
  name: string
  cover: string
  year?: number
}

const DEFAULT_LABELS = [
  '入坑之作',
  '最爱剧情',
  '最爱作画',
  '最爱音乐',
  '最爱角色',
  '看过最多遍',
  '最被低估',
  '最意难平',
  '本命神作',
]

const list = ref<AnimeEntry[]>([])
const loading = ref(true)
const error = ref('')

const posterTitle = ref('我的生涯番剧九宫格')
const posterSub = ref('回声记录 · 动漫口味档案')
const posterTone = ref<'current' | 'daylight' | 'neon'>('current')
const slots = ref<GridSlot[]>(DEFAULT_LABELS.map((label) => ({ label, name: '', cover: '' })))

const exporting = ref(false)
const exportMsg = ref('')

// 选番弹窗
const pickerIndex = ref<number | null>(null)
const pickerQuery = ref('')
const pickerScope = ref<'rated' | 'all'>('rated')
const browseAll = ref<AnimeCard[]>([])
const browseLoading = ref(false)

function loadSavedGrid(): boolean {
  try {
    const raw = localStorage.getItem(GRID_STORAGE_KEY)
    if (!raw) return false
    const parsed = JSON.parse(raw) as {
      title?: string
      sub?: string
      slots?: GridSlot[]
    }
    if (parsed.title) posterTitle.value = parsed.title
    if (parsed.sub) posterSub.value = parsed.sub
    if (Array.isArray(parsed.slots) && parsed.slots.length === 9) {
      slots.value = parsed.slots
      return parsed.slots.some((s) => Boolean(s.name))
    }
  } catch {
    /* ignore */
  }
  return false
}

function saveGrid(): void {
  try {
    localStorage.setItem(
      GRID_STORAGE_KEY,
      JSON.stringify({
        title: posterTitle.value,
        sub: posterSub.value,
        slots: slots.value,
      }),
    )
  } catch {
    /* ignore */
  }
}

/* ── 口味基因统计 ─────────────────────────────────────────── */

const avgScore10 = computed(() => {
  if (!list.value.length) return 0
  const sum = list.value.reduce((acc, x) => acc + x.score / 1800, 0)
  return Math.round((sum / list.value.length) * 100) / 100
})

const dimStats = computed(() => {
  if (!list.value.length) return []
  return DIMENSIONS.map((d) => {
    const avg = list.value.reduce((acc, x) => acc + x[d.key], 0) / list.value.length
    return {
      key: d.key,
      label: d.label,
      avg: Math.round(avg * 100) / 100,
      pct: Math.min(100, Math.round((avg / 10) * 100)),
    }
  })
})

const strictestDim = computed(() => {
  if (!dimStats.value.length) return null
  return [...dimStats.value].sort((a, b) => a.avg - b.avg)[0] ?? null
})

const generousDim = computed(() => {
  if (!dimStats.value.length) return null
  return [...dimStats.value].sort((a, b) => b.avg - a.avg)[0] ?? null
})

const eraStats = computed(() => {
  const buckets = [
    { label: '≤2009', min: 0, max: 2009, items: [] as AnimeEntry[] },
    { label: '2010–14', min: 2010, max: 2014, items: [] as AnimeEntry[] },
    { label: '2015–19', min: 2015, max: 2019, items: [] as AnimeEntry[] },
    { label: '2020–22', min: 2020, max: 2022, items: [] as AnimeEntry[] },
    { label: '2023+', min: 2023, max: 9999, items: [] as AnimeEntry[] },
  ]
  for (const item of list.value) {
    const b = buckets.find((x) => item.year >= x.min && item.year <= x.max)
    if (b) b.items.push(item)
  }
  const maxCount = Math.max(1, ...buckets.map((b) => b.items.length))
  return buckets.map((b) => ({
    label: b.label,
    count: b.items.length,
    pct: Math.round((b.items.length / maxCount) * 100),
    avg10: b.items.length
      ? (b.items.reduce((s, x) => s + x.score / 1800, 0) / b.items.length).toFixed(2)
      : '—',
  }))
})

const tasteTags = computed(() => {
  if (!list.value.length) return []
  const tags: string[] = []
  if (avgScore10.value >= 7.8) tags.push('温柔鉴赏家')
  else if (avgScore10.value <= 6.8) tags.push('铁面评委')
  else tags.push('均衡审美')

  const topDim = generousDim.value
  const lowDim = strictestDim.value
  if (topDim) {
    const map: Record<string, string> = {
      art: '作画控',
      sound: '配乐敏感型',
      char: '角色厨',
      logic: '逻辑派',
      plot: '剧情党',
      theme: '立意派',
      taste: '直觉偏爱党',
    }
    tags.push(map[topDim.key] ?? `${topDim.label}优先`)
  }
  if (lowDim) tags.push(`对${lowDim.label}最严苛`)

  const peakEra = [...eraStats.value].sort((a, b) => b.count - a.count)[0]
  if (peakEra && peakEra.count > 0) tags.push(`${peakEra.label} 黄金世代`)
  return tags
})

/* ── 九宫格填充与选择 ─────────────────────────────────────── */

function fillTop9(): void {
  const top = [...list.value].sort((a, b) => b.score - a.score).slice(0, 9)
  slots.value = slots.value.map((slot, idx) => {
    const item = top[idx]
    return item ? { ...slot, name: item.name, cover: coverUrl(item), year: item.year } : slot
  })
  saveGrid()
}

function fillRandom9(): void {
  const pool = [...list.value]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j]!, pool[i]!]
  }
  const chosen = pool.slice(0, 9)
  slots.value = slots.value.map((slot, idx) => {
    const item = chosen[idx]
    return item ? { ...slot, name: item.name, cover: coverUrl(item), year: item.year } : slot
  })
  saveGrid()
}

function openPicker(idx: number): void {
  pickerIndex.value = idx
  pickerQuery.value = ''
}

function closePicker(): void {
  pickerIndex.value = null
}

async function switchPickerScope(scope: 'rated' | 'all'): Promise<void> {
  pickerScope.value = scope
  if (scope === 'all' && !browseAll.value.length && !browseLoading.value) {
    browseLoading.value = true
    try {
      browseAll.value = await loadBrowse()
    } catch {
      /* ignore */
    } finally {
      browseLoading.value = false
    }
  }
}

const pickerResults = computed(() => {
  const q = pickerQuery.value.trim().toLowerCase()
  if (pickerScope.value === 'rated') {
    const matched = q
      ? list.value.filter((x) => x.name.toLowerCase().includes(q) || String(x.year).includes(q))
      : list.value
    return matched.slice(0, 36).map((x) => ({
      name: x.name,
      cover: coverUrl(x),
      year: x.year,
      sub: `评分 ${(x.score / 1800).toFixed(1)}`,
    }))
  }
  const matched = q
    ? browseAll.value.filter(
        (x) =>
          x.title.toLowerCase().includes(q) ||
          (x.originalTitle && x.originalTitle.toLowerCase().includes(q)) ||
          String(x.year).includes(q),
      )
    : browseAll.value
  return matched.slice(0, 36).map((x) => ({
    name: x.title,
    cover: withBase(x.cover),
    year: x.year,
    sub: x.studio || `${x.year}`,
  }))
})

function selectForSlot(item: { name: string; cover: string; year: number }): void {
  if (pickerIndex.value === null) return
  slots.value[pickerIndex.value] = {
    ...slots.value[pickerIndex.value]!,
    name: item.name,
    cover: item.cover,
    year: item.year,
  }
  saveGrid()
  closePicker()
}

/* ── 纯 Canvas 2D 高清海报导出 ───────────────────────────── */

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!url) {
      resolve(null)
      return
    }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

function readPosterPalette(mode: 'current' | 'daylight' | 'neon') {
  const cs = getComputedStyle(document.documentElement)
  const get = (v: string, fb: string) => cs.getPropertyValue(v).trim() || fb
  if (mode === 'current') {
    return {
      bg: get('--bg', '#fbf6f3'),
      surface: get('--surface', '#ffffff'),
      surface2: get('--bg-soft', '#f3e9e4'),
      ink: get('--ink', '#2d2332'),
      inkSoft: get('--ink-soft', '#6f6175'),
      line: get('--line', '#e6d8d2'),
      accent: get('--accent', '#ff5c9a'),
      accent2: get('--local-ink', '#4db8b0'),
      fontDisplay: get('--font-display', 'sans-serif'),
      fontBody: get('--font-body', 'sans-serif'),
    }
  }
  // 临时读取指定主题的令牌，不写死任何外部硬编码色板
  const probe = document.createElement('div')
  probe.dataset.theme = mode
  probe.style.cssText = 'position:fixed;left:-9999px;visibility:hidden'
  document.body.appendChild(probe)
  const pcs = getComputedStyle(probe)
  const pget = (v: string, fb: string) => pcs.getPropertyValue(v).trim() || get(v, fb)
  const res = {
    bg: pget('--bg', '#fbf6f3'),
    surface: pget('--surface', '#ffffff'),
    surface2: pget('--bg-soft', '#f3e9e4'),
    ink: pget('--ink', '#2d2332'),
    inkSoft: pget('--ink-soft', '#6f6175'),
    line: pget('--line', '#e6d8d2'),
    accent: pget('--accent', '#ff5c9a'),
    accent2: pget('--local-ink', '#4db8b0'),
    fontDisplay: pget('--font-display', 'sans-serif'),
    fontBody: pget('--font-body', 'sans-serif'),
  }
  probe.remove()
  return res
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

async function exportPoster(): Promise<void> {
  exporting.value = true
  exportMsg.value = '正在绘制 1200×1500 高清海报…'
  try {
    const W = 1200
    const H = 1520
    const cv = document.createElement('canvas')
    cv.width = W
    cv.height = H
    const ctx = cv.getContext('2d')
    if (!ctx) throw new Error('Canvas 不可用')

    const pal = readPosterPalette(posterTone.value)

    // 背景
    ctx.fillStyle = pal.bg
    ctx.fillRect(0, 0, W, H)

    // 纸张外框
    rrect(ctx, 28, 28, W - 56, H - 56, 26)
    ctx.fillStyle = pal.surface
    ctx.fill()
    ctx.strokeStyle = pal.line
    ctx.lineWidth = 2
    ctx.stroke()

    // 顶部标题区
    ctx.fillStyle = pal.accent
    rrect(ctx, 72, 68, 176, 32, 16)
    ctx.fill()
    ctx.fillStyle = pal.surface
    ctx.font = `700 15px ${pal.fontBody}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('ANIME 3×3 GRID', 72 + 88, 68 + 16)

    ctx.textAlign = 'left'
    ctx.fillStyle = pal.ink
    ctx.font = `700 44px ${pal.fontDisplay}`
    ctx.fillText(posterTitle.value || '我的生涯番剧九宫格', 72, 144)

    ctx.fillStyle = pal.inkSoft
    ctx.font = `400 20px ${pal.fontBody}`
    ctx.fillText(
      `${posterSub.value || '回声记录'} · 均分 ${avgScore10.value.toFixed(2)} · ${tasteTags.value.slice(0, 3).join(' / ')}`,
      72,
      188,
    )

    // 并发加载 9 张封面
    const imgs = await Promise.all(slots.value.map((s) => loadCorsImage(s.cover)))

    const padX = 72
    const topY = 232
    const gap = 24
    const cellW = Math.floor((W - padX * 2 - gap * 2) / 3)
    const cellH = 382

    for (let i = 0; i < 9; i++) {
      const col = i % 3
      const row = Math.floor(i / 3)
      const x = padX + col * (cellW + gap)
      const y = topY + row * (cellH + gap)
      const slot = slots.value[i]!
      const img = imgs[i]

      ctx.save()
      rrect(ctx, x, y, cellW, cellH, 18)
      ctx.clip()

      ctx.fillStyle = pal.surface2
      ctx.fillRect(x, y, cellW, cellH)

      const imgH = cellH - 76
      if (img) {
        // object-fit: cover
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
      } else {
        ctx.fillStyle = pal.inkSoft
        ctx.font = `600 20px ${pal.fontDisplay}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(slot.name || '点击挑选作品', x + cellW / 2, y + imgH / 2)
      }

      // 底部标题条
      ctx.fillStyle = pal.surface
      ctx.fillRect(x, y + imgH, cellW, 76)

      // 槽位标签徽章
      ctx.fillStyle = pal.accent
      ctx.font = `700 14px ${pal.fontBody}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.fillText(`0${i + 1} · ${slot.label}`, x + 14, y + imgH + 12)

      // 作品名（超长截断）
      ctx.fillStyle = pal.ink
      ctx.font = `700 18px ${pal.fontDisplay}`
      let title = slot.name || '未选择'
      while (title.length > 2 && ctx.measureText(title).width > cellW - 28) {
        title = title.slice(0, -1)
      }
      if (title !== (slot.name || '未选择')) title += '…'
      ctx.fillText(title, x + 14, y + imgH + 38)

      ctx.restore()

      // 单元格描边
      rrect(ctx, x, y, cellW, cellH, 18)
      ctx.strokeStyle = pal.line
      ctx.lineWidth = 1.5
      ctx.stroke()
    }

    // 页脚印记
    ctx.fillStyle = pal.inkSoft
    ctx.font = `400 15px ${pal.fontBody}`
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillText(`Generated locally · ${new Date().toISOString().slice(0, 10)}`, W - 72, H - 54)

    const blob = await new Promise<Blob | null>((resolve) => cv.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('生成 PNG 失败')
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `anime-9grid-${new Date().toISOString().slice(0, 10)}.png`
    a.click()
    URL.revokeObjectURL(url)
    exportMsg.value = '海报已下载！'
    unlockStamp('grid9-author')
  } catch (err) {
    exportMsg.value = err instanceof Error ? err.message : '导出失败，请重试'
  } finally {
    exporting.value = false
  }
}

onMounted(async () => {
  const hasSaved = loadSavedGrid()
  try {
    list.value = await loadAnimeList()
    if (!hasSaved && list.value.length >= 9) {
      fillTop9()
    }
  } catch {
    error.value = '番剧评分数据加载失败，请稍后重试。'
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="taste-wrap">
    <p v-if="loading" class="taste-state">正在解析你的番剧口味基因……</p>
    <p v-else-if="error" class="taste-state is-error">{{ error }}</p>

    <template v-else>
      <!-- ══ 一、口味基因报告 ══ -->
      <section class="report-card" aria-label="番剧口味基因报告">
        <header class="section-head">
          <div>
            <span class="kicker">
              <Sparkles :size="13" :stroke-width="2" aria-hidden="true" />
              TASTE DNA REPORT
            </span>
            <h3 class="section-title">番剧口味基因报告</h3>
          </div>
          <div class="tag-row">
            <span v-for="t in tasteTags" :key="t" class="dna-tag">#{{ t }}</span>
          </div>
        </header>

        <div class="kpi-grid">
          <div class="kpi-item">
            <span class="kpi-label">已评分样本</span>
            <strong class="kpi-val">
              {{ list.length }}
              <small>部</small>
            </strong>
          </div>
          <div class="kpi-item">
            <span class="kpi-label">全库十分制均分</span>
            <strong class="kpi-val">
              {{ avgScore10.toFixed(2) }}
              <small>/ 10</small>
            </strong>
          </div>
          <div v-if="generousDim" class="kpi-item">
            <span class="kpi-label">最宽容 / 偏爱维度</span>
            <strong class="kpi-val is-accent2">
              {{ generousDim.label }}
              <small>{{ generousDim.avg }}</small>
            </strong>
          </div>
          <div v-if="strictestDim" class="kpi-item">
            <span class="kpi-label">最严苛维度</span>
            <strong class="kpi-val is-accent">
              {{ strictestDim.label }}
              <small>{{ strictestDim.avg }}</small>
            </strong>
          </div>
        </div>

        <div class="charts-grid">
          <div class="chart-panel">
            <h4 class="panel-title">七维评分均值分布</h4>
            <div class="bar-list">
              <div v-for="d in dimStats" :key="d.key" class="bar-row">
                <span class="bar-label">{{ d.label }}</span>
                <div class="bar-track">
                  <div
                    class="bar-fill"
                    :class="{
                      'is-top': generousDim?.key === d.key,
                      'is-low': strictestDim?.key === d.key,
                    }"
                    :style="{ width: `${d.pct}%` }"
                  />
                </div>
                <span class="bar-val">{{ d.avg.toFixed(2) }}</span>
              </div>
            </div>
          </div>

          <div class="chart-panel">
            <h4 class="panel-title">观影年代分布与均分</h4>
            <div class="era-list">
              <div v-for="e in eraStats" :key="e.label" class="bar-row">
                <span class="bar-label">{{ e.label }}</span>
                <div class="bar-track">
                  <div class="bar-fill is-era" :style="{ width: `${e.pct}%` }" />
                </div>
                <span class="bar-val">{{ e.count }} 部 · {{ e.avg10 }}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ══ 二、生涯番剧九宫格海报生成器 ══ -->
      <section class="grid-section" aria-label="生涯番剧九宫格海报生成器">
        <header class="section-head">
          <div>
            <span class="kicker">
              <Grid3x3 :size="13" :stroke-width="2" aria-hidden="true" />
              3×3 POSTER STUDIO
            </span>
            <h3 class="section-title">生涯番剧九宫格海报生成器</h3>
            <p class="section-sub">
              点击任意格子可从 9,312 部全库或已评分作品里更换，槽位标题也可以直接双击编辑。
            </p>
          </div>
        </header>

        <div class="poster-controls">
          <input
            v-model="posterTitle"
            type="text"
            class="poster-input"
            placeholder="海报大标题"
            aria-label="海报大标题"
            @change="saveGrid"
          />
          <input
            v-model="posterSub"
            type="text"
            class="poster-input"
            placeholder="副标题 / 署名"
            aria-label="副标题"
            @change="saveGrid"
          />

          <select v-model="posterTone" class="poster-select" aria-label="海报配色">
            <option value="current">跟随当前主题</option>
            <option value="daylight">暖纸日间配色</option>
            <option value="neon">深紫霓虹配色</option>
          </select>

          <button type="button" class="act-btn" @click="fillTop9">
            <Wand2 :size="13" :stroke-width="2" aria-hidden="true" />
            按评分前 9 填入
          </button>
          <button type="button" class="act-btn" @click="fillRandom9">
            <Shuffle :size="13" :stroke-width="2" aria-hidden="true" />
            随机 9 部
          </button>
          <button
            type="button"
            class="act-btn is-primary"
            :disabled="exporting"
            @click="exportPoster"
          >
            <Download :size="13" :stroke-width="2" aria-hidden="true" />
            {{ exporting ? '正在绘制…' : '导出高清 PNG' }}
          </button>
        </div>

        <p v-if="exportMsg" class="export-tip">{{ exportMsg }}</p>

        <div class="nine-grid">
          <div v-for="(slot, idx) in slots" :key="idx" class="nine-cell">
            <button
              type="button"
              class="nine-poster"
              :aria-label="`更换第 ${idx + 1} 格：${slot.label}`"
              @click="openPicker(idx)"
            >
              <img
                v-if="slot.cover"
                :src="slot.cover"
                :alt="slot.name"
                loading="lazy"
                decoding="async"
              />
              <span v-else class="nine-placeholder">点击选番</span>
              <span class="nine-idx">0{{ idx + 1 }}</span>
            </button>
            <div class="nine-meta">
              <input
                v-model="slot.label"
                type="text"
                class="nine-label-input"
                :aria-label="`第 ${idx + 1} 格标签`"
                @change="saveGrid"
              />
              <span class="nine-name" :title="slot.name">{{ slot.name || '未选择' }}</span>
            </div>
          </div>
        </div>
      </section>
    </template>

    <!-- 选番弹窗 -->
    <Teleport to="body">
      <div v-if="pickerIndex !== null" class="picker-mask" @click.self="closePicker">
        <div class="picker-dialog" role="dialog" aria-modal="true" aria-label="挑选番剧">
          <header class="picker-head">
            <strong>为「{{ slots[pickerIndex]?.label }}」挑选番剧</strong>
            <button type="button" class="picker-close" aria-label="关闭" @click="closePicker">
              <X :size="16" />
            </button>
          </header>

          <div class="picker-bar">
            <div class="picker-search">
              <Search :size="14" aria-hidden="true" />
              <input
                v-model="pickerQuery"
                type="text"
                placeholder="输入番名或年份筛选…"
                autofocus
              />
            </div>
            <div class="picker-scope">
              <button
                type="button"
                class="act-btn"
                :class="{ 'is-primary': pickerScope === 'rated' }"
                @click="switchPickerScope('rated')"
              >
                已评分 ({{ list.length }})
              </button>
              <button
                type="button"
                class="act-btn"
                :class="{ 'is-primary': pickerScope === 'all' }"
                @click="switchPickerScope('all')"
              >
                全库 9,312 部
              </button>
            </div>
          </div>

          <p v-if="browseLoading" class="taste-state">正在加载全库索引…</p>
          <div v-else class="picker-grid">
            <button
              v-for="item in pickerResults"
              :key="`${item.name}-${item.year}`"
              type="button"
              class="picker-item"
              @click="selectForSlot(item)"
            >
              <img :src="item.cover" :alt="item.name" loading="lazy" />
              <span class="picker-name">{{ item.name }}</span>
              <small class="picker-sub">{{ item.year }} · {{ item.sub }}</small>
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.taste-wrap {
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.taste-state {
  padding: 36px 16px;
  text-align: center;
  font-size: 13.5px;
  color: var(--ink-soft);
}

.taste-state.is-error {
  color: var(--accent);
}

.section-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}

.kicker {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.06em;
  color: var(--local-ink);
}

.section-title {
  margin: 4px 0 0;
  font-family: var(--font-display);
  font-size: 20px;
  color: var(--ink);
}

.section-sub {
  margin: 4px 0 0;
  font-size: 12.5px;
  color: var(--ink-soft);
}

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.dna-tag {
  padding: 3px 10px;
  border-radius: var(--r-pill);
  border: 1px solid color-mix(in srgb, var(--accent) 35%, var(--line));
  background: color-mix(in srgb, var(--accent) 10%, var(--bg-soft));
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}

.kpi-item {
  padding: 14px 16px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.kpi-label {
  display: block;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.kpi-val {
  display: block;
  margin-top: 6px;
  font-family: var(--font-display);
  font-size: 24px;
  color: var(--ink);
}

.kpi-val small {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink-soft);
}

.kpi-val.is-accent {
  color: var(--accent);
}

.kpi-val.is-accent2 {
  color: var(--local-ink);
}

.charts-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 16px;
}

.chart-panel {
  padding: 16px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.panel-title {
  margin: 0 0 12px;
  font-size: 13.5px;
  color: var(--ink);
}

.bar-list,
.era-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.bar-row {
  display: grid;
  grid-template-columns: 62px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
}

.bar-label {
  color: var(--ink-soft);
  font-family: var(--font-mono);
  font-size: 12px;
}

.bar-track {
  height: 10px;
  border-radius: var(--r-pill);
  background: var(--surface);
  border: 1px solid var(--line);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--accent) 72%, var(--local-ink));
  transition: width 0.35s var(--ease-out);
}

.bar-fill.is-top {
  background: var(--local-ink);
}

.bar-fill.is-low {
  background: var(--accent);
}

.bar-fill.is-era {
  background: var(--local-ink);
}

.bar-val {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--ink);
  min-width: 44px;
  text-align: right;
}

/* ── 九宫格 ── */
.grid-section {
  border-top: 1px dashed var(--line);
  padding-top: 22px;
}

.poster-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 14px;
}

.poster-input,
.poster-select {
  padding: 7px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink);
  font-size: 12.5px;
}

.poster-input {
  flex: 1 1 170px;
  min-width: 140px;
}

.act-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 13px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12.5px;
  cursor: pointer;
  transition:
    border-color 0.16s var(--ease-out),
    background 0.16s var(--ease-out),
    color 0.16s var(--ease-out);
}

.act-btn:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent);
}

.act-btn.is-primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
  font-weight: 600;
}

.act-btn.is-primary:hover:not(:disabled) {
  filter: brightness(1.06);
  color: var(--bg);
}

.export-tip {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--local-ink);
}

.nine-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  max-width: 780px;
  margin: 0 auto;
}

.nine-cell {
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.nine-poster {
  position: relative;
  aspect-ratio: 7 / 9;
  width: 100%;
  border: none;
  padding: 0;
  background: var(--surface);
  cursor: pointer;
  overflow: hidden;
  display: grid;
  place-items: center;
}

.nine-poster img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.25s var(--ease-out);
}

.nine-poster:hover img {
  transform: scale(1.04);
}

.nine-placeholder {
  font-size: 12.5px;
  color: var(--ink-soft);
}

.nine-idx {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 2px 7px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--bg) 82%, transparent);
  border: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink);
}

.nine-meta {
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.nine-label-input {
  width: 100%;
  border: none;
  background: transparent;
  padding: 0;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--accent);
  outline: none;
}

.nine-label-input:focus {
  text-decoration: underline;
}

.nine-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ── 选番弹窗 ── */
.picker-mask {
  position: fixed;
  inset: 0;
  z-index: 120;
  background: color-mix(in srgb, var(--bg) 56%, transparent);
  backdrop-filter: blur(8px);
  display: grid;
  place-items: center;
  padding: 20px;
}

.picker-dialog {
  width: min(720px, 100%);
  max-height: 82vh;
  display: flex;
  flex-direction: column;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-lift);
  overflow: hidden;
}

.picker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--line);
  color: var(--ink);
}

.picker-close {
  border: none;
  background: transparent;
  color: var(--ink-soft);
  cursor: pointer;
  padding: 4px;
}

.picker-bar {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line);
}

.picker-search {
  flex: 1 1 200px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
}

.picker-search input {
  flex: 1;
  border: none;
  background: transparent;
  color: var(--ink);
  font-size: 13px;
  outline: none;
}

.picker-scope {
  display: flex;
  gap: 6px;
}

.picker-grid {
  padding: 14px 16px;
  overflow-y: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
  gap: 10px;
}

.picker-item {
  border: 1px solid var(--line);
  border-radius: calc(var(--r-card) - 4px);
  background: var(--bg-soft);
  padding: 6px;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: inherit;
}

.picker-item:hover {
  border-color: var(--accent);
}

.picker-item img {
  width: 100%;
  aspect-ratio: 7 / 10;
  object-fit: cover;
  border-radius: 6px;
}

.picker-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.picker-sub {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
}

@media (max-width: 600px) {
  .nine-grid {
    gap: 8px;
  }

  .nine-meta {
    padding: 6px 7px;
  }
}
</style>
