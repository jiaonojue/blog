<script setup lang="ts">
/**
 * 建站教程 —— 一份能照着复现这个站的课表。
 *
 * 【为什么教程是文章而不是独立格式】
 *   教程本身就是长文：要目录、要代码高亮、要页边批注。
 *   这些文章详情页全都有了，所以教程只是"被 tutorialGroup 标记的文章"，
 *   这一页按组把它们排成课表，点进去还是熟悉的阅读页。
 *   写新教程 = 写一篇普通文章 + frontmatter 里加两个字段。
 *
 * 【内容从哪来】
 *   构建脚本把 frontmatter 里的 tutorialGroup / tutorialOrder 带进
 *   content.json，和文章同一条管线。没有单独的教程数据文件。
 */
import { computed } from 'vue'
import { posts } from '@/composables/useContent'
import { useSeo } from '@/composables/useSeo'
import TapeLabel from '@/components/ui/TapeLabel.vue'
import GlowTitle from '@/components/motion/GlowTitle.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import RevealOnScroll from '@/components/motion/RevealOnScroll.vue'

useSeo({
  title: '建站教程',
  description: '从空文件夹到上线，一步一步复现这个站。写给只会 Python 的人。',
})

/*
 * 组顺序：课表从「把站跑起来」开始，按学习路径排。
 * 前言里出现没登记过的组名时排在最后，不会丢。
 */
const GROUP_ORDER = ['起步', '写作与发布', '图片管道', '番剧数据', '加板块'] as const

/** 每组一句话的定位，写在组标题下面 */
const GROUP_DESC: Record<string, string> = {
  起步: '从空文件夹到能跑、能检查、能上线的站。',
  写作与发布: '日常往站上加内容的每一条路，包括电脑和手机上的编辑器。',
  图片管道: '从一张原图到页面上的封面，中间的每一步。',
  番剧数据: '九千多条番剧数据从哪来、放哪、怎么改。',
  加板块: '想给站点添一个新板块时，要动哪几个文件。',
}

/** 组里没写 tutorialOrder 的篇目按日期从老到新排：老文章当先修课 */
function inGroup(group: string) {
  return posts
    .filter((p) => p.tutorialGroup === group && !p.draft)
    .sort(
      (a, b) => (a.tutorialOrder ?? 999) - (b.tutorialOrder ?? 999) || a.date.localeCompare(b.date),
    )
}

/** 有教程的文章才显示这一页；组按课表顺序排 */
const groups = computed(() => {
  const seen = new Set<string>()
  for (const p of posts) if (p.tutorialGroup) seen.add(p.tutorialGroup)
  const ordered = [
    ...GROUP_ORDER.filter((g) => seen.has(g)),
    ...[...seen].filter((g) => !(GROUP_ORDER as readonly string[]).includes(g)),
  ]
  return ordered.map((name) => ({
    name,
    desc: GROUP_DESC[name] ?? '',
    items: inGroup(name).map((post, i) => ({ post, num: i + 1 })),
  }))
})

const total = computed(() => groups.value.reduce((n, g) => n + g.items.length, 0))
</script>

<template>
  <div class="container tutorials-page">
    <header class="page-head">
      <TapeLabel>课表 · tutorials</TapeLabel>
      <h1 data-vt-dst class="page-title t-display"><GlowTitle text="建站教程" /></h1>
      <p class="page-desc">
        这个站的每一块都是怎么搭出来的，按学习的顺序排成课表。 写给只会 Python
        的人：每个概念先给类比，再落到真实的文件。 全 {{ total }} 篇、{{ groups.length }}
        组，照着做就能复现。
      </p>
    </header>

    <EmptyState
      v-if="!groups.length"
      title="课表还空着"
      desc="给任意文章的 frontmatter 加一行 tutorialGroup: 起步，它就会出现在这里。"
    />

    <section v-for="group in groups" :key="group.name" class="t-group">
      <div class="t-group-head">
        <h2 class="t-group-name">{{ group.name }}</h2>
        <span class="t-group-count">{{ group.items.length }} 篇</span>
      </div>
      <p v-if="group.desc" class="t-group-desc">{{ group.desc }}</p>

      <div class="t-list">
        <RevealOnScroll
          v-for="entry in group.items"
          :key="entry.post.path"
          :delay="Math.min(entry.num * 40, 160)"
        >
          <RouterLink :to="entry.post.path" class="t-row">
            <span class="t-num" aria-hidden="true">{{ String(entry.num).padStart(2, '0') }}</span>
            <span class="t-main">
              <span class="t-title">
                {{ entry.post.title }}
                <span v-if="entry.post.sample" class="t-sample">SAMPLE</span>
              </span>
              <span class="t-summary">{{ entry.post.summary }}</span>
              <span class="t-meta">
                约 {{ entry.post.minutes }} 分钟
                <template v-if="entry.post.tags.length">
                  <span class="t-dot" aria-hidden="true">·</span>
                  {{ entry.post.tags.slice(0, 3).join(' / ') }}
                </template>
              </span>
            </span>
            <span class="t-arrow" aria-hidden="true">→</span>
          </RouterLink>
        </RevealOnScroll>
      </div>
    </section>
  </div>
</template>

<style scoped>
.tutorials-page {
  padding-top: 24px;
  max-width: 760px;
}

.page-head {
  max-width: 640px;
  margin-bottom: 40px;
}

.page-title {
  margin-top: 14px;
}

.page-desc {
  margin-top: 14px;
  color: var(--ink-soft);
  font-size: 15px;
  line-height: 1.9;
}

/* ── 组：课表的一章 ─────────────────────────────────────── */
.t-group {
  padding: 26px 0;
  border-bottom: 1px dashed var(--line);
}

.t-group:last-of-type {
  border-bottom: none;
}

.t-group-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.t-group-name {
  margin: 0;
  font-family: var(--font-display);
  font-size: 18px;
  color: var(--ink);
}

.t-group-count {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.1em;
  color: var(--ink-soft);
  opacity: 0.8;
}

.t-group-desc {
  margin: 8px 0 0;
  font-family: var(--font-quote);
  font-size: 13px;
  color: var(--ink-soft);
}

/* ── 篇目行：编号 + 标题 + 摘要 ─────────────────────────── */
.t-list {
  margin-top: 16px;
  display: grid;
  gap: 10px;
}

.t-row {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  gap: 14px;
  align-items: center;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: var(--r-card);
  background: var(--surface);
  transition:
    border-color var(--t-fast) var(--ease-out),
    transform var(--t-fast) var(--ease-out);
}

.t-row:hover {
  border-color: var(--accent);
  transform: translateX(3px);
}

.t-num {
  font-family: var(--font-mono);
  font-size: 20px;
  color: var(--accent);
  opacity: 0.9;
}

.t-main {
  min-width: 0;
  display: grid;
  gap: 5px;
}

.t-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink);
}

.t-sample {
  margin-left: 8px;
  padding: 1px 6px;
  border: 1px solid var(--accent);
  border-radius: 4px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.12em;
  color: var(--accent);
  vertical-align: 2px;
}

.t-summary {
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.t-meta {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.06em;
  color: var(--ink-soft);
  opacity: 0.85;
}

.t-dot {
  margin: 0 4px;
}

.t-arrow {
  color: var(--ink-soft);
  opacity: 0.5;
  transition: opacity var(--t-fast) var(--ease-out);
}

.t-row:hover .t-arrow {
  color: var(--accent);
  opacity: 1;
}

@media (max-width: 560px) {
  .t-row {
    grid-template-columns: 34px minmax(0, 1fr);
    padding: 12px;
  }

  .t-arrow {
    display: none;
  }
}
</style>
