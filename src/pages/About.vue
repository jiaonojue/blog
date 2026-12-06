<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { about, withBase } from '@/composables/useContent'
import { useSeo } from '@/composables/useSeo'
import { site } from '@/data/site.config'
import { settings } from '@/composables/useSettings'
import TapeLabel from '@/components/ui/TapeLabel.vue'
import SiteMark from '@/components/ui/SiteMark.vue'
import WashiDivider from '@/components/ui/WashiDivider.vue'
import { ChevronDown } from '@lucide/vue'

useSeo({ title: '关于', description: '关于我和这个站点。' })

const aboutUrl = withBase('/art/about.webp')

/** 问答手风琴：一次只开一个 */
const openIndex = ref<number>(0)
function toggle(i: number) {
  openIndex.value = openIndex.value === i ? -1 : i
}

const showIllustration = computed(
  () => site.features.aboutIllustration && settings.value.aboutIllustration,
)

/* ── 这一册有多重：双仓库体积 + 目录 × 类型细分 ───────────── */
interface SizePart {
  key: string
  bytes: number
}

interface SizeDirectory extends SizePart {
  types: SizePart[]
}

interface SiteSizeReport {
  generatedAt: string
  limitBytes: number
  siteBytes: number
  dataRepoBytes: number | null
  siteDirectories?: SizeDirectory[]
  dataRepoDirectories?: SizeDirectory[]
}

interface BreakCard extends SizePart {
  label: string
  parts: Array<SizePart & { label: string }>
}

const sizeInfo = ref<SiteSizeReport | null>(null)
const barReady = ref(false)
const dimension = ref<'directory' | 'type'>('directory')
const hoveredCard = ref('')
const pinnedCard = ref('')
const sizeRepo = computed({
  get: () => settings.value.sizeRepo,
  set: (value: 'site' | 'data') => {
    settings.value.sizeRepo = value
  },
})

function replayBar(): void {
  barReady.value = false
  /* rAF 在后台标签页会被冻结：补一个定时器，保证回来后进度条一定落到位 */
  const settle = () => {
    barReady.value = true
  }
  requestAnimationFrame(() => requestAnimationFrame(settle))
  window.setTimeout(settle, 120)
}

onMounted(async () => {
  try {
    const res = await fetch(withBase('/data/site-size.json'))
    if (!res.ok) return
    const report = (await res.json()) as SiteSizeReport
    if (report.dataRepoBytes === null && sizeRepo.value === 'data') sizeRepo.value = 'site'
    sizeInfo.value = report
    replayBar()
  } catch {
    /* 没有量测文件：这一块整个不出现 */
  }
})

watch(sizeRepo, () => {
  hoveredCard.value = ''
  pinnedCard.value = ''
  replayBar()
})
watch(dimension, () => {
  hoveredCard.value = ''
  pinnedCard.value = ''
})

function mb(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(1)
}

function directoryLabel(key: string): string {
  const labels: Record<string, string> = {
    '(root)': '根目录文件',
    anime: '番剧详情页',
    assets: '网页脚本与样式',
    art: '站内插画',
    data: '结构化数据',
    fonts: '字体',
    gallery: '相册',
    images: '图片总库',
    manga: '漫画书库',
    novels: '小说书库',
    pagefind: '站内搜索索引',
    posts: '文章页',
    favicons: '站点图标',
  }
  return labels[key] ?? key
}

function typeLabel(key: string): string {
  const labels: Record<string, string> = {
    '(noext)': '无扩展名',
    '.avif': 'AVIF 图片',
    '.css': 'CSS 样式',
    '.epub': 'EPUB 电子书',
    '.gif': 'GIF 动图',
    '.html': 'HTML 页面',
    '.ico': 'ICO 图标',
    '.jpg': 'JPEG 图片',
    '.js': 'JavaScript',
    '.json': 'JSON 数据',
    '.md': 'Markdown 文档',
    '.mjs': 'ES Module',
    '.pdf': 'PDF 文档',
    '.png': 'PNG 图片',
    '.svg': 'SVG 图形',
    '.txt': 'TXT 文本',
    '.webp': 'WebP 图片',
    '.woff': 'WOFF 字体',
    '.woff2': 'WOFF2 字体',
    '.xml': 'XML 数据',
    '.zip': 'ZIP 压缩包',
  }
  return labels[key] ?? `${key.slice(1).toUpperCase()} 文件`
}

const selectedBytes = computed(() => {
  const report = sizeInfo.value
  if (!report) return 0
  return sizeRepo.value === 'data' ? (report.dataRepoBytes ?? 0) : report.siteBytes
})

