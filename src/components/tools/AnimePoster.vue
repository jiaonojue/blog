<script setup lang="ts">
/**
 * 番评长图海报 —— 原生 canvas 在浏览器本地画，不经过服务器、不引 html2canvas。
 *
 * 【为什么不用 html2canvas】
 *   它要克隆整棵 DOM、解析所有计算样式，几百 KB 的依赖只为了把已知布局画成图。
 *   这里的布局是我们自己定的（标题 + 统计 + Top 10 + 六维条形），
 *   直接用 canvas 的 fillText / fillRect 画反而更可控，也不用处理跨主题取色。
 *
 * 【字体】
 *   canvas 里只能写字体族名，等 webfont 加载完再画，否则会 fallback 到系统字体。
 *   document.fonts.ready 等的就是这件事。
 */
import { ref } from 'vue'
import { Image as ImageIcon, Loader2 } from '@lucide/vue'
import { DIMENSIONS, mediaOf, rankMap, type AnimeRow } from '@/composables/useAnimeLibrary'

const props = defineProps<{ rows: AnimeRow[] }>()

const busy = ref(false)
const error = ref('')

const W = 900
const PAD = 56
const HEADER_H = 300
const ROW_H = 92
const FOOT_H = 120

/** 海报配色：固定一套暖纸调，跟站点主题无关—— Generated 的图要稳定 */
const C = {
  bg: '#fff8f4',
  paper: '#ffffff',
  ink: '#211c22',
  soft: '#6b6270',
  line: '#eadfd8',
  accent: '#ff5c8a',
  accentSoft: '#ffe3ec',
  gold: '#d9a441',
  medium: {
    动漫: '#ff5c8a',
    小说: '#6aa9ff',
    游戏: '#b98bff',
    漫画: '#ffab5c',
  } as Record<string, string>,
}

/** 圆角矩形（canvas 的 roundRect 在老浏览器里没有，手写路径兜底） */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
): void {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
}

/** 单行文字，超宽时截断加省略号 */
function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text
  let s = text
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1)
  return `${s}…`
}

