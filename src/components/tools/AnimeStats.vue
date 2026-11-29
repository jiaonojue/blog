<script setup lang="ts">
/**
 * 番剧统计看板 —— 数据可视化全部手写 SVG，零依赖、零外部请求。
 *
 * 【为什么值得做】
 *   174 条 personal 数据是独一份的，纯列表看不出任何规律。
 *   三张图各回答一个问题：
 *     柱状图 —— 我哪一年看得最多？
 *     饼图   —— 动漫 / 小说 / 游戏 / 漫画各占多少？
 *     直方图 —— 私心分集中在哪个区间？
 *   点击柱子 / 扇区 / 柱子会 emit 一个筛选条件，和下面的列表双向联动。
 *
 * 【交互约定】
 *   组件只负责"画 + 报告点击"，不持有筛选状态。
 *   父组件拿到条件后改 prefs，再把筛选后的 counts 传回来高亮当前选择。
 */
import { computed } from 'vue'
import { mediaOf, mediumColor, type AnimeRow, type Medium } from '@/composables/useAnimeLibrary'

const props = defineProps<{
  rows: AnimeRow[]
  /** 当前选中的年份（高亮 + 再点一次取消） */
  selectedYear?: number | null
  selectedMedium?: Medium | ''
  selectedTaste?: number | null
}>()

const emit = defineEmits<{
  'pick-year': [year: number]
  'pick-medium': [medium: Medium]
  'pick-taste': [bucket: number]
}>()

/* ── 总览数字 ────────────────────────────────────────────── */

const total = computed(() => props.rows.length)

const yearBuckets = computed(() => {
  const map = new Map<number, number>()
  for (const r of props.rows) {
    if (!r.year) continue
    map.set(r.year, (map.get(r.year) ?? 0) + 1)
  }
  const years = [...map.keys()].sort((a, b) => a - b)
  const max = Math.max(1, ...map.values())
  return years.map((year) => ({ year, count: map.get(year) ?? 0, max }))
})

const peakYear = computed(() =>
  yearBuckets.value.reduce((best, b) => (b.count > best.count ? b : best), {
    year: 0,
    count: 0,
    max: 0,
  }),
)

/** 一部作品可能同时是「动漫+小说」，饼图按媒介计数会略大于 total，这是有意的 */
const mediaBuckets = computed(() => {
  const order: Medium[] = ['动漫', '小说', '游戏', '漫画']
  const map = new Map<Medium, number>(order.map((m) => [m, 0]))
  for (const r of props.rows) for (const m of mediaOf(r.status)) map.set(m, (map.get(m) ?? 0) + 1)
  const sum = [...map.values()].reduce((a, b) => a + b, 0)
  return order
    .map((key) => ({ key, count: map.get(key) ?? 0, color: mediumColor(key) }))
    .filter((m) => m.count > 0)
    .map((m) => ({ ...m, ratio: sum ? m.count / sum : 0 }))
})

/** 媒介里最多 / 最少的一类，跟着当前筛选结果走 */
const mediaExtremes = computed(() => {
  const items = mediaBuckets.value
  if (!items.length) return null
  const most = items.reduce((best, m) => (m.count > best.count ? m : best))
  const least = items.reduce((best, m) => (m.count < best.count ? m : best))
  return { most, least }
})

/** 私心分直方图：0~1, 1~2 … 9~10 共十桶 */
const tasteBuckets = computed(() => {
  const buckets = Array.from({ length: 10 }, (_, i) => ({
    from: i,
    to: i + 1,
    count: 0,
  }))
  for (const r of props.rows) {
    const t = Math.max(0, Math.min(9.999, r.taste))
    buckets[Math.floor(t)]!.count += 1
  }
  const max = Math.max(1, ...buckets.map((b) => b.count))
  return buckets.map((b) => ({ ...b, h: b.count / max }))
})

/* ── 几何 ────────────────────────────────────────────────── */

const BAR_W = 10
const BAR_GAP = 3
const CHART_H = 80

/** 柱状图整体宽度按年份数量走，让 2007–2025 铺得开 */
const barChartWidth = computed(() => yearBuckets.value.length * (BAR_W + BAR_GAP))

