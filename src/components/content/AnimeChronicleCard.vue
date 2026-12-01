<script setup lang="ts">
/**
 * 年表入口卡 —— 摸鱼分区里原「十佳」的栏目位。
 *
 * 【为什么是入口卡而不是塞进完整年表】
 *   年表的年份轴、筛选、分页都是"整页交互"，塞进附录一屏会很挤；
 *   这里只做三件事：给一句定位、随手翻几张封面、送你去 /anime。
 *   想认真逛，去独立页（导航栏也有入口）。
 *
 * 【预览从哪来】
 *   latest.json（年表首屏那批数据，加载一次 40 条），随机抽 6 张封面。
 *   每次进附录抽一次，同一批里点击直接跳详情页。
 */
import { onMounted, ref } from 'vue'
import { ArrowRight } from '@lucide/vue'
import { loadAnimeIndex, loadLatest } from '@/composables/useAnimeChronicle'
import { withBase } from '@/composables/useContent'
import type { AnimeCard, AnimeIndex } from '@/types/anime'

const index = ref<AnimeIndex | null>(null)
const picks = ref<AnimeCard[]>([])
const loading = ref(true)
let chroniclePrefetched = false

function prefetchChronicle() {
  if (chroniclePrefetched || typeof window === 'undefined') return
  chroniclePrefetched = true
  void import('@/pages/AnimeChronicle.vue')
  void loadLatest()
}

onMounted(async () => {
  try {
    const [idx, latest] = await Promise.all([loadAnimeIndex(), loadLatest()])
    index.value = idx
    // 随机抽 6 张当橱窗；洗牌后取头 6 个
    picks.value = [...latest].sort(() => Math.random() - 0.5).slice(0, 6)
  } catch {
    // 预览拉不到不拦着进年表——入口卡的核心是那个按钮
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="chron-card">
    <header>
      <p class="chron-kicker">chronicle</p>
      <h3 class="chron-title">动漫年表</h3>
      <p class="chron-sub">
        {{
          index
            ? `${index.years[0]?.year ?? 1995}—${index.years[index.years.length - 1]?.year ?? 2027} 的动漫 IP 资料库 · 收录 ${index.total} 部`
            : '1995—2027 的动漫 IP 资料库'
        }}
      </p>
    </header>

    <!-- 随机橱窗：每次进附录换一批 -->
    <div v-if="picks.length" class="chron-shelf">
      <RouterLink
        v-for="card in picks"
        :key="card.id"
        :to="`/anime/${card.id}`"
        class="shelf-item"
        :title="`${card.title}（${card.year}）`"
      >
        <img
          :src="withBase(card.cover)"
          :alt="card.title"
          width="300"
          height="450"
          loading="lazy"
          decoding="async"
        />
      </RouterLink>
    </div>
    <p v-else class="chron-state">{{ loading ? '正在取橱窗……' : '橱窗暂时空着。' }}</p>

    <RouterLink
      to="/anime"
      class="chron-enter"
      @mouseenter="prefetchChronicle"
      @focus="prefetchChronicle"
    >
      进入年表
      <ArrowRight :size="13" :stroke-width="2" aria-hidden="true" />
    </RouterLink>
  </div>
</template>

<style scoped>
.chron-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  height: 100%;
  max-width: 720px;
  margin-inline: auto;
  padding: 20px;
  border: 1px solid var(--line);
  border-radius: var(--r-card);
  background: var(--surface);
}

.chron-kicker {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--ink-soft);
}

.chron-title {
  margin-top: 2px;
  font-family: var(--font-display);
  font-size: 20px;
  line-height: 1.3;
}

.chron-sub {
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.chron-state {
  font-size: 12px;
  color: var(--ink-soft);
}

/* ── 橱窗：一排歪斜的封面，像书报架 ─────────────────────── */
.chron-shelf {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 12px;
  align-content: center;
}

.shelf-item {
  aspect-ratio: 2 / 3;
  overflow: hidden;
  border-radius: 8px;
  background: var(--bg-soft);
  transition:
    transform var(--t-fast) var(--ease-out),
    box-shadow var(--t-fast) var(--ease-out);
}

.shelf-item:nth-child(odd) {
  transform: rotate(-1.2deg);
}

.shelf-item:nth-child(even) {
  transform: rotate(1deg) translateY(4px);
}

.shelf-item:hover {
  transform: rotate(0deg) translateY(-4px);
  box-shadow: 0 8px 20px color-mix(in srgb, var(--ink) 18%, transparent);
}

.shelf-item img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.chron-enter {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  align-self: flex-start;
  min-height: 34px;
  padding: 0 14px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  font-size: 12.5px;
  color: var(--ink-soft);
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.chron-enter:hover {
  border-color: var(--accent);
  color: var(--accent);
}

@media (max-width: 899px) {
  .chron-shelf {
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
  }

  /* 手机上 6 张太多，第 4 张之后藏掉 */
  .shelf-item:nth-child(n + 4) {
    display: none;
  }
}
</style>
