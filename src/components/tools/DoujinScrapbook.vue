<script setup lang="ts">
/**
 * H2 · 同人志手账剪贴簿（自由拼贴画板 + 高清 PNG 导出）。
 *
 * 支持把站内的番剧封面（拍立得）、博客金句便签、和纸胶带、朱红印章与
 * 4K 音游曲目票根自由拖放、旋转、缩放排版在一页 3:4 同人志手账纸上，
 * 全部排版自动存本机 localStorage（site:scrapbook:v1），纯 Canvas 2D 导出
 * 1440×1920 高清手账 PNG。
 */
import { computed, onMounted, ref } from 'vue'
import {
  ArrowUpToLine,
  Award,
  Download,
  Film,
  Music2,
  RotateCcw,
  RotateCw,
  Search,
  Sparkles,
  StickyNote,
  Tag,
  Trash2,
  ZoomIn,
  ZoomOut,
} from '@lucide/vue'
import { posts, withBase } from '@/composables/useContent'
import { coverUrl, loadAnimeList } from '@/composables/useAnimeList'
import { loadBrowse } from '@/composables/useAnimeChronicle'
import { loadBmsIndex } from '@/composables/useBmsLibrary'
import { unlockStamp } from '@/composables/useStampBook'
import type { AnimeCard } from '@/types/anime'
import type { BmsChartMeta } from '@/lib/bms'

type PaperStyle = 'grid' | 'dots' | 'plain'
type StickerKind = 'anime' | 'note' | 'tape' | 'stamp' | 'bms'

interface StickerItem {
  uid: string
  kind: StickerKind
  x: number
  y: number
  scale: number
  rot: number
  title: string
  sub?: string
  cover?: string
  tone?: 'accent' | 'local' | 'stamp'
}

const STORAGE_KEY = 'site:scrapbook:v1'
const BOARD_W = 720
const BOARD_H = 960

const STAMP_SEALS = ['既読', '神作', '推番', '满星', '初见', '完'] as const

const boardEl = ref<HTMLElement | null>(null)
const paper = ref<PaperStyle>('grid')
const items = ref<StickerItem[]>([])
const selectedUid = ref<string | null>(null)

const sideTab = ref<'anime' | 'note' | 'decor' | 'bms'>('anime')
const animeQuery = ref('')
const bmsQuery = ref('')
const noteDraft = ref('慢一点也没关系，喜欢的作品值得再看一遍。')
const tapeDraft = ref('2026 回声手账')
const tapeTone = ref<'accent' | 'local' | 'stamp'>('accent')

const animePool = ref<{ title: string; cover: string; year: number }[]>([])
const browsePool = ref<AnimeCard[]>([])
const bmsPool = ref<BmsChartMeta[]>([])
const exporting = ref(false)
const exportMsg = ref('')

const selectedItem = computed(() => items.value.find((x) => x.uid === selectedUid.value) ?? null)