/** 饼图：按累计比例算每段弧的起止点 */
function arcPath(index: number): string {
  const items = mediaBuckets.value
  const r = 40
  const cx = 50
  const cy = 50
  let start = -Math.PI / 2
  for (let i = 0; i < index; i++) start += items[i]!.ratio * Math.PI * 2
  const end = start + items[index]!.ratio * Math.PI * 2
  const x1 = cx + Math.cos(start) * r
  const y1 = cy + Math.sin(start) * r
  const x2 = cx + Math.cos(end) * r
  const y2 = cy + Math.sin(end) * r
  const large = items[index]!.ratio > 0.5 ? 1 : 0
  // 只有一种媒介时要画整圆，SVG 弧线画不出 360°，补一条回到原点的线
  if (items.length === 1) {
    return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`
  }
  return `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`
}
</script>

<template>
  <section class="anime-stats" aria-label="番剧统计看板">
    <div class="stats-head">
      <span class="stats-kicker">COLLECTION / 藏品概览</span>
      <strong class="stats-total">
        {{ total }}
        <small>部</small>
      </strong>
      <span v-if="peakYear.count" class="stats-peak">
        高潮在 {{ peakYear.year }} · {{ peakYear.count }} 部
      </span>
    </div>

    <div class="stats-grid">
      <!-- 年份柱状图 -->
      <div class="stat-card">
        <p class="stat-title">每年看的作品</p>
        <div class="bar-wrap">
          <svg
            :viewBox="`0 0 ${barChartWidth} ${CHART_H}`"
            :width="barChartWidth"
            :height="CHART_H"
            class="bar-chart"
            role="img"
            aria-label="按年份统计的作品数量柱状图，点击柱子可筛选该年份"
          >
            <rect
              v-for="(b, i) in yearBuckets"
              :key="b.year"
              class="bar"
              :class="{ 'is-selected': selectedYear === b.year }"
              :x="i * (BAR_W + BAR_GAP)"
              :y="CHART_H - (b.count / b.max) * (CHART_H - 12)"
              :width="BAR_W"
              :height="(b.count / b.max) * (CHART_H - 12)"
              rx="2"
              @click="emit('pick-year', b.year)"
            >
              <title>{{ b.year }} 年 · {{ b.count }} 部（点击筛选）</title>
            </rect>
          </svg>
        </div>
        <div class="bar-axis">
          <span>{{ yearBuckets[0]?.year ?? '' }}</span>
          <span>{{ yearBuckets[yearBuckets.length - 1]?.year ?? '' }}</span>
        </div>
      </div>

      <!-- 媒介饼图 -->
      <div class="stat-card">
        <p class="stat-title">媒介分布</p>
        <div class="pie-row">
          <svg viewBox="0 0 100 100" class="pie-chart" role="img" aria-label="媒介分布饼图">
            <path
              v-for="(m, i) in mediaBuckets"
              :key="m.key"
              class="pie-slice"
              :class="{ 'is-selected': selectedMedium === m.key }"
              :d="arcPath(i)"
              :fill="m.color"
              @click="emit('pick-medium', m.key)"
            >
              <title>{{ m.key }} · {{ m.count }} 部（点击筛选）</title>
            </path>
            <circle cx="50" cy="50" r="22" class="pie-hole" />
            <text x="50" y="48" text-anchor="middle" class="pie-center">{{ total }}</text>
            <text x="50" y="60" text-anchor="middle" class="pie-center-label">部</text>
          </svg>
          <ul class="pie-legend">
            <li v-for="m in mediaBuckets" :key="m.key">
              <button
                type="button"
                class="legend-btn"
                :class="{ 'is-selected': selectedMedium === m.key }"
                @click="emit('pick-medium', m.key)"
              >
                <span class="legend-dot" :style="{ background: m.color }" />
                {{ m.key }}
                <strong>{{ m.count }}</strong>
              </button>
            </li>
          </ul>
        </div>
        <p v-if="mediaExtremes" class="media-extremes">
          最多
          <strong :style="{ color: mediaExtremes.most.color }">
            {{ mediaExtremes.most.key }} {{ mediaExtremes.most.count }}
          </strong>
          <span class="extreme-sep">·</span>
          最少
          <strong :style="{ color: mediaExtremes.least.color }">
            {{ mediaExtremes.least.key }} {{ mediaExtremes.least.count }}
          </strong>
        </p>
      </div>

      <!-- 私心分直方图 -->
      <div class="stat-card">
        <p class="stat-title">喜好分分布</p>
        <div class="hist-row">
          <button
            v-for="b in tasteBuckets"
            :key="b.from"
            type="button"
            class="hist-bar"
            :class="{ 'is-selected': selectedTaste === b.from }"
            :style="{ '--h': b.h }"
            :aria-label="`${b.from}~${b.to} 分，${b.count} 部，点击筛选`"
            @click="emit('pick-taste', b.from)"
          >
            <span class="hist-fill" />
            <span class="hist-num">{{ b.count || '' }}</span>
            <span class="hist-label">{{ b.from }}</span>
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.anime-stats {
  padding: 16px 18px 18px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow);
}

.stats-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 16px;
}

.stats-kicker {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.12em;
  color: var(--ink-soft);
  opacity: 0.75;
}

.stats-total {
  font-family: var(--font-mono);
  font-size: 24px;
  line-height: 1;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}

.stats-total small {
  margin-left: 3px;
  font-size: 11px;
  color: var(--ink-soft);
}

.stats-peak {
  margin-left: auto;
  font-family: var(--font-quote);
  font-size: 12.5px;
  color: var(--ink-soft);
}

.stats-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, 1.1fr);
  gap: 18px;
}

@media (max-width: 900px) {
  .stats-grid {
    grid-template-columns: 1fr;
  }
}

.stat-card {
  min-width: 0;
}

.stat-title {
  margin-bottom: 10px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

/* ── 柱状图 ─────────────────────────────────────────────── */
.bar-wrap {
  overflow-x: auto;
  padding-bottom: 4px;
}

.bar-chart {
  max-width: none;
}

.bar {
  fill: color-mix(in srgb, var(--accent) 55%, var(--line));
  cursor: pointer;
  transition: fill var(--t-fast) var(--ease-out);
}

.bar:hover,
.bar.is-selected {
  fill: var(--accent);
}

.bar-axis {
  display: flex;
  justify-content: space-between;
  margin-top: 4px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--ink-soft);
  opacity: 0.7;
}

/* ── 饼图 ───────────────────────────────────────────────── */
.pie-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.pie-chart {
  width: 104px;
  height: 104px;
  flex: 0 0 auto;
}

.pie-slice {
  cursor: pointer;
  opacity: 0.85;
  transition: opacity var(--t-fast) var(--ease-out);
}

.pie-slice:hover,
.pie-slice.is-selected {
  opacity: 1;
}

.pie-hole {
  fill: var(--surface);
  pointer-events: none;
}

.pie-center {
  fill: var(--ink);
  font-family: var(--font-mono);
  font-size: 15px;
  font-weight: 600;
  pointer-events: none;
}

.pie-center-label {
  fill: var(--ink-soft);
  font-size: 7px;
  pointer-events: none;
}

.pie-legend {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.legend-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 4px;
  border-radius: 5px;
  font-size: 11.5px;
  color: var(--ink-soft);
  white-space: nowrap;
  transition: background-color var(--t-fast) var(--ease-out);
}

.legend-btn:hover,
.legend-btn.is-selected {
  background: var(--bg-soft);
  color: var(--ink);
}

.legend-dot {
  width: 7px;
  height: 7px;
  border-radius: 2px;
  flex: 0 0 auto;
}

.legend-btn strong {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.media-extremes {
  margin-top: 8px;
  padding-top: 7px;
  border-top: 1px dashed var(--line);
  font-size: 10.5px;
  color: var(--ink-soft);
  white-space: nowrap;
}

.media-extremes strong {
  font-family: var(--font-mono);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.extreme-sep {
  margin: 0 6px;
  opacity: 0.5;
}

/* ── 直方图 ─────────────────────────────────────────────── */
.hist-row {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 104px;
}

.hist-bar {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  height: 100%;
  min-width: 0;
  padding: 0 0 14px;
}

.hist-fill {
  width: 100%;
  height: calc(var(--h) * 76px);
  min-height: 2px;
  border-radius: 3px 3px 0 0;
  background: color-mix(in srgb, var(--accent) 42%, var(--line));
  transition:
    height var(--t-base) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.hist-bar:hover .hist-fill,
.hist-bar.is-selected .hist-fill {
  background: var(--accent);
}

.hist-num {
  position: absolute;
  bottom: calc(var(--h) * 76px + 16px);
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--ink-soft);
}

.hist-label {
  position: absolute;
  bottom: 0;
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--ink-soft);
  opacity: 0.7;
}
</style>
