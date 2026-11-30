<script setup lang="ts">
/**
 * 列表悬浮窗 —— 鼠标停在某一行一会儿，或点一下封面，
 * 就近弹出这张小卡片，不用点进全屏详情就能扫一眼信息。
 *
 * 【要不要钉住】
 *   hover 出来的窗，鼠标移开就收起；点封面出来的钉住，
 *   得点右上角的 × 才关——这样方便对着卡片抄分/看备注。
 *
 * 【简介从哪来】
 *   AnimeRow 只有评分字段。有稳定 id 的话再异步取 items/{id}.json
 *   的 summary 补上；走 useAnimeChronicle 的单例缓存，同一部只 fetch 一次。
 */
import { ref, watch } from 'vue'
import { ImageOff, Pin, X } from '@lucide/vue'
import {
  DIMENSIONS,
  getMark,
  mediaOf,
  mediumColor,
  noteOf,
  rankMap,
  watchOf,
  withBase,
  type AnimeRow,
} from '@/composables/useAnimeLibrary'
import { loadAnimeItem } from '@/composables/useAnimeChronicle'

const props = defineProps<{
  row: AnimeRow | null
  allRows: AnimeRow[]
  brokenCovers: Set<string>
  x: number
  y: number
  pinned: boolean
}>()

const emit = defineEmits<{ close: [] }>()

const rank = () => (props.row ? rankMap(props.allRows).get(props.row.name) : undefined)
const mark = () => (props.row ? getMark(props.row.name) : {})
const watchState = () => (props.row ? watchOf(props.row) : '')
const note = () => (props.row ? noteOf(props.row) : '')

const summary = ref('')
watch(
  () => props.row?.id,
  (id) => {
    summary.value = ''
    if (!id) return
    loadAnimeItem(id)
      .then((item) => (summary.value = item.summary ?? ''))
      .catch(() => {})
  },
  { immediate: true },
)
</script>

<template>
  <Teleport to="body">
    <Transition name="peek">
      <div
        v-if="row"
        class="peek-card"
        role="dialog"
        :aria-label="`${row.name} 速览`"
        :style="{ left: `${x}px`, top: `${y}px` }"
        @pointerenter.stop
        @click.stop
      >
        <button type="button" class="peek-close" aria-label="关闭速览" @click="emit('close')">
          <X :size="14" :stroke-width="1.9" />
        </button>
        <span v-if="pinned" class="peek-pin" aria-hidden="true">
          <Pin :size="11" />
          已钉住
        </span>

        <div class="peek-top">
          <div class="peek-cover">
            <img
              v-if="row.cover && !brokenCovers.has(row.name)"
              :src="withBase(row.cover)"
              :alt="`${row.name} 封面`"
              decoding="async"
              referrerpolicy="no-referrer"
            />
            <span v-else class="peek-cover-empty" aria-hidden="true">
              <ImageOff :size="20" :stroke-width="1.4" />
            </span>
          </div>
          <div class="peek-head">
            <p class="peek-kicker">
              <span v-if="rank()" class="peek-rank">RANK #{{ rank() }}</span>
              <span v-if="row.year" class="peek-year">{{ row.year }}</span>
              <span
                v-for="m in mediaOf(row.status)"
                :key="m"
                class="peek-medium"
                :style="{ '--medium': mediumColor(m) }"
              >
                {{ m }}
              </span>
            </p>
            <h3 class="peek-name">{{ row.name }}</h3>
            <p class="peek-score">
              总分
              <strong>{{ row.score.toFixed(0) }}</strong>
              <span>·</span>
              喜好
              <strong>{{ row.taste.toFixed(1) }}</strong>
            </p>
          </div>
        </div>

        <div class="peek-dims">
          <div v-for="d in DIMENSIONS" :key="d.key" class="peek-dim">
            <span class="peek-dim-label">{{ d.label }}</span>
            <span class="peek-dim-track">
              <span class="peek-dim-fill" :style="{ width: `${row[d.key] * 10}%` }" />
            </span>
            <strong class="peek-dim-val">{{ row[d.key] }}</strong>
          </div>
        </div>

        <p v-if="summary" class="peek-summary">{{ summary }}</p>

        <p class="peek-marks">
          <span v-if="mark().favorite" class="peek-chip fav">★ 收藏</span>
          <span v-if="watchState()" class="peek-chip">{{ watchState() }}</span>
          <span v-if="note()" class="peek-note">{{ note() }}</span>
          <span v-if="!mark().favorite && !watchState() && !note()" class="peek-empty">
            还没有标记
          </span>
        </p>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.peek-card {
  position: fixed;
  z-index: calc(var(--z-tip) + 10);
  width: min(300px, calc(100vw - 24px));
  padding: 14px 15px 13px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 96%, transparent);
  backdrop-filter: blur(10px);
  box-shadow: var(--shadow-lift);
  pointer-events: auto;
}

