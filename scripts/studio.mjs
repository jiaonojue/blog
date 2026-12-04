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
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import matter from 'gray-matter'
import { createAnimeMatcher } from '../src/lib/anime-match.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CONTENT = join(ROOT, 'content')
const POSTS = join(CONTENT, 'posts')
const ITEMS = join(ROOT, 'public', 'data', 'anime', 'items')
const PUBLIC = join(ROOT, 'public')
const BACKUPS = join(ROOT, '.studio-backups')
const PORT = Number(process.env.STUDIO_PORT) || 4318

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
  // 保持仓库统一的 Prettier 格式：避免编辑器保存后 tags 被展开成多行、
  // 后续 git diff 里全是无关的格式噪音。失败不影响保存。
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

async function apiPostDelete(req, res) {
  const body = await readBody(req)
  const abs = safePath(CONTENT, contentPath(body.path))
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
    pages: files.map((f) => ({
      path: relative(CONTENT, f).replace(/\\/g, '/'),
      title: matter(readFileSync(f, 'utf8')).data.title ?? '',
    })),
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

const MATCH_INDEX = join(ROOT, 'public', 'data', 'anime', 'match-index.json')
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
    else if (!existsSync(join(PUBLIC, item.cover.replace(/^\//, ''))))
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
  const target = body.dir === 'anime' ? 'public/images/anime' : 'public/art/posts'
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
  json(res, 200, {
    ok: true,
    path: `/${relative(PUBLIC, outPath).replace(/\\/g, '/')}`,
    size: statSync(outPath).size,
    info: result.out.trim(),
  })
}

function runProcess(cmd, args, timeout = 600000) {
  return new Promise((resolvePromise) => {
    const child = spawn(cmd, args, { cwd: ROOT, shell: process.platform === 'win32' })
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

/* ── 路由 ───────────────────────────────────────────────── */

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`)
  try {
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

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[studio] 本地编辑器已启动：http://127.0.0.1:${PORT}`)
  console.log('[studio] 只监听本机；改完记得 git push 才会更新线上')
  console.log(`[studio] 备份目录：${relative(ROOT, BACKUPS)}`)
})
