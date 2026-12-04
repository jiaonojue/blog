/**
 * 漫画构建 —— 把一个漫画文件（PDF / zip / cbz / epub）拆成页图，
 * 存进数据仓库，登记进 /manga/index.json。
 *
 * 【它做什么】
 *   1. 读命令行给的文件：
 *        node scripts/build-manga.mjs 漫画.pdf
 *        node scripts/build-manga.mjs 漫画.cbz --slug bus-01 --title 双人巴士
 *   2. PDF：调用本机 PyMuPDF 逐页渲染（和浏览器里阅读器一样的 1100px
 *      高），zip / cbz 把包里的图按名字里的数字排，epub 按 spine 顺序
 *   3. 全部页转成 WebP（漫画是线条画，压得动），统一编号 page-0001 起
 *   4. 第一页缩成封面 cover.webp
 *   5. 写 data-repo/manga/<slug>/index.json，并合并登记进
 *      data-repo/manga/index.json —— 摸鱼分区漫画书架读的就是它
 *
 * 【为什么要经过 tmp】
 *   子进程（Python）走 cmd.exe 拼参数，中文路径和空格都可能被拆坏。
 *   所以源文件先拷一份到 tmp/（纯 ASCII 名），后续全部用这份副本。
 *
 * 【mobi 为什么不支持】
 *   和浏览器端导入同一套规则：mobi 的图片藏在压缩的 HTML 记录流里，
 *   解起来既重又不可靠，先转 PDF 再导。
 */

import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  rmSync,
  readdirSync,
  statSync,
  copyFileSync,
} from 'node:fs'
import { join, dirname, extname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import JSZip from 'jszip'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const MANGA = join(ROOT, 'data-repo', 'manga')
const TMP = join(ROOT, 'tmp', 'manga-work')

/** 页图参数：PDF 与浏览器端阅读器一致（1100px 高）；zip/epub 图保留大一些 */
const PDF_HEIGHT = 1100
const PDF_QUALITY = 84
const ARCHIVE_MAXEDGE = 2200
const ARCHIVE_QUALITY = 82

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp|avif)$/i
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/* ── 命令行参数 ───────────────────────────────────────────── */

function parseArgs(argv) {
  const job = { file: null, slug: null, title: null }
  for (const arg of argv) {
    // Studio 导入走 --args-file（UTF-8 JSON）：中文书名过 cmd.exe 会拆坏
    const argsFile = /^--args-file=(.+)$/.exec(arg)
    if (argsFile) {
      Object.assign(job, JSON.parse(readFileSync(argsFile[1], 'utf8')))
      continue
    }
    const slug = /^--(?:slug)=(.+)$/.exec(arg)
    if (slug) {
      job.slug = slug[1].trim().toLowerCase()
      continue
    }
    const title = /^--(?:title)=(.+)$/.exec(arg)
    if (title) {
      job.title = title[1].trim()
      continue
    }
    if (arg.startsWith('--')) continue
    job.file = arg
  }
  return job
}

/** 从文件名生成 slug：保留英文数字，纯中文名兜底成 manga-<哈希> */
function slugFromFile(file) {
  const stem = basename(file).replace(/\.[^.]+$/, '')
  const ascii = stem
    .toLowerCase()
    .replace(/[_\s]+/g, '-')
    .replace(/[^a-z0-9-]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (ascii.length >= 2) return ascii
  const hash = createHash('sha256').update(stem, 'utf8').digest('hex').slice(0, 8)
  return `manga-${hash}`
}

/* ── Python（PyMuPDF 渲染 PDF + Pillow 转 WebP）────────────── */

const PY_TOOL = join(TMP, 'manga-tool.py')

const PY_SOURCE = `
import os, re, sys
from PIL import Image

def natural_key(name):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\\d+)", name)]

def save_page(img, dst, quality):
    if img.mode != "RGB":
        img = img.convert("RGB")
    img.save(dst, "WEBP", quality=quality, method=6)

def make_cover(img, outdir):
    cover = img.convert("RGB") if img.mode != "RGB" else img.copy()
    w = 320
    if cover.width > w:
        cover = cover.resize((w, round(cover.height * w / cover.width)), Image.LANCZOS)
    cover.save(os.path.join(outdir, "cover.webp"), "WEBP", quality=78, method=6)

def to_webp(img, dst, maxedge, quality):
    if max(img.size) > maxedge:
        scale = maxedge / max(img.size)
        img = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
    save_page(img, dst, quality)

cmd = sys.argv[1]
outdir = sys.argv[3]
os.makedirs(outdir, exist_ok=True)
count = 0

if cmd == "pdf":
    import pymupdf
    src, height, quality = sys.argv[2], int(sys.argv[4]), float(sys.argv[5])
    doc = pymupdf.open(src)
    total = doc.page_count
    for i in range(total):
        page = doc[i]
        base = page.rect
        zoom = height / max(1.0, base.height)
        pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
        img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples, "raw", "RGB", pix.stride)
        save_page(img, os.path.join(outdir, "page-%04d.webp" % (i + 1)), quality)
        if i == 0:
            make_cover(img, outdir)
        count += 1
        if i % 20 == 0:
            print("  页 %d/%d" % (i + 1, total), flush=True)
else:
    srcdir, maxedge, quality = sys.argv[2], int(sys.argv[4]), float(sys.argv[5])
    names = sorted(
        (n for n in os.listdir(srcdir) if n.lower().endswith((".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".avif"))),
        key=natural_key,
    )
    for i, name in enumerate(names):
        try:
            img = Image.open(os.path.join(srcdir, name))
            img.seek(0)  # 动图只取第一帧
            to_webp(img, os.path.join(outdir, "page-%04d.webp" % (i + 1)), maxedge, quality)
            if i == 0:
                make_cover(img, outdir)
            count += 1
        except Exception as err:
            print("  跳过 %s：%s" % (name, err), flush=True)

print("PY_COUNT " + str(count))
`

function ensurePyTool() {
  mkdirSync(TMP, { recursive: true })
  writeFileSync(PY_TOOL, PY_SOURCE, 'utf8')
}

/** 调 Python 干活。参数只有本脚本自己生成的 ASCII 路径和数字，走 shell 也安全 */
function runPy(args, timeout = 1200000) {
  return new Promise((resolve) => {
    const child = spawn('py', ['-3', PY_TOOL, ...args], {
      cwd: ROOT,
      shell: process.platform === 'win32',
    })
    let out = ''
    const timer = setTimeout(() => child.kill(), timeout)
    child.stdout.on('data', (d) => {
      out += d.toString()
      process.stdout.write(d.toString())
    })
    child.stderr.on('data', (d) => (out += d.toString()))
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, out })
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ code: -1, out: `${out}\n${err.message}` })
    })
  })
}

