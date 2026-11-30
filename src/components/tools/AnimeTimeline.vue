<script setup lang="ts">
/**
 * 时间轴视图 —— 按上映年份横向排布，一眼看穿历年看番轨迹。
 *
 * 每一列是一年，作品按媒介主色做成色块，色块高度按喜好分走。
 * 顶部一条主轴刻度，底部按年份聚合的数量。
 * 点击色块打开详情。
 */
import { computed } from 'vue'
import { mediaOf, mediumColor, type AnimeRow, type Medium } from '@/composables/useAnimeLibrary'

const props = defineProps<{ rows: AnimeRow[] }>()
const emit = defineEmits<{ open: [row: AnimeRow] }>()

/** 有年份的才排进时间轴；无年份的单独沉在末尾提示 */
const dated = computed(() => props.rows.filter((r) => r.year))
const undated = computed(() => props.rows.filter((r) => !r.year))

interface YearGroup {
  year: number
  items: AnimeRow[]
  maxTaste: number
}

const groups = computed<YearGroup[]>(() => {
  const map = new Map<number, AnimeRow[]>()
  for (const r of dated.value) {
    const y = r.year as number
    map.set(y, [...(map.get(y) ?? []), r])
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, items]) => ({
      year,
      items: [...items].sort((a, b) => b.taste - a.taste),
      maxTaste: Math.max(...items.map((i) => i.taste)),
    }))
})

/**
 * 年份跨度大时按段折行，而不是把所有年份硬塞进一条无限长的横轴——
 * 每段最多 8 年，段内仍保留原来的横向刻度，整表宽度不超出屏幕，
 * 不用再来回左右拖。
 */
const CHUNK_YEARS = 8
const chunks = computed(() => {
  const out: YearGroup[][] = []
  for (const g of groups.value) {
    const last = out[out.length - 1]
    if (!last || last.length >= CHUNK_YEARS || g.year - last[last.length - 1]!.year > 1) {
      out.push([g])
    } else {
      last.push(g)
    }
  }
  return out
})

/** 每部作品的媒介主色：取第一个媒介；没有媒介时退回主色 */
function primaryMedium(row: AnimeRow): Medium | '' {
  return mediaOf(row.status)[0] ?? ''
}

function blockColor(row: AnimeRow): string {
  const m = primaryMedium(row)
  return m ? mediumColor(m) : 'var(--accent)'
}

/** 色块高度：6~10 分映射到 22~64px，差距拉开但不夸张 */
function blockHeight(row: AnimeRow): string {
  const t = Math.max(0, Math.min(10, row.taste))
  return `${22 + ((t - 6) / 4) * 42}px`
}

/** 一列最多显示几个色块，超出折叠成 "+N" */
const COLLAPSE_AT = 6
</script>

<template>
  <div class="timeline-view">
    <p class="timeline-hint">按上映年份排开，色块颜色 = 媒介，高度 = 喜好分。点一格看详情。</p>

    <div class="timeline-scroll">
      <div v-for="(chunk, ci) in chunks" :key="ci" class="timeline-track">
        <div class="axis-line" aria-hidden="true" />

        <section v-for="g in chunk" :key="g.year" class="year-col">
          <div class="year-mark">
            <span class="year-dot" aria-hidden="true" />
            <strong class="year-num">{{ g.year }}</strong>
            <span class="year-count">{{ g.items.length }} 部</span>
          </div>

          <div class="block-stack">
            <button
              v-for="row in g.items.slice(0, COLLAPSE_AT)"
              :key="row.name"
              type="button"
              class="medium-block"
              :style="{ '--block': blockColor(row), height: blockHeight(row) }"
              :title="`${row.name} · 喜好 ${row.taste}`"
              :aria-label="`${row.name}，${g.year} 年，喜好 ${row.taste}`"
              @click="emit('open', row)"
            >
              <span class="block-name">{{ row.name }}</span>
            </button>
            <span v-if="g.items.length > COLLAPSE_AT" class="more-block">
              +{{ g.items.length - COLLAPSE_AT }}
            </span>
          </div>
        </section>
      </div>
    </div>

    <p v-if="undated.length" class="undated-note">
      另有 {{ undated.length }} 部没有年份，没排进这条轴——它们还留在其它视图里。
    </p>
  </div>
</template>

<style scoped>
.timeline-view {
  padding: 6px 0 16px;
}

.timeline-hint {
  margin-bottom: 20px;
  font-family: var(--font-quote);
  font-size: 13px;
  color: var(--ink-soft);
}

.timeline-scroll {
  display: grid;
  gap: 22px;
  padding: 8px 2px 24px;
  overflow-x: hidden;
}

.timeline-track {
  position: relative;
  display: flex;
  align-items: stretch;
  gap: 0;
  width: 100%;
  min-width: 0;
  padding-top: 20px;
}

.axis-line {
  position: absolute;
  top: 12px;
  left: 0;
  right: 0;
  height: 2px;
  border-radius: 1px;
  background: linear-gradient(90deg, transparent, var(--line) 3%, var(--line) 97%, transparent);
}

.year-col {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-width: 0;
  padding: 0 8px;
  border-left: 1px dashed var(--line);
}

.year-col:first-child {
  border-left: 0;
}

.year-mark {
  display: grid;
  justify-items: center;
  gap: 1px;
  margin-bottom: 12px;
}

.year-dot {
  width: 7px;
  height: 7px;
  margin-bottom: 2px;
  border-radius: 50%;
  background: var(--surface);
  border: 2px solid var(--accent);
}

.year-num {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.year-count {
  font-size: 9.5px;
  color: var(--ink-soft);
  opacity: 0.8;
}

.block-stack {
  display: flex;
  flex-direction: column-reverse;
  align-items: stretch;
  gap: 3px;
  min-height: 80px;
}

.medium-block {
  position: relative;
  width: 100%;
  padding: 0;
  border-radius: 5px;
  background: color-mix(in srgb, var(--block) 60%, var(--surface));
  border-left: 3px solid var(--block);
  overflow: hidden;
  transition:
    background-color var(--t-fast) var(--ease-out),
    transform var(--t-fast) var(--ease-spring);
}

.medium-block:hover {
  background: var(--block);
  transform: translateX(3px);
}

.block-name {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  padding: 0 5px;
  font-size: 9.5px;
  line-height: 1.2;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}

.more-block {
  padding: 3px 0;
  border-radius: 5px;
  border: 1px dashed var(--line);
  font-family: var(--font-mono);
  font-size: 9px;
  text-align: center;
  color: var(--ink-soft);
}

.undated-note {
  margin-top: 8px;
  font-size: 12px;
  color: var(--ink-soft);
  opacity: 0.8;
}

@media (prefers-reduced-motion: reduce) {
  .medium-block:hover {
    transform: none;
  }
}
</style>