const sizeCells = computed(() => {
  const report = sizeInfo.value
  if (!report) return null
  const used = selectedBytes.value
  const dataBytes = report.dataRepoBytes ?? 0
  const other = sizeRepo.value === 'data' ? report.siteBytes : dataBytes
  return {
    used: mb(used),
    free: mb(Math.max(0, report.limitBytes - used)),
    combined: mb(report.siteBytes + dataBytes),
    other: mb(other),
    otherLabel: sizeRepo.value === 'data' ? '主站仓库已用' : '数据仓库已用',
    repoName: sizeRepo.value === 'data' ? 'blog-data 数据仓库' : '主站仓库',
    percent: Math.min(100, (used / report.limitBytes) * 100),
    date: report.generatedAt.slice(0, 10),
  }
})

const breakdownCards = computed<BreakCard[]>(() => {
  const report = sizeInfo.value
  if (!report) return []
  const directories =
    (sizeRepo.value === 'data' ? report.dataRepoDirectories : report.siteDirectories) ?? []

  if (dimension.value === 'directory') {
    return directories.map((dir) => ({
      key: `dir:${dir.key}`,
      label: directoryLabel(dir.key),
      bytes: dir.bytes,
      parts: dir.types.map((part) => ({ ...part, label: typeLabel(part.key) })),
    }))
  }

  const types = new Map<string, BreakCard>()
  for (const dir of directories) {
    for (const part of dir.types) {
      const key = `type:${part.key}`
      if (!types.has(key)) {
        types.set(key, { key, label: typeLabel(part.key), bytes: 0, parts: [] })
      }
      const card = types.get(key)!
      card.bytes += part.bytes
      card.parts.push({ key: dir.key, label: directoryLabel(dir.key), bytes: part.bytes })
    }
  }
  return [...types.values()]
    .map((card) => ({ ...card, parts: card.parts.sort((a, b) => b.bytes - a.bytes) }))
    .sort((a, b) => b.bytes - a.bytes)
})

const expandedCard = computed(() => pinnedCard.value || hoveredCard.value)

function toggleCard(card: BreakCard): void {
  pinnedCard.value = pinnedCard.value === card.key ? '' : card.key
}

function cardPercent(card: BreakCard): number {
  return selectedBytes.value > 0 ? Math.min(100, (card.bytes / selectedBytes.value) * 100) : 0
}

const showSize = computed(() => settings.value.siteSize && sizeCells.value !== null)
</script>