.peek-close {
  position: absolute;
  top: 8px;
  right: 8px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  color: var(--ink-soft);
}
.peek-close:hover {
  color: var(--accent);
  background: var(--bg-soft);
}

.peek-pin {
  position: absolute;
  top: 11px;
  right: 36px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 9px;
  color: var(--accent);
  opacity: 0.85;
}

.peek-top {
  display: flex;
  gap: 12px;
  padding-right: 20px;
}

.peek-cover {
  width: 62px;
  height: 88px;
  flex: 0 0 auto;
  border-radius: 7px;
  overflow: hidden;
  background: var(--bg-soft);
  display: grid;
  place-items: center;
}
.peek-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.peek-cover-empty {
  color: var(--ink-soft);
  opacity: 0.3;
}

.peek-head {
  min-width: 0;
}
.peek-kicker {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-bottom: 5px;
}
.peek-rank,
.peek-year,
.peek-medium {
  padding: 1px 6px;
  border-radius: 4px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--ink-soft);
  background: var(--bg-soft);
}
.peek-rank {
  color: var(--accent);
  background: var(--accent-soft);
}
.peek-medium {
  color: var(--medium);
  background: color-mix(in srgb, var(--medium) 14%, transparent);
}
.peek-name {
  font-family: var(--font-display);
  font-size: 16px;
  line-height: 1.3;
  margin-bottom: 4px;
}
.peek-score {
  font-size: 11px;
  color: var(--ink-soft);
}
.peek-score strong {
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--accent);
}

.peek-dims {
  display: grid;
  gap: 4px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
}
.peek-dim {
  display: grid;
  grid-template-columns: 26px minmax(0, 1fr) 20px;
  align-items: center;
  gap: 7px;
}
.peek-dim-label {
  font-size: 10px;
  color: var(--ink-soft);
}
.peek-dim-track {
  height: 4px;
  border-radius: 3px;
  background: var(--bg-soft);
  overflow: hidden;
}
.peek-dim-fill {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: var(--accent);
  opacity: 0.75;
}
.peek-dim-val {
  font-family: var(--font-mono);
  font-size: 10px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.peek-summary {
  margin-top: 10px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.peek-marks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
}
.peek-chip {
  padding: 2px 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  font-size: 10px;
  color: var(--ink-soft);
}
.peek-chip.fav {
  color: var(--accent);
  border-color: var(--accent);
}
.peek-note {
  font-size: 10.5px;
  color: var(--ink-soft);
}
.peek-empty {
  font-size: 10.5px;
  color: var(--ink-soft);
  opacity: 0.6;
}

.peek-enter-active,
.peek-leave-active {
  transition:
    opacity var(--t-fast) var(--ease-out),
    transform var(--t-fast) var(--ease-out);
}
.peek-enter-from,
.peek-leave-to {
  opacity: 0;
  transform: translateY(6px) scale(0.98);
}

@media (prefers-reduced-motion: reduce) {
  .peek-enter-active,
  .peek-leave-active {
    transition: none;
  }
}
[data-motion='off'] .peek-enter-active,
[data-motion='off'] .peek-leave-active {
  transition: none;
}
</style>
