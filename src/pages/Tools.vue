<script setup lang="ts">
import { computed, defineAsyncComponent, ref, onMounted, watch } from 'vue'
import type { Component } from 'vue'
import { useRoute } from 'vue-router'
import { tools } from '@/composables/useContent'
import { loadRecentTools, touchTool } from '@/composables/useAnimeLibrary'
import { useSeo } from '@/composables/useSeo'
import { setBackdrop } from '@/composables/useBackground'
import type { Tool } from '@/types/content'
import TapeLabel from '@/components/ui/TapeLabel.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import RevealOnScroll from '@/components/motion/RevealOnScroll.vue'
import NearField from '@/components/motion/NearField.vue'
import AnimeTable from '@/components/tools/AnimeTableNew.vue'
import MarkdownReader from '@/components/tools/MarkdownReader.vue'
import DocxToPdf from '@/components/tools/DocxToPdf.vue'
import ImageCompressor from '@/components/tools/ImageCompressor.vue'
import EmbeddedSite from '@/components/tools/EmbeddedSite.vue'

const AnimeArena = defineAsyncComponent(() => import('@/components/tools/AnimeArena.vue'))
const AnimeTasteReport = defineAsyncComponent(
  () => import('@/components/tools/AnimeTasteReport.vue'),
)
const AnimeGalaxy = defineAsyncComponent(() => import('@/components/tools/AnimeGalaxy.vue'))
const AnimeBingo = defineAsyncComponent(() => import('@/components/tools/AnimeBingo.vue'))
const AnimeTimeMachine = defineAsyncComponent(
  () => import('@/components/tools/AnimeTimeMachine.vue'),
)
const AnimeAnnualReport = defineAsyncComponent(
  () => import('@/components/tools/AnimeAnnualReport.vue'),
)
const DoujinScrapbook = defineAsyncComponent(() => import('@/components/tools/DoujinScrapbook.vue'))
import { embeddedSites } from '@/data/site.config'
import { openStampBook, totalStamps, unlockedCount } from '@/composables/useStampBook'
import {
  Award,
  CalendarDays,
  Clock,
  Compass,
  ExternalLink,
  Grid3x3,
  PenTool,
  Palette,
  Code2,
  Coffee,
  Scissors,
  Star,
  Swords,
  Sparkles,
  FileText,
  FileType2,
  Image as ImageIcon,
  Link2,
  TrendingUp,
  Activity,
} from '@lucide/vue'

useSeo({ title: '工具箱', description: '我日常用的一些工具，以及几个在浏览器里本地跑的小工具。' })

/** 分组顺序固定，方便你按习惯找 */
const groupOrder = ['写作', '设计', '开发', '生活'] as const

const grouped = computed(() => {
  return groupOrder
    .map((g) => ({
      group: g,
      items: tools.filter((t) => t.group === g),
    }))
    .filter((g) => g.items.length > 0)
})

/** 图标名映射到组件，改 md 里的 icon 字段就能换图标 */
const iconMap = {
  pen: PenTool,
  palette: Palette,
  code: Code2,
  coffee: Coffee,
  link: ExternalLink,
} as const

function iconFor(tool: Tool) {
  const key = tool.icon as keyof typeof iconMap
  return iconMap[key] ?? ExternalLink
}

/* ── 本地工具 ───────────────────────────────────────────── */

/**
 * 本地工具做成标签页。
 *
 * 【为什么是标签页而不是四张卡片】
 *   它们都不是"点一下就跳走"的链接，而是要在页面里待一会儿才用得完的
 *   工具。做成标签页，切换不用跳转，也不会有四个空页面。
 *
 * 【为什么只有被打开时才渲染】
 *   docx-preview 和 markdown-it 加起来有几百 KB。默认只挂番剧表，
 *   其余三个用 v-if 按需挂载——不点就不下载。
 */
