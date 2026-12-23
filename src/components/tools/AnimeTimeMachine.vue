<script setup lang="ts">
/**
 * F3 · 新番时空机 · 那年的电视指南。
 *
 * 拨动 1995–2026 年份刻度，按需调用 loadYear(year) 把那一年排版成
 * 复古新番特刊杂志（当季代表、活跃制作社、题材热度），支持勾选
 * 「穿越回那年最先追的 3 部」并一键加入 B4 追番清单。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { ArrowUpRight, BookmarkPlus, Check, Clock, Sparkles, Tv } from '@lucide/vue'
import { loadYear } from '@/composables/useAnimeChronicle'
import { useBangumiSync } from '@/composables/useBangumiSync'
import { unlockStamp } from '@/composables/useStampBook'
import { withBase } from '@/composables/useContent'
import type { AnimeCard } from '@/types/anime'

const ERA_PRESETS = [
  { year: 2006, note: '凉宫 / 鲁路修' },
  { year: 2011, note: '小圆 / 石头门' },
  { year: 2016, note: '黄金入坑年' },
  { year: 2018, note: '佳作井喷' },
  { year: 2022, note: '孤独摇滚年' },
  { year: 2025, note: '近年新番' },
] as const

const { upsertEntry } = useBangumiSync()

const year = ref(2016)
const items = ref<AnimeCard[]>([])
const loading = ref(true)
const selectedTag = ref('')
const picks = ref<AnimeCard[]>([])
const addedNotice = ref('')

async function jumpToYear(y: number): Promise<void> {
  year.value = Math.max(1995, Math.min(2026, y))
  selectedTag.value = ''
  picks.value = []
  addedNotice.value = ''
  loading.value = true
  try {
    const list = await loadYear(year.value)
    // 有站主评分的作品置顶展示，更有“当年特刊推荐”的味道
    items.value = [...list].sort(
      (a, b) =>
        (b.score10 ?? -1) - (a.score10 ?? -1) || Number(b.hasRatings) - Number(a.hasRatings),
    )
  } catch {
    items.value = []
  } finally {
    loading.value = false
  }
}

watch(year, (next, prev) => {
  if (next !== prev) void jumpToYear(next)
})

const ratedCount = computed(() => items.value.filter((x) => x.score10 !== undefined).length)

const topStudios = computed(() => {
  const map = new Map<string, number>()
  for (const x of items.value) {
    if (!x.studio) continue
    map.set(x.studio, (map.get(x.studio) ?? 0) + 1)
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, count]) => ({ name, count }))
})

const topTags = computed(() => {
  const map = new Map<string, number>()
  for (const x of items.value) {
    for (const t of x.tags) map.set(t, (map.get(t) ?? 0) + 1)
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([tag, count]) => ({ tag, count }))
})

const visibleItems = computed(() => {
  const base = selectedTag.value
    ? items.value.filter((x) => x.tags.includes(selectedTag.value))
    : items.value
  return base.slice(0, 48)
})

function isPicked(id: string): boolean {
  return picks.value.some((p) => p.id === id)
}

function togglePick(card: AnimeCard): void {
  if (isPicked(card.id)) {
    picks.value = picks.value.filter((p) => p.id !== card.id)
    return
  }
  if (picks.value.length >= 3) {
    picks.value = [...picks.value.slice(1), card]
  } else {
    picks.value = [...picks.value, card]
  }
  if (picks.value.length >= 1) unlockStamp('time-travel')
}

function addPicksToWatchlist(): void {
  if (!picks.value.length) return
  for (const c of picks.value) {
    upsertEntry({
      id: c.id,
      title: c.title,
      originalTitle: c.originalTitle,
      cover: c.cover,
      year: c.year,
      type: 1,
    })
  }
  addedNotice.value = `已把 ${picks.value.length} 部穿越心愿加入你的「想看」追番清单！`
  unlockStamp('time-travel')
}

onMounted(() => void jumpToYear(year.value))
</script>

<template>
  <div class="tm-wrap">
    <!-- 时空拨盘 -->
    <section class="tm-dial">
      <div class="dial-head">
        <div>
          <span class="tm-kicker">
            <Clock :size="12" aria-hidden="true" />
            ANIME TIME MACHINE · ISSUE VOL.{{ year }}
          </span>
          <h3 class="tm-title">{{ year }} 年 · 那年的新番特刊</h3>
        </div>
        <div class="dial-presets">
          <button
            v-for="p in ERA_PRESETS"
            :key="p.year"
            type="button"
            class="era-chip"
            :class="{ active: year === p.year }"
            @click="year = p.year"
          >
            <strong>{{ p.year }}</strong>
            <span>{{ p.note }}</span>
          </button>
        </div>
      </div>

      <div class="dial-slider-row">
        <span class="slider-end">1995</span>
        <input
          v-model.number="year"
          type="range"
          min="1995"
          max="2026"
          step="1"
          class="year-range"
          aria-label="选择穿越年份"
        />
        <span class="slider-end">2026</span>
      </div>
    </section>

    <p v-if="loading" class="tm-state">正在调阅 {{ year }} 年的电视指南胶片……</p>

    <template v-else>
      <!-- 当年刊头数据概览 -->
      <section class="issue-summary">
        <div class="sum-card">
          <span class="sum-label">当年收录新番</span>
          <strong class="sum-val">
            {{ items.length }}
            <small>部</small>
          </strong>
          <span class="sum-sub">其中站主已精评 {{ ratedCount }} 部</span>
        </div>

        <div class="sum-card">
          <span class="sum-label">当年最活跃制作社</span>
          <div class="studio-chips">
            <span v-for="s in topStudios" :key="s.name" class="mini-chip">
              {{ s.name }}
              <em>×{{ s.count }}</em>
            </span>
          </div>
        </div>

        <div class="sum-card">
          <span class="sum-label">当年热门题材（点击筛选）</span>
          <div class="tag-chips">
            <button
              type="button"
              class="tag-btn"
              :class="{ active: selectedTag === '' }"
              @click="selectedTag = ''"
            >
              全部
            </button>
            <button
              v-for="t in topTags"
              :key="t.tag"
              type="button"
              class="tag-btn"
              :class="{ active: selectedTag === t.tag }"
              @click="selectedTag = selectedTag === t.tag ? '' : t.tag"
            >
              {{ t.tag }} ({{ t.count }})
            </button>
          </div>
        </div>
      </section>

      <!-- 穿越三选心愿条 -->
      <section class="capsule-bar" aria-label="穿越三选心愿单">
        <div class="capsule-info">
          <Sparkles :size="15" aria-hidden="true" />
          <div>
            <strong>如果明天穿越回 {{ year }} 年，你会先追哪 3 部？</strong>
            <span v-if="!picks.length">点击下方任意作品的「穿越先追」即可装进时间胶囊。</span>
            <span v-else>已选：{{ picks.map((p) => `《${p.title}》`).join(' · ') }}</span>
          </div>
        </div>
        <button
          type="button"
          class="capsule-btn"
          :disabled="!picks.length"
          @click="addPicksToWatchlist"
        >
          <BookmarkPlus :size="14" aria-hidden="true" />
          装入追番「想看」({{ picks.length }}/3)
        </button>
      </section>

      <p v-if="addedNotice" class="added-tip">{{ addedNotice }}</p>

      <!-- 当年新番特刊陈列 -->
      <div v-if="visibleItems.length" class="mag-grid">
        <article
          v-for="card in visibleItems"
          :key="card.id"
          class="mag-card"
          :class="{ 'is-picked': isPicked(card.id) }"
        >
          <RouterLink :to="`/anime/${card.id}`" class="mag-cover">
            <img :src="withBase(card.cover)" :alt="card.title" loading="lazy" decoding="async" />
            <span v-if="card.score10 !== undefined" class="mag-score">
              {{ card.score10.toFixed(1) }}
            </span>
          </RouterLink>

          <div class="mag-body">
            <div class="mag-top">
              <RouterLink :to="`/anime/${card.id}`" class="mag-title">
                {{ card.title }}
                <ArrowUpRight :size="12" aria-hidden="true" />
              </RouterLink>
              <span class="mag-meta">
                <Tv :size="11" aria-hidden="true" />
                {{ card.studio || '独立制作' }}
              </span>
            </div>

            <p class="mag-sum">{{ card.summary || '暂无简介，点击查看详情档案。' }}</p>

            <div class="mag-foot">
              <div class="mag-tags">
                <span v-for="t in card.tags.slice(0, 2)" :key="t">{{ t }}</span>
              </div>
              <button
                type="button"
                class="pick-btn"
                :class="{ active: isPicked(card.id) }"
                @click="togglePick(card)"
              >
                <Check v-if="isPicked(card.id)" :size="12" aria-hidden="true" />
                {{ isPicked(card.id) ? '已选定' : '穿越先追' }}
              </button>
            </div>
          </div>
        </article>
      </div>
      <p v-else class="tm-state">该年份下暂无符合条件的作品。</p>
    </template>
  </div>
</template>

<style scoped>
.tm-wrap {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.tm-state {
  padding: 36px 16px;
  text-align: center;
  font-size: 13.5px;
  color: var(--ink-soft);
}

.tm-dial {
  padding: 16px 18px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.dial-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.tm-kicker {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.06em;
  color: var(--local-ink);
}

.tm-title {
  margin: 4px 0 0;
  font-family: var(--font-display);
  font-size: 22px;
  color: var(--ink);
}

.dial-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.era-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 11.5px;
  cursor: pointer;
}

.era-chip strong {
  font-family: var(--font-mono);
  color: var(--ink);
}

.era-chip.active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}

.era-chip.active strong {
  color: var(--accent-ink);
}

.dial-slider-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.slider-end {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink-soft);
}

.year-range {
  flex: 1;
  accent-color: var(--accent);
}

.issue-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
}

.sum-card {
  padding: 13px 15px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sum-label {
  font-size: 11.5px;
  color: var(--ink-soft);
}

.sum-val {
  font-family: var(--font-display);
  font-size: 28px;
  color: var(--ink);
  line-height: 1;
}

.sum-val small {
  font-family: var(--font-body);
  font-size: 13px;
  color: var(--ink-soft);
}

.sum-sub {
  font-size: 12px;
  color: var(--local-ink);
}

.studio-chips,
.tag-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.mini-chip {
  padding: 2px 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  font-size: 11.5px;
  color: var(--ink);
}

.mini-chip em {
  font-style: normal;
  font-family: var(--font-mono);
  color: var(--accent);
}

.tag-btn {
  padding: 3px 9px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 11.5px;
  cursor: pointer;
}

.tag-btn.active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}

.capsule-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 15px;
  border-radius: var(--r-input);
  border: 1px dashed color-mix(in srgb, var(--accent) 45%, var(--line));
  background: color-mix(in srgb, var(--accent) 7%, var(--surface));
}

.capsule-info {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--accent);
}

.capsule-info strong {
  display: block;
  font-size: 13.5px;
  color: var(--ink);
}

.capsule-info span {
  font-size: 12px;
  color: var(--ink-soft);
}

.capsule-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: var(--r-pill);
  border: 1px solid var(--accent);
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.capsule-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.added-tip {
  margin: 0;
  font-size: 12.5px;
  color: var(--local-ink);
}

.mag-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 14px;
}

.mag-card {
  display: grid;
  grid-template-columns: 86px minmax(0, 1fr);
  gap: 12px;
  padding: 11px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  transition: border-color var(--t-fast) var(--ease-out);
}

.mag-card.is-picked {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 22%, transparent);
}

.mag-cover {
  position: relative;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--line);
  aspect-ratio: 7 / 10;
  background: var(--surface);
}

.mag-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.mag-score {
  position: absolute;
  bottom: 5px;
  right: 5px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: var(--accent);
  color: var(--accent-ink);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 700;
}

.mag-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mag-title {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
  text-decoration: none;
  line-height: 1.3;
}

.mag-title:hover {
  color: var(--accent);
}

.mag-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.mag-sum {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.mag-foot {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.mag-tags {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

.mag-tags span {
  padding: 1px 6px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  font-size: 10.5px;
  color: var(--ink-soft);
}

.pick-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 9px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 11.5px;
  cursor: pointer;
  flex-shrink: 0;
}

.pick-btn:hover,
.pick-btn.active {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--accent-ink);
}
</style>
