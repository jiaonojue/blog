#!/usr/bin/env node
/**
 * 本地可视化编辑器（Studio）
 *
 * 用法：
 *   npm run studio
 *   然后浏览器打开 http://127.0.0.1:4318
 *
 * 设计原则：
 *   - 只监听 127.0.0.1，不对外网开放
 *   - 所有写入先备份到 .studio-backups/，再原子替换
 *   - 路径只允许落在 content/ 和 public/ 里，防目录穿越
 *   - 不引入新依赖：HTTP 用 node:http，Markdown 预览复用仓库已有的
 *     markdown-it-async + shiki，图片转 WebP 调本机 Pillow
 *
 * 它不替代命令行：构建、部署仍然走 npm run build / git push。
 * 这里只是把"改一个 md / 改一条番剧 / 传一张图"变成点选。
 */
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { networkInterfaces } from 'node:os'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import matter from 'gray-matter'
import { createAnimeMatcher } from '../src/lib/anime-match.mjs'
import { installLinkRules } from './lib/site-links.mjs'
import { planSection } from './section-plan.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CONTENT = join(ROOT, 'content')
const POSTS = join(CONTENT, 'posts')
// 0.8.0 起番剧数据/封面住数据仓库（data-repo/，嵌套 git 仓库）；
// 小说（/api/novel/*，0.8.0 新增）也写那里。public/ 只剩站点自己的素材。
const DATA_REPO = join(ROOT, 'data-repo')
const ITEMS = join(DATA_REPO, 'data', 'anime', 'items')
const PUBLIC = join(ROOT, 'public')
const BACKUPS = join(ROOT, '.studio-backups')
const PORT = Number(process.env.STUDIO_PORT) || 4318

/*
 * 局域网模式（给手机 Studio 用）。
 *
 * 默认只听 127.0.0.1。手机要连就得开 STUDIO_LAN=1，此时绑定 0.0.0.0，
 * 并且非本机请求必须带令牌 —— 因为 /api/publish 会直接推线上仓库，
 * 把它敞开给整个 Wi-Fi 等于谁连上谁都能发布。
 *
 * 令牌每次启动随机生成（除非用 STUDIO_TOKEN 指定），打印在终端里，
 * 在手机设置页填一次就记住了。它只活在这一次进程里，不写盘。
 */
const LAN = process.env.STUDIO_LAN === '1'
const LAN_TOKEN = process.env.STUDIO_TOKEN || randomBytes(9).toString('hex')

/** 判断请求是否来自本机。开了局域网也照样信任回环，桌面端无需填令牌 */
function isLoopback(req) {
  const addr = req.socket.remoteAddress || ''
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
}

const CATEGORIES = ['anime', 'tech', 'essay', 'fragment']

/* ── 基础工具 ───────────────────────────────────────────── */

function json(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function fail(res, status, message, extra = {}) {
  json(res, status, { ok: false, error: message, ...extra })
}

async function readBody(req, limit = 12 * 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('请求体太大（上限 12MB）')
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/** 把用户给的相对路径收进 allowed 目录，拒绝绝对路径和 .. */
function safePath(base, relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) throw new Error('缺少路径')
  const cleaned = relPath.replace(/\\/g, '/').replace(/^\/+/, '')
  if (cleaned.includes('..')) throw new Error('路径里不能有 ..')
  const abs = resolve(base, cleaned)
  const baseAbs = resolve(base)
  if (abs !== baseAbs && !abs.startsWith(baseAbs + sep)) throw new Error('路径越界')
  return abs
}

function contentPath(p) {
  // 允许用户从仓库根写 content/...，统一收成相对 content/ 的路径
  return String(p || '')
    .replace(/^\/+/, '')
    .replace(/^content\//, '')
}

function ensureDir(p) {
  mkdirSync(p, { recursive: true })
}

function atomicWrite(file, content) {
  ensureDir(dirname(file))
  /*
   * 保持文件原来的换行风格。
   *
   * 数据仓库在 Windows 上 checkout 出来是 CRLF（core.autocrlf=true），
   * 而这里拼出来的内容全是 LF。直接写会把整篇行尾换掉 —— git 于是把
   * 文件标成已修改，实际内容一个字没变。用户看到"点了一次保存就脏了"。
   */
  if (existsSync(file) && !content.includes('\r\n')) {
    const old = readFileSync(file, 'utf8')
    if (old.includes('\r\n')) content = content.replace(/\n/g, '\r\n')
  }
  const tmp = `${file}.studio-tmp-${process.pid}`
  writeFileSync(tmp, content, 'utf8')
  renameSync(tmp, file)
}

/** 写入前备份：.studio-backups/2026-12-04T01-02-03/content/posts/... */
function backup(absFile) {
  if (!existsSync(absFile)) return null
  const rel = relative(ROOT, absFile)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const dest = join(BACKUPS, stamp, rel)
  ensureDir(dirname(dest))
  writeFileSync(dest, readFileSync(absFile))
  return relative(ROOT, dest)
}

async function formatFile(abs) {
  /*
   * 数据仓库（data-repo）的文件单独走一条路。
   *
   * 那边的数组惯例是「短就单行」："tags": ["音乐", "乐队"]，超长才换行。
   * 而 JSON.stringify(item, null, 2) 会把所有数组都拆成多行，所以存完
   * 必须再收一次。
   *
   * 不能用 CLI：.prettierignore 里排除了整个 data-repo（它是独立 git
   * 仓库，不想让根目录的 npm run format 去动它），CLI 会静默跳过 ——
   * 结果就是"每次保存都多出一堆无关 diff"。JS API 不受 ignore 约束。
   */
  if (abs.startsWith(DATA_REPO + sep)) {
    const prettier = await import('prettier')
    const opts = await prettier.resolveConfig(abs)
    const text = readFileSync(abs, 'utf8')
    /*
     * endOfLine 强制 'auto'：数据仓库在 Windows 上 checkout 出来是 CRLF，
     * 而 .prettierrc 里写的是 'lf'。照配置走会把整个文件的行尾换掉，
     * 于是"没改内容"也显示成整篇重写。auto 会保持文件原来的风格。
     */
    const out = await prettier.format(text, { ...opts, endOfLine: 'auto', filepath: abs })
    if (out !== text) writeFileSync(abs, out)
    return
  }
  await runProcess('npx', ['prettier', '--write', '--log-level', 'silent', abs], 60000)
}

function listMarkdown(dir) {
  const out = []
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listMarkdown(p))
    else if (entry.name.endsWith('.md')) out.push(p)
  }
  return out
}