const LOCAL_TABS = [
  { key: 'anime', label: '番剧评分表', icon: Star },
  { key: 'pk', label: '番剧 PK 台', icon: Swords },
  { key: 'taste', label: '口味与九宫格', icon: Sparkles },
  { key: 'galaxy', label: '二次元星图', icon: Compass },
  { key: 'bingo', label: '番剧 Bingo', icon: Grid3x3 },
  { key: 'timemachine', label: '新番时空机', icon: Clock },
  { key: 'annual', label: '年度看番总结', icon: CalendarDays },
  { key: 'scrapbook', label: '手账剪贴簿', icon: Scissors },
  { key: 'md', label: 'Markdown 阅读', icon: FileText },
  { key: 'docx', label: 'Word 转 PDF', icon: FileType2 },
  { key: 'image', label: '图片压缩', icon: ImageIcon },
] as const

/**
 * 「行情 / 指数」两个外站页签。
 *
 * 数据来自 site.config.ts 的 embeddedSites——加减站点只改配置。
 * remote 标记让工具条知道内容来自外站：说明文字换掉、配色用主色
 * （另外四个纯本地工具用青色，一眼能分开）。
 */
interface RemoteTab {
  key: string
  label: string
  icon: Component
  remote: true
}

const REMOTE_TABS: RemoteTab[] = embeddedSites.map((s) => ({
  key: s.key,
  label: s.label,
  icon: s.icon === 'activity' ? Activity : TrendingUp,
  remote: true,
}))

const ALL_TABS = [...LOCAL_TABS, ...REMOTE_TABS]

/**
 * 页签 key 用 string：本地四个和配置里的外站都要能进来。
 * 合法性在 applyTabFromQuery / switchTab 里用 ALL_TABS 校验，
 * 不靠类型硬编码——否则每加一个外站就要改一次类型。
 */
type LocalTab = string

const tab = ref<LocalTab>('anime')
/** 记录哪些标签被打开过：打开过就一直保留，避免来回切换时反复重新解析 */
const visited = ref<Set<LocalTab>>(new Set(['anime']))

/** 最近使用：本地工具 + 外部站点共用一个列表，存在 localStorage */
const recent = ref<string[]>([])

/** 当前页签指向的外站（没有就是本地工具） */
const activeRemoteSite = computed(() => embeddedSites.find((s) => s.key === tab.value))

/** 工具外壳标题：外站页签换成站点名 + 内嵌说明 */
const shellInfo = computed(() => {
  const site = activeRemoteSite.value
  if (site) return { label: site.site, sub: '内嵌显示外部站点 · 也可以在新窗口打开' }
  const local = LOCAL_TABS.find((t) => t.key === tab.value)
  return { label: local?.label ?? '', sub: '在浏览器里本地运行 · 文件不离开这台电脑' }
})

function switchTab(key: LocalTab) {
  if (!ALL_TABS.some((t) => t.key === key)) return
  tab.value = key
  visited.value.add(key)
  recent.value = touchTool(`local:${key}`)
}

