/**
 * 一键创建板块 —— 生成计划（纯函数层，不碰网络不碰盘）。
 *
 * 【这一层解决什么】
 *   加一个新板块要动六个文件（见 /posts/2026/new-section 那篇教程），
 *   步骤不难但容易漏。这里把「漏」消灭掉：给定 key / 标题 / 内容形态，
 *   算出全部改动（新建或编辑哪些文件、插在哪、插什么），返回一份计划。
 *
 * 【和 Studio 的分工】
 *   planSection() 只算不写 —— 同样输入永远得到同样输出，所以
 *   /api/section/plan 先拿计划给用户预览，/api/section/apply 用相同
 *   参数重算一遍再落盘，两边不会不一致。写盘、备份、格式化都在
 *   studio.mjs 里做，这一层保持可独立测试。
 *
 * 【内容形态】
 *   blank：空白单页，内容直接写在 vue 组件里。
 *   index：文章索引型，像 /tutorials 那样收一组文章
 *          （按 frontmatter 的 sectionGroup 收录），并附一篇说明文章。
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** FabMenu.vue 的 NAV_ICONS 表里已有的图标 key（改这张表要同步这里） */
export const KNOWN_ICONS = [
  'home',
  'pen',
  'star',
  'image',
  'sparkles',
  'list',
  'chart',
  'book',
  'game',
  'dice',
  'calendar',
  'note',
  'manga',
  'scroll',
  'info',
  'graduation',
]

/** 文章分类白名单（与 scripts/build-content-index.mjs 的 CATEGORY_KEYS 一致） */
const CATEGORY_KEYS = ['anime', 'tech', 'essay', 'fragment']

/** kebab-case 转 PascalCase：my-corner → MyCorner */
function toPascal(kebab) {
  return kebab
    .split('-')
    .filter(Boolean)
    .map((s) => s[0].toUpperCase() + s.slice(1))
    .join('')
}

/**
 * 校验 lucide 图标存在：@lucide/vue 的图标文件是 dist/esm/icons/<kebab>.mjs。
 * 只在用户填了表外的新图标时才会走到（表内 16 个不校验，它们一定在）。
 */
function assertLucideIcon(root, kebab) {
  if (!/^[a-z][a-z0-9-]*$/.test(kebab)) return '图标名要是小写 kebab-case（例：bookmark）'
  const file = join(root, 'node_modules', '@lucide', 'vue', 'dist', 'esm', 'icons', `${kebab}.mjs`)
  if (!existsSync(file)) return `@lucide/vue 里没有图标「${kebab}」，去 lucide.dev 核对名字`
  return null
}

/** 在 text 里找唯一锚点并返回；找不到或出现多次都算错（防止插错位置） */
function anchorOnce(text, anchor) {
  const first = text.indexOf(anchor)
  if (first === -1) return { error: `找不到插入锚点：${JSON.stringify(anchor.slice(0, 60))}` }
  if (text.indexOf(anchor, first + 1) !== -1)
    return { error: `插入锚点不唯一（出现多次）：${JSON.stringify(anchor.slice(0, 60))}` }
  return { index: first }
}

/** 锚点替换：anchor 之前插入 inserted（带行尾），返回新文本与 diff 摘要 */
function insertBefore(text, anchor, insertedLines, desc) {
  const found = anchorOnce(text, anchor)
  if (found.error) return { error: found.error }
  const inserted = insertedLines.join('\n') + '\n'
  return {
    content: text.slice(0, found.index) + inserted + text.slice(found.index),
    diff: { anchor: anchor.split('\n')[0].trim(), desc, lines: insertedLines.map((l) => '+' + l) },
  }
}

/** 整体替换一段唯一文本（用于 hiddenNav 这种单行改动） */
function replaceOnce(text, from, to, desc) {
  const found = anchorOnce(text, from)
  if (found.error) return { error: found.error }
  return {
    content: text.replace(from, to),
    diff: {
      anchor: from.split('\n')[0].trim(),
      desc,
      lines: [`- ${from.trim()}`, `+ ${to.trim()}`],
    },
  }
}

/* ── 两个页面模板 ─────────────────────────────────────────── */