function uid(): string {
  return `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

function saveBoard(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ paper: paper.value, items: items.value }))
  } catch {
    /* ignore */
  }
}

function loadBoard(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return false
    const parsed = JSON.parse(raw) as { paper?: PaperStyle; items?: StickerItem[] }
    if (parsed.paper) paper.value = parsed.paper
    if (Array.isArray(parsed.items) && parsed.items.length > 0) {
      items.value = parsed.items
      return true
    }
  } catch {
    /* ignore */
  }
  return false
}

function seedStarterPage(): void {
  const sampleA = animePool.value[0]
  const sampleB = animePool.value[1]
  const samplePost = posts[0]
  const starter: StickerItem[] = [
    {
      uid: uid(),
      kind: 'tape',
      x: 210,
      y: 52,
      scale: 1.05,
      rot: -3,
      title: '回声记录 · 我的同人志手账',
      tone: 'accent',
    },
    ...(sampleA
      ? [
          {
            uid: uid(),
            kind: 'anime' as const,
            x: 86,
            y: 158,
            scale: 1,
            rot: -4,
            title: sampleA.title,
            sub: `${sampleA.year}`,
            cover: sampleA.cover,
          },
        ]
      : []),
    ...(sampleB
      ? [
          {
            uid: uid(),
            kind: 'anime' as const,
            x: 374,
            y: 194,
            scale: 0.96,
            rot: 5,
            title: sampleB.title,
            sub: `${sampleB.year}`,
            cover: sampleB.cover,
          },
        ]
      : []),
    {
      uid: uid(),
      kind: 'note',
      x: 112,
      y: 556,
      scale: 1,
      rot: -2,
      title: samplePost?.title ?? '今日随笔摘录',
      sub: samplePost?.summary ?? '看番、写码、随手记一点什么，把喜欢的碎片贴在同一页纸上。',
    },
    {
      uid: uid(),
      kind: 'stamp',
      x: 530,
      y: 650,
      scale: 1,
      rot: -11,
      title: '神作',
      tone: 'stamp',
    },
  ]
  items.value = starter
  selectedUid.value = starter[0]?.uid ?? null
  saveBoard()
}

function addSticker(partial: Omit<StickerItem, 'uid' | 'x' | 'y' | 'scale' | 'rot'>): void {
  const offset = (items.value.length % 5) * 26
  const item: StickerItem = {
    uid: uid(),
    x: Math.min(460, 120 + offset),
    y: Math.min(680, 140 + offset),
    scale: 1,
    rot: Math.round((Math.random() - 0.5) * 10),
    ...partial,
  }
  items.value = [...items.value, item]
  selectedUid.value = item.uid
  saveBoard()
}

function mutateSelected(fn: (item: StickerItem) => StickerItem): void {
  if (!selectedUid.value) return
  items.value = items.value.map((x) => (x.uid === selectedUid.value ? fn(x) : x))
  saveBoard()
}

function bringToFront(): void {
  if (!selectedUid.value) return
  const target = items.value.find((x) => x.uid === selectedUid.value)
  if (!target) return
  items.value = [...items.value.filter((x) => x.uid !== selectedUid.value), target]
  saveBoard()
}

function removeSelected(): void {
  if (!selectedUid.value) return
  items.value = items.value.filter((x) => x.uid !== selectedUid.value)
  selectedUid.value = null
  saveBoard()
}

function clearBoard(): void {
  items.value = []
  selectedUid.value = null
  saveBoard()
}

/* ── 自由拖拽（自动换算逻辑画布坐标 720×960） ───────────── */

let dragUid: string | null = null
let dragOrigin = { px: 0, py: 0, ix: 0, iy: 0, ratioX: 1, ratioY: 1 }

function onStickerDown(e: PointerEvent, item: StickerItem): void {
  e.stopPropagation()
  selectedUid.value = item.uid
  const board = boardEl.value
  if (!board) return
  const rect = board.getBoundingClientRect()
  dragUid = item.uid
  dragOrigin = {
    px: e.clientX,
    py: e.clientY,
    ix: item.x,
    iy: item.y,
    ratioX: BOARD_W / Math.max(1, rect.width),
    ratioY: BOARD_H / Math.max(1, rect.height),
  }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}

function onStickerMove(e: PointerEvent): void {
  if (!dragUid) return
  const dx = (e.clientX - dragOrigin.px) * dragOrigin.ratioX
  const dy = (e.clientY - dragOrigin.py) * dragOrigin.ratioY
  const nx = Math.max(-40, Math.min(BOARD_W - 60, Math.round(dragOrigin.ix + dx)))
  const ny = Math.max(-30, Math.min(BOARD_H - 50, Math.round(dragOrigin.iy + dy)))
  items.value = items.value.map((x) => (x.uid === dragUid ? { ...x, x: nx, y: ny } : x))
}

function onStickerUp(): void {
  if (!dragUid) return
  dragUid = null
  saveBoard()
}

/* ── 素材库筛选 ─────────────────────────────────────────── */

const filteredAnime = computed(() => {
  const q = animeQuery.value.trim().toLowerCase()
  const base =
    q && browsePool.value.length
      ? browsePool.value
          .filter(
            (c) =>
              c.title.toLowerCase().includes(q) ||
              (c.originalTitle && c.originalTitle.toLowerCase().includes(q)),
          )
          .slice(0, 18)
          .map((c) => ({ title: c.title, cover: withBase(c.cover), year: c.year }))
      : (q
          ? animePool.value.filter((a) => a.title.toLowerCase().includes(q))
          : animePool.value
        ).slice(0, 18)
  return base
})

const filteredBms = computed(() => {
  const q = bmsQuery.value.trim().toLowerCase()
  const src = q
    ? bmsPool.value.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.artist.toLowerCase().includes(q) ||
          c.file.toLowerCase().includes(q),
      )
    : bmsPool.value
  return src.slice(0, 16)
})

async function ensureBmsLoaded(): Promise<void> {
  if (bmsPool.value.length) return
  try {
    const idx = await loadBmsIndex()
    bmsPool.value = idx.charts
  } catch {
    /* ignore */
  }
}

/* ── 纯 Canvas 2D 高清手账导出（1440×1920） ─────────────── */

function loadCorsImg(url?: string): Promise<HTMLImageElement | null> {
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

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  maxLines: number,
): string[] {
  const lines: string[] = []
  let line = ''
  for (const ch of text) {
    if (ch === '\n') {
      lines.push(line)
      line = ''
      if (lines.length >= maxLines) break
      continue
    }
    if (ctx.measureText(line + ch).width > maxW && line) {
      lines.push(line)
      line = ch
      if (lines.length >= maxLines) break
    } else {
      line += ch
    }
  }
  if (line && lines.length < maxLines) lines.push(line)
  return lines
}

async function exportScrapbookPng(): Promise<void> {
  exporting.value = true
  exportMsg.value = '正在印制 1440×1920 高清手账 PNG…'
  try {
    const SCALE = 2
    const cv = document.createElement('canvas')
    cv.width = BOARD_W * SCALE
    cv.height = BOARD_H * SCALE
    const ctx = cv.getContext('2d')
    if (!ctx) throw new Error('Canvas 不可用')
    ctx.scale(SCALE, SCALE)

    const cs = getComputedStyle(document.documentElement)
    const get = (k: string, fb: string) => cs.getPropertyValue(k).trim() || fb
    const bg = get('--bg', '#fff8f4')
    const bgSoft = get('--bg-soft', '#fdefe9')
    const surface = get('--surface', '#ffffff')
    const ink = get('--ink', '#211c22')
    const inkSoft = get('--ink-soft', '#6b6270')
    const line = get('--line', '#eadfd8')
    const accent = get('--accent', '#ff5c8a')
    const accentSoft = get('--accent-soft', '#ffe3ec')
    const localInk = get('--local-ink', '#2f8a68')
    const localSoft = get('--local-soft', '#e4f4ec')
    const stampInk = get('--stamp-ink', '#c93c56')
    const fontDisplay = get('--font-display', 'sans-serif')
    const fontQuote = get('--font-quote', 'serif')
    const fontMono = get('--font-mono', 'monospace')

    // 纸张底色与纹理
    ctx.fillStyle = paper.value === 'dots' ? bgSoft : bg
    ctx.fillRect(0, 0, BOARD_W, BOARD_H)

    if (paper.value === 'grid') {
      ctx.strokeStyle = line
      ctx.globalAlpha = 0.45
      ctx.lineWidth = 1
      for (let x = 24; x < BOARD_W; x += 24) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, BOARD_H)
        ctx.stroke()
      }
      for (let y = 24; y < BOARD_H; y += 24) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(BOARD_W, y)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    } else if (paper.value === 'dots') {
      ctx.fillStyle = line
      for (let x = 22; x < BOARD_W; x += 22) {
        for (let y = 22; y < BOARD_H; y += 22) {
          ctx.beginPath()
          ctx.arc(x, y, 1.2, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }

    // 预加载全部封面图
    const imgMap = new Map<string, HTMLImageElement | null>()
    await Promise.all(
      items.value
        .filter((x) => x.kind === 'anime' && x.cover)
        .map(async (x) => {
          imgMap.set(x.uid, await loadCorsImg(x.cover))
        }),
    )

    for (const item of items.value) {
      ctx.save()
      ctx.translate(item.x, item.y)
      ctx.rotate((item.rot * Math.PI) / 180)
      ctx.scale(item.scale, item.scale)

      if (item.kind === 'anime') {
        const w = 188
        const h = 266
        ctx.shadowColor = 'rgba(0,0,0,0.16)'
        ctx.shadowBlur = 16
        ctx.shadowOffsetY = 6
        rrect(ctx, 0, 0, w, h, 10)
        ctx.fillStyle = surface
        ctx.fill()
        ctx.shadowColor = 'transparent'
        ctx.strokeStyle = line
        ctx.lineWidth = 1.2
        ctx.stroke()

        const img = imgMap.get(item.uid)
        const px = 10
        const py = 10
        const pw = w - 20
        const ph = 204
        ctx.save()
        rrect(ctx, px, py, pw, ph, 6)
        ctx.clip()
        ctx.fillStyle = bgSoft
        ctx.fillRect(px, py, pw, ph)
        if (img) {
          const ir = img.width / img.height
          const cr = pw / ph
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
          ctx.drawImage(img, sx, sy, sw, sh, px, py, pw, ph)
        }
        ctx.restore()

        ctx.fillStyle = ink
        ctx.font = `700 13px ${fontDisplay}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'top'
        let t = item.title
        while (t.length > 2 && ctx.measureText(t).width > w - 22) t = t.slice(0, -1)
        if (t !== item.title) t += '…'
        ctx.fillText(t, w / 2, 224)

        if (item.sub) {
          ctx.fillStyle = inkSoft
          ctx.font = `400 11px ${fontMono}`
          ctx.fillText(item.sub, w / 2, 244)
        }
      } else if (item.kind === 'note') {
        const w = 276
        const h = 152
        ctx.shadowColor = 'rgba(0,0,0,0.12)'
        ctx.shadowBlur = 14
        ctx.shadowOffsetY = 5
        rrect(ctx, 0, 0, w, h, 12)
        ctx.fillStyle = surface
        ctx.fill()
        ctx.shadowColor = 'transparent'
        ctx.strokeStyle = line
        ctx.lineWidth = 1.2
        ctx.stroke()

        ctx.fillStyle = accent
        ctx.fillRect(0, 0, 5, h)

        ctx.fillStyle = ink
        ctx.font = `700 15px ${fontDisplay}`
        ctx.textAlign = 'left'
        ctx.textBaseline = 'top'
        ctx.fillText(item.title.slice(0, 18), 18, 16)

        ctx.fillStyle = inkSoft
        ctx.font = `400 13px ${fontQuote}`
        const lines = wrapLines(ctx, item.sub || '', w - 34, 4)
        lines.forEach((ln, idx) => ctx.fillText(ln, 18, 46 + idx * 22))
      } else if (item.kind === 'tape') {
        const w = 248
        const h = 40
        const bgCol =
          item.tone === 'local' ? localSoft : item.tone === 'stamp' ? accentSoft : accentSoft
        const txtCol = item.tone === 'local' ? localInk : item.tone === 'stamp' ? stampInk : accent
        ctx.fillStyle = bgCol
        rrect(ctx, 0, 0, w, h, 6)
        ctx.fill()
        ctx.strokeStyle = txtCol
        ctx.lineWidth = 1
        ctx.setLineDash([4, 4])
        ctx.stroke()
        ctx.setLineDash([])
        ctx.fillStyle = txtCol
        ctx.font = `700 14px ${fontDisplay}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(item.title, w / 2, h / 2 + 1)
      } else if (item.kind === 'stamp') {
        const s = 84
        rrect(ctx, 0, 0, s, s, 14)
        ctx.strokeStyle = stampInk
        ctx.lineWidth = 3.5
        ctx.stroke()
        rrect(ctx, 6, 6, s - 12, s - 12, 10)
        ctx.lineWidth = 1.4
        ctx.stroke()
        ctx.fillStyle = stampInk
        ctx.font = `700 28px ${fontQuote}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(item.title, s / 2, s / 2 + 2)
      } else if (item.kind === 'bms') {
        const w = 236
        const h = 92
        rrect(ctx, 0, 0, w, h, 10)
        ctx.fillStyle = surface
        ctx.fill()
        ctx.strokeStyle = accent
        ctx.lineWidth = 1.4
        ctx.setLineDash([5, 4])
        ctx.stroke()
        ctx.setLineDash([])

        ctx.fillStyle = accent
        ctx.font = `700 10.5px ${fontMono}`
        ctx.textAlign = 'left'
        ctx.textBaseline = 'top'
        ctx.fillText('4K BMS TICKET', 14, 12)

        ctx.fillStyle = ink
        ctx.font = `700 15px ${fontDisplay}`
        ctx.fillText(item.title.slice(0, 18), 14, 32)

        ctx.fillStyle = inkSoft
        ctx.font = `400 11.5px ${fontMono}`
        ctx.fillText((item.sub || '').slice(0, 28), 14, 60)
      }

      ctx.restore()
    }

    // 底部极细页脚印记
    ctx.fillStyle = inkSoft
    ctx.font = `400 11px ${fontMono}`
    ctx.textAlign = 'right'
    ctx.textBaseline = 'bottom'
    ctx.fillText(
      `ECHO SCRAPBOOK · ${new Date().toISOString().slice(0, 10)}`,
      BOARD_W - 18,
      BOARD_H - 14,
    )

    const blob = await new Promise<Blob | null>((resolve) => cv.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('生成 PNG 失败')
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `echo-scrapbook-${new Date().toISOString().slice(0, 10)}.png`
    a.click()
    URL.revokeObjectURL(url)
    exportMsg.value = '高清手账已下载！'
    unlockStamp('scrapbook-maker')
  } catch (err) {
    exportMsg.value = err instanceof Error ? err.message : '导出失败'
  } finally {
    exporting.value = false
  }
}