function postMeta(absFile) {
  const raw = readFileSync(absFile, 'utf8')
  const { data } = matter(raw)
  // YAML 里不带引号的日期会被 gray-matter 解析成 Date 对象，
  // 直接 String() 会变成 "Tue Nov 10 2026…"，列表里日期就乱了。
  const date =
    data.date instanceof Date
      ? data.date.toISOString().slice(0, 10)
      : data.date
        ? String(data.date).slice(0, 10)
        : ''
  return {
    path: relative(CONTENT, absFile).replace(/\\/g, '/'),
    title: data.title ?? '',
    date,
    category: data.category ?? '',
    tags: Array.isArray(data.tags) ? data.tags : [],
    summary: data.summary ?? '',
    draft: Boolean(data.draft),
  }
}

/* ── Markdown 预览（复用仓库的高亮配置）─────────────────── */

let md = null
let highlighter = null

async function getRenderer() {
  if (md) return md
  const MarkdownItAsync = (await import('markdown-it-async')).default
  const { fromAsyncCodeToHtml } = await import('@shikijs/markdown-it/async')
  const { createHighlighter } = await import('shiki')
  highlighter = await createHighlighter({
    themes: ['github-light', 'vitesse-dark'],
    langs: ['ts', 'js', 'json', 'vue', 'html', 'css', 'bash', 'shell', 'python', 'md', 'yaml'],
  })
  md = MarkdownItAsync({ html: true, linkify: true })
  // 预览链接规则与构建脚本一致：内链拼 base、外链新窗口
  installLinkRules(md)
  md.use(
    fromAsyncCodeToHtml(
      async (code, options) =>
        highlighter.codeToHtml(code, {
          ...options,
          themes: { light: 'github-light', dark: 'vitesse-dark' },
        }),
      { defaultLanguage: 'text', defaultColor: 'light' },
    ),
  )
  return md
}

/* ── 接口 ───────────────────────────────────────────────── */

async function apiPosts(req, res) {
  const files = listMarkdown(POSTS)
  const posts = files
    .map(postMeta)
    .sort((a, b) => b.date.localeCompare(a.date) || a.path.localeCompare(b.path))
  json(res, 200, { ok: true, posts })
}

async function apiPostGet(req, res, url) {
  const rel = url.searchParams.get('path')
  const abs = safePath(CONTENT, contentPath(rel))
  if (!existsSync(abs)) return fail(res, 404, '文章不存在')
  json(res, 200, { ok: true, path: rel, content: readFileSync(abs, 'utf8') })
}

async function apiPostSave(req, res) {
  const body = await readBody(req)
  const abs = safePath(CONTENT, contentPath(body.path))
  if (extname(abs) !== '.md') return fail(res, 400, '只允许保存 .md 文件')
  if (typeof body.content !== 'string' || !body.content.trim()) return fail(res, 400, '内容为空')

  let parsed
  try {
    parsed = matter(body.content)
  } catch (err) {
    return fail(res, 400, `frontmatter 解析失败：${err.message}`)
  }
  const d = parsed.data
  const warnings = []
  if (!d.title) return fail(res, 400, 'frontmatter 缺少 title')
  if (!d.date) warnings.push('缺少 date，列表页会没有日期')
  if (!d.category) warnings.push('缺少 category，文章不会进任何版块')
  else if (!CATEGORIES.includes(d.category))
    warnings.push(`category「${d.category}」不在 ${CATEGORIES.join(' / ')} 里`)
  if (!d.summary) warnings.push('缺少 summary，列表卡片会是空的')
  if ((d.summary ?? '').length > 120) warnings.push('summary 超过 120 字，列表里可能被截断')

  const bak = backup(abs)
  atomicWrite(abs, body.content)
  await formatFile(abs)
  json(res, 200, { ok: true, backup: bak, warnings })
}

/* ── 导入 txt / md ────────────────────────────────────────
 *
 * 把「一个文本文件」变成「一篇能进列表的文章」，字段这样补齐：
 *   标题 ← frontmatter title → 第一个 # 标题 → 文件名
 *   日期 ← frontmatter date → 今天
 *   分类 ← frontmatter category（不在可选范围就退回随笔）
 *   摘要 ← frontmatter summary → 正文第一段（去掉 Markdown 标记，截 90 字）
 * 其余 frontmatter 字段（tags / cover / notes…）原样保留。
 * .txt 通常没有 frontmatter，整个文件就是正文。
 *
 * 编码在浏览器端先处理（UTF-8 解不开就按 GBK 再试一次），
 * 这里收到的永远是正常字符串。
 */

const POST_IMPORT_EXTS = ['.md', '.markdown', '.txt', '.text']
const POST_IMPORT_LIMIT = 2 * 1024 * 1024

function dateOnly(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  const s = String(value ?? '').trim()
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ''
}

