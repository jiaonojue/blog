<script setup lang="ts">
/**
 * 番剧详情弹窗 —— 点卡片/时间轴色块后展开。
 *
 * 内容：完整六维雷达 + 七项分数 + 本地标记（收藏 / 未看 / 忘了 / 备注）。
 * 用 <Teleport to="body"> 挂到 body，避免被工具箱卡层的 overflow 裁掉。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { X, ImageOff } from '@lucide/vue'
import AnimeRadar from '@/components/tools/AnimeRadar.vue'
import {
  DIMENSIONS,
  getMark,
  mediaOf,
  mediumColor,
  noteOf,
  rankMap,
  setMark,
  watchOf,
  withBase,
  type AnimeRow,
  type WatchStatus,
} from '@/composables/useAnimeLibrary'

const props = defineProps<{
  row: AnimeRow | null
  allRows: AnimeRow[]
  brokenCovers: Set<string>
}>()

const emit = defineEmits<{ close: [] }>()

const WATCH_OPTIONS: { value: WatchStatus; label: string }[] = [
  { value: '未看', label: '未看' },
  { value: '未完', label: '未完' },
  { value: '忘了', label: '忘了' },
  { value: '收藏', label: '收藏' },
  { value: '云', label: '云' },
]

const rank = computed(() => (props.row ? rankMap(props.allRows).get(props.row.name) : undefined))
const mark = computed(() => (props.row ? getMark(props.row.name) : {}))
const currentWatch = computed(() => (props.row ? watchOf(props.row) : ''))
const note = computed(() => (props.row ? noteOf(props.row) : ''))

const noteEditing = ref(false)
const noteDraft = ref('')
const noteEl = ref<HTMLTextAreaElement | null>(null)

function toggleFavorite(): void {
  if (!props.row) return
  setMark(props.row.name, { favorite: !mark.value.favorite })
}

function pickWatch(v: WatchStatus): void {
  if (!props.row) return
  // 再点一次已选中的状态 = 清除覆盖，回到底表值
  setMark(props.row.name, { watch: currentWatch.value === v ? '' : v })
}

async function startNote(): Promise<void> {
  noteDraft.value = note.value
  noteEditing.value = true
  await nextTick()
  noteEl.value?.focus()
}

function saveNote(): void {
  if (!props.row) return
  setMark(props.row.name, { note: noteDraft.value.trim() })
  noteEditing.value = false
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && props.row) emit('close')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))

// 换了一部作品时收起备注编辑
watch(
  () => props.row?.name,
  () => {
    noteEditing.value = false
  },
)
</script>

<template>
  <Teleport to="body">
    <Transition name="detail">
      <div v-if="row" class="detail-backdrop" @click.self="emit('close')">
        <div class="detail-card" role="dialog" aria-modal="true" :aria-label="`${row.name} 的详情`">
          <button class="detail-close" type="button" aria-label="关闭详情" @click="emit('close')">
            <X :size="18" :stroke-width="1.8" />
          </button>

          <div class="detail-top">
            <div class="detail-cover">
              <img
                v-if="row.cover && !brokenCovers.has(row.name)"
                :src="withBase(row.cover)"
                :alt="`${row.name} 封面`"
                referrerpolicy="no-referrer"
              />
              <span v-else class="detail-cover-empty" aria-hidden="true">
                <ImageOff :size="28" :stroke-width="1.4" />
              </span>
            </div>

            <div class="detail-head">
              <p class="detail-kicker">
                <span v-if="rank" class="detail-rank">RANK #{{ rank }}</span>
                <span v-if="row.year" class="detail-year">{{ row.year }}</span>
                <span
                  v-for="m in mediaOf(row.status)"
                  :key="m"
                  class="detail-medium"
                  :style="{ '--medium': mediumColor(m) }"
                >
                  {{ m }}
                </span>
              </p>
              <h2 class="detail-name">{{ row.name }}</h2>
              <p class="detail-score">
                总分
                <strong>{{ row.score.toFixed(0) }}</strong>
                <span class="detail-divider">·</span>
                喜好
                <strong>{{ row.taste.toFixed(1) }}</strong>
              </p>
            </div>
          </div>

          <div class="detail-middle">
            <div class="detail-radar-wrap">
              <AnimeRadar :row="row" :size="200" full />
            </div>

            <div class="detail-dims">
              <div v-for="d in DIMENSIONS" :key="d.key" class="detail-dim">
                <span class="detail-dim-label">{{ d.label }}</span>
                <span class="detail-dim-track">
                  <span class="detail-dim-fill" :style="{ width: `${row[d.key] * 10}%` }" />
                </span>
                <strong class="detail-dim-val">{{ row[d.key] }}</strong>
              </div>
            </div>
          </div>

          <div class="detail-marks">
            <p class="marks-label">
              我的标记
              <small>只存在这台电脑</small>
            </p>
            <div class="marks-row">
              <button
                type="button"
                class="mark-chip fav"
                :class="{ active: mark.favorite }"
                @click="toggleFavorite"
              >
                ★ {{ mark.favorite ? '已收藏' : '收藏' }}
              </button>
              <button
                v-for="o in WATCH_OPTIONS"
                :key="o.value"
                type="button"
                class="mark-chip"
                :class="{ active: currentWatch === o.value }"
                @click="pickWatch(o.value)"
              >
                {{ o.label }}
              </button>
            </div>

            <div class="note-row">
              <span class="note-label">备注</span>
              <template v-if="noteEditing">
                <textarea
                  ref="noteEl"
                  v-model="noteDraft"
                  class="note-input"
                  rows="2"
                  placeholder="写点什么…"
                  @keydown.ctrl.enter="saveNote"
                />
                <button type="button" class="note-save" @click="saveNote">保存</button>
              </template>
              <template v-else>
                <button type="button" class="note-text" @click="startNote">
                  {{ note || '点这里写一句备注…' }}
                </button>
              </template>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.detail-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--z-drawer);
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgb(0 0 0 / 48%);
  backdrop-filter: blur(4px);
}

.detail-card {
  position: relative;
  width: min(620px, 100%);
  max-height: min(88dvh, 760px);
  overflow-y: auto;
  padding: 26px 28px 24px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-lift);
}

.detail-close {
  position: absolute;
  top: 14px;
  right: 14px;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  color: var(--ink-soft);
  transition: color var(--t-fast) var(--ease-out);
}

.detail-close:hover {
  color: var(--accent);
}

.detail-top {
  display: flex;
  gap: 18px;
  align-items: flex-start;
  padding-right: 30px;
}

.detail-cover {
  width: 96px;
  height: 132px;
  flex: 0 0 auto;
  border-radius: 10px;
  overflow: hidden;
  background: var(--bg-soft);
  display: grid;
  place-items: center;
}

.detail-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.detail-cover-empty {
  color: var(--ink-soft);
  opacity: 0.3;
}

.detail-head {
  min-width: 0;
}

.detail-kicker {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.detail-rank,
.detail-year,
.detail-medium {
  padding: 2px 7px;
  border-radius: 4px;
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink-soft);
  background: var(--bg-soft);
}

.detail-rank {
  color: var(--accent);
  background: var(--accent-soft);
}

.detail-medium {
  background: color-mix(in srgb, var(--medium) 14%, transparent);
  color: var(--medium);
}

.detail-name {
  font-family: var(--font-display);
  font-size: 22px;
  line-height: 1.3;
  margin-bottom: 8px;
}

.detail-score {
  font-size: 12px;
  color: var(--ink-soft);
}

.detail-score strong {
  font-family: var(--font-mono);
  font-size: 16px;
  color: var(--accent);
}

.detail-divider {
  margin: 0 6px;
  opacity: 0.5;
}

.detail-middle {
  display: grid;
  grid-template-columns: 210px minmax(0, 1fr);
  gap: 16px;
  align-items: center;
  margin: 22px 0;
  padding: 18px 0;
  border-top: 1px dashed var(--line);
  border-bottom: 1px dashed var(--line);
}

@media (max-width: 560px) {
  .detail-middle {
    grid-template-columns: 1fr;
    justify-items: center;
  }
  .detail-dims {
    width: 100%;
  }
}

.detail-radar-wrap {
  display: grid;
  place-items: center;
}

.detail-dims {
  display: grid;
  gap: 7px;
}

.detail-dim {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) 26px;
  align-items: center;
  gap: 8px;
}

.detail-dim-label {
  font-size: 11px;
  color: var(--ink-soft);
}

.detail-dim-track {
  height: 5px;
  border-radius: 3px;
  background: var(--bg-soft);
  overflow: hidden;
}

.detail-dim-fill {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: var(--accent);
  opacity: 0.75;
}

.detail-dim-val {
  font-family: var(--font-mono);
  font-size: 11px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.detail-marks {
  display: grid;
  gap: 10px;
}

.marks-label {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
  letter-spacing: 0.06em;
}

.marks-label small {
  margin-left: 6px;
  opacity: 0.7;
  letter-spacing: 0;
}

.marks-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.mark-chip {
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink-soft);
  font-size: 11.5px;
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.mark-chip:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.mark-chip.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.mark-chip.fav.active {
  color: #9a6a00;
  background: #fff2c2;
  border-color: #e8c96a;
}

[data-theme='neon'] .mark-chip.fav.active {
  background: #2e2410;
  color: #ffd166;
  border-color: #8a6a00;
}

.note-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.note-label {
  flex: 0 0 auto;
  padding-top: 4px;
  font-size: 11px;
  color: var(--ink-soft);
}

.note-text {
  flex: 1;
  padding: 5px 8px;
  border-radius: var(--r-input);
  border: 1px dashed var(--line);
  text-align: left;
  font-size: 12px;
  color: var(--ink-soft);
}

.note-text:hover {
  border-color: var(--accent);
  color: var(--ink);
}

.note-input {
  flex: 1;
  padding: 6px 8px;
  border-radius: var(--r-input);
  border: 1px solid var(--accent);
  background: var(--bg);
  color: var(--ink);
  font-size: 12px;
  outline: none;
  resize: vertical;
}

.note-save {
  padding: 5px 12px;
  border-radius: var(--r-pill);
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 11.5px;
}

/* ── 弹窗进出 ───────────────────────────────────────────── */
.detail-enter-active,
.detail-leave-active {
  transition: opacity var(--t-base) var(--ease-out);
}

.detail-enter-active .detail-card,
.detail-leave-active .detail-card {
  transition:
    transform var(--t-base) var(--ease-spring),
    opacity var(--t-base) var(--ease-out);
}

.detail-enter-from,
.detail-leave-to {
  opacity: 0;
}

.detail-enter-from .detail-card,
.detail-leave-to .detail-card {
  opacity: 0;
  transform: translateY(12px) scale(0.97);
}

@media (prefers-reduced-motion: reduce) {
  .detail-enter-active,
  .detail-leave-active,
  .detail-enter-active .detail-card,
  .detail-leave-active .detail-card {
    transition: none;
  }
}
</style>