function blankPageTemplate({ key, label, desc, Component }) {
  return `<script setup lang="ts">
/**
 * ${label} —— 由 Studio「板块」页签生成的空白单页。
 *
 * 【内容写在哪】
 *   直接写在本文件的 <template> 里。这一页没有数据文件、
 *   没有索引管线，改完保存即可（dev 模式下热更新立即可见）。
 */
import { useSeo } from '@/composables/useSeo'
import TapeLabel from '@/components/ui/TapeLabel.vue'
import GlowTitle from '@/components/motion/GlowTitle.vue'

useSeo({
  title: '${label}',
  description: '${desc}',
})
</script>

<template>
  <div class="container ${key}-page">
    <header class="page-head">
      <TapeLabel>${key}</TapeLabel>
      <h1 class="page-title t-display"><GlowTitle text="${label}" /></h1>
      <p class="page-desc">${desc}</p>
    </header>

    <!-- 内容从这里开始。下面的 page-body 已带基础排版样式 -->
    <section class="page-body">
      <p>这一页还是空的。打开 <code>src/pages/${Component}.vue</code>，把内容写进来。</p>
    </section>
  </div>
</template>

<style scoped>
.${key}-page {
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

.page-body {
  color: var(--ink);
  font-size: 15px;
  line-height: 1.9;
}

.page-body code {
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--accent);
}
</style>
`
}

function indexPageTemplate({ key, label, desc, group }) {
  return `<script setup lang="ts">
/**
 * ${label} —— 由 Studio「板块」页签生成的文章索引页。
 *
 * 【这一页怎么收文章】
 *   像 /tutorials 收课表一样：文章 frontmatter 里写
 *     ${'`'}sectionGroup: ${group}${'`'}
 *   就会出现在下面的列表里，点进去还是熟悉的阅读页
 *   （目录、代码高亮、页边批注全是文章详情页自带的）。
 *   没有单独的数据文件，列表按日期从新到旧排。
 */
import { computed } from 'vue'
import { posts } from '@/composables/useContent'
import { useSeo } from '@/composables/useSeo'
import TapeLabel from '@/components/ui/TapeLabel.vue'
import GlowTitle from '@/components/motion/GlowTitle.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import RevealOnScroll from '@/components/motion/RevealOnScroll.vue'

useSeo({
  title: '${label}',
  description: '${desc}',
})

/** 收录标记为 ${group} 的文章；草稿不显示 */
const items = computed(() =>
  posts
    .filter((p) => p.sectionGroup === '${group}' && !p.draft)
    .sort((a, b) => b.date.localeCompare(a.date)),
)
</script>

<template>
  <div class="container ${key}-page">
    <header class="page-head">
      <TapeLabel>${key}</TapeLabel>
      <h1 class="page-title t-display"><GlowTitle text="${label}" /></h1>
      <p class="page-desc">${desc}</p>
    </header>

    <EmptyState
      v-if="!items.length"
      title="还没有收录的文章"
      :desc="'给文章的 frontmatter 加一行 sectionGroup: ${group}，它就会出现在这里。'"
    />

    <div class="list">
      <RevealOnScroll
        v-for="(entry, i) in items"
        :key="entry.path"
        :delay="Math.min(i * 40, 160)"
      >
        <RouterLink :to="entry.path" class="row">
          <span class="main">
            <span class="title">{{ entry.title }}</span>
            <span class="summary">{{ entry.summary }}</span>
            <span class="meta">
              {{ entry.date }}
              <template v-if="entry.tags.length">
                <span class="dot" aria-hidden="true">·</span>
                {{ entry.tags.slice(0, 3).join(' / ') }}
              </template>
            </span>
          </span>
          <span class="arrow" aria-hidden="true">→</span>
        </RouterLink>
      </RevealOnScroll>
    </div>
  </div>
</template>

<style scoped>
.${key}-page {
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

.list {
  display: grid;
  gap: 10px;
}

.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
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

.row:hover {
  border-color: var(--accent);
  transform: translateX(3px);
}

.main {
  min-width: 0;
  display: grid;
  gap: 5px;
}

.title {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink);
}

.summary {
  font-size: 13px;
  line-height: 1.7;
  color: var(--ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.meta {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.06em;
  color: var(--ink-soft);
  opacity: 0.85;
}

.dot {
  margin: 0 4px;
}

.arrow {
  color: var(--ink-soft);
  opacity: 0.5;
  transition: opacity var(--t-fast) var(--ease-out);
}

.row:hover .arrow {
  color: var(--accent);
  opacity: 1;
}

@media (max-width: 560px) {
  .row {
    grid-template-columns: minmax(0, 1fr);
    padding: 12px;
  }

  .arrow {
    display: none;
  }
}
</style>
`
}