function headingOf(text) {
  // 只认一级标题当"文档标题"：## 小节是正文结构，不能拿来命名整篇文章
  const m = text.match(/^#[ \t]+(.+)$/m)
  return m ? m[1].replace(/[ \t]+#+[ \t]*$/, '').trim() : ''
}

/** 纯文本的首行常被当标题：短、后面还空了一行 */
function firstLineTitle(text) {
  const lines = text.split(/\r?\n/)
  const first = (lines[0] || '').trim()
  if (!first || first.length > 40) return ''
  if (/^[#>`\-*+|\d]/.test(first)) return ''
  if (/[。！？；：]$/.test(first)) return ''
  const rest = lines.slice(1)
  const nextText = rest.find((line) => line.trim())
  if (!nextText) return ''
  // 首行和下一段之间最好空一行，否则更像正文的一部分
  return rest[0]?.trim() ? '' : first
}

/**
 * 摘要用：中英混排的行合并。
 * 中文换行之间不该插空格（"换新的\n灯箱" 合并成 "换新的灯箱"），
 * 英文单词断开才补一个空格。
 */
function joinLines(lines) {
  let out = ''
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (!out) {
      out = line
      continue
    }
    const cjk = (ch) => /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/.test(ch)
    out += cjk(out[out.length - 1]) || cjk(line[0]) ? '' : ' '
    out += line
  }
  return out
}

function summaryOf(text) {
  // 只取正文的第一个段落块：摘要要的是文章的"开头一句"，
  // 把后面几节的内容也拼进来会念成一段没有主语的话。
  const blocks = text
    .replace(/```[\s\S]*?```/g, '\n\n')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/^\|.*\|$/gm, '')
    .split(/\n{2,}/)
  let paragraph = ''
  for (const block of blocks) {
    const trimmed = block.trim()
    if (!trimmed) continue
    // 标题块、纯列表块都不当摘要：摘要要一句完整的话，不是一串条目
    if (/^#{1,6}[ \t]/.test(trimmed)) continue
    if (trimmed.split(/\r?\n/).every((line) => /^[>\-*+\d]/.test(line.trim()))) continue
    const cleaned = block
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/^#{1,6}[ \t]+.*$/gm, '')
      .replace(/^[>\-*+][ \t]?/gm, '')
      .replace(/[*_`~|]/g, '')
      .trim()
    if (cleaned) {
      paragraph = cleaned
      break
    }
  }
  const plain = joinLines(paragraph.split(/\r?\n/))
  if (plain.length <= 90) return plain
  const cut = plain.slice(0, 90)
  const stop = Math.max(
    cut.lastIndexOf('。'),
    cut.lastIndexOf('！'),
    cut.lastIndexOf('？'),
    cut.lastIndexOf('.'),
    cut.lastIndexOf('!'),
    cut.lastIndexOf('?'),
  )
  return (stop >= 40 ? cut.slice(0, stop + 1) : cut).trim() + '…'
}

async function apiPostImport(req, res) {
  const body = await readBody(req)
  const filename = String(body.filename || '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .trim()
  if (!filename) return fail(res, 400, '缺少文件名')
  const ext = extname(filename).toLowerCase()
  if (!POST_IMPORT_EXTS.includes(ext)) return fail(res, 400, '只支持 .md / .txt')
  const text = String(body.text ?? '').replace(/^\uFEFF/, '')
  if (!text.trim()) return fail(res, 400, '文件是空的')
  if (Buffer.byteLength(text, 'utf8') > POST_IMPORT_LIMIT) {
    return fail(res, 413, '单篇文本上限 2MB')
  }

  let parsed
  try {
    parsed = matter(text)
  } catch {
    // txt 第一行恰好是 --- 会被当成 YAML 开头；解析失败就整段当正文
    parsed = { data: {}, content: text }
  }
  const data = parsed.data && typeof parsed.data === 'object' ? parsed.data : {}
  let raw = String(parsed.content || '').replace(/^\s*\n/, '')
  const warnings = []

  const date = dateOnly(data.date) || new Date().toISOString().slice(0, 10)
  let title = String(data.title || '').trim()
  if (!title) {
    const heading = headingOf(raw)
    if (heading) {
      title = heading
      // 只在 H1 就是正文第一行（文档标题）时删掉它：文章页本来就有一个大标题，
      // 留着会重复；正文中间的小标题不动。
      const lines = raw.split(/\r?\n/)
      const first = lines.findIndex((line) => line.trim())
      if (/^#[ \t]+/.test(lines[first] || '')) {
        raw = lines
          .slice(first + 1)
          .join('\n')
          .replace(/^\s*\n/, '')
      }
    }
  }
  if (!title) {
    // .txt 的首行通常就是标题：拿它当 title，并从正文里删掉，免得标题出现两次
    const lineTitle = firstLineTitle(raw)
    if (lineTitle) {
      title = lineTitle
      const lines = raw.split(/\r?\n/)
      const idx = lines.findIndex((line) => line.trim())
      raw = lines
        .slice(idx + 1)
        .join('\n')
        .replace(/^\s*\n/, '')
    }
  }
  if (!title) title = filename.replace(/\.[^.]+$/, '')
  if (!title) return fail(res, 400, '取不到标题，请在正文第一行加一个 # 标题')

  let category = String(data.category || '').trim()
  if (!CATEGORIES.includes(category)) {
    if (category) warnings.push(`分类「${category}」不在可选范围，已改为随笔`)
    category = 'essay'
  }

  let summary = String(data.summary || '').trim() || summaryOf(raw) || title
  if (summary.length > 110) summary = summary.slice(0, 110).trim() + '…'

  const slug = String(data.slug || '').trim() || slugFromName(filename, 'post')
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
    return fail(res, 400, `slug「${slug}」不合法：只能用英文字母、数字、短横线`)
  }

  const rel = `posts/${date.slice(0, 4)}/${slug}.md`
  const abs = safePath(CONTENT, contentPath(rel))
  if (existsSync(abs)) return fail(res, 409, `同名文章已存在：${rel}`)
  if (data.draft === true) warnings.push('frontmatter 里 draft: true，这篇不会出现在站上')

  // 按仓库习惯的字段顺序重排；其余字段（cover / notes / closing…）接在后面
  const extras = { ...data }
  for (const key of ['title', 'date', 'category', 'tags', 'summary', 'slug']) delete extras[key]
  if (extras.updated) extras.updated = dateOnly(extras.updated) || extras.updated
  const content = matter.stringify(raw.endsWith('\n') ? raw : raw + '\n', {
    title,
    date,
    category,
    tags: Array.isArray(data.tags) ? data.tags : [],
    summary,
    ...extras,
  })

  atomicWrite(abs, content)
  await formatFile(abs)
  json(res, 200, { ok: true, path: rel, title, date, category, summary, warnings })
}

async function apiPostDelete(req, res) {
  const body = await readBody(req)
  const abs = safePath(CONTENT, contentPath(body.path))
  // 只允许删 posts/ 下的文章：content/ 根目录那些是页面，误删会整页消失
  if (!abs.startsWith(POSTS + sep)) return fail(res, 400, '只能删除 content/posts/ 下的文章')
  if (extname(abs) !== '.md') return fail(res, 400, '只允许删除 .md 文件')
  if (!existsSync(abs)) return fail(res, 404, '文章不存在')
  const bak = backup(abs)
  rmSync(abs)
  json(res, 200, { ok: true, backup: bak })
}

async function apiPages(req, res) {
  const files = listMarkdown(CONTENT).filter(
    (f) => !relative(CONTENT, f).replace(/\\/g, '/').startsWith('posts/'),
  )
  json(res, 200, {
    ok: true,
    pages: files.map((f) => {
      const rel = relative(CONTENT, f).replace(/\\/g, '/')
      const data = matter(readFileSync(f, 'utf8')).data
      /*
       * 不同板块的 frontmatter 字段不一样：
       *   普通页面 → title
       *   tools/*  → name（它是一个工具条目，不是文章）
       *   now.md   → 连标题都没有，只有 updated
       * 以前只看 title，后两类在列表里就直接显示路径了。
       */
      const title = data.title || data.name || rel.replace(/\.md$/, '')
      return { path: rel, title: String(title) }
    }),
  })
}

async function apiPageGet(req, res, url) {
  const rel = url.searchParams.get('path')
  const abs = safePath(CONTENT, contentPath(rel))
  if (!existsSync(abs)) return fail(res, 404, '页面不存在')
  json(res, 200, { ok: true, path: rel, content: readFileSync(abs, 'utf8') })
}

async function apiPageSave(req, res) {
  const body = await readBody(req)
  const abs = safePath(CONTENT, contentPath(body.path))
  if (extname(abs) !== '.md') return fail(res, 400, '只允许保存 .md 文件')
  if (typeof body.content !== 'string' || !body.content.trim()) return fail(res, 400, '内容为空')
  const bak = backup(abs)
  atomicWrite(abs, body.content)
  await formatFile(abs)
  json(res, 200, { ok: true, backup: bak })
}

async function apiAnimeList(req, res, url) {
  const q = (url.searchParams.get('q') || '').trim().toLowerCase()
  const year = Number(url.searchParams.get('year')) || 0
  const limit = Math.min(Number(url.searchParams.get('limit')) || 50, 200)
  const offset = Math.max(Number(url.searchParams.get('offset')) || 0, 0)
  const files = readdirSync(ITEMS).filter((f) => f.endsWith('.json'))
  const all = []
  for (const f of files) {
    try {
      const it = JSON.parse(readFileSync(join(ITEMS, f), 'utf8'))
      if (year && it.year !== year) continue
      if (q) {
        const hay =
          `${it.title} ${it.originalTitle} ${(it.aliases || []).join(' ')} ${it.id}`.toLowerCase()
        if (!hay.includes(q)) continue
      }
      all.push({
        id: it.id,
        title: it.title,
        originalTitle: it.originalTitle,
        year: it.year,
        tags: it.tags || [],
      })
    } catch {
      /* 坏文件跳过，详情里会暴露 */
    }
  }
  all.sort((a, b) => b.year - a.year || a.id.localeCompare(b.id))
  json(res, 200, { ok: true, total: all.length, items: all.slice(offset, offset + limit) })
}

async function apiAnimeGet(req, res, id) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) return fail(res, 400, 'id 不合法')
  const abs = join(ITEMS, `${id}.json`)
  if (!existsSync(abs)) return fail(res, 404, '番剧不存在')
  json(res, 200, { ok: true, item: JSON.parse(readFileSync(abs, 'utf8')) })
}

/* ── 新建条目 + 标题自动匹配 ────────────────────────────────
 *
 * 评分表里加一部时用的是浏览器端的 match-index；
 * Studio 跑在 Node 里，直接读同一份索引和 items/，匹配规则完全一致。
 * 这样"在网页里加"和"在编辑器里加"不会给出两套结果。
 */

const MATCH_INDEX = join(DATA_REPO, 'data', 'anime', 'match-index.json')
let animeMatcher = null

function getAnimeMatcher() {
  if (animeMatcher) return animeMatcher
  if (!existsSync(MATCH_INDEX)) return null
  const data = JSON.parse(readFileSync(MATCH_INDEX, 'utf8'))
  // 索引是元组格式，createAnimeMatcher 自己会还原，封面按约定拼
  animeMatcher = createAnimeMatcher(data.items || [])
  return animeMatcher
}

async function apiAnimeMatch(req, res, url) {
  const q = (url.searchParams.get('q') || '').trim()
  if (q.length < 2) return json(res, 200, { ok: true, hits: [] })
  const matcher = getAnimeMatcher()
  if (!matcher) return fail(res, 500, 'match-index.json 不存在，先跑 npm run anime:build')
  const hits = matcher(q, { limit: 5 }).map((hit) => {
    const abs = join(ITEMS, `${hit.entry.id}.json`)
    let item = null
    try {
      if (existsSync(abs)) item = JSON.parse(readFileSync(abs, 'utf8'))
    } catch {
      /* 坏文件不影响匹配结果 */
    }
    return { score: hit.score, via: hit.via, entry: hit.entry, item }
  })
  json(res, 200, { ok: true, hits })
}

/**
 * 新建一条资料。id 必须自己给（或用匹配到的 id），不做拼音转写 ——
 * 站内 id 是 URL 的一部分，机器猜出来的不如人定的稳定。
 */
async function apiAnimeCreate(req, res) {
  const body = await readBody(req)
  const input = body.item
  if (!input || typeof input !== 'object') return fail(res, 400, '缺少 item')

  const id = String(input.id || '')
    .trim()
    .toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    return fail(res, 400, 'id 只能用小写字母、数字、短横线，且不能以短横线开头')
  }
  const abs = join(ITEMS, `${id}.json`)
  if (existsSync(abs)) {
    return fail(res, 409, `id「${id}」已存在。换一个 id，或直接打开已有条目编辑。`)
  }

  const title = String(input.title || '').trim()
  if (!title) return fail(res, 400, 'title 不能为空')
  const year = Number(input.year)
  if (!Number.isFinite(year) || year < 1900 || year > 2100) {
    return fail(res, 400, 'year 必须是 1900—2100 之间的数字')
  }

  // 标题唯一：和主数据的分条规则一致，同 IP 拆条要改标题（docs/anime-data-rules.md）
  for (const f of readdirSync(ITEMS).filter((x) => x.endsWith('.json'))) {
    try {
      const it = JSON.parse(readFileSync(join(ITEMS, f), 'utf8'))
      if (it.title === title) {
        return fail(res, 409, `标题「${title}」已被 items/${f} 使用；同一 IP 拆条请用不同标题`)
      }
    } catch {
      /* 跳过坏文件 */
    }
  }

  const MEDIA = ['动漫', '小说', '游戏', '漫画']
  const media = Array.isArray(input.media) ? input.media.filter((m) => MEDIA.includes(m)) : ['动漫']
  const item = {
    id,
    title,
    originalTitle: String(input.originalTitle || '').trim(),
    aliases: Array.isArray(input.aliases)
      ? input.aliases.filter((x) => typeof x === 'string' && x.trim())
      : [],
    year: Math.round(year),
    status: ['classic', 'finished', 'ongoing', 'upcoming'].includes(input.status)
      ? input.status
      : 'finished',
    cover: String(input.cover || '').trim(),
    summary: String(input.summary || ''),
    introduction: String(input.introduction || ''),
    studio: String(input.studio || ''),
    tags: Array.isArray(input.tags) ? input.tags.filter((x) => typeof x === 'string') : [],
    note: String(input.note || ''),
    // 小说/游戏/漫画也走同一个资料库；前台按 media 显示媒介标签
    media: media.length ? media : ['动漫'],
    watch: '',
  }

  atomicWrite(abs, JSON.stringify(item, null, 2) + '\n')
  await formatFile(abs)
  json(res, 200, { ok: true, id, item })
}

async function apiAnimeSave(req, res, id) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) return fail(res, 400, 'id 不合法')
  const body = await readBody(req)
  const item = body.item
  if (!item || typeof item !== 'object') return fail(res, 400, '缺少 item')

  const warnings = []
  if (item.id !== id) return fail(res, 400, 'item.id 与文件名不一致')
  if (!item.title || !String(item.title).trim()) return fail(res, 400, 'title 不能为空')
  if (!/[\u4e00-\u9fff]/.test(item.title)) warnings.push('标题里没有中文字符，确认一下是否要翻译')
  if (!item.year || item.year < 1995 || item.year > 2027)
    warnings.push('year 超出 1995—2027，可能被年份轴漏掉')
  if (!Array.isArray(item.tags)) return fail(res, 400, 'tags 必须是数组')
  if (typeof item.summary !== 'string') return fail(res, 400, 'summary 必须是字符串')
  if (!item.summary.trim()) warnings.push('summary 是空的，详情页会没有简介')
  if (item.cover) {
    if (!String(item.cover).startsWith('/images/anime/'))
      warnings.push('cover 应该以 /images/anime/ 开头')
    else if (!existsSync(join(DATA_REPO, item.cover.replace(/^\//, ''))))
      warnings.push('cover 文件不存在，页面会 404')
  } else warnings.push('没有 cover，详情页会是空封面')

  const abs = join(ITEMS, `${id}.json`)
  const bak = backup(abs)
  atomicWrite(abs, JSON.stringify(item, null, 2) + '\n')
  await formatFile(abs)
  json(res, 200, { ok: true, backup: bak, warnings })
}

async function apiPreview(req, res) {
  const body = await readBody(req)
  const renderer = await getRenderer()
  const html = await renderer.renderAsync(String(body.markdown || ''))
  json(res, 200, { ok: true, html })
}

async function apiUpload(req, res) {
  const body = await readBody(req)
  const name = String(body.filename || '').replace(/[\\/:*?"<>|]/g, '-')
  if (!name) return fail(res, 400, '缺少文件名')
  const target = body.dir === 'anime' ? 'data-repo/images/anime' : 'public/art/posts'
  const slug = `${Date.now()}-${name.replace(/\.[^.]+$/, '')}`.replace(/\s+/g, '-')
  const rawPath = join(ROOT, target, `.upload-${slug}.tmp`)
  ensureDir(dirname(rawPath))
  const buf = Buffer.from(String(body.data || '').replace(/^data:[^;]+;base64,/, ''), 'base64')
  if (!buf.length) return fail(res, 400, '图片是空的')
  writeFileSync(rawPath, buf)

  const outPath = join(ROOT, target, `${slug}.webp`)
  // 把转换脚本写成临时 .py 再执行：Windows 下 `py -3 -c "多行代码"` 经过
  // shell 会被引号和换行拆坏（实测报 "Argument expected for the -c option"）。
  const pyFile = join(ROOT, 'tmp', `studio-upload-${process.pid}.py`)
  const py = `
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGBA")
maxw = 900 if "/anime/" in dst.replace("\\\\", "/") else 1600
if im.width > maxw:
    im = im.resize((maxw, round(im.height * maxw / im.width)), Image.LANCZOS)
im.save(dst, "WEBP", quality=82, method=6)
print(im.width, im.height)
`
  writeFileSync(pyFile, py, 'utf8')
  const result = await runProcess('py', ['-3', pyFile, rawPath, outPath], 120000).catch(() =>
    runProcess('python3', [pyFile, rawPath, outPath], 120000),
  )
  rmSync(pyFile, { force: true })
  rmSync(rawPath, { force: true })
  if (result.code !== 0) {
    return fail(res, 500, `WebP 转换失败：${result.out.slice(-500)}`)
  }
  // 返回给前端的"站点相对路径"：数据仓库里的文件剥掉 data-repo 前缀，
  // 站点素材剥掉 public 前缀——前端拿到的都是 /images/... 这种地址
  const sitePath = target.startsWith('data-repo/')
    ? `/${relative(join(ROOT, 'data-repo'), outPath).replace(/\\/g, '/')}`
    : `/${relative(PUBLIC, outPath).replace(/\\/g, '/')}`
  json(res, 200, {
    ok: true,
    path: sitePath,
    size: statSync(outPath).size,
    info: result.out.trim(),
  })
}

function runProcess(cmd, args, timeout = 600000, cwd = ROOT) {
  return new Promise((resolvePromise) => {
    const child = spawn(cmd, args, { cwd, shell: process.platform === 'win32' })
    let out = ''
    const timer = setTimeout(() => {
      child.kill()
      out += '\n[studio] 超时，已终止\n'
    }, timeout)
    child.stdout.on('data', (d) => (out += d.toString()))
    child.stderr.on('data', (d) => (out += d.toString()))
    child.on('close', (code) => {
      clearTimeout(timer)
      resolvePromise({ code, out })
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      resolvePromise({ code: -1, out: `${out}\n${err.message}` })
    })
  })
}

async function apiBuild(req, res) {
  const body = await readBody(req)
  const task = body.task
  const map = {
    index: ['npm', ['run', 'content:index']],
    anime: ['npm', ['run', 'anime:build']],
    full: ['npm', ['run', 'build']],
  }
  if (!map[task]) return fail(res, 400, '未知任务')
  const [cmd, args] = map[task]
  const { code, out } = await runProcess(cmd, args, task === 'full' ? 900000 : 300000)
  json(res, 200, { ok: code === 0, code, output: out.slice(-20000) })
}

/* ── 发布：先发数据仓库，再发主站 ──────────────────────────── */
/*
 * 双仓库之后的发布顺序不能反：
 *   1. data-repo 先推 —— 站点的番剧数据/封面/小说从 blog-data 的
 *      Pages 地址加载，先让数据到位，主站新版上线才不会开天窗。
 *   2. 主仓库后推 —— push 触发 GitHub Actions 构建，2~5 分钟后生效。
 *
 * 发布前跑一遍 check:secrets（两个仓库都在扫描范围内），
 * 命中任何一条就整单拒绝，密钥永远不出本机。
 *
 * commit 消息用 -F 读临时文件而不是 -m 传参：Windows 的 cmd.exe
 * 经过 spawn 的 shell 拼接后，中文和空格都可能被拆坏。
 */
async function gitCommitMessage(repoDir, prefix) {
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ')
  const file = join(ROOT, 'tmp', `studio-commit-${process.pid}.txt`)
  ensureDir(dirname(file))
  writeFileSync(file, `${prefix}: Studio 发布 ${stamp}\n`, 'utf8')
  return file
}

async function apiPublish(req, res) {
  const steps = []
  const record = (name, { code, out }) => {
    steps.push({ name, ok: code === 0, output: out.slice(-4000) })
    return code === 0
  }

  // 0. 密钥扫描：两仓库一起扫，命中就整单不发
  if (!record('密钥扫描', await runProcess('npm', ['run', 'check:secrets'], 120000))) {
    return json(res, 200, { ok: false, steps, error: '密钥扫描未通过，已停止发布' })
  }

  // 1. 数据仓库
  const dataStatus = await runProcess('git', ['status', '--porcelain'], 30000, DATA_REPO)
  if (dataStatus.code !== 0) {
    record('数据仓库状态', dataStatus)
    return json(res, 200, { ok: false, steps, error: '读取数据仓库状态失败' })
  }
  if (dataStatus.out.trim()) {
    const msgFile = await gitCommitMessage(DATA_REPO, 'data')
    const add = await runProcess('git', ['add', '-A'], 120000, DATA_REPO)
    const commit = await runProcess('git', ['commit', '-F', msgFile], 120000, DATA_REPO)
    rmSync(msgFile, { force: true })
    record('数据仓库提交', commit)
    if (add.code !== 0 || commit.code !== 0) {
      steps.push({ name: '数据仓库暂存', ok: add.code === 0, output: add.out.slice(-2000) })
      return json(res, 200, { ok: false, steps, error: '数据仓库提交失败，主站未发布' })
    }
  } else {
    steps.push({ name: '数据仓库', ok: true, output: '没有新改动，跳过提交' })
  }
  const dataPush = await runProcess('git', ['push', 'origin', 'HEAD'], 300000, DATA_REPO)
  const dataOk = record('数据仓库推送', dataPush)
  if (!dataOk) {
    return json(res, 200, {
      ok: false,
      steps,
      error: '数据仓库推送失败，主站未发布（修好网络后重试即可）',
    })
  }

  // 2. 主仓库
  const mainStatus = await runProcess('git', ['status', '--porcelain'], 30000)
  if (mainStatus.code !== 0) {
    record('主仓库状态', mainStatus)
    return json(res, 200, { ok: false, steps, error: '读取主仓库状态失败' })
  }
  if (mainStatus.out.trim()) {
    const msgFile = await gitCommitMessage(ROOT, 'publish')
    const add = await runProcess('git', ['add', '-A'], 120000)
    const commit = await runProcess('git', ['commit', '-F', msgFile], 120000)
    rmSync(msgFile, { force: true })
    record('主仓库提交', commit)
    if (add.code !== 0 || commit.code !== 0) {
      steps.push({ name: '主仓库暂存', ok: add.code === 0, output: add.out.slice(-2000) })
      return json(res, 200, { ok: false, steps, error: '主仓库提交失败' })
    }
  } else {
    steps.push({ name: '主仓库', ok: true, output: '没有新改动，跳过提交' })
  }
  const mainPush = await runProcess('git', ['push', 'origin', 'HEAD'], 300000)
  const mainOk = record('主仓库推送', mainPush)

  json(res, 200, {
    ok: mainOk,
    steps,
    error: mainOk ? undefined : '主仓库推送失败，数据仓库已发布',
  })
}

/* ── 书架：小说 + 漫画 ─────────────────────────────────────
 *
 * 都住数据仓库：
 *   data-repo/novels/books.json + data-repo/novels/<slug>/   （npm run novel 的产物）
 *   data-repo/manga/index.json + data-repo/manga/<slug>/     （scripts/build-manga.mjs 的产物）
 *
 * 导入走二进制流而不是 base64 JSON：一册漫画 PDF 五六十 MB，
 * base64 要再涨三成，还会撞上 readBody 的 12MB 上限。
 * 中文文件名/书名不进命令行（cmd.exe 会拆坏）——参数写进 UTF-8 的
 * args JSON，只把 ASCII 路径交给构建脚本。
 */

const NOVELS = join(DATA_REPO, 'novels')
const MANGA = join(DATA_REPO, 'manga')
const IMPORT_DIR = join(ROOT, 'tmp', 'studio-import')
const IMPORT_LIMIT = { novel: 200 * 1024 * 1024, manga: 600 * 1024 * 1024 }
const IMPORT_EXT = { novel: ['.txt', '.epub'], manga: ['.pdf', '.zip', '.cbz', '.epub'] }

function readJsonSafe(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

/** 文件名 → slug：和两个 build 脚本同一套规则，纯中文兜底 <前缀>-<哈希> */
function slugFromName(name, prefix) {
  const stem = name.replace(/\.[^.]+$/, '')
  const ascii = stem
    .toLowerCase()
    .replace(/[_\s]+/g, '-')
    .replace(/[^a-z0-9-]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (ascii.length >= 2) return ascii
  return `${prefix}-${createHash('sha256').update(stem, 'utf8').digest('hex').slice(0, 8)}`
}

async function apiShelf(req, res) {
  json(res, 200, {
    ok: true,
    novels: readJsonSafe(join(NOVELS, 'books.json'), { books: [] }).books ?? [],
    manga: readJsonSafe(join(MANGA, 'index.json'), { books: [] }).books ?? [],
  })
}

async function apiImport(req, res, url, kind) {
  const filename = (url.searchParams.get('filename') || '').replace(/[\\/:*?"<>|]/g, '-').trim()
  if (!filename) return fail(res, 400, '缺少 filename 参数')
  const ext = extname(filename).toLowerCase()
  if (!IMPORT_EXT[kind].includes(ext)) {
    return fail(
      res,
      400,
      `${kind === 'novel' ? '小说' : '漫画'}只认 ${IMPORT_EXT[kind].join(' / ')}${kind === 'manga' ? '；mobi 请先转 PDF' : ''}`,
    )
  }
  const stem = filename.replace(/\.[^.]+$/, '')
  const slug = (
    url.searchParams.get('slug') || slugFromName(stem, kind === 'novel' ? 'book' : 'manga')
  )
    .trim()
    .toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
    return fail(res, 400, 'slug 只能用小写字母、数字、短横线')
  }
  const title = (url.searchParams.get('title') || stem).trim()

  // 大文件先看 Content-Length，别白收一遍流再拒
  const declared = Number(req.headers['content-length']) || 0
  const limitMb = Math.round(IMPORT_LIMIT[kind] / 1024 / 1024)
  if (declared > IMPORT_LIMIT[kind]) return fail(res, 413, `文件超过 ${limitMb}MB 上限`)

  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > IMPORT_LIMIT[kind]) return fail(res, 413, `文件超过 ${limitMb}MB 上限`)
    chunks.push(chunk)
  }
  const buf = Buffer.concat(chunks)
  if (!buf.length) return fail(res, 400, '上传内容是空的')

  // 落盘成 ASCII 名 + 参数写 UTF-8 JSON，中文从此不碰命令行
  ensureDir(IMPORT_DIR)
  const stamp = `${process.pid}-${Date.now()}`
  const inFile = join(IMPORT_DIR, `in-${stamp}${ext}`)
  const argsFile = join(IMPORT_DIR, `args-${stamp}.json`)
  writeFileSync(inFile, buf)
  writeFileSync(argsFile, JSON.stringify({ file: inFile.replace(/\\/g, '/'), slug, title }), 'utf8')

  const script = kind === 'novel' ? 'scripts/build-novel.mjs' : 'scripts/build-manga.mjs'
  const { code, out } = await runProcess(
    'node',
    [script, `--args-file=${relative(ROOT, argsFile).replace(/\\/g, '/')}`],
    kind === 'novel' ? 900000 : 1800000,
  )
  rmSync(argsFile, { force: true })
  rmSync(inFile, { force: true })

  if (code !== 0) {
    return json(res, 200, {
      ok: false,
      error: `${kind === 'novel' ? '小说' : '漫画'}导入失败（书架未登记）`,
      output: out.slice(-3000),
    })
  }
  json(res, 200, { ok: true, slug, title, output: out.slice(-1500) })
}

async function apiShelfDelete(req, res) {
  const body = await readBody(req)
  const kind = body.kind === 'novel' || body.kind === 'manga' ? body.kind : null
  if (!kind) return fail(res, 400, 'kind 要是 novel 或 manga')
  const slug = String(body.slug || '').trim()
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) return fail(res, 400, 'slug 不合法')

  const dir = join(kind === 'novel' ? NOVELS : MANGA, slug)
  if (!existsSync(dir)) return fail(res, 404, '书架上没有这本书')

  // 目录几十上百 MB 不做备份（删了重导即恢复），书架 JSON 照常备份
  const shelfPath = join(dirname(dir), kind === 'novel' ? 'books.json' : 'index.json')
  const bak = backup(shelfPath)
  rmSync(dir, { recursive: true, force: true })
  const books = (readJsonSafe(shelfPath, { books: [] }).books ?? []).filter((b) => b.slug !== slug)
  atomicWrite(shelfPath, JSON.stringify({ books }, null, 2))
  json(res, 200, { ok: true, backup: bak, remaining: books.length })
}

/* ── 一键创建板块：plan 预览 → apply 落盘 ───────────────────
 *
 * 生成逻辑全部在 scripts/section-plan.mjs（纯函数层）：
 * planSection(root, input) 返回每个文件改什么、插在哪、插什么行。
 * 同样输入永远得到同样输出，所以 plan 给用户看，apply 用相同
 * 参数重算一遍再写盘——两边不会不一致。
 *
 * apply 的写盘顺序：编辑型文件先 backup() 再 atomicWrite()，
 * 新建文件直接 atomicWrite()；全部写完逐个 formatFile() 过一遍
 * prettier，风格和仓库其余部分保持一致。
 */
async function apiSectionPlan(req, res) {
  const body = await readBody(req)
  const result = planSection(ROOT, body)
  if (!result.ok) return fail(res, 400, result.error)
  json(res, 200, result)
}

async function apiSectionApply(req, res) {
  const body = await readBody(req)
  const result = planSection(ROOT, body)
  if (!result.ok) return fail(res, 400, result.error)

  const written = []
  try {
    for (const f of result.files) {
      const abs = join(ROOT, f.file)
      let backupPath = null
      if (f.action === 'edit' && existsSync(abs)) backupPath = backup(abs)
      atomicWrite(abs, f.content)
      written.push({ file: f.file, action: f.action, backup: backupPath })
    }
    // 格式化放最后：某个文件格式化失败不应该挡住其余文件
    for (const f of result.files) {
      try {
        await formatFile(join(ROOT, f.file))
      } catch (err) {
        written.find((w) => w.file === f.file).formatError = String(err.message || err)
      }
    }
  } catch (err) {
    return fail(
      res,
      500,
      `写入中途失败（${written.length}/${result.files.length} 个文件），` +
        '请查看 git status / .studio-backups/ 回滚：' +
        (err.message || err),
      { written },
    )
  }
  json(res, 200, { ok: true, written, form: result.form, path: result.path })
}

/* ── 路由 ───────────────────────────────────────────────── */

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`)
  try {
    // 局域网访问先验令牌。回环地址直接放行：桌面浏览器不用管这层。
    if (LAN && !isLoopback(req)) {
      const given = String(req.headers['x-studio-token'] || '')
      const want = LAN_TOKEN
      const same =
        given.length === want.length &&
        timingSafeEqual(Buffer.from(given, 'utf8'), Buffer.from(want, 'utf8'))
      if (!same) return fail(res, 401, '缺少或错误的访问令牌')
    }
    /*
     * CORS 头无条件加。
     *
     * 手机 App 走原生代发，本来不受同源限制；但开发时会在电脑浏览器里
     * 打开手机版页面去连 192.168.x.x（那是回环地址，上面不验令牌），
     * 不给头的话浏览器读不到响应，看起来像"连不上"。允许 * 不会放松
     * 安全性：非本机请求仍然必须先过上面的令牌校验。
     */
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Studio-Token')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(readFileSync(join(ROOT, 'studio', 'index.html')))
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/health')
      return json(res, 200, { ok: true, root: ROOT })
    if (req.method === 'GET' && url.pathname === '/api/posts') return await apiPosts(req, res)
    if (req.method === 'GET' && url.pathname === '/api/post') return await apiPostGet(req, res, url)
    if (req.method === 'POST' && url.pathname === '/api/post') return await apiPostSave(req, res)
    if (req.method === 'POST' && url.pathname === '/api/post/import')
      return await apiPostImport(req, res)
    if (req.method === 'DELETE' && url.pathname === '/api/post')
      return await apiPostDelete(req, res)
    if (req.method === 'GET' && url.pathname === '/api/pages') return await apiPages(req, res)
    if (req.method === 'GET' && url.pathname === '/api/page') return await apiPageGet(req, res, url)
    if (req.method === 'POST' && url.pathname === '/api/page') return await apiPageSave(req, res)
    if (req.method === 'GET' && url.pathname === '/api/anime')
      return await apiAnimeList(req, res, url)
    if (req.method === 'GET' && url.pathname === '/api/anime/match')
      return await apiAnimeMatch(req, res, url)
    if (req.method === 'POST' && url.pathname === '/api/anime')
      return await apiAnimeCreate(req, res)
    if (req.method === 'POST' && url.pathname === '/api/preview') return await apiPreview(req, res)
    if (req.method === 'POST' && url.pathname === '/api/upload') return await apiUpload(req, res)
    if (req.method === 'POST' && url.pathname === '/api/build') return await apiBuild(req, res)
    if (req.method === 'POST' && url.pathname === '/api/publish') return await apiPublish(req, res)
    if (req.method === 'GET' && url.pathname === '/api/shelf') return await apiShelf(req, res)
    if (req.method === 'POST' && url.pathname === '/api/novel/import')
      return await apiImport(req, res, url, 'novel')
    if (req.method === 'POST' && url.pathname === '/api/manga/import')
      return await apiImport(req, res, url, 'manga')
    if (req.method === 'DELETE' && url.pathname === '/api/shelf')
      return await apiShelfDelete(req, res)
    if (req.method === 'POST' && url.pathname === '/api/section/plan')
      return await apiSectionPlan(req, res)
    if (req.method === 'POST' && url.pathname === '/api/section/apply')
      return await apiSectionApply(req, res)
    const animeMatch = url.pathname.match(/^\/api\/anime\/([a-z0-9][a-z0-9-]*)$/)
    if (animeMatch) {
      if (req.method === 'GET') return await apiAnimeGet(req, res, animeMatch[1])
      if (req.method === 'POST') return await apiAnimeSave(req, res, animeMatch[1])
    }
    fail(res, 404, '没有这个接口')
  } catch (err) {
    console.error('[studio]', err)
    fail(res, 500, err instanceof Error ? err.message : String(err))
  }
})

process.on('uncaughtException', (err) => console.error('[studio] 未捕获异常：', err))
process.on('unhandledRejection', (err) => console.error('[studio] 未处理 Promise 拒绝：', err))

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error('[studio] 端口 ' + PORT + ' 已被占用。')
    console.error('[studio] 可能已经开着一个 Studio；或换端口：STUDIO_PORT=4319 npm run studio')
  } else {
    console.error('[studio] 启动失败：', err)
  }
  process.exit(1)
})

server.listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`[studio] 本地编辑器已启动：http://127.0.0.1:${PORT}`)
  if (LAN) {
    const nets = networkInterfaces()
    const addrs = Object.values(nets)
      .flat()
      .filter((n) => n && n.family === 'IPv4' && !n.internal)
      .map((n) => n.address)
    console.log('')
    console.log('[studio] 局域网模式已开（手机可以连）：')
    for (const a of addrs) console.log(`           http://${a}:${PORT}`)
    console.log(`[studio] 手机端令牌：${LAN_TOKEN}`)
    console.log('[studio] 令牌只在这次运行有效；关掉后重开就会换一个。')
    console.log('[studio] 别在公共 Wi-Fi 下开这个模式。')
    console.log('')
  } else {
    console.log('[studio] 只监听本机；改完记得 git push 才会更新线上')
    console.log('[studio] 想用手机连：STUDIO_LAN=1 npm run studio')
  }
  console.log(`[studio] 备份目录：${relative(ROOT, BACKUPS)}`)
})
