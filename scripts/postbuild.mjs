/**
 * 构建后处理脚本 —— vite-ssg 构建完成后自动运行。
 *
 * 【它做什么】
 *   1. 生成 sitemap（dist/sitemap.xml）
 *   2. 生成 404.html（GitHub Pages 需要它来接住错误路由）
 *   3. 跑 Pagefind 建搜索索引
 *   4. 拷一份 .nojekyll（让 Pages 别把 _ 开头的目录当特殊文件）
 *
 * 你不用改这个文件。改内容、改配置就够了。
 */

import {
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
  rmSync,
  statSync,
  mkdirSync,
} from 'node:fs'
import { join, dirname, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { site } from '../src/data/site.config.ts'
import { backgroundName } from '../src/data/backgrounds.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')
const GEN = join(ROOT, 'src', 'generated')

if (!existsSync(DIST)) {
  console.error('[后处理] 找不到 dist 目录，构建可能失败了。')
  process.exit(1)
}

const index = JSON.parse(readFileSync(join(GEN, 'content.json'), 'utf8'))

/** 拼完整 URL */
const abs = (path) => `${site.url}${site.base.replace(/\/$/, '')}${path}`

/**
 * 番剧 meta 清单：build-anime-data.mjs 每次派生时生成
 * （[{id,title,summary≤160}]，约 5MB）。items 本体住数据仓库，
 * 主仓库的构建（本地/Actions）都靠这份清单，不再扫 items 目录。
 */
function animeMetas() {
  const manifest = join(ROOT, 'src', 'data', 'anime-item-meta.json')
  if (!existsSync(manifest)) return []
  try {
    return JSON.parse(readFileSync(manifest, 'utf8'))
  } catch {
    return []
  }
}

/* ─────────────────────────────────────────────────────────────
 * 1. sitemap（单个 sitemap，不用 index，个人站用不上分片）
 * ───────────────────────────────────────────────────────────── */