/* ── 解包：zip / cbz / epub → workDir（p-0001 按阅读顺序编号）── */

async function extractZipPages(zip, workDir) {
  const names = Object.keys(zip.files)
    .filter((n) => IMAGE_EXT.test(n) && !zip.files[n].dir && !/(^|\/)(__MACOSX|\.)/i.test(n))
    .sort(collator.compare)
  let no = 0
  for (const name of names) {
    const buf = await zip.file(name).async('nodebuffer')
    if (!buf?.length) continue
    no += 1
    const ext = (name.match(/\.(jpe?g|png|webp|gif|bmp|avif)$/i)?.[0] ?? '.png')
      .toLowerCase()
      .replace('.jpeg', '.jpg')
    writeFileSync(join(workDir, `p-${String(no).padStart(4, '0')}${ext}`), buf)
  }
  return no
}

/**
 * EPUB 的页序按 spine 走，不按文件名走——
 * 文件名在制书工具手里是乱的，spine 才是作者排的阅读顺序。
 * （和浏览器端 useMangaShelf.listEpubPages 同一套规则）
 */
async function extractEpubPages(zip, workDir) {
  const containerFile = zip.file('META-INF/container.xml')
  if (!containerFile) return 0
  const container = await containerFile.async('text')
  const opfPath = /full-path="([^"]+)"/.exec(container)?.[1]
  if (!opfPath) return 0
  const opfFile = zip.file(opfPath)
  if (!opfFile) return 0
  const opf = await opfFile.async('text')
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : ''

  const items = new Map()
  for (const m of opf.matchAll(/<item\b[^>]*>/g)) {
    const tag = m[0]
    const get = (attr) => new RegExp(`${attr}="([^"]*)"`).exec(tag)?.[1] ?? ''
    const id = get('id')
    if (id) items.set(id, { href: get('href'), media: get('media-type') })
  }
  const decode = (s) => s.replace(/&amp;/g, '&').replace(/%20/g, ' ')

  const pages = []
  for (const m of opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)) {
    const item = items.get(m[1])
    if (!item) continue
    if (/^image\//.test(item.media)) {
      pages.push(opfDir + decode(item.href))
    } else if (/xhtml|html/.test(item.media)) {
      const htmlFile = zip.file(opfDir + decode(item.href))
      if (!htmlFile) continue
      const html = await htmlFile.async('text')
      const img =
        /<img\b[^>]*src="([^"]+)"/.exec(html)?.[1] ??
        /xlink:href="([^"]+\.(?:jpe?g|png|webp|gif))"/i.exec(html)?.[1]
      if (img) pages.push(opfDir + decode(img.replace(/^\.\.\//, '').replace(/^\//, '')))
    }
  }
  const normalized = pages
    .map((p) => p.replace(/^\.\//, ''))
    .filter((p) => zip.file(p) && IMAGE_EXT.test(p))

  let no = 0
  for (const name of normalized) {
    const buf = await zip.file(name).async('nodebuffer')
    if (!buf?.length) continue
    no += 1
    const ext = (name.match(/\.(jpe?g|png|webp|gif|bmp|avif)$/i)?.[0] ?? '.png')
      .toLowerCase()
      .replace('.jpeg', '.jpg')
    writeFileSync(join(workDir, `p-${String(no).padStart(4, '0')}${ext}`), buf)
  }
  return no
}

/* ── 书架登记：data-repo/manga/index.json ──────────────────── */

function updateShelf(entry) {
  const shelfPath = join(MANGA, 'index.json')
  let books = []
  if (existsSync(shelfPath)) {
    try {
      books = JSON.parse(readFileSync(shelfPath, 'utf8')).books ?? []
    } catch {
      books = []
    }
  }
  const at = books.findIndex((b) => b.slug === entry.slug)
  if (at >= 0) books[at] = entry
  else books.push(entry)
  // 只留目录真实存在的（删过的书不再占位）
  books = books.filter((b) => existsSync(join(MANGA, b.slug, 'index.json')))
  writeFileSync(shelfPath, JSON.stringify({ books }, null, 2), 'utf8')
  console.log(`[漫画] 书架登记：data-repo/manga/index.json（共 ${books.length} 本）`)
}

/* ── 主流程 ───────────────────────────────────────────────── */

const job = parseArgs(process.argv.slice(2))
if (!job.file) {
  console.error('[漫画] 用法：node scripts/build-manga.mjs <文件> [--slug xxx] [--title 书名]')
  console.error('  支持 pdf / zip / cbz / epub；mobi 请先转 PDF')
  process.exit(2)
}

const src = job.file.replace(/^\.\//, '')
if (!existsSync(src)) {
  console.error(`[漫画] 找不到 ${src}`)
  process.exit(2)
}
const ext = extname(src).toLowerCase()
if (ext === '.mobi' || ext === '.azw3') {
  console.error('[漫画] mobi 暂时读不了：先转成 PDF 再导')
  process.exit(2)
}
if (!['.pdf', '.zip', '.cbz', '.epub'].includes(ext)) {
  console.error(`[漫画] 认不出 ${basename(src)} 的格式，要 pdf / zip / cbz / epub`)
  process.exit(2)
}

const slug = job.slug || slugFromFile(src)
if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
  console.error(`[漫画] slug「${slug}」不合法：小写字母 / 数字 / 短横线`)
  process.exit(2)
}
const title = job.title || basename(src).replace(/\.[^.]+$/, '')

// 1. 源文件拷成 ASCII 名（中文/空格路径过不了 cmd.exe）
mkdirSync(TMP, { recursive: true })
const asciiSrc = join(TMP, `in-${process.pid}${ext}`)
copyFileSync(src, asciiSrc)

// 2. 输出目录：重建，旧页不残留
const outDir = join(MANGA, slug)
rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

ensurePyTool()
let py
if (ext === '.pdf') {
  py = await runPy(['pdf', asciiSrc, outDir, String(PDF_HEIGHT), String(PDF_QUALITY)])
} else {
  // zip / cbz / epub：先把包里的图解成有序副本，再统一转 WebP
  const workDir = join(TMP, `pages-${process.pid}`)
  rmSync(workDir, { recursive: true, force: true })
  mkdirSync(workDir, { recursive: true })
  const zip = await JSZip.loadAsync(readFileSync(asciiSrc))
  const n =
    ext === '.epub' ? await extractEpubPages(zip, workDir) : await extractZipPages(zip, workDir)
  if (n === 0) {
    console.error(`[漫画] ${basename(src)} 里没有翻得到的图页`)
    rmSync(asciiSrc, { force: true })
    process.exit(2)
  }
  py = await runPy(['dir', workDir, outDir, String(ARCHIVE_MAXEDGE), String(ARCHIVE_QUALITY)])
  rmSync(workDir, { recursive: true, force: true })
}
rmSync(asciiSrc, { force: true })

if (py.code !== 0) {
  console.error(`[漫画] 页图转换失败：${py.out.slice(-500)}`)
  process.exit(2)
}
const pyCount = Number(/PY_COUNT (\d+)/.exec(py.out)?.[1] ?? 0)
if (pyCount === 0) {
  console.error('[漫画] 一页都没转出来，中止（书架不登记）')
  rmSync(outDir, { recursive: true, force: true })
  process.exit(2)
}

// 3. 统计页清单和体积，写单本 index.json
const pages = readdirSync(outDir)
  .filter((f) => /^page-\d{4}\.webp$/.test(f))
  .sort()
const size = pages.reduce((n, f) => n + statSync(join(outDir, f)).size, 0)
const entry = { slug, title, pages, cover: 'cover.webp', size }
writeFileSync(join(outDir, 'index.json'), JSON.stringify(entry, null, 2), 'utf8')

// 4. 登记书架
updateShelf(entry)

console.log(
  `[漫画] 《${title}》 · ${pages.length} 页 · ${(size / 1024 / 1024).toFixed(1)}MB · data-repo/manga/${slug}/`,
)
console.log(`RESULT ${JSON.stringify({ slug, title, pages: pages.length, size })}`)
