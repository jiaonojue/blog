<script setup lang="ts">
/**
 * H1 · 同人志集章护照弹窗。
 * 展示全部 14 枚全站彩蛋印章、集章进度、未解锁寻宝提示，
 * 并支持纯 Canvas 2D 导出「同人志集章护照纪念页 PNG」。
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Award, Download, Lock, X } from '@lucide/vue'
import {
  STAMPS,
  stampBookOpen,
  totalStamps,
  unlockedCount,
  unlockedStamps,
  type StampCategory,
} from '@/composables/useStampBook'
import TapeLabel from '@/components/ui/TapeLabel.vue'

const filter = ref<'全部' | StampCategory>('全部')
const exporting = ref(false)
const exportTip = ref('')

const categories: readonly ('全部' | StampCategory)[] = [
  '全部',
  '阅读',
  '动漫',
  '音游',
  '日语',
  '探索',
]

const visibleStamps = computed(() =>
  filter.value === '全部' ? STAMPS : STAMPS.filter((s) => s.category === filter.value),
)

const progressPct = computed(() => Math.round((unlockedCount.value / totalStamps) * 100))

function formatDate(ts?: number): string {
  if (!ts) return ''
  const d = new Date(ts)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}.${mm}.${dd}`
}

function close(): void {
  stampBookOpen.value = false
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && stampBookOpen.value) close()
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))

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

async function exportPassportPng(): Promise<void> {
  exporting.value = true
  exportTip.value = '正在印制集章纪念页…'
  try {
    const W = 1200
    const H = 1480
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
    const fontQuote = get('--font-quote', 'serif')
    const fontBody = get('--font-body', 'sans-serif')

    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)

    rrect(ctx, 32, 32, W - 64, H - 64, 26)
    ctx.fillStyle = surface
    ctx.fill()
    ctx.strokeStyle = line
    ctx.lineWidth = 2
    ctx.stroke()

    ctx.fillStyle = accent
    rrect(ctx, 72, 68, 198, 32, 16)
    ctx.fill()
    ctx.fillStyle = surface
    ctx.font = `700 14px ${fontBody}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('ECHO STAMP PASSPORT', 72 + 99, 84)

    ctx.textAlign = 'left'
    ctx.fillStyle = ink
    ctx.font = `700 44px ${fontDisplay}`
    ctx.fillText('回声记录 · 同人志集章护照', 72, 148)

    ctx.fillStyle = inkSoft
    ctx.font = `400 20px ${fontBody}`
    ctx.fillText(
      `已收集 ${unlockedCount.value} / ${totalStamps} 枚印章（完成度 ${progressPct.value}%）· ${new Date().toISOString().slice(0, 10)}`,
      72,
      192,
    )

    // 4 列 × 4 行网格铺开 14 枚章
    const cols = 4
    const padX = 72
    const topY = 240
    const gap = 22
    const cellW = Math.floor((W - padX * 2 - gap * (cols - 1)) / cols)
    const cellH = 264

    STAMPS.forEach((st, idx) => {
      const col = idx % cols
      const row = Math.floor(idx / cols)
      const x = padX + col * (cellW + gap)
      const y = topY + row * (cellH + gap)
      const ts = unlockedStamps.value[st.id]

      rrect(ctx, x, y, cellW, cellH, 18)
      ctx.fillStyle = bgSoft
      ctx.fill()
      ctx.strokeStyle = ts ? stampInk : line
      ctx.lineWidth = ts ? 1.8 : 1.2
      if (!ts) ctx.setLineDash([6, 6])
      ctx.stroke()
      ctx.setLineDash([])

      // 中央印章
      ctx.save()
      ctx.translate(x + cellW / 2, y + 96)
      ctx.rotate(((ts ? st.tilt : 0) * Math.PI) / 180)
      const sSize = 96
      rrect(ctx, -sSize / 2, -sSize / 2, sSize, sSize, 16)
      if (ts) {
        ctx.strokeStyle = stampInk
        ctx.lineWidth = 4
        ctx.stroke()
        rrect(ctx, -sSize / 2 + 6, -sSize / 2 + 6, sSize - 12, sSize - 12, 12)
        ctx.lineWidth = 1.5
        ctx.stroke()
        ctx.fillStyle = stampInk
        ctx.font = `700 32px ${fontQuote}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(st.seal, 0, 2)
      } else {
        ctx.strokeStyle = line
        ctx.lineWidth = 2
        ctx.setLineDash([5, 5])
        ctx.stroke()
        ctx.setLineDash([])
        ctx.fillStyle = inkSoft
        ctx.font = `600 22px ${fontBody}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('未盖章', 0, 2)
      }
      ctx.restore()

      // 名称与日期
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.fillStyle = ts ? ink : inkSoft
      ctx.font = `700 18px ${fontDisplay}`
      ctx.fillText(st.name, x + cellW / 2, y + 170)

      ctx.fillStyle = inkSoft
      ctx.font = `400 13px ${fontBody}`
      ctx.fillText(
        ts ? `盖于 ${formatDate(ts)}` : `${st.category} · 待探索`,
        x + cellW / 2,
        y + 204,
      )
    })

    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = inkSoft
    ctx.font = `400 15px ${fontBody}`
    ctx.fillText('回声记录 · 纯本地印制，不上传云端', W - 72, H - 56)

    const blob = await new Promise<Blob | null>((resolve) => cv.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('生成 PNG 失败')
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `echo-stamp-passport-${new Date().toISOString().slice(0, 10)}.png`
    a.click()
    URL.revokeObjectURL(url)
    exportTip.value = '集章纪念页已下载！'
  } catch (err) {
    exportTip.value = err instanceof Error ? err.message : '导出失败'
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="stampBookOpen" class="passport-mask" role="presentation" @click.self="close">
      <section class="passport-dialog" role="dialog" aria-modal="true" aria-label="同人志集章护照">
        <header class="passport-head">
          <div class="head-left">
            <TapeLabel tone="accent">stamp passport</TapeLabel>
            <h2 class="head-title">同人志集章护照</h2>
            <p class="head-sub">像逛漫展一样收集全站隐藏印章，全部盖章记录仅存在你本机浏览器里。</p>
          </div>
          <button type="button" class="close-btn" aria-label="关闭集章护照" @click="close">
            <X :size="18" :stroke-width="2" />
          </button>
        </header>

        <div class="passport-bar">
          <div class="progress-box">
            <span class="progress-text">
              <Award :size="14" :stroke-width="2" aria-hidden="true" />
              已收集
              <strong>{{ unlockedCount }}</strong>
              / {{ totalStamps }} 枚（{{ progressPct }}%）
            </span>
            <div class="progress-track">
              <div class="progress-fill" :style="{ width: `${progressPct}%` }" />
            </div>
          </div>

          <div class="bar-right">
            <div class="filter-pills" role="tablist" aria-label="按分类筛选印章">
              <button
                v-for="cat in categories"
                :key="cat"
                type="button"
                role="tab"
                class="pill-btn"
                :class="{ active: filter === cat }"
                :aria-selected="filter === cat"
                @click="filter = cat"
              >
                {{ cat }}
              </button>
            </div>
            <button
              type="button"
              class="export-btn"
              :disabled="exporting"
              @click="exportPassportPng"
            >
              <Download :size="13" :stroke-width="2" aria-hidden="true" />
              {{ exporting ? '印制中…' : '导出纪念页 PNG' }}
            </button>
          </div>
        </div>

        <p v-if="exportTip" class="export-tip">{{ exportTip }}</p>

        <div class="stamp-grid">
          <article
            v-for="st in visibleStamps"
            :key="st.id"
            class="stamp-slot"
            :class="{ 'is-unlocked': Boolean(unlockedStamps[st.id]) }"
          >
            <span class="slot-cat">{{ st.category }}</span>

            <div class="seal-stage">
              <div
                v-if="unlockedStamps[st.id]"
                class="seal-ink"
                :style="{ transform: `rotate(${st.tilt}deg)` }"
              >
                <span>{{ st.seal }}</span>
              </div>
              <div v-else class="seal-empty">
                <Lock :size="16" :stroke-width="1.8" aria-hidden="true" />
                <span>未盖章</span>
              </div>
            </div>

            <h3 class="slot-name">{{ st.name }}</h3>
            <p class="slot-desc">
              {{ unlockedStamps[st.id] ? st.desc : `线索：${st.hint}` }}
            </p>
            <span v-if="unlockedStamps[st.id]" class="slot-date">
              盖于 {{ formatDate(unlockedStamps[st.id]) }}
            </span>
          </article>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.passport-mask {
  position: fixed;
  inset: 0;
  z-index: var(--z-drawer);
  background: color-mix(in srgb, var(--bg) 56%, transparent);
  backdrop-filter: blur(8px);
  display: grid;
  place-items: center;
  padding: 20px;
}

.passport-dialog {
  width: min(880px, 100%);
  max-height: 88vh;
  display: flex;
  flex-direction: column;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-lift);
  overflow: hidden;
}

.passport-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding: 20px 22px 14px;
  border-bottom: 1px solid var(--line);
}

.head-title {
  margin: 8px 0 4px;
  font-family: var(--font-display);
  font-size: 24px;
  color: var(--ink);
}

.head-sub {
  margin: 0;
  font-size: 13px;
  color: var(--ink-soft);
}

.close-btn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}

.close-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.passport-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  padding: 12px 22px;
  background: var(--bg-soft);
  border-bottom: 1px solid var(--line);
}

.progress-box {
  flex: 1 1 200px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.progress-text {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--ink-soft);
}

.progress-text strong {
  color: var(--stamp-ink);
  font-family: var(--font-mono);
}

.progress-track {
  height: 8px;
  border-radius: var(--r-pill);
  background: var(--surface);
  border: 1px solid var(--line);
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  border-radius: var(--r-pill);
  background: var(--stamp-ink);
  transition: width 0.35s var(--ease-out);
}

.bar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.filter-pills {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}

.pill-btn,
.export-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 12px;
  cursor: pointer;
}

.pill-btn.active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.export-btn {
  border-color: color-mix(in srgb, var(--stamp-ink) 45%, var(--line));
  color: var(--stamp-ink);
  font-weight: 600;
}

.export-btn:hover:not(:disabled) {
  background: var(--stamp-ink);
  border-color: var(--stamp-ink);
  color: var(--accent-ink);
}

.export-tip {
  margin: 0;
  padding: 8px 22px 0;
  font-size: 12px;
  color: var(--local-ink);
}

.stamp-grid {
  padding: 18px 22px 22px;
  overflow-y: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(185px, 1fr));
  gap: 14px;
}

.stamp-slot {
  position: relative;
  padding: 14px 12px;
  border-radius: var(--r-input);
  border: 1.5px dashed var(--line);
  background: var(--bg-soft);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
}

.stamp-slot.is-unlocked {
  border-style: solid;
  border-color: color-mix(in srgb, var(--stamp-ink) 38%, var(--line));
  background: var(--surface);
  box-shadow: var(--shadow);
}

.slot-cat {
  position: absolute;
  top: 8px;
  right: 9px;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink-soft);
}

.seal-stage {
  height: 76px;
  display: grid;
  place-items: center;
  margin-top: 6px;
}

.seal-ink {
  width: 68px;
  height: 68px;
  border-radius: 12px;
  border: 2.5px solid var(--stamp-ink);
  background: color-mix(in srgb, var(--stamp-ink) 8%, var(--surface));
  color: var(--stamp-ink);
  display: grid;
  place-items: center;
  font-family: var(--font-quote);
  font-size: 22px;
  font-weight: 700;
  letter-spacing: 0.1em;
  box-shadow: inset 0 0 0 2.5px color-mix(in srgb, var(--stamp-ink) 26%, transparent);
}

.seal-empty {
  width: 66px;
  height: 66px;
  border-radius: 12px;
  border: 1.5px dashed var(--line);
  color: var(--ink-soft);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  font-size: 10.5px;
  opacity: 0.72;
}

.slot-name {
  margin: 0;
  font-family: var(--font-display);
  font-size: 15px;
  color: var(--ink);
}

.slot-desc {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--ink-soft);
}

.slot-date {
  margin-top: auto;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--stamp-ink);
}
</style>