onMounted(async () => {
  try {
    const rated = await loadAnimeList().catch(() => [])
    animePool.value = rated.map((x) => ({ title: x.name, cover: coverUrl(x), year: x.year }))
    if (!loadBoard()) {
      seedStarterPage()
    }
    void loadBrowse().then((b) => {
      browsePool.value = b
    })
  } catch {
    if (!loadBoard()) seedStarterPage()
  }
})
</script>

<template>
  <div class="sb-wrap">
    <!-- 顶栏操作条 -->
    <header class="sb-bar">
      <div class="sb-paper-pills">
        <span class="sb-label">纸张底纹</span>
        <button
          type="button"
          class="sb-btn"
          :class="{ active: paper === 'grid' }"
          @click="
            () => {
              paper = 'grid'
              saveBoard()
            }
          "
        >
          方格和纸
        </button>
        <button
          type="button"
          class="sb-btn"
          :class="{ active: paper === 'dots' }"
          @click="
            () => {
              paper = 'dots'
              saveBoard()
            }
          "
        >
          樱粉点阵
        </button>
        <button
          type="button"
          class="sb-btn"
          :class="{ active: paper === 'plain' }"
          @click="
            () => {
              paper = 'plain'
              saveBoard()
            }
          "
        >
          素纸
        </button>
      </div>

      <div class="sb-actions">
        <button type="button" class="sb-btn" @click="seedStarterPage">
          <Sparkles :size="13" aria-hidden="true" />
          生成示例排版
        </button>
        <button type="button" class="sb-btn" @click="clearBoard">清空画布</button>
        <button
          type="button"
          class="sb-btn is-primary"
          :disabled="exporting || items.length === 0"
          @click="exportScrapbookPng"
        >
          <Download :size="13" aria-hidden="true" />
          {{ exporting ? '印制中…' : '导出高清手账 PNG' }}
        </button>
      </div>
    </header>

    <p v-if="exportMsg" class="sb-tip">{{ exportMsg }}</p>

    <div class="sb-layout">
      <!-- 左侧素材箱 -->
      <aside class="sb-palette">
        <div class="pal-tabs" role="tablist">
          <button
            type="button"
            class="pal-tab"
            :class="{ active: sideTab === 'anime' }"
            @click="sideTab = 'anime'"
          >
            <Film :size="13" aria-hidden="true" />
            番剧
          </button>
          <button
            type="button"
            class="pal-tab"
            :class="{ active: sideTab === 'note' }"
            @click="sideTab = 'note'"
          >
            <StickyNote :size="13" aria-hidden="true" />
            便签
          </button>
          <button
            type="button"
            class="pal-tab"
            :class="{ active: sideTab === 'decor' }"
            @click="sideTab = 'decor'"
          >
            <Tag :size="13" aria-hidden="true" />
            胶带/章
          </button>
          <button
            type="button"
            class="pal-tab"
            :class="{ active: sideTab === 'bms' }"
            @click="
              () => {
                sideTab = 'bms'
                void ensureBmsLoaded()
              }
            "
          >
            <Music2 :size="13" aria-hidden="true" />
            4K 曲票
          </button>
        </div>

        <!-- 番剧拍立得库 -->
        <div v-if="sideTab === 'anime'" class="pal-body">
          <div class="pal-search">
            <Search :size="13" aria-hidden="true" />
            <input v-model="animeQuery" type="text" placeholder="搜 9,312 部番剧封面…" />
          </div>
          <div class="anime-grid">
            <button
              v-for="a in filteredAnime"
              :key="`${a.title}-${a.year}`"
              type="button"
              class="anime-pick"
              @click="
                addSticker({
                  kind: 'anime',
                  title: a.title,
                  sub: `${a.year}`,
                  cover: a.cover,
                })
              "
            >
              <img :src="a.cover" :alt="a.title" loading="lazy" />
              <span>{{ a.title }}</span>
            </button>
          </div>
        </div>

        <!-- 手写便签 & 博客金句 -->
        <div v-else-if="sideTab === 'note'" class="pal-body">
          <textarea
            v-model="noteDraft"
            rows="3"
            class="pal-textarea"
            placeholder="写一段手账批注或随笔…"
          />
          <button
            type="button"
            class="sb-btn is-primary"
            @click="
              addSticker({
                kind: 'note',
                title: '手账摘录',
                sub: noteDraft.trim() || '写点什么吧。',
              })
            "
          >
            贴上自定义便签
          </button>

          <p class="pal-subhead">或一键贴入站内文章摘录</p>
          <div class="post-list">
            <button
              v-for="p in posts.slice(0, 8)"
              :key="p.path"
              type="button"
              class="post-pick"
              @click="addSticker({ kind: 'note', title: p.title, sub: p.summary })"
            >
              <strong>{{ p.title }}</strong>
              <span>{{ p.summary }}</span>
            </button>
          </div>
        </div>

        <!-- 胶带与朱红印章 -->
        <div v-else-if="sideTab === 'decor'" class="pal-body">
          <p class="pal-subhead">和纸胶带</p>
          <input v-model="tapeDraft" type="text" class="pal-input" placeholder="胶带短标题…" />
          <div class="tone-row">
            <button
              type="button"
              class="sb-btn"
              :class="{ active: tapeTone === 'accent' }"
              @click="tapeTone = 'accent'"
            >
              樱粉
            </button>
            <button
              type="button"
              class="sb-btn"
              :class="{ active: tapeTone === 'local' }"
              @click="tapeTone = 'local'"
            >
              青绿
            </button>
            <button
              type="button"
              class="sb-btn is-primary"
              @click="
                addSticker({
                  kind: 'tape',
                  title: tapeDraft.trim() || '回声手账',
                  tone: tapeTone,
                })
              "
            >
              贴胶带
            </button>
          </div>

          <p class="pal-subhead">朱红纪念印章</p>
          <div class="seal-picks">
            <button
              v-for="seal in STAMP_SEALS"
              :key="seal"
              type="button"
              class="seal-pick"
              @click="addSticker({ kind: 'stamp', title: seal, tone: 'stamp' })"
            >
              <Award :size="12" aria-hidden="true" />
              {{ seal }}
            </button>
          </div>
        </div>

        <!-- 4K BMS 曲目票根 -->
        <div v-else class="pal-body">
          <div class="pal-search">
            <Search :size="13" aria-hidden="true" />
            <input v-model="bmsQuery" type="text" placeholder="搜 1,470 首 4K 曲目…" />
          </div>
          <div class="post-list">
            <button
              v-for="c in filteredBms"
              :key="c.file"
              type="button"
              class="post-pick"
              @click="
                addSticker({
                  kind: 'bms',
                  title: c.title,
                  sub: `${c.diff || '4K'} Lv.${c.level} · BPM ${c.bpm} · ${c.notes}N`,
                })
              "
            >
              <strong>{{ c.title }}</strong>
              <span>{{ c.artist }} · {{ c.diff }} Lv.{{ c.level }}</span>
            </button>
          </div>
        </div>
      </aside>

      <!-- 右侧自由拼贴画板 -->
      <div class="sb-stage-col">
        <!-- 选中元素微调工具栏 -->
        <div class="sel-toolbar">
          <template v-if="selectedItem">
            <span class="sel-name">已选中：{{ selectedItem.title }}</span>
            <div class="sel-btns">
              <button
                type="button"
                class="sb-btn"
                title="缩小"
                @click="
                  mutateSelected((x) => ({
                    ...x,
                    scale: Math.max(0.55, +(x.scale - 0.1).toFixed(2)),
                  }))
                "
              >
                <ZoomOut :size="13" />
              </button>
              <button
                type="button"
                class="sb-btn"
                title="放大"
                @click="
                  mutateSelected((x) => ({
                    ...x,
                    scale: Math.min(1.8, +(x.scale + 0.1).toFixed(2)),
                  }))
                "
              >
                <ZoomIn :size="13" />
              </button>
              <button
                type="button"
                class="sb-btn"
                title="左旋 15°"
                @click="mutateSelected((x) => ({ ...x, rot: x.rot - 15 }))"
              >
                <RotateCcw :size="13" />
              </button>
              <button
                type="button"
                class="sb-btn"
                title="右旋 15°"
                @click="mutateSelected((x) => ({ ...x, rot: x.rot + 15 }))"
              >
                <RotateCw :size="13" />
              </button>
              <button type="button" class="sb-btn" title="置于顶层" @click="bringToFront">
                <ArrowUpToLine :size="13" />
              </button>
              <button type="button" class="sb-btn is-danger" title="删除" @click="removeSelected">
                <Trash2 :size="13" />
              </button>
            </div>
          </template>
          <span v-else class="sel-hint">点击或拖动画布上的任意贴纸即可自由排版</span>
        </div>

        <div
          ref="boardEl"
          class="sb-board"
          :class="`paper-${paper}`"
          @pointerdown="selectedUid = null"
        >
          <div
            v-for="item in items"
            :key="item.uid"
            class="sticker"
            :class="[`is-${item.kind}`, { 'is-selected': selectedUid === item.uid }]"
            :style="{
              left: `${(item.x / BOARD_W) * 100}%`,
              top: `${(item.y / BOARD_H) * 100}%`,
              transform: `rotate(${item.rot}deg) scale(${item.scale})`,
            }"
            @pointerdown="onStickerDown($event, item)"
            @pointermove="onStickerMove"
            @pointerup="onStickerUp"
          >
            <template v-if="item.kind === 'anime'">
              <div class="st-polaroid">
                <img v-if="item.cover" :src="item.cover" :alt="item.title" draggable="false" />
                <strong>{{ item.title }}</strong>
                <small v-if="item.sub">{{ item.sub }}</small>
              </div>
            </template>

            <template v-else-if="item.kind === 'note'">
              <div class="st-note">
                <strong>{{ item.title }}</strong>
                <p>{{ item.sub }}</p>
              </div>
            </template>

            <template v-else-if="item.kind === 'tape'">
              <div class="st-tape" :class="`tone-${item.tone || 'accent'}`">
                {{ item.title }}
              </div>
            </template>

            <template v-else-if="item.kind === 'stamp'">
              <div class="st-stamp">{{ item.title }}</div>
            </template>

            <template v-else-if="item.kind === 'bms'">
              <div class="st-bms">
                <span class="st-bms-kicker">4K BMS TICKET</span>
                <strong>{{ item.title }}</strong>
                <small>{{ item.sub }}</small>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sb-wrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.sb-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.sb-paper-pills,
