<script setup lang="ts">
/**
 * 动漫年表 · 作品详情页（/anime/:id）。
 *
 * 【数据从哪来】
 *   items/{id}.json —— 主数据源本身。构建期 vite-ssg 会把每个 id
 *   预渲染成静态页（见 vite.config.ts 的 includedRoutes），但简介这些
 *   运行时才补的字段走客户端 fetch（onMounted），所以预渲染输出里
 *   是骨架，水合后填上。这与评分表组件的取数方式一致。
 *
 * 【评分雷达】
 *   只有站主评过的作品（迁移自评分表）才有 ratings，复用评分表的
 *   手写 SVG 雷达（AnimeRadar），喂一个 AnimeRow 形状进去。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useHead } from '@unhead/vue'
import { site } from '@/data/site.config'
import { loadAnimeItem } from '@/composables/useAnimeChronicle'
import { withBase } from '@/composables/useContent'
import { STATUS_LABEL, type AnimeItem } from '@/types/anime'
import type { AnimeRow } from '@/composables/useAnimeLibrary'
import AnimeRadar from '@/components/tools/AnimeRadar.vue'
import BackButton from '@/components/ui/BackButton.vue'
import TapeLabel from '@/components/ui/TapeLabel.vue'

const route = useRoute()

const item = ref<AnimeItem | null>(null)
const loading = ref(true)
const error = ref(false)

/* SEO 用响应式 useHead 而不是 useSeo：详情页的标题/描述要等数据到了才有，
 * 而 useSeo 里的 useRoute()/useHead() 必须在 setup 同步上下文里调用，
 * 放进 Promise.then 会拿不到组件实例直接抛错。 */
const seoTitle = computed(() =>
  item.value ? `${item.value.title} · 动漫年表 · ${site.title}` : `动漫年表 · ${site.title}`,
)
const seoDesc = computed(() => {
  const text = item.value?.summary || '按年份浏览全站动漫 IP 资料库，附站主评分与简介。'
  // 与构建后写入的静态 meta 保持一致：description 控制在 160 字以内
  return text.length > 160 ? text.slice(0, 160) : text
})

useHead({
  // 详情页单独用 useHead，htmlAttrs 也要自己写：不写的话 unhead 默认输出 en，
  // 9312 个详情页会被搜索引擎当成英文页（构建后的静态补写见 scripts/postbuild.mjs）
  htmlAttrs: { lang: 'zh-CN' },
  title: () => seoTitle.value,
  meta: [
    { name: 'description', content: () => seoDesc.value },
    { property: 'og:title', content: () => seoTitle.value },
    { property: 'og:description', content: () => seoDesc.value },
  ],
})

function fetchItem(id: string) {
  loading.value = true
  error.value = false
  item.value = null
  loadAnimeItem(id)
    .then((data) => {
      item.value = data
    })
    .catch(() => {
      // 查无此 id：显示明确提示，而不是留一面白墙
      error.value = true
    })
    .finally(() => {
      loading.value = false
    })
}

onMounted(() => fetchItem(String(route.params.id)))

watch(
  () => route.params.id,
  (next) => {
    if (next && route.name === 'anime-item') fetchItem(String(next))
  },
)

/** 雷达要的 AnimeRow 形状：六维 + 总分，直接喂给评分表的手写 SVG */
const radarRow = computed<AnimeRow | null>(() => {
  const r = item.value?.ratings
  if (!r) return null
  return {
    name: item.value?.title ?? '',
    status: '',
    art: r.art,
    sound: r.sound,
    char: r.char,
    logic: r.logic,
    plot: r.plot,
    theme: r.theme,
    taste: r.taste,
    score: r.score,
  }
})

const score10 = computed(() =>
  item.value?.ratings ? (Math.round((item.value.ratings.score / 1800) * 10) / 10).toFixed(1) : null,
)
</script>