const recentItems = computed(() =>
  recent.value
    .map((key) => {
      const anyTab = ALL_TABS.find((t) => `local:${t.key}` === key)
      if (anyTab) return { key, label: anyTab.label, icon: anyTab.icon, local: true as const }
      const tool = tools.find((t) => `tool:${t.name}` === key)
      if (tool) return { key, label: tool.name, icon: iconFor(tool), local: false as const }
      return null
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .slice(0, 4),
)

function openRecent(item: (typeof recentItems.value)[number]): void {
  if (item.local) {
    switchTab(item.key.replace('local:', '') as LocalTab)
    return
  }
  const tool = tools.find((t) => t.name === item.label)
  if (tool) window.open(tool.url, '_blank', 'noopener,noreferrer')
}

/** 工具页也换一张背景，和别的页面区分开 */
const route = useRoute()

/**
 * 支持 /tools?tab=anime 直达某个本地工具。
 * 右下角「板块」面板里的「我的评分表」就靠这个参数一键落位。
 */
function applyTabFromQuery(): void {
  const q = route.query.tab
  const key = typeof q === 'string' ? q : ''
  if (ALL_TABS.some((t) => t.key === key)) {
    tab.value = key
    visited.value.add(key)
  }
}

watch(() => route.query.tab, applyTabFromQuery)

onMounted(() => {
  setBackdrop('page:tools')
  // 本地新增放到 mounted 再读：预渲染的首帧不能带 localStorage 数据，避免水合不一致
  recent.value = loadRecentTools()
  applyTabFromQuery()
})
</script>

<template>
  <div class="container tools-page">
    <header class="page-head">
      <TapeLabel>toolbox</TapeLabel>
      <h1 data-vt-dst class="page-title t-display">工具箱</h1>
      <p class="page-desc">
        上面是本地工具（番剧评分、1v1 PK
        台、口味九宫格与文档图片处理）：全部在浏览器里本地跑，数据不离开这台电脑。下面是我日常在用的外部站点。
      </p>
    </header>

    <!-- ══ 最近使用 ═══════════════════════════════════════ -->
    <section v-if="recentItems.length" class="recent-tools" aria-label="最近使用">
      <p class="recent-label">
        最近用过
        <small>点一下就回去</small>
      </p>
      <div class="recent-row">
        <button
          v-for="item in recentItems"
          :key="item.key"
          type="button"
          class="recent-chip"
          @click="openRecent(item)"
        >
          <component :is="item.icon" :size="13" :stroke-width="1.9" />
          {{ item.label }}
          <span class="recent-kind">{{ item.local ? '本地' : '外链' }}</span>
        </button>
      </div>
    </section>

    <!-- ══ 本地工具 ═══════════════════════════════════════ -->
    <section class="local-tools" aria-label="本地工具">
      <!--
        标签页也吃临近感应：它们是"切到另一个工具"的入口，
        和下面的卡片是同一类东西。--near 让描边提前亮起来。
      -->
      <NearField host=".tab-bar" :buffer="36" />
      <div class="tab-bar" role="tablist" aria-label="本地工具">
        <button
          v-for="t in ALL_TABS"
          :key="t.key"
          type="button"
          class="tab-btn"
          :class="{ active: tab === t.key, remote: 'remote' in t }"
          role="tab"
          :aria-selected="tab === t.key"
          data-near
          data-fx="near"
          data-cursor="open"
          :data-tip="
            'remote' in t ? `${t.label} · 站内嵌显示外部站点` : `${t.label} · 在浏览器里本地运行`
          "
          @click="switchTab(t.key)"
        >
          <component :is="t.icon" :size="14" :stroke-width="1.85" aria-hidden="true" />
          {{ t.label }}
        </button>
      </div>

      <div class="tool-shell">
        <header class="tool-shell-head">
          <span class="shell-mark" aria-hidden="true" />
          <div class="shell-title">
            <strong>{{ shellInfo.label }}</strong>
            <span>{{ shellInfo.sub }}</span>
          </div>
          <button type="button" class="shell-passport" @click="openStampBook">
            <Award :size="13" aria-hidden="true" />
            <span>集章护照 {{ unlockedCount }}/{{ totalStamps }}</span>
          </button>
          <RouterLink to="/" class="shell-back">返回首页 ↗</RouterLink>
        </header>

        <div class="tab-panel" role="tabpanel">
          <AnimeTable v-if="tab === 'anime'" />
          <AnimeArena v-else-if="tab === 'pk' && visited.has('pk')" />
          <AnimeTasteReport v-else-if="tab === 'taste' && visited.has('taste')" />
          <AnimeGalaxy v-else-if="tab === 'galaxy' && visited.has('galaxy')" />
          <AnimeBingo v-else-if="tab === 'bingo' && visited.has('bingo')" />
          <AnimeTimeMachine v-else-if="tab === 'timemachine' && visited.has('timemachine')" />
          <AnimeAnnualReport v-else-if="tab === 'annual' && visited.has('annual')" />
          <DoujinScrapbook v-else-if="tab === 'scrapbook' && visited.has('scrapbook')" />
          <MarkdownReader v-else-if="tab === 'md' && visited.has('md')" />
          <DocxToPdf v-else-if="tab === 'docx' && visited.has('docx')" />
          <ImageCompressor v-else-if="tab === 'image' && visited.has('image')" />
          <EmbeddedSite
            v-else-if="activeRemoteSite && visited.has(activeRemoteSite.key)"
            :site="activeRemoteSite"
          />
        </div>
      </div>
    </section>

    <!-- ══ 外部链接 ═══════════════════════════════════════ -->
    <section class="links-section" aria-label="常用站点">
      <NearField host=".links-section" />
      <h2 class="links-title">
        <Link2 :size="13" :stroke-width="2" aria-hidden="true" />
        常用站点
      </h2>

      <EmptyState v-if="!tools.length" title="还没有整理" desc="等我有空再加。" />

      <div v-for="section in grouped" :key="section.group" class="tool-group">
        <h3 class="group-title">{{ section.group }}</h3>

        <div class="tool-grid" data-fx="filter">
          <RevealOnScroll
            v-for="(tool, i) in section.items"
            :key="tool.name"
            :delay="Math.min(i * 60, 240)"
          >
            <a
              :href="tool.url"
              class="tool-card"
              target="_blank"
              rel="noopener noreferrer"
              data-near
              data-fx="near"
              data-vt-src
              data-cursor="external"
              :data-tip="`${tool.name} · 跳转外部网站`"
              @click="recent = touchTool(`tool:${tool.name}`)"
            >
              <span class="tool-icon" aria-hidden="true">
                <component :is="iconFor(tool)" :size="17" :stroke-width="1.75" />
              </span>

              <span class="tool-main">
                <span class="tool-name">
                  {{ tool.name }}
                  <ExternalLink :size="11" :stroke-width="2" class="tool-ext" aria-hidden="true" />
                </span>
                <span class="tool-desc">{{ tool.desc }}</span>
              </span>

              <span v-if="tool.sample" class="tool-sample">示例</span>
            </a>
          </RevealOnScroll>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.tools-page {
  padding-top: 24px;
}

.page-head {
  max-width: 660px;
  margin-bottom: 34px;
}

.page-title {
  margin-top: 12px;
}

.page-desc {
  margin-top: 14px;
  color: var(--ink-soft);
  font-size: 15px;
}

/* ── 最近使用 ───────────────────────────────────────────── */
.recent-tools {
  margin-bottom: 20px;
}

.recent-label {
  margin-bottom: 8px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.1em;
  color: var(--ink-soft);
}

.recent-label small {
  margin-left: 6px;
  font-family: var(--font-body);
  letter-spacing: 0;
  opacity: 0.7;
}

.recent-row {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.recent-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12px;
  transition:
    border-color var(--t-fast) var(--ease-out),
    transform var(--t-fast) var(--ease-spring);
}

.recent-chip:hover {
  border-color: var(--accent);
  transform: translateY(-2px);
}

.recent-kind {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--bg-soft);
  font-family: var(--font-mono);
  font-size: 9px;
  color: var(--ink-soft);
}

/* ── 工具外壳 ───────────────────────────────────────────── */
.tool-shell {
  border-top: 1px dashed var(--line);
  padding-top: 18px;
}

.tool-shell-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
}