<template>
  <div class="container about-page">
    <header class="page-head">
      <TapeLabel>about</TapeLabel>
      <h1 data-vt-dst class="page-title t-display">关于</h1>
    </header>

    <!-- ══ 上：插画 + 自我介绍正文 ══════════════════════════ -->
    <section class="about-top" :class="{ 'no-illustration': !showIllustration }">
      <div v-if="showIllustration" class="about-illustration">
        <img
          :src="aboutUrl"
          alt="一张关于页插画"
          width="1200"
          height="1200"
          loading="eager"
          decoding="async"
        />
      </div>

      <!-- 正文来自 content/about.md 里 frontmatter 之后的部分 -->
      <div v-if="about.html" class="about-intro prose" v-html="about.html" />
    </section>

    <WashiDivider label="profile" />

    <!-- ══ 下：问答 + 时间线 ══════════════════════════════ -->
    <div class="about-grid">
      <!-- 问答手风琴 -->
      <section class="qa-section">
        <h2 class="col-title">问答</h2>

        <div v-if="!about.qa.length" class="qa-empty">
          还没写。在 content/about.md 的 qa 里加几条就会出现在这里。
        </div>

        <ul v-else class="qa-list">
          <li v-for="(item, i) in about.qa" :key="item.q" class="qa-item">
            <button type="button" class="qa-q" :aria-expanded="openIndex === i" @click="toggle(i)">
              <span class="qa-index">{{ String(i + 1).padStart(2, '0') }}</span>
              <span class="qa-text">{{ item.q }}</span>
              <ChevronDown
                :size="16"
                :stroke-width="2"
                class="qa-chevron"
                :class="{ open: openIndex === i }"
                aria-hidden="true"
              />
            </button>

            <div class="qa-a" :class="{ open: openIndex === i }" :aria-hidden="openIndex !== i">
              <div class="qa-a-inner">
                <p>{{ item.a }}</p>
              </div>
            </div>
          </li>
        </ul>
      </section>

      <!-- 时间线 -->
      <section class="timeline-section">
        <h2 class="col-title">时间线</h2>

        <div v-if="!about.timeline.length" class="qa-empty">
          还没写。在 content/about.md 的 timeline 里加几条。
        </div>

        <ol v-else class="timeline">
          <li v-for="item in about.timeline" :key="`${item.year}-${item.text}`" class="tl-item">
            <span class="tl-year">{{ item.year }}</span>
            <span class="tl-dot" aria-hidden="true" />
            <span class="tl-text">{{ item.text }}</span>
          </li>
        </ol>
      </section>
    </div>

    <template v-if="showSize">
      <WashiDivider label="volume" />

      <section class="size-section">
        <div class="size-heading-row">
          <div>
            <h2 class="col-title">这一册有多重</h2>
            <p class="size-note">
              {{ sizeCells!.repoName }} · 量于 {{ sizeCells!.date }}。按每仓库 1 GB
              发布预算估算，非实时配额。
            </p>
          </div>
          <div class="size-switch" role="group" aria-label="选择容量仓库">
            <button
              type="button"
              :class="{ 'is-on': sizeRepo === 'site' }"
              @click="sizeRepo = 'site'"
            >
              主站
            </button>
            <button
              type="button"
              :class="{ 'is-on': sizeRepo === 'data' }"
              :disabled="sizeInfo?.dataRepoBytes === null"
              @click="sizeRepo = 'data'"
            >
              数据仓库
            </button>
          </div>
        </div>

        <div
          class="size-bar"
          role="progressbar"
          :aria-valuenow="Math.round(barReady ? sizeCells!.percent : 0)"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="`${sizeCells!.repoName}已用 ${sizeCells!.percent.toFixed(1)}%`"
        >
          <div class="size-fill" :style="{ width: `${barReady ? sizeCells!.percent : 0}%` }" />
        </div>

        <dl class="size-grid">
          <div class="size-cell">
            <dt>当前仓库已用</dt>
            <dd>
              {{ sizeCells!.used }}
              <span class="size-unit">MB</span>
            </dd>
            <p class="size-sub">{{ sizeCells!.repoName }}</p>
          </div>
          <div class="size-cell">
            <dt>预算内剩余</dt>
            <dd>
              {{ sizeCells!.free }}
              <span class="size-unit">MB</span>
            </dd>
            <p class="size-sub">距离这份 1 GB 发布预算</p>
          </div>
          <div class="size-cell">
            <dt>{{ sizeCells!.otherLabel }}</dt>
            <dd>
              {{ sizeCells!.other }}
              <span class="size-unit">MB</span>
            </dd>
            <p class="size-sub">两仓合计 {{ sizeCells!.combined }} MB</p>
          </div>
        </dl>

        <div class="break-heading-row">
          <h3 class="break-title">容量分解</h3>
          <div class="size-switch" role="group" aria-label="选择容量细分维度">
            <button
              type="button"
              :class="{ 'is-on': dimension === 'directory' }"
              @click="dimension = 'directory'"
            >
              按目录
            </button>
            <button
              type="button"
              :class="{ 'is-on': dimension === 'type' }"
              @click="dimension = 'type'"
            >
              按类型
            </button>
          </div>
        </div>

        <div v-if="breakdownCards.length" class="break-grid">
          <div
            v-for="card in breakdownCards"
            :key="card.key"
            class="break-card"
            :class="{ 'is-open': expandedCard === card.key }"
          >
            <button
              type="button"
              class="break-toggle"
              :aria-expanded="expandedCard === card.key"
              @mouseenter="hoveredCard = card.key"
              @mouseleave="hoveredCard = ''"
              @focus="hoveredCard = card.key"
              @blur="hoveredCard = ''"
              @click="toggleCard(card)"
            >
              <span class="break-card-head">
                <span class="break-label">{{ card.label }}</span>
                <strong>
                  {{ mb(card.bytes) }}
                  <small>MB</small>
                </strong>
              </span>
              <span class="break-meter" aria-hidden="true">
                <span :style="{ width: `${Math.max(1, cardPercent(card))}%` }" />
              </span>
              <span class="break-hint">
                {{ expandedCard === card.key ? '收起细分' : '悬停或点开继续细分' }}
              </span>
            </button>
            <div class="break-detail" :class="{ open: expandedCard === card.key }">
              <div class="break-detail-inner">
                <span v-for="part in card.parts.slice(0, 8)" :key="part.key" class="break-part">
                  <span>{{ part.label }}</span>
                  <span>{{ mb(part.bytes) }} MB</span>
                </span>
                <span v-if="card.parts.length > 8" class="break-more">
                  另有 {{ card.parts.length - 8 }} 类未展开
                </span>
              </div>
            </div>
          </div>
        </div>
        <p v-else class="size-sub">这份旧报告还没有细分数据，下次构建后会自动生成。</p>
      </section>
    </template>

    <WashiDivider label="end" />

    <p class="about-sign">
      <SiteMark :size="22" :framed="false" />
    </p>
  </div>