function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function buildSitemap() {
  // 不含 credits / secret / 404
  const staticPaths = [
    '/',
    '/posts',
    '/favorites',
    '/gallery',
    '/anime',
    '/tools',
    '/tutorials',
    '/now',
    '/about',
    '/changelog',
  ]
  const postPaths = index.posts.map((p) => p.path)

  /*
   * 番剧详情页也要进 sitemap。9312 个页面在补完简介与静态 meta 之后
   * 已经是「一页一部作品」的独立内容页（见后面的 meta 重写），
   * 不提交给搜索引擎等于白做。
   * 0.8.0 起 items 住数据仓库，这里读 build-anime-data.mjs 生成的
   * meta 清单（id/title/summary）；数据仓库不在时也能生成完整 sitemap。
   */
  const animePaths = animeMetas().map((m) => `/anime/${m.id}`)

  const all = [...staticPaths, ...postPaths, ...animePaths]

  const urls = all
    .map((p) => {
      const post = index.posts.find((x) => x.path === p)
      const lastmod = post ? (post.updated ?? post.date) : new Date().toISOString().slice(0, 10)
      return `  <url>
    <loc>${escapeXml(abs(p))}</loc>
    <lastmod>${lastmod}</lastmod>
  </url>`
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`
}

writeFileSync(join(DIST, 'sitemap.xml'), buildSitemap(), 'utf8')
console.log('[后处理] sitemap 已生成')

/* ─────────────────────────────────────────────────────────────
 * 3. robots.txt
 * ───────────────────────────────────────────────────────────── */
const robots = `User-agent: *
Allow: /
Disallow: /credits
Disallow: /secret

Sitemap: ${abs('/sitemap.xml')}
`
writeFileSync(join(DIST, 'robots.txt'), robots, 'utf8')

/* ─────────────────────────────────────────────────────────────
 * 4. 404.html —— GitHub Pages 会用它接住所有找不到的路径
 * ───────────────────────────────────────────────────────────── */
/*
 * vite-ssg 把 catch-all 路由渲染成 dist/404/index.html（一个目录），
 * 而 GitHub Pages 只认根目录下那个 404.html。
 *
 * 【为什么先读出来、再删掉、最后才写】
 *   第 6 步的 Pagefind 会扫整个 dist。如果 404.html 那时还在，
 *   搜索索引里就会多一条"这一页不见了"——搜索结果出现 404 页本身很怪。
 *   所以：先把内容读进内存 → 从 dist 里删掉 → 建完索引再写回来。
 *
 * 【不能拿 index.html 改名当 404】
 *   那样用户访问错地址看到的是首页内容，搜索引擎还会认为
 *   存在一个和首页完全重复的页面。
 */
const notFoundNested = join(DIST, '404', 'index.html')
const notFoundFlat = join(DIST, '404.html')
let notFoundHtml = null

/*
 * vite-ssg 对 /404 的落点有两种可能：dist/404/index.html 或 dist/404.html。
 * 两种都认，谁在就用谁，不用关心它是哪个版本的写法。
 */
const source = existsSync(notFoundFlat)
  ? notFoundFlat
  : existsSync(notFoundNested)
    ? notFoundNested
    : null

if (source) {
  notFoundHtml = readFileSync(source, 'utf8')
  // 暂时挪出 dist，免得被第 6 步的 Pagefind 收进搜索索引
  rmSync(notFoundFlat, { force: true })
  rmSync(join(DIST, '404'), { recursive: true, force: true })
  console.log('[后处理] 已取出 404 页面，暂时移出 dist（避免被搜索索引收录）')
} else {
  console.warn('[后处理] 没有找到 404 页面产物，检查 router 里的 catch-all 路由是否还在')
}

/* ─────────────────────────────────────────────────────────────
 * 4.5 番剧详情页的静态 meta —— vite-ssg 只渲染骨架，标题/简介是水合后才有的
 * ───────────────────────────────────────────────────────────── */
/*
 * 详情页的数据在 onMounted 里 fetch，预渲染时 item 还是 null，于是 9312 个
 * 页面的 <title> 全是「动漫年表 · 回声记录」、description 全是同一句兜底文案，
 * 连 <html lang> 都退回 unhead 默认的 en。搜索引擎会把它们当成重复页。
 *
 * 这里在构建后直接扫 items/{id}.json，把标题、简介、lang 写回每页的 HTML。
 * 水合后 Vue 仍会用自己的数据覆盖正文，meta 只影响爬虫与分享卡片。
 *
 * 为什么不塞进正文：正文是客户端渲染的，强行注入会和 hydration 的
 * loading 状态打架；meta 是静态的，改了没有副作用。
 */
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function rewriteAnimeMeta() {
  const animeDir = join(DIST, 'anime')
  if (!existsSync(animeDir)) return

  const metas = new Map(animeMetas().map((m) => [m.id, m]))
  let rewritten = 0
  for (const entry of readdirSync(animeDir)) {
    if (!entry.endsWith('.html')) continue
    const id = entry.slice(0, -5)
    const meta = metas.get(id)
    if (!meta) continue

    const title = meta.title
      ? `${meta.title} · 动漫年表 · ${site.title}`
      : `动漫年表 · ${site.title}`
    const rawDesc =
      (meta.summary || '').trim() || '按年份浏览全站动漫 IP 资料库，附站主评分与简介。'
    // meta description 太长会被截断显示，控制在 160 字以内
    const desc = rawDesc.length > 160 ? rawDesc.slice(0, 160) : rawDesc
    const t = escapeHtml(title)
    const d = escapeHtml(desc)

    let html = readFileSync(join(animeDir, entry), 'utf8')
    const before = html
    html = html
      .replace(/<html lang="[^"]*"/, '<html lang="zh-CN"')
      .replace(/<title>[^<]*<\/title>/, `<title>${t}</title>`)
      .replace(
        /<meta name="description" content="[^"]*">/,
        `<meta name="description" content="${d}">`,
      )
      .replace(
        /<meta property="og:title" content="[^"]*">/,
        `<meta property="og:title" content="${t}">`,
      )
      .replace(
        /<meta property="og:description" content="[^"]*">/,
        `<meta property="og:description" content="${d}">`,
      )
    if (html !== before) {
      writeFileSync(join(animeDir, entry), html, 'utf8')
      rewritten++
    }
  }
  console.log(`[后处理] 番剧详情页 meta 已重写：${rewritten} 页`)
}

rewriteAnimeMeta()

/* ─────────────────────────────────────────────────────────────
 * 5. .nojekyll —— 让 GitHub Pages 不做 Jekyll 处理
 *    （否则 _ 开头的文件/目录会被吞掉）
 * ───────────────────────────────────────────────────────────── */
writeFileSync(join(DIST, '.nojekyll'), '', 'utf8')

/* ─────────────────────────────────────────────────────────────
 * 6. Pagefind 搜索索引
 * ───────────────────────────────────────────────────────────── */
async function buildPagefind() {
  try {
    const { createIndex } = await import('pagefind')
    const { index } = await createIndex()

    /*
     * 必须指定中文，否则 Pagefind 会按默认的英文处理：
     * 英文按空格切词，中文没有空格，整段话会被当成一个巨大的"单词"，
     * 搜"番剧"永远搜不到。zh-cn 会启用中日韩的单字切分。
     */
    await index.addDirectory({ path: DIST, forceLanguage: 'zh-cn' })
    await index.writeFiles({ outputPath: join(DIST, 'pagefind') })
    console.log('[后处理] Pagefind 搜索索引已生成（zh-cn）')
  } catch (err) {
    console.warn('[后处理] Pagefind 索引失败（不影响站点运行）：', err.message)
  }
}

await buildPagefind()

/* 现在索引建好了，把 404 页写回根目录：GitHub Pages 只会认这里的 404.html */
if (notFoundHtml) {
  writeFileSync(join(DIST, '404.html'), notFoundHtml, 'utf8')
  console.log('[后处理] 404.html 已放回根目录')
}

/* ─────────────────────────────────────────────────────────────
 * 7. 检查构建产物里有没有漏掉的占位文案
 * ───────────────────────────────────────────────────────────── */
function scanForPlaceholders(dir) {
  const hits = []
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name)
      if (entry.isDirectory()) {
        walk(p)
      } else if (entry.name.endsWith('.html')) {
        const text = readFileSync(p, 'utf8')
        for (const marker of ['TODO', '占位图', 'PLACEHOLDER', 'lorem ipsum']) {
          if (text.includes(marker)) {
            hits.push(`${p.replace(ROOT, '')}: ${marker}`)
          }
        }
      }
    }
  }
  walk(dir)
  return hits
}

const placeholders = scanForPlaceholders(DIST)
if (placeholders.length) {
  console.warn('[后处理] 发现疑似占位文案：')
  for (const h of placeholders) console.warn('  -', h)
}

/* ── 首页背景图预加载 ─────────────────────────────────────────── */

/*
 * 首页背景的种子固定是 route:/，构建期就能算出是哪张（现在是 bg-34.webp）。
 *
 * vite-ssg 已经把它写进 <body> 里 PageBackdrop 的 inline style，所以浏览器
 * 解析 HTML 时就能发现这张图，不存在"等 JS 水合才知道要下哪张"的问题。
 * 但 CSS 背景的取图优先级低于 <head> 里的 preload，加到 head 能让它更早开始下载，
 * 减少"背景比文字晚一拍刷出来"的观感。
 *
 * 只给 index.html 加。文章页各有各的背景，预加载首页那张纯属浪费流量。
 */
const homeHtmlPath = join(DIST, 'index.html')
if (existsSync(homeHtmlPath)) {
  let html = readFileSync(homeHtmlPath, 'utf8')

  // 主视觉：模板里原本写了这条 preload，vite-ssg 会把它复制到全部 9000+ 页，
  // 每页白下 300KB。现在只在首页补上（模板里已删掉）。
  const heroHref = `${site.base}art/hero.webp`
  const heroTag = `<link rel="preload" as="image" href="${heroHref}" fetchpriority="high" />`
  if (!html.includes(heroTag)) {
    html = html.replace('</head>', `  ${heroTag}\n  </head>`)
  }

  const href = `${site.base}art/bg/${backgroundName('route:/')}`
  const tag = `<link rel="preload" as="image" href="${href}" />`
  // 重复跑 postbuild 时不要堆一串相同的 preload
  if (!html.includes(tag)) {
    html = html.replace('</head>', `  ${tag}\n  </head>`)
    console.log(`[后处理] 首页背景已预加载：${href}`)
  }
  writeFileSync(homeHtmlPath, html, 'utf8')
}

/* ─────────────────────────────────────────────────────────────
 * 8. 体积盘点 —— About 页「这一册有多重」的数据源
 * ───────────────────────────────────────────────────────────── */
/*
 * GitHub Pages 的站点软上限是 1GB。这里在所有产物都生成完之后
 * 量一次 dist 的真实体积（含 sitemap、pagefind、全部预渲染页），
 * 连同 data-repo/ 本地副本（番剧数据仓库，那边是另一个仓库、
 * 另算一份 1GB）的体积一起写进 site-size.json。
 *
 * 【为什么构建期量而不是运行时】
 *   浏览器量不了服务器上的文件。构建期量一次、落成 JSON，
 *   About 页 fetch 它就行，数字永远和上次发布完全一致。
 *   加了大文件后要重跑构建数字才会动——本来发布也是靠构建，正好。
 *
 * 【双写】dist/data/ 给线上 About 页；public/data/ 给 dev 模式
 *   （dev server 直接 serve public/，没跑过构建时也有数可读）。
 */
const PAGE_LIMIT = 1024 * 1024 * 1024 // 1GB 软上限

function measureDir(dir, excluded = new Set()) {
  let bytes = 0
  const groups = new Map()

  function add(top, type, size) {
    if (!groups.has(top)) groups.set(top, { bytes: 0, types: new Map() })
    const group = groups.get(top)
    group.bytes += size
    group.types.set(type, (group.types.get(type) ?? 0) + size)
    bytes += size
  }

  const walk = (current, top = '(root)') => {
    let entries
    try {
      entries = readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (excluded.has(entry.name)) continue
      const path = join(current, entry.name)
      if (entry.isDirectory()) {
        walk(path, current === dir ? entry.name : top)
        continue
      }
      try {
        add(top, extname(entry.name).toLowerCase() || '(noext)', statSync(path).size)
      } catch {
        /* 量测途中被删掉的文件不计 */
      }
    }
  }
  walk(dir)

  return {
    bytes,
    directories: [...groups.entries()]
      .map(([key, group]) => ({
        key,
        bytes: group.bytes,
        types: [...group.types.entries()]
          .map(([type, size]) => ({ key: type, bytes: size }))
          .sort((a, b) => b.bytes - a.bytes),
      }))
      .sort((a, b) => b.bytes - a.bytes),
  }
}

function writeSiteSize() {
  // .vite 是 vite-ssg 的构建缓存（ssr-manifest.json），不随站点发布，不计入书架占用
  const siteReport = measureDir(DIST, new Set(['.vite']))
  const siteBytes = siteReport.bytes

  const dataRepoDir = join(ROOT, 'data-repo')
  let dataRepoBytes = null
  let dataRepoDirectories = []
  if (existsSync(join(dataRepoDir, '.git'))) {
    const dataReport = measureDir(dataRepoDir, new Set(['.git']))
    dataRepoBytes = dataReport.bytes
    dataRepoDirectories = dataReport.directories
  }

  const payload =
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        limitBytes: PAGE_LIMIT,
        siteBytes,
        dataRepoBytes,
        siteDirectories: siteReport.directories,
        dataRepoDirectories,
      },
      null,
      2,
    ) + '\n'

  mkdirSync(join(DIST, 'data'), { recursive: true })
  writeFileSync(join(DIST, 'data', 'site-size.json'), payload, 'utf8')
  mkdirSync(join(ROOT, 'public', 'data'), { recursive: true })
  writeFileSync(join(ROOT, 'public', 'data', 'site-size.json'), payload, 'utf8')

  const mb = (siteBytes / 1024 / 1024).toFixed(1)
  const dataMb =
    dataRepoBytes === null ? '未连接' : `${(dataRepoBytes / 1024 / 1024).toFixed(1)} MB`
  console.log(`[后处理] 体积盘点已写入 site-size.json（本站 ${mb} MB / 数据仓库 ${dataMb}）`)
}

writeSiteSize()

console.log('[后处理] 完成')