.sb-actions {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.sb-label {
  font-size: 12px;
  color: var(--ink-soft);
}

.sb-btn {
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

.sb-btn:hover:not(:disabled),
.sb-btn.active {
  border-color: var(--accent);
  color: var(--accent);
}

.sb-btn.is-primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.sb-btn.is-primary:hover:not(:disabled) {
  color: var(--accent-ink);
  filter: brightness(1.07);
}

.sb-btn.is-danger:hover {
  border-color: var(--stamp-ink);
  color: var(--stamp-ink);
}

.sb-tip {
  margin: 0;
  font-size: 12px;
  color: var(--local-ink);
}

.sb-layout {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

/* ── 素材箱 ── */
.sb-palette {
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.pal-tabs {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  border-bottom: 1px solid var(--line);
}

.pal-tab {
  border: none;
  background: transparent;
  padding: 9px 4px;
  font-size: 11.5px;
  color: var(--ink-soft);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  cursor: pointer;
}

.pal-tab.active {
  background: var(--surface);
  color: var(--accent);
  font-weight: 700;
}

.pal-body {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 600px;
  overflow-y: auto;
}

.pal-search {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
}

.pal-search input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--ink);
  font-size: 12px;
  outline: none;
}

.anime-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
}

.anime-pick {
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface);
  padding: 4px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: inherit;
}