/** 索引型的开张说明文章（用户可随手改或删） */
function introPostTemplate({ label, group, Component, category }) {
  const today = new Date().toISOString().slice(0, 10)
  return `---
title: 「${label}」板块开张
date: ${today}
category: ${category}
tags: [公告, ${label}]
summary: 这个板块刚由 Studio 一键创建。这篇说明它怎么用：往哪里加文章、按什么规则收录。
closing: 板块的说明文不必长，能让人知道往哪写就行。
sectionGroup: ${group}
---

「${label}」是用 Studio 的「板块」页签一键生成的索引型板块。它本身不存内容——所有文章仍住在 \`content/posts/\` 里，本页只是按标记把它们排出来。

## 怎么往这里加文章

给任意文章的 frontmatter 加一行：

\`\`\`yaml
sectionGroup: ${group}
\`\`\`

然后重建内容索引（Studio「构建」页签 → 重建内容索引，或命令行 \`npm run content:index\`），文章就会出现在板块列表里，按日期从新到旧排。

## 想改板块本身

- 改外观：\`src/pages/${Component}.vue\`，这一页的排版都在里面
- 改标题 / 描述：页面组件顶部的 \`useSeo()\`
- 改收录标记：页面组件里 \`sectionGroup === '…'\` 那一行，和文章 frontmatter 保持一致即可

这篇说明文可以随时改写或删除；删掉后板块列表为空，会显示空状态提示。
`
}

/* ── 主入口：算计划 ───────────────────────────────────────── */

/**
 * @param {object} input
 *   key       导航 key + FAB key + 路由 name（kebab-case）
 *   label     显示名（中文）
 *   desc      一句话描述（SEO + 页面副标题）
 *   form      'blank' | 'index'
 *   path      路由路径（默认 /<key>）
 *   icon      FAB 图标 key；KNOWN_ICONS 里的直接用，表外的当作新 lucide 图标
 *   category  索引型说明文章的分类（白名单内）
 *   group     索引型的收录标记（默认 = label）
 */