.shell-mark {
  width: 3px;
  height: 30px;
  flex: 0 0 auto;
  border-radius: 2px;
  background: var(--local-ink);
}

.shell-title {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.shell-title strong {
  font-size: 15px;
}

.shell-title span {
  font-size: 11px;
  color: var(--ink-soft);
  opacity: 0.85;
}

.shell-passport {
  margin-left: auto;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  border-radius: var(--r-pill);
  border: 1px solid color-mix(in srgb, var(--stamp-ink) 45%, var(--line));
  background: var(--surface);
  color: var(--stamp-ink);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out);
}

.shell-passport:hover {
  background: var(--stamp-ink);
  border-color: var(--stamp-ink);
  color: var(--accent-ink);
}

.shell-back {
  font-size: 11.5px;
  color: var(--ink-soft);
  white-space: nowrap;
}

.shell-back:hover {
  color: var(--accent);
}

@media (prefers-reduced-motion: reduce) {
  .recent-chip:hover {
    transform: none;
  }
}

/* ── 本地工具 ───────────────────────────────────────────── */
.local-tools {
  margin-bottom: 56px;
  padding: 22px 22px 26px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow);
  /* 左侧一道青色：这一整块都是"文件不出浏览器"的本地工具 */
  border-left: 3px solid var(--local-ink);
}

