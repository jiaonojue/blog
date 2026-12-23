<script setup lang="ts">
/**
 * 文章内嵌 4K BMS 谱面卡片（:::bms <file>）。
 * 默认折叠静默（遵守“绝不自动播放音频”红线）；支持一键展开迷你 4K 下落预览
 * 或直接跳转到首页摸鱼区查谱台全屏游玩。
 */
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowUpRight, Eye, EyeOff, Music2, Pause, Play, RotateCcw } from '@lucide/vue'
import { loadBmsIndex, loadParsedChart, requestOpenBmsChart } from '@/composables/useBmsLibrary'
import { setMoyuTab } from '@/composables/useMoyuZone'
import {
  DEFAULT_BIND,
  drawPreviewFrame,
  fmtTime,
  keyName,
  padName,
  readBmsPalette,
  type BmsChart,
  type BmsChartMeta,
  type BmsPlayState,
} from '@/lib/bms'

const props = defineProps<{ file: string }>()
const router = useRouter()

const meta = ref<BmsChartMeta | null>(null)
const loading = ref(true)
const error = ref('')

const previewOpen = ref(false)
const chartLoading = ref(false)
const chart = ref<BmsChart | null>(null)
const stageHost = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

const play = reactive<BmsPlayState>({
  t: 0,
  playing: false,
  speed: 1.5,
  rate: 1,
  loopA: null,
  loopB: null,
  combo: 0,
  maxCombo: 0,
  flash: [0, 0, 0, 0],
  finished: false,
  manual: false,
  judge: { perfect: 0, great: 0, good: 0, miss: 0, score: 0 },
  lastJudge: null,
})

let rafId = 0
let lastTs = 0

async function resolveMeta(query: string): Promise<void> {
  loading.value = true
  error.value = ''
  meta.value = null
  try {
    const idx = await loadBmsIndex()
    const q = query.trim().toLowerCase()
    const exact = idx.charts.find((c) => c.file.toLowerCase() === q)
    const fuzzy =
      exact ??
      idx.charts.find(
        (c) =>
          c.file.toLowerCase().includes(q) ||
          c.title.toLowerCase() === q ||
          c.title.toLowerCase().includes(q),
      )
    if (!fuzzy) {
      error.value = `未在 4K 曲库中找到「${query}」`
    } else {
      meta.value = fuzzy
    }
  } catch {
    error.value = '谱面索引加载失败，请稍后重试。'
  } finally {
    loading.value = false
  }
}

onMounted(() => void resolveMeta(props.file))
watch(
  () => props.file,
  (next) => {
    stopLoop()
    previewOpen.value = false
    chart.value = null
    void resolveMeta(next)
  },
)

const diffTag = computed(() => {
  if (!meta.value) return ''
  const parts = [meta.value.diff, meta.value.level ? `Lv.${meta.value.level}` : ''].filter(Boolean)
  return parts.join(' · ')
})

function drawOnce(): void {
  const cv = canvasRef.value
  const ch = chart.value
  if (!cv || !ch) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = Math.max(260, cv.clientWidth || 380)
  const h = 280
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr)
    cv.height = Math.round(h * dpr)
  }
  const ctx = cv.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const palette = readBmsPalette(stageHost.value)
  drawPreviewFrame(
    ctx,
    w,
    h,
    ch,
    play,
    DEFAULT_BIND,
    (btn) => padName(btn, 'standard'),
    keyName,
    palette,
  )
}

function tick(ts: number): void {
  if (!play.playing || !chart.value) {
    rafId = 0
    return
  }
  if (!lastTs) lastTs = ts
  const dt = Math.min(0.08, Math.max(0, (ts - lastTs) / 1000))
  lastTs = ts
  play.t += dt * play.rate
  if (play.t >= chart.value.totalTime) {
    play.t = 0
  }
  drawOnce()
  rafId = requestAnimationFrame(tick)
}

function stopLoop(): void {
  play.playing = false
  lastTs = 0
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
}

async function togglePreview(): Promise<void> {
  if (previewOpen.value) {
    stopLoop()
    previewOpen.value = false
    return
  }
  if (!meta.value) return
  previewOpen.value = true
  if (!chart.value) {
    chartLoading.value = true
    try {
      chart.value = await loadParsedChart(meta.value)
      play.t = Math.min(8, Math.max(0, chart.value.totalTime * 0.12))
    } catch {
      error.value = '谱面分片加载失败'
      previewOpen.value = false
      return
    } finally {
      chartLoading.value = false
    }
  }
  await nextTick()
  drawOnce()
}

function togglePlay(): void {
  if (!chart.value) return
  if (play.playing) {
    stopLoop()
    drawOnce()
  } else {
    play.playing = true
    lastTs = 0
    rafId = requestAnimationFrame(tick)
  }
}

function resetPreview(): void {
  play.t = 0
  drawOnce()
}

function openInBmsViewer(): void {
  if (!meta.value) return
  stopLoop()
  requestOpenBmsChart(meta.value.file)
  setMoyuTab(6)
  void router.push({ path: '/', hash: '#moyu' })
}

onUnmounted(() => {
  stopLoop()
})
</script>