.anime-pick:hover {
  border-color: var(--accent);
}

.anime-pick img {
  width: 100%;
  aspect-ratio: 7 / 10;
  object-fit: cover;
  border-radius: 4px;
}

.anime-pick span {
  font-size: 10.5px;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pal-textarea,
.pal-input {
  width: 100%;
  padding: 8px 10px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12.5px;
  font-family: var(--font-body);
  resize: vertical;
}

.pal-subhead {
  margin: 4px 0 0;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--ink-soft);
}

.post-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.post-pick {
  text-align: left;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.post-pick:hover {
  border-color: var(--accent);
}

.post-pick strong {
  font-size: 12px;
  color: var(--ink);
}

.post-pick span {
  font-size: 11px;
  color: var(--ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.tone-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.seal-picks {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 7px;
}

.seal-pick {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 8px 6px;
  border-radius: 8px;
  border: 1.5px solid color-mix(in srgb, var(--stamp-ink) 55%, var(--line));
  background: var(--surface);
  color: var(--stamp-ink);
  font-family: var(--font-quote);
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}

/* ── 画布舞台 ── */
.sb-stage-col {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sel-toolbar {
  min-height: 38px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 12px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.sel-name {
  font-size: 12px;
  font-weight: 700;
  color: var(--ink);
}

.sel-hint {
  font-size: 12px;
  color: var(--ink-soft);
}

.sel-btns {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}

.sb-board {
  position: relative;
  width: 100%;
  max-width: 660px;
  margin: 0 auto;
  aspect-ratio: 3 / 4;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  box-shadow: var(--shadow);
  overflow: hidden;
  user-select: none;
  touch-action: none;
}

.sb-board.paper-grid {
  background-color: var(--bg);
  background-image:
    linear-gradient(
      to right,
      color-mix(in srgb, var(--line) 55%, transparent) 1px,
      transparent 1px
    ),
    linear-gradient(
      to bottom,
      color-mix(in srgb, var(--line) 55%, transparent) 1px,
      transparent 1px
    );
  background-size: 24px 24px;
}

.sb-board.paper-dots {
  background-color: var(--bg-soft);
  background-image: radial-gradient(var(--line) 1.2px, transparent 1.2px);
  background-size: 20px 20px;
}

.sb-board.paper-plain {
  background-color: var(--bg);
}

.sticker {
  position: absolute;
  transform-origin: top left;
  cursor: grab;
}

.sticker:active {
  cursor: grabbing;
}

.sticker.is-selected {
  outline: 2px dashed var(--accent);
  outline-offset: 4px;
  border-radius: 8px;
}

.st-polaroid {
  width: 158px;
  padding: 8px 8px 12px;
  border-radius: 8px;
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow: var(--shadow);
  text-align: center;
}

.st-polaroid img {
  width: 100%;
  aspect-ratio: 7 / 9;
  object-fit: cover;
  border-radius: 5px;
  display: block;
  margin-bottom: 7px;
  pointer-events: none;
}

.st-polaroid strong {
  display: block;
  font-family: var(--font-display);
  font-size: 12px;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.st-polaroid small {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink-soft);
}

.st-note {
  width: 230px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--line);
  border-left: 4px solid var(--accent);
  background: var(--surface);
  box-shadow: var(--shadow);
}

.st-note strong {
  display: block;
  font-family: var(--font-display);
  font-size: 13px;
  color: var(--ink);
  margin-bottom: 5px;
}

.st-note p {
  margin: 0;
  font-family: var(--font-quote);
  font-size: 12px;
  line-height: 1.55;
  color: var(--ink-soft);
}

.st-tape {
  padding: 7px 18px;
  border-radius: 5px;
  font-family: var(--font-display);
  font-size: 13px;
  white-space: nowrap;
  border: 1px dashed;
}

.st-tape.tone-accent {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: var(--accent);
}

.st-tape.tone-local {
  background: var(--local-soft);
  color: var(--local-ink);
  border-color: var(--local-ink);
}

.st-tape.tone-stamp {
  background: var(--accent-soft);
  color: var(--stamp-ink);
  border-color: var(--stamp-ink);
}

.st-stamp {
  width: 70px;
  height: 70px;
  border-radius: 12px;
  border: 2.5px solid var(--stamp-ink);
  background: color-mix(in srgb, var(--stamp-ink) 8%, var(--surface));
  color: var(--stamp-ink);
  display: grid;
  place-items: center;
  font-family: var(--font-quote);
  font-size: 23px;
  font-weight: 700;
  box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--stamp-ink) 28%, transparent);
}

.st-bms {
  width: 204px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1.5px dashed var(--accent);
  background: var(--surface);
  box-shadow: var(--shadow);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.st-bms-kicker {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--accent);
  letter-spacing: 0.06em;
}

.st-bms strong {
  font-family: var(--font-display);
  font-size: 13px;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.st-bms small {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
}

@media (max-width: 820px) {
  .sb-layout {
    grid-template-columns: 1fr;
  }
}
</style>
