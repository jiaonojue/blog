<script setup lang="ts">
/**
 * 文章内嵌番剧卡片（:::anime <id>）。
 * 客户端按 id 拉取 items/{id}.json，展示封面、基础信息、评分徽章与直达链接。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { ArrowUpRight, Film, Star } from '@lucide/vue'
import { loadAnimeItem, scoreTo10 } from '@/composables/useAnimeChronicle'
import { withBase } from '@/composables/useContent'
import { STATUS_LABEL, type AnimeItem } from '@/types/anime'

const props = defineProps<{ id: string }>()

const item = ref<AnimeItem | null>(null)
const loading = ref(true)
const error = ref(false)

async function fetchItem(id: string): Promise<void> {
  loading.value = true
  error.value = false
  item.value = null
  try {
    item.value = await loadAnimeItem(id)
  } catch {
    error.value = true
  } finally {
    loading.value = false
  }
}

onMounted(() => void fetchItem(props.id))
watch(
  () => props.id,
  (next) => void fetchItem(next),
)

const score10 = computed(() =>
  item.value?.ratings ? scoreTo10(item.value.ratings.score).toFixed(1) : null,
)
</script>

<template>
  <aside class="embed-anime" :aria-label="item ? `番剧卡片：${item.title}` : '番剧卡片'">
    <div v-if="loading" class="embed-state">正在调取番剧档案（{{ id }}）…</div>

    <div v-else-if="error || !item" class="embed-state is-error">
      <Film :size="15" :stroke-width="1.9" aria-hidden="true" />
      <span>未找到番剧 ID「{{ id }}」，请确认年表编号是否正确。</span>
    </div>

    <RouterLink v-else :to="`/anime/${item.id}`" class="embed-card" data-cursor="open">
      <div class="embed-cover">
        <img
          :src="withBase(item.cover)"
          :alt="`${item.title} 封面`"
          width="112"
          height="160"
          loading="lazy"
          decoding="async"
        />
      </div>

      <div class="embed-body">
        <div class="embed-head">
          <span class="embed-kicker">
            <Film :size="12" :stroke-width="2" aria-hidden="true" />
            动漫年表 · {{ item.year }}
          </span>
          <span v-if="score10" class="embed-score">
            <Star :size="11" :stroke-width="2.2" aria-hidden="true" />
            {{ score10 }} / 10
          </span>
        </div>

        <h4 class="embed-title">{{ item.title }}</h4>
        <p v-if="item.originalTitle" class="embed-orig">{{ item.originalTitle }}</p>

        <div class="embed-meta">
          <span class="embed-chip">{{ STATUS_LABEL[item.status] ?? item.status }}</span>
          <span v-if="item.studio" class="embed-chip">{{ item.studio }}</span>
          <span v-for="tag in item.tags.slice(0, 3)" :key="tag" class="embed-chip is-tag">
            {{ tag }}
          </span>
        </div>

        <p v-if="item.summary" class="embed-summary">{{ item.summary }}</p>

        <span class="embed-link">
          查看作品档案
          <ArrowUpRight :size="13" :stroke-width="2" aria-hidden="true" />
        </span>
      </div>
    </RouterLink>
  </aside>
</template>

<style scoped>
.embed-anime {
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

.embed-card {
  display: grid;
  grid-template-columns: 104px minmax(0, 1fr);
  gap: 16px;
  padding: 14px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow);
  text-decoration: none;
  color: inherit;
  transition:
    border-color 0.2s var(--ease-out),
    transform 0.2s var(--ease-out),
    box-shadow 0.2s var(--ease-out);
}

.embed-card:hover {
  border-color: var(--accent);
  transform: translateY(-2px);
  box-shadow: var(--shadow-lift);
}

.embed-cover {
  border-radius: calc(var(--r-card) - 4px);
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  aspect-ratio: 7 / 10;
  align-self: start;
}

.embed-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.embed-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.embed-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.embed-kicker {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--local-ink);
  letter-spacing: 0.04em;
}

.embed-score {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 700;
}

.embed-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 18px;
  line-height: 1.3;
  color: var(--ink);
}

.embed-orig {
  margin: 0;
  font-size: 12px;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.embed-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}

.embed-chip {
  padding: 1px 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  font-size: 11px;
  color: var(--ink-soft);
}

.embed-chip.is-tag {
  border-style: dashed;
}

.embed-summary {
  margin: 2px 0 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.embed-link {
  margin-top: auto;
  padding-top: 4px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  color: var(--accent);
  font-weight: 600;
}

@media (max-width: 560px) {
  .embed-card {
    grid-template-columns: 78px minmax(0, 1fr);
    gap: 12px;
    padding: 12px;
  }

  .embed-title {
    font-size: 16px;
  }
}
</style>
