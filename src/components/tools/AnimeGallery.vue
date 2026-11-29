<script setup lang="ts">
/**
 * 卡片画廊视图 —— 把 174 行表格变成一墙个人藏品。
 *
 * 每张卡：封面 + 年份 + 媒介 badge + 喜好分 + 一枚六维微型雷达。
 * hover 时卡片抬起、雷达轻缩，并浮出完整七项数值；
 * ≥9 分的高分藏品有一层微弱呼吸光，标记"这是我最喜欢的那几部"。
 */
import { ImageOff, Star } from '@lucide/vue'
import AnimeRadar from '@/components/tools/AnimeRadar.vue'
import {
  DIMENSIONS,
  isFavorite,
  mediaOf,
  mediumColor,
  watchOf,
  withBase,
  type AnimeRow,
} from '@/composables/useAnimeLibrary'

const props = defineProps<{
  rows: AnimeRow[]
  rankOf: Map<string, number>
  brokenCovers: Set<string>
}>()

const emit = defineEmits<{ open: [row: AnimeRow] }>()

/** ≥9 分算高分藏品，呼吸光只给它们 */
function isTreasure(row: AnimeRow): boolean {
  return row.taste >= 9
}

function coverOf(row: AnimeRow): string {
  return withBase(row.cover ?? '')
}

/** hover 浮层里要显示的七项，值按 0~10 格式化 */
const dims = DIMENSIONS
</script>

<template>
  <ol class="gallery-grid" aria-label="番剧卡片画廊">
    <li
      v-for="row in props.rows"
      :key="row.name"
      class="gallery-card"
      :class="{ 'is-treasure': isTreasure(row) }"
      data-fx="row"
      @click="emit('open', row)"
    >
      <!-- 封面 -->
      <div class="card-cover">
        <img
          v-if="row.cover && !props.brokenCovers.has(row.name)"
          :src="coverOf(row)"
          :alt="`${row.name} 封面`"
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
        />
        <span v-else class="card-cover-empty" aria-hidden="true">
          <ImageOff :size="22" :stroke-width="1.5" />
        </span>

        <span class="card-rank">#{{ props.rankOf.get(row.name) ?? '' }}</span>
        <Star v-if="isFavorite(row)" :size="13" class="card-star" fill="currentColor" />
      </div>

      <!-- 信息 -->
      <div class="card-info">
        <p class="card-name" :title="row.name">{{ row.name }}</p>

        <p class="card-meta">
          <span v-if="row.year" class="card-year">{{ row.year }}</span>
          <span
            v-for="m in mediaOf(row.status)"
            :key="m"
            class="card-medium"
            :style="{ '--medium': mediumColor(m) }"
          >
            {{ m }}
          </span>
          <span v-if="watchOf(row)" class="card-watch">{{ watchOf(row) }}</span>
        </p>

        <div class="card-bottom">
          <AnimeRadar :row="row" :size="58" class="card-radar" />
          <div class="card-score">
            <span class="score-label">喜好</span>
            <strong class="score-value">{{ row.taste.toFixed(1) }}</strong>
          </div>
        </div>
      </div>

      <!-- hover 浮层：七项完整数值 -->
      <div class="card-peek" aria-hidden="true">
        <span v-for="d in dims" :key="d.key" class="peek-item">
          <span class="peek-label">{{ d.label }}</span>
          <strong class="peek-val">{{ row[d.key] }}</strong>
        </span>
      </div>
    </li>
  </ol>
</template>

<style scoped>
.gallery-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(158px, 1fr));
  gap: 14px;
  padding: 4px 2px 20px;
}

.gallery-card {
  position: relative;
  display: grid;
  gap: 10px;
  padding: 8px 8px 12px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--surface);
  cursor: pointer;
  overflow: hidden;
  transition:
    transform var(--t-base) var(--ease-spring),
    border-color var(--t-fast) var(--ease-out),
    box-shadow var(--t-base) var(--ease-out);
}

.gallery-card:hover {
  transform: translateY(-4px);
  border-color: var(--accent);
  box-shadow: var(--shadow-lift);
}

@media (hover: none) {
  .gallery-card:hover {
    transform: none;
  }
}

/* 高分藏品：一圈极淡的呼吸光，像藏品柜里被灯打到的那几格 */
.gallery-card.is-treasure::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent);
  pointer-events: none;
  animation: treasure-breathe 3.2s var(--ease-in-out) infinite;
}

@keyframes treasure-breathe {
  0%,
  100% {
    opacity: 0.35;
  }
  50% {
    opacity: 1;
  }
}

.card-cover {
  position: relative;
  aspect-ratio: 3 / 4;
  border-radius: 12px;
  overflow: hidden;
  background: var(--bg-soft);
  display: grid;
  place-items: center;
}

.card-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: scale var(--t-slow) var(--ease-out);
}

.gallery-card:hover .card-cover img {
  scale: 1.05;
}

.card-cover-empty {
  color: var(--ink-soft);
  opacity: 0.3;
}

.card-rank {
  position: absolute;
  top: 6px;
  left: 6px;
  padding: 2px 6px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--bg) 78%, transparent);
  backdrop-filter: blur(4px);
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.card-star {
  position: absolute;
  top: 6px;
  right: 6px;
  color: var(--accent);
  filter: drop-shadow(0 1px 2px rgb(0 0 0 / 25%));
}

.card-info {
  display: grid;
  gap: 5px;
  min-width: 0;
}

.card-name {
  font-size: 12.5px;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-height: 15px;
}

.card-year {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--ink-soft);
  opacity: 0.75;
}

.card-medium {
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--medium) 14%, transparent);
  color: var(--medium);
  font-size: 9px;
  line-height: 1.5;
}

.card-watch {
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--line);
  font-size: 9px;
  color: var(--ink-soft);
}

.card-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  margin-top: 2px;
}

.card-radar {
  flex: 0 0 auto;
  transition: scale var(--t-base) var(--ease-spring);
}

.gallery-card:hover .card-radar {
  scale: 1.12;
}

.card-score {
  display: grid;
  justify-items: end;
  gap: 1px;
}

.score-label {
  font-size: 9px;
  color: var(--ink-soft);
  opacity: 0.7;
}

.score-value {
  font-family: var(--font-mono);
  font-size: 16px;
  line-height: 1;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}

/* hover 浮层：完整七项，贴着卡片底部浮出来 */
.card-peek {
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 8px;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px 6px;
  padding: 8px 10px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  backdrop-filter: blur(6px);
  box-shadow: 0 4px 18px rgb(0 0 0 / 12%);
  opacity: 0;
  transform: translateY(8px);
  pointer-events: none;
  transition:
    opacity var(--t-fast) var(--ease-out),
    transform var(--t-fast) var(--ease-out);
}

.gallery-card:hover .card-peek,
.gallery-card:focus-within .card-peek {
  opacity: 1;
  transform: none;
}

.peek-item {
  display: flex;
  justify-content: space-between;
  gap: 3px;
  font-size: 9px;
}

.peek-label {
  color: var(--ink-soft);
}

.peek-val {
  font-family: var(--font-mono);
  color: var(--ink);
  font-weight: 600;
}

@media (prefers-reduced-motion: reduce) {
  .gallery-card.is-treasure::after {
    animation: none;
    opacity: 0.7;
  }
  .gallery-card:hover,
  .gallery-card:hover .card-cover img,
  .gallery-card:hover .card-radar {
    transform: none;
    scale: 1;
  }
  .card-peek {
    transition: none;
  }
}
</style>