async function drawPoster(): Promise<void> {
  if (busy.value || !props.rows.length) return
  busy.value = true
  error.value = ''

  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) await document.fonts.ready

    const top = [...props.rows].sort((a, b) => b.score - a.score).slice(0, 10)
    const rank = rankMap(props.rows)
    const H = HEADER_H + top.length * ROW_H + FOOT_H
    const canvas = document.createElement('canvas')
    const dpr = 2
    canvas.width = W * dpr
    canvas.height = H * dpr
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('浏览器不支持 canvas')
    ctx.scale(dpr, dpr)

    // 底纸
    ctx.fillStyle = C.bg
    ctx.fillRect(0, 0, W, H)

    // 顶部：标题 + 时间戳
    ctx.fillStyle = C.accent
    ctx.font = '600 20px "Space Grotesk", monospace'
    ctx.fillText('ECHO RECORDS / 回声记录', PAD, 64)

    ctx.fillStyle = C.ink
    ctx.font = 'bold 54px "ZCOOL KuaiLe", sans-serif'
    ctx.fillText('我的番评藏品', PAD, 130)

    ctx.fillStyle = C.soft
    ctx.font = '18px "LXGW WenKai", serif'
    ctx.fillText('一页翻过，都是喜欢过的证据。', PAD, 168)

    // 三个统计数
    const stats = [
      { n: String(props.rows.length), label: '部藏品' },
      {
        n: String(new Set(props.rows.map((r) => r.year).filter(Boolean)).size),
        label: '个年份',
      },
      { n: top[0]?.taste.toFixed(1) ?? '—', label: '最高喜好' },
    ]
    const statX = [PAD, PAD + 240, PAD + 480]
    stats.forEach((s, i) => {
      ctx.fillStyle = C.accent
      ctx.font = '600 34px "Space Grotesk", monospace'
      ctx.fillText(s.n, statX[i]!, 234)
      ctx.fillStyle = C.soft
      ctx.font = '14px "PingFang SC", sans-serif'
      ctx.fillText(s.label, statX[i]!, 258)
    })

    // 分隔线
    ctx.strokeStyle = C.line
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(PAD, HEADER_H - 12)
    ctx.lineTo(W - PAD, HEADER_H - 12)
    ctx.stroke()

    // Top 10 列表
    top.forEach((row, i) => {
      const y = HEADER_H + i * ROW_H

      // 名次
      ctx.fillStyle = i < 3 ? C.gold : C.soft
      ctx.font = '600 26px "Space Grotesk", monospace'
      ctx.fillText(String(i + 1).padStart(2, '0'), PAD, y + 42)

      // 作品名（同时放总分在右边）
      ctx.fillStyle = C.ink
      ctx.font = '22px "PingFang SC", sans-serif'
      ctx.fillText(ellipsize(ctx, row.name, W - PAD * 2 - 190), PAD + 62, y + 38)

      ctx.fillStyle = C.accent
      ctx.font = '600 22px "Space Grotesk", monospace'
      ctx.textAlign = 'right'
      ctx.fillText(row.score.toFixed(0), W - PAD, y + 38)
      ctx.textAlign = 'left'

      // 媒介 badge
      let bx = PAD + 62
      ctx.font = '12px "PingFang SC", sans-serif'
      for (const m of mediaOf(row.status)) {
        const color = C.medium[m] ?? C.accent
        const bw = ctx.measureText(m).width + 16
        roundRect(ctx, bx, y + 50, bw, 20, 10, `${color}22`)
        ctx.fillStyle = color
        ctx.fillText(m, bx + 8, y + 64)
        bx += bw + 6
      }

      // 六维小条：画面 / 音效 / 角色 / 逻辑 / 情节 / 主旨
      const dimX = PAD + 62
      const barY = y + 80
      const barW = (W - PAD * 2 - 190) / DIMENSIONS.length - 6
      DIMENSIONS.forEach((d, di) => {
        const x = dimX + di * (barW + 6)
        ctx.fillStyle = C.line
        ctx.fillRect(x, barY, barW, 4)
        ctx.fillStyle = C.accentSoft
        ctx.fillRect(x, barY, (barW * Math.max(0, Math.min(10, row[d.key]))) / 10, 4)
      })

      // 喜好分
      ctx.fillStyle = C.soft
      ctx.font = '12px "PingFang SC", sans-serif'
      ctx.textAlign = 'right'
      ctx.fillText(`喜好 ${row.taste.toFixed(1)}  #${rank.get(row.name) ?? ''}`, W - PAD, y + 84)
      ctx.textAlign = 'left'

      // 行分隔
      ctx.strokeStyle = C.line
      ctx.beginPath()
      ctx.moveTo(PAD, y + ROW_H - 6)
      ctx.lineTo(W - PAD, y + ROW_H - 6)
      ctx.stroke()
    })

    // 页脚
    const fy = HEADER_H + top.length * ROW_H + 44
    ctx.fillStyle = C.soft
    ctx.font = '16px "LXGW WenKai", serif'
    ctx.fillText('慢一点也没关系，路还长。', PAD, fy)
    ctx.font = '13px "Space Grotesk", monospace'
    ctx.fillText('generated locally · no data leaves your browser', PAD, fy + 28)

    // 下载
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('图片生成失败')
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = '回声记录-番评长图.png'
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '海报生成失败，请重试。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <button
    v-ink
    v-magnetic
    type="button"
    class="poster-btn"
    :disabled="busy || !rows.length"
    data-cursor="pointer"
    data-tip="本地生成一张长图海报 · 不经过服务器"
    @click="drawPoster"
  >
    <Loader2 v-if="busy" :size="14" class="spin" />
    <ImageIcon v-else :size="14" :stroke-width="2" />
    {{ busy ? '正在画…' : '导出番评长图' }}
  </button>
  <p v-if="error" class="poster-error">{{ error }}</p>
</template>

<style scoped>
.poster-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  color: var(--ink-soft);
  font-size: 12px;
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.poster-btn:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent);
}

.poster-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.poster-error {
  margin-top: 6px;
  font-size: 11.5px;
  color: var(--accent);
}

.spin {
  animation: spin 900ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
}
</style>