<template>
  <div class="container item-page">
    <BackButton label="回年表" fallback="/anime" />

    <p v-if="loading" class="item-state">正在调资料……</p>
    <p v-else-if="error" class="item-state">没有这部作品的资料（可能还没入库）。</p>

    <article v-else-if="item" class="item-layout">
      <!-- 封面 -->
      <div class="item-cover">
        <img
          :src="withBase(item.cover)"
          :alt="`${item.title} 的封面`"
          width="300"
          height="450"
          loading="eager"
          decoding="async"
        />
      </div>

      <!-- 信息 -->
      <div class="item-main">
        <header class="item-head">
          <TapeLabel>{{ item.year }}</TapeLabel>
          <h1 data-vt-dst class="item-title t-display">{{ item.title }}</h1>
          <p v-if="item.originalTitle" class="item-original">{{ item.originalTitle }}</p>
          <p v-if="item.aliases?.length" class="item-aliases">
            别名：{{ item.aliases.join(' · ') }}
          </p>
        </header>

        <div class="item-meta">
          <span class="meta-chip" :class="{ upcoming: item.status === 'upcoming' }">
            {{ STATUS_LABEL[item.status] ?? item.status }}
          </span>
          <span class="meta-chip">{{ item.year }}</span>
          <span v-if="item.studio" class="meta-chip">{{ item.studio }}</span>
          <span v-for="t in item.tags" :key="t" class="meta-chip meta-tag">{{ t }}</span>
        </div>

        <p class="item-summary">{{ item.summary }}</p>

        <p v-if="item.introduction" class="item-intro">{{ item.introduction }}</p>
        <p v-else class="item-intro item-intro--empty">详细介绍还没有写——年表在慢慢补。</p>

        <p v-if="item.note" class="item-note">{{ item.note }}</p>
      </div>

      <!-- 评分雷达（只有站主评过的作品才有） -->
      <aside v-if="radarRow" class="item-radar">
        <p class="radar-kicker">站主评分</p>
        <AnimeRadar :row="radarRow" full :size="220" />
        <p class="radar-score">
          <strong>{{ score10 }}</strong>
          <span>/ 10</span>
        </p>
        <p class="radar-hint">七维口径见工具箱的番剧评分表。</p>
      </aside>
    </article>
  </div>
</template>

<style scoped>
.item-page {
  padding-top: 24px;
}

.item-state {
  margin-top: 40px;
  text-align: center;
  font-size: 14px;
  color: var(--ink-soft);
}

.item-layout {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr) auto;
  gap: 36px;
  margin-top: 26px;
}

/* ── 封面 ───────────────────────────────────────────────── */
.item-cover {
  align-self: start;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  border-radius: 14px;
  background: var(--bg-soft);
  box-shadow: 0 12px 32px color-mix(in srgb, var(--ink) 14%, transparent);
}

.item-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* ── 信息 ───────────────────────────────────────────────── */
.item-title {
  margin-top: 12px;
  font-size: clamp(1.6rem, 3vw, 2.1rem);
}

.item-original {
  margin-top: 6px;
  font-size: 13.5px;
  color: var(--ink-soft);
}

.item-aliases {
  margin-top: 4px;
  font-size: 12px;
  color: var(--ink-soft);
  opacity: 0.85;
}

.item-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 16px;
}

.meta-chip {
  padding: 3px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
}

.meta-chip.upcoming {
  border-style: dashed;
  color: var(--accent);
  border-color: var(--accent);
}

.meta-tag {
  background: var(--bg-soft);
  border-color: transparent;
}

.item-summary {
  margin-top: 20px;
  font-size: 14px;
  line-height: 1.85;
}

.item-intro {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px dashed var(--line);
  font-size: 14px;
  line-height: 1.95;
  color: var(--ink);
}

.item-intro--empty {
  color: var(--ink-soft);
  font-size: 13px;
}

.item-note {
  margin-top: 14px;
  padding: 10px 14px;
  border-radius: var(--r-input);
  background: var(--bg-soft);
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--ink-soft);
}

/* ── 雷达 ───────────────────────────────────────────────── */
.item-radar {
  align-self: start;
  position: sticky;
  top: 96px;
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: var(--r-input);
  background: var(--surface);
}

.radar-kicker {
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--ink-soft);
}

.radar-score {
  margin-top: 8px;
  font-family: var(--font-mono);
  text-align: center;
}

.radar-score strong {
  font-size: 22px;
  color: var(--accent);
}

.radar-score span {
  font-size: 11px;
  color: var(--ink-soft);
}

.radar-hint {
  margin-top: 8px;
  font-size: 11px;
  color: var(--ink-soft);
  opacity: 0.8;
}

@media (max-width: 1099px) {
  .item-layout {
    grid-template-columns: 200px minmax(0, 1fr);
  }

  .item-radar {
    grid-column: 1 / -1;
    position: static;
    max-width: 380px;
  }
}

@media (max-width: 699px) {
  .item-layout {
    grid-template-columns: 1fr;
  }

  .item-cover {
    max-width: 220px;
  }
}
</style>