export function planSection(root, input = {}) {
  const key = String(input.key || '').trim()
  const label = String(input.label || '').trim()
  const desc = String(input.desc || '').trim() || `${label}——本站的一个新板块。`
  const form = input.form === 'index' ? 'index' : 'blank'
  const path = String(input.path || '').trim() || `/${key}`
  const icon = String(input.icon || '').trim() || 'sparkles'
  const category = String(input.category || 'tech').trim()
  const group = String(input.group || '').trim() || label

  /* ── 逐项校验（先校验后生成，错误一次说清）────────────── */
  const errors = []
  if (!/^[a-z][a-z0-9-]*$/.test(key))
    errors.push('key 要是小写字母开头的小写 kebab-case（例：notes、my-corner）')
  if (!label) errors.push('显示名不能为空')
  if (label.length > 12) errors.push('显示名别超过 12 个字（导航和 FAB 面板放不下）')
  if (!/^\/[a-z0-9/-]*$/.test(path) || path.endsWith('/'))
    errors.push('路径要以 / 开头，只用小写字母、数字、短横线（例：/notes）')
  if (form === 'index' && !CATEGORY_KEYS.includes(category))
    errors.push(`说明文章的分类只能是 ${CATEGORY_KEYS.join(' / ')}`)

  const Component = toPascal(key)
  const vueRel = `src/pages/${Component}.vue`

  // 冲突检查：key / 路径 / 组件文件，任何一个已存在都不能建
  const siteConfig = read(join(root, 'src/data/site.config.ts'))
  const routerSrc = read(join(root, 'src/router/index.ts'))
  if (key && siteConfig.includes(`key: '${key}'`))
    errors.push(`key「${key}」已经在 site.config.ts 里用过了（navItems 或 siteSections）`)
  if (path !== `/${key}` && routerSrc.includes(`path: '${path}'`))
    errors.push(`路由「${path}」已经存在（router/index.ts）`)
  if (existsSync(join(root, vueRel))) errors.push(`页面文件已存在：${vueRel}`)
  if (errors.length) return { ok: false, error: errors.join('；') }

  // 图标：表内的直接用；表外的要过 lucide 存在性校验，并计划改 FabMenu
  let iconError = null
  const newIconPascal = toPascal(icon)
  if (!KNOWN_ICONS.includes(icon)) iconError = assertLucideIcon(root, icon)
  if (iconError) return { ok: false, error: iconError }

  const files = []
  const addCreate = (file, descText, content) =>
    files.push({ file, action: 'create', desc: descText, content })
  const addEdit = (file, descText, res) => {
    if (res.error) throw new Error(`${file}：${res.error}`)
    files.push({
      file,
      action: 'edit',
      desc: res.diff.desc,
      anchor: res.diff.anchor,
      lines: res.diff.lines,
      content: res.content,
    })
  }
  const editFile = (rel, fn) => addEdit(rel, null, fn(read(join(root, rel))))

  /* ── ① 页面本体 ─────────────────────────────────────── */
  addCreate(
    vueRel,
    form === 'blank'
      ? '新建页面组件（空白单页，内容直接写在模板里）'
      : '新建页面组件（文章索引型，按 sectionGroup 收文章）',
    form === 'blank'
      ? blankPageTemplate({ key, label, desc, Component })
      : indexPageTemplate({ key, label, desc, group }),
  )

  /* ── ② 路由（插在 404 catch-all 之前）───────────────── */
  addEdit(
    'src/router/index.ts',
    null,
    insertBefore(
      routerSrc,
      "  {\n    path: '/:pathMatch(.*)*',",
      [
        '  {',
        '    /**',
        `     * ${label}。`,
        '     * 由 Studio「板块」页签生成；页面本体在 src/pages/' + Component + '.vue。',
        '     */',
        `    path: '${path}',`,
        `    name: '${key}',`,
        `    component: () => import('@/pages/${Component}.vue'),`,
        '  },',
      ],
      `在 404 路由之前插入 ${path} 的路由块`,
    ),
  )

  /* ── ③ 导航注册：navItems + siteSections ───────────── */
  addEdit(
    'src/data/site.config.ts',
    null,
    insertBefore(
      siteConfig,
      '] as const\n\nexport type NavItem = (typeof navItems)[number]',
      [`  { key: '${key}', label: '${label}', path: '${path}', visible: false },`],
      'navItems 追加新板块（visible: false，默认不上顶栏）',
    ),
  )
  const siteConfigNew = files[files.length - 1].content
  addEdit(
    'src/data/site.config.ts',
    null,
    insertBefore(
      siteConfigNew,
      "  { key: 'changelog', label: '更新日志', group: '页面', path: '/changelog', icon: 'scroll' },",
      [`  { key: '${key}', label: '${label}', group: '页面', path: '${path}', icon: '${icon}' },`],
      'siteSections「页面」组追加新板块（FAB 面板入口）',
    ),
  )

  /* ── ④ hiddenNav 默认值（0.12.0 踩过的坑：漏了会上顶栏）── */
  editFile('src/composables/useSettings.ts', (text) =>
    replaceOnce(
      text,
      "  hiddenNav: ['tools', 'tutorials', 'now', 'credits'],",
      `  hiddenNav: ['tools', 'tutorials', 'now', 'credits', '${key}'],`,
      'hiddenNav 默认值补上新 key（否则它会默认出现在顶栏）',
    ),
  )

  /* ── ⑤ sitemap ─────────────────────────────────────── */
  editFile('scripts/postbuild.mjs', (text) =>
    insertBefore(text, "    '/now',", [`    '${path}',`], 'sitemap staticPaths 追加新页面'),
  )

  /* ── ⑥ 表外新图标：FabMenu 的 import + NAV_ICONS 各加一行 ── */
  if (!KNOWN_ICONS.includes(icon)) {
    editFile('src/components/fab/FabMenu.vue', (text) =>
      replaceOnce(
        text,
        "  GraduationCap,\n  X,\n} from '@lucide/vue'",
        `  GraduationCap,\n  ${newIconPascal},\n  X,\n} from '@lucide/vue'`,
        `从 @lucide/vue 导入 ${newIconPascal} 图标`,
      ),
    )
    const fabNow = files[files.length - 1].content
    addEdit(
      'src/components/fab/FabMenu.vue',
      null,
      insertBefore(
        fabNow,
        '  graduation: GraduationCap,\n} as const',
        [`  ${icon}: ${newIconPascal},`],
        `NAV_ICONS 图标表加「${icon}」`,
      ),
    )
  }

  /* ── ⑦ 索引型：附一篇开张说明文 ──────────────────────── */
  if (form === 'index') {
    addCreate(
      `content/posts/${new Date().getFullYear()}/${key}-intro.md`,
      `新建说明文章（sectionGroup: ${group}，让板块开箱有内容；可改可删）`,
      introPostTemplate({ label, group, Component, category }),
    )
  }

  return { ok: true, files, component: Component, path, icon, form, group }
}

function read(file) {
  if (!existsSync(file)) throw new Error(`文件不存在：${file}`)
  return readFileSync(file, 'utf8')
}