</template>

<style scoped>
.about-page {
  padding-top: 24px;
}

.page-head {
  margin-bottom: 40px;
}

.page-title {
  margin-top: 12px;
}

/* ── 上部：插画 + 正文 ──────────────────────────────────── */
.about-top {
  display: grid;
  grid-template-columns: minmax(0, 420px) minmax(0, 1fr);
  gap: 56px;
  align-items: center;
}

/* 关掉插画时正文独占一行，不要留一个空栏 */
.about-top.no-illustration {
  grid-template-columns: minmax(0, 1fr);
}

@media (max-width: 899px) {
  .about-top {
    grid-template-columns: 1fr;
    gap: 28px;
  }

  /* 堆叠之后插画会撑满整行，平板宽度下大得离谱，给个上限 */
  .about-illustration {
    max-width: 440px;
  }
}

.about-illustration {
  border-radius: var(--r-card);
  overflow: hidden;
  border: var(--w-stroke) solid var(--ink);
  background: var(--bg-soft);
}

.about-illustration img {
  display: block;
  width: 100%;
  aspect-ratio: 1 / 1;
  object-fit: cover;
}

/* 正文第一段不需要顶部空隙，否则和插画对不齐 */
.about-intro > :first-child {
  margin-top: 0;
}

.about-intro > :last-child {
  margin-bottom: 0;
}

/* ── 下部两栏 ───────────────────────────────────────────── */
.about-grid {
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  gap: 56px;
  align-items: start;
}

@media (max-width: 899px) {
  .about-grid {
    grid-template-columns: 1fr;
    gap: 44px;
  }
}

.col-title {
  margin-bottom: 18px;
  font-family: var(--font-display);
  font-size: 1.25rem;
}

.qa-empty {
  padding: 18px;
  border-radius: var(--r-input);
  border: 1px dashed var(--line);
  font-size: 13.5px;
  color: var(--ink-soft);
}

/* ── 问答手风琴 ─────────────────────────────────────────── */
.qa-list {
  display: grid;
  gap: 0;
  border-top: 1px solid var(--line);
}

.qa-item {
  border-bottom: 1px solid var(--line);
}

.qa-q {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 54px;
  padding: 12px 4px;
  text-align: left;
  transition: color var(--t-fast) var(--ease-out);
}

.qa-q:hover {
  color: var(--accent);
}

.qa-index {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--accent);
  opacity: 0.7;
  flex: 0 0 auto;
}

.qa-text {
  flex: 1;
  font-size: 15px;
  line-height: 1.5;
}

.qa-chevron {
  flex: 0 0 auto;
  color: var(--ink-soft);
  transition: transform var(--t-base) var(--ease-out);
}

.qa-chevron.open {
  transform: rotate(180deg);
  color: var(--accent);
}

.qa-a {
  display: grid;
  grid-template-rows: 0fr;
  padding: 0 4px 0 27px;
  font-size: 14px;
  line-height: 1.85;
  color: var(--ink-soft);
  transition:
    grid-template-rows var(--t-base) var(--ease-out),
    padding-bottom var(--t-base) var(--ease-out);
}

.qa-a.open {
  grid-template-rows: 1fr;
  padding-bottom: 18px;
}

.qa-a-inner {
  overflow: hidden;
}

/* ── 时间线 ─────────────────────────────────────────────── */
.timeline {
  position: relative;
  padding-left: 4px;
}

.timeline::before {
  content: '';
  position: absolute;
  left: 62px;
  top: 8px;
  bottom: 8px;
  width: 1px;
  background: var(--line);
}

.tl-item {
  position: relative;
  display: grid;
  grid-template-columns: 56px 1fr;
  gap: 22px;
  padding-bottom: 20px;
}

.tl-year {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink-soft);
  text-align: right;
  padding-top: 2px;
}

.tl-dot {
  position: absolute;
  left: 59px;
  top: 7px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 3px var(--bg);
}

.tl-text {
  font-size: 14px;
  line-height: 1.7;
}

