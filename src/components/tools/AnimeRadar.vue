<script setup lang="ts">
/**
 * 六维评分雷达图 —— 手写 SVG，不引任何图表库。
 *
 * 【为什么六维不是七维】
 *   原表七项里「喜好」是私心分，它不描述作品本身，而是"我有多喜欢"。
 *   把它画进形状里，高分作品的雷达会被私心撑圆，看不出画面/剧情的偏科。
 *   所以这里只画画面、音效、角色、逻辑、情节、主旨六项，喜好单独标在角上。
 *
 * 【两种尺寸】
 *   mini  —— 卡片里的小图，不画轴标签，靠悬停看完整数值
 *   full  —— 详情弹窗里的大图，画六条轴的标签和刻度环
 */
import { computed } from 'vue'
import { RADAR_DIMENSIONS, type AnimeRow } from '@/composables/useAnimeLibrary'

const props = withDefaults(
  defineProps<{
    row: AnimeRow
    /** 大图模式：画轴标签和刻度 */
    full?: boolean
    size?: number
  }>(),
  { full: false, size: 74 },
)

const CX = 50
const CY = 50
const R = props.full ? 34 : 38

/** 六条轴的端点坐标（从正上方开始，顺时针每 60°） */
function axisPoint(i: number, ratio: number): [number, number] {
  const angle = (-90 + i * (360 / RADAR_DIMENSIONS.length)) * (Math.PI / 180)
  return [CX + Math.cos(angle) * R * ratio, CY + Math.sin(angle) * R * ratio]
}

const rings = [0.25, 0.5, 0.75, 1].map((r) =>
  RADAR_DIMENSIONS.map((_, i) =>
    axisPoint(i, r)
      .map((n) => n.toFixed(2))
      .join(','),
  ).join(' '),
)

/** 数据形状：每项分数除以 10 归一到半径 */
const shape = computed(() =>
  RADAR_DIMENSIONS.map((d, i) => axisPoint(i, Math.max(0, Math.min(1, props.row[d.key] / 10))))
    .map((p) => p.map((n) => n.toFixed(2)).join(','))
    .join(' '),
)

/** 顶点小圆，标出每一项落在哪儿 */
const dots = computed(() =>
  RADAR_DIMENSIONS.map((d, i) => {
    const [x, y] = axisPoint(i, Math.max(0, Math.min(1, props.row[d.key] / 10)))
    return { x, y, label: d.label, value: props.row[d.key] }
  }),
)

/** 大图的轴标签位置，比顶点再往外推一点 */
const labels = computed(() =>
  RADAR_DIMENSIONS.map((d, i) => {
    const [x, y] = axisPoint(i, 1.22)
    return { x, y, text: d.label }
  }),
)
</script>

<template>
  <svg
    class="anime-radar"
    :class="{ 'is-full': full }"
    :width="size"
    :height="size"
    viewBox="0 0 100 100"
    role="img"
    :aria-label="`${row.name} 的六维评分雷达图`"
  >
    <!-- 刻度环：从里到外四圈，越外越淡 -->
    <polygon v-for="(ring, i) in rings" :key="i" class="radar-ring" :points="ring" />

    <!-- 六条轴线 -->
    <line
      v-for="(d, i) in RADAR_DIMENSIONS"
      :key="d.key"
      class="radar-axis"
      :x1="CX"
      :y1="CY"
      :x2="axisPoint(i, 1)[0]"
      :y2="axisPoint(i, 1)[1]"
    />

    <!-- 数据形状 -->
    <polygon class="radar-shape" :points="shape" />

    <!-- 顶点 -->
    <circle v-for="(dot, i) in dots" :key="i" class="radar-dot" :cx="dot.x" :cy="dot.y" r="2" />

    <!-- 大图才画轴标签 -->
    <template v-if="full">
      <text
        v-for="(label, i) in labels"
        :key="i"
        class="radar-label"
        :x="label.x"
        :y="label.y"
        text-anchor="middle"
        dominant-baseline="central"
      >
        {{ label.text }}
      </text>
    </template>
  </svg>
</template>

<style scoped>
.anime-radar {
  display: block;
  overflow: visible;
}

.radar-ring {
  fill: none;
  stroke: var(--line);
  stroke-width: 0.8;
  opacity: 0.75;
}

.radar-axis {
  stroke: var(--line);
  stroke-width: 0.6;
  opacity: 0.6;
}

.radar-shape {
  fill: color-mix(in srgb, var(--accent) 20%, transparent);
  stroke: var(--accent);
  stroke-width: 1.4;
  stroke-linejoin: round;
}

.radar-dot {
  fill: var(--accent);
}

.radar-label {
  fill: var(--ink-soft);
  font-size: 7px;
  font-family: var(--font-body);
}

@media (prefers-reduced-motion: reduce) {
  .radar-shape {
    transition: none;
  }
}
</style>