.tab-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 20px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--line);
}

.tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 13px;
  border-radius: var(--r-pill);
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-soft);
  font-size: 12.5px;
  cursor: pointer;
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out),
    box-shadow var(--t-fast) var(--ease-out);
}

/*
 * 临近感应：光标还在 36px 外，描边和底色就先亮起来。
 * --near 是 0~1 的连续值（由 NearField 每帧写入），
 * 所以靠近的过程是渐进的，不是"进/出"两档。
 */
.tab-btn[data-near] {
  border-color: color-mix(in srgb, var(--accent) calc(var(--near, 0) * 62%), transparent);
  box-shadow: 0 0 calc(var(--near, 0) * 14px)
    color-mix(in srgb, var(--accent) calc(var(--near, 0) * 26%), transparent);
}

.tab-btn:hover {
  color: var(--ink);
  background: var(--bg-soft);
}

.tab-btn.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

/* 本地工具用青色语义：和"跳去外面"的卡片一眼分开 */
.tab-btn.active[data-near] {
  border-color: var(--local-ink);
  background: var(--local-soft);
  color: var(--local-ink);
}

/*
 * 外站页签：选中时用主色而不是本地青——
 * 内容来自外站，和"文件不出浏览器"那三个不是一类。
 */
.tab-btn.remote.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.tab-btn.remote.active[data-near] {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

/* ── 外部链接 ───────────────────────────────────────────── */
.links-section {
  padding-top: 4px;
}

.links-title {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 26px;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ink-soft);
}

.tool-group + .tool-group {
  margin-top: 34px;
}

.group-title {
  margin-bottom: 14px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.12em;
  color: var(--ink-soft);
  opacity: 0.8;
}

.tool-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(264px, 1fr));
  gap: 14px;
}

.tool-card {
  display: flex;
  align-items: flex-start;
  gap: 13px;
  height: 100%;
  padding: 16px 18px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--surface);
  transition:
    border-color var(--t-fast) var(--ease-out),
    transform var(--t-fast) var(--ease-out),
    box-shadow var(--t-fast) var(--ease-out);
}

/*
 * 临近感应：描边和光晕跟着 --near 连续变化。
 * 光标在 56px 外时 --near=0，什么都不发生；
 * 越靠近越亮，进了卡片也保持最亮（矩形内距离按 0 算）。
 */
.tool-card[data-near] {
  border-color: color-mix(in srgb, var(--accent) calc(var(--near, 0) * 58%), var(--line));
  box-shadow: 0 0 calc(var(--near, 0) * 18px)
    color-mix(in srgb, var(--accent) calc(var(--near, 0) * 22%), transparent);
}

.tool-card:hover {
  border-color: var(--accent);
  transform: translateY(-2px);
}

[data-motion='off'] .tool-card:hover {
  transform: none;
}

/* 外链卡片：右上角一个小箭头，提示"会开新标签" */
.tool-ext {
  color: var(--ink-soft);
  opacity: 0.6;
}

.tool-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  flex: 0 0 auto;
  border-radius: 9px;
  background: var(--accent-soft);
  color: var(--accent);
}

/* 本地工具在左沿和标签上用青色区分，图标本身保持主色 */

.tool-main {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.tool-name {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 14.5px;
}

.tool-desc {
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--ink-soft);
}

.tool-sample {
  margin-left: auto;
  padding: 1px 7px;
  border-radius: var(--r-pill);
  background: #fff2c2;
  color: #8a6a00;
  font-size: 10px;
  white-space: nowrap;
}

[data-theme='neon'] .tool-sample {
  background: #2e2410;
  color: #ffd166;
}

@media (max-width: 767px) {
  .local-tools {
    padding: 16px 14px 20px;
  }

  .tab-bar {
    gap: 2px;
  }

  .tab-btn {
    padding: 6px 10px;
    font-size: 11.5px;
  }
}
</style>