/* ── 这一册有多重 ───────────────────────────────────────── */
.size-heading-row,
.break-heading-row {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 18px;
}

.size-switch {
  display: inline-flex;
  flex: 0 0 auto;
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: var(--r-pill);
  background: var(--bg-soft);
}

.size-switch button {
  min-height: 30px;
  padding: 3px 12px;
  border-radius: var(--r-pill);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
  transition:
    color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.size-switch button.is-on {
  background: var(--accent-soft);
  color: var(--accent);
}

.size-switch button:disabled {
  opacity: 0.45;
}

.size-note {
  margin: -4px 0 20px;
  font-size: 13.5px;
  color: var(--ink-soft);
}

.size-bar {
  height: 16px;
  border-radius: var(--r-pill);
  border: var(--w-stroke) solid var(--ink);
  background: var(--bg-soft);
  overflow: hidden;
}

.size-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width var(--t-base) var(--ease-out);
}

@media (prefers-reduced-motion: reduce) {
  .size-fill {
    transition: none;
  }
}

.size-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 14px;
  margin-top: 20px;
}

.size-cell {
  padding: 14px 16px 12px;
  border: 1px solid var(--line);
  border-radius: var(--r-input);
  background: var(--bg-soft);
}

.size-cell dt {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.1em;
  color: var(--ink-soft);
}

.size-cell dd {
  margin-top: 6px;
  font-family: var(--font-display);
  font-size: 1.4rem;
  line-height: 1.2;
}

.size-unit {
  font-family: var(--font-mono);
  font-size: 0.72rem;
  color: var(--ink-soft);
}

.size-sub {
  margin-top: 4px;
  font-size: 12px;
  color: var(--ink-soft);
}

/* ── 容量分解 ───────────────────────────────────────────── */
.break-heading-row {
  margin-top: 28px;
}

.break-title {
  font-family: var(--font-display);
  font-size: 1rem;
}

.break-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(168px, 1fr));
  gap: 10px;
  margin-top: 14px;
}

.break-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: var(--r-input);
  background: var(--bg-soft);
  transition:
    border-color var(--t-fast) var(--ease-out),
    transform var(--t-fast) var(--ease-out);
}

.break-card:hover,
.break-card.is-open {
  border-color: var(--accent);
  transform: translateY(-1px);
}

/* 整张卡片的点击目标：内层按钮铺满，展开区不受按钮盒模型限制 */
.break-toggle {
  display: flex;
  flex-direction: column;
  gap: 7px;
  width: 100%;
  padding: 12px 14px;
  text-align: left;
}

.break-toggle:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: var(--r-input);
}

.break-card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.break-label {
  overflow: hidden;
  font-size: 12.5px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink-soft);
}

.break-card-head strong {
  flex: 0 0 auto;
  font-family: var(--font-display);
  font-size: 1.02rem;
  font-weight: 500;
}

.break-card-head small {
  font-family: var(--font-mono);
  font-size: 0.62rem;
  font-weight: 400;
  color: var(--ink-soft);
}

.break-meter {
  display: block;
  height: 4px;
  overflow: hidden;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--line) 70%, transparent);
}

.break-meter > span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width var(--t-base) var(--ease-out);
}

.break-hint {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.04em;
  color: var(--ink-soft);
  opacity: 0.8;
}

.break-detail {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows var(--t-base) var(--ease-out);
}

.break-detail.open {
  grid-template-rows: 1fr;
}

.break-detail-inner {
  display: grid;
  gap: 3px;
  overflow: hidden;
  padding: 0 14px;
}

/* 打开后才有内边距和分隔线，收起时高度为 0 不撑开卡片 */
.break-detail.open .break-detail-inner {
  padding-bottom: 12px;
}

.break-part {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
}

.break-detail.open .break-part:first-child {
  padding-top: 6px;
  border-top: 1px dashed var(--line);
}

.break-part > span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.break-part > span:last-child {
  color: var(--text);
}

.break-more {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink-soft);
  opacity: 0.75;
}

@media (max-width: 599px) {
  .size-heading-row,
  .break-heading-row {
    align-items: start;
    flex-direction: column;
    gap: 10px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .break-card,
  .break-detail,
  .break-meter > span {
    transition: none;
  }

  .break-card:hover,
  .break-card.is-open {
    transform: none;
  }
}

/* ── 签名 ───────────────────────────────────────────────── */
.about-sign {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-family: var(--font-quote);
  font-size: 15px;
  color: var(--ink-soft);
}
</style>