<template>
  <aside
    ref="stageHost"
    class="embed-bms"
    :aria-label="meta ? `4K 谱面：${meta.title}` : '4K 谱面'"
  >
    <div v-if="loading" class="embed-state">正在检索 4K 谱面（{{ file }}）…</div>

    <div v-else-if="error || !meta" class="embed-state is-error">
      <Music2 :size="15" :stroke-width="1.9" aria-hidden="true" />
      <span>{{ error || `未找到谱面「${file}」` }}</span>
    </div>

    <div v-else class="bms-card">
      <div class="bms-top">
        <span class="bms-icon" aria-hidden="true">
          <Music2 :size="18" :stroke-width="1.9" />
        </span>

        <div class="bms-info">
          <div class="bms-kicker">
            <span>4K BMS · DJMAX RESPECT</span>
            <span v-if="diffTag" class="bms-diff">{{ diffTag }}</span>
          </div>
          <h4 class="bms-title">{{ meta.title }}</h4>
          <p class="bms-sub">
            <span>{{ meta.artist || 'Unknown' }}</span>
            <span>· BPM {{ meta.bpm }}</span>
            <span>· {{ meta.notes }} Notes</span>
            <span v-if="meta.dur">· {{ fmtTime(meta.dur) }}</span>
          </p>
        </div>

        <div class="bms-actions">
          <button type="button" class="bms-btn" :aria-expanded="previewOpen" @click="togglePreview">
            <EyeOff v-if="previewOpen" :size="13" :stroke-width="2" aria-hidden="true" />
            <Eye v-else :size="13" :stroke-width="2" aria-hidden="true" />
            {{ previewOpen ? '收起预览' : '迷你预览' }}
          </button>
          <button type="button" class="bms-btn is-primary" @click="openInBmsViewer">
            去查谱台
            <ArrowUpRight :size="13" :stroke-width="2" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div v-if="previewOpen" class="bms-preview">
        <div v-if="chartLoading" class="bms-preview-loading">正在解析谱面分片…</div>
        <template v-else-if="chart">
          <canvas ref="canvasRef" class="bms-canvas" />
          <div class="bms-preview-bar">
            <button type="button" class="bms-mini-btn" @click="togglePlay">
              <Pause v-if="play.playing" :size="13" :stroke-width="2" aria-hidden="true" />
              <Play v-else :size="13" :stroke-width="2" aria-hidden="true" />
              {{ play.playing ? '暂停' : '静音预览' }}
            </button>
            <button type="button" class="bms-mini-btn" aria-label="回到开头" @click="resetPreview">
              <RotateCcw :size="12" :stroke-width="2" aria-hidden="true" />
            </button>
            <input
              v-model.number="play.t"
              type="range"
              class="bms-range"
              :min="0"
              :max="Math.max(1, chart.totalTime)"
              :step="0.1"
              aria-label="预览进度"
              @input="drawOnce"
            />
            <span class="bms-time">
              {{ fmtTime(play.t) }} / {{ fmtTime(chart.totalTime) }} · Peak
              {{ chart.peakNps.toFixed(1) }} NPS
            </span>
          </div>
        </template>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.embed-bms {
  margin: 22px 0;
  font-family: var(--font-body);
}

.embed-state {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 16px;
  border-radius: var(--r-card);
  border: 1px dashed var(--line);
  background: var(--bg-soft);
  font-size: 13px;
  color: var(--ink-soft);
}

.embed-state.is-error {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
  color: var(--accent);
}

.bms-card {
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow);
  overflow: hidden;
}

.bms-top {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 16px;
  flex-wrap: wrap;
}

.bms-icon {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  background: color-mix(in srgb, var(--accent) 14%, var(--bg-soft));
  color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--line));
}

.bms-info {
  flex: 1 1 220px;
  min-width: 0;
}

.bms-kicker {
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--local-ink);
}

.bms-diff {
  padding: 1px 7px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--accent);
  font-weight: 700;
}

.bms-title {
  margin: 3px 0 2px;
  font-family: var(--font-display);
  font-size: 17px;
  line-height: 1.3;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bms-sub {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--ink-soft);
}

.bms-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.bms-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink);
  font-size: 12px;
  cursor: pointer;
  transition:
    border-color 0.18s var(--ease-out),
    background 0.18s var(--ease-out),
    color 0.18s var(--ease-out);
}

.bms-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.bms-btn.is-primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
  font-weight: 600;
}

.bms-btn.is-primary:hover {
  filter: brightness(1.06);
  color: var(--bg);
}

.bms-preview {
  border-top: 1px solid var(--line);
  background: var(--bms-stage, var(--bg-soft));
}

.bms-preview-loading {
  padding: 28px 16px;
  text-align: center;
  font-size: 12.5px;
  color: var(--ink-soft);
}

.bms-canvas {
  display: block;
  width: 100%;
  height: 280px;
}

.bms-preview-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-top: 1px solid var(--line);
  background: var(--surface);
  flex-wrap: wrap;
}

.bms-mini-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink);
  font-size: 12px;
  cursor: pointer;
}

.bms-mini-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.bms-range {
  flex: 1 1 120px;
  accent-color: var(--accent);
}

.bms-time {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
}
</style>
