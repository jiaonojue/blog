/**
 * 漫画书架 —— 摸鱼分区第 6 页的本地漫画库。
 *
 * 【书从哪来】两个来源，共用一个书架：
 *   · local —— 访客自己丢进来的文件（zip / cbz / epub / pdf）。
 *     原始文件整个存进浏览器的 IndexedDB，页是阅读时按需解出来的，
 *     服务器上没有副本，别人看不到，换台电脑也没有。
 *   · repo  —— 站主从 Studio 导入到数据仓库的漫画（/manga/<slug>/）。
 *     页就是普通图片地址，所有人都能读。
 *
 * 【为什么不把每一页拆出来存】
 *   一本 200 页的 zip 解开是几百张图、上百 MB。全拆出来再存一遍，
 *   等于把同一本书在浏览器里放两份。这里只存原始文件 + 一张页名清单，
 *   阅读时按页名现取现解——zip 单文件提取、PDF 单页渲染都是毫秒级。
 *
 * 【mobi 为什么不支持】
 *   mobi 的图片藏在压缩的 HTML 记录流里，浏览器端解起来既重又不可靠。
 *   与其导进一本打不开的书，不如在入口就明说：先转 PDF 再丢进来。
 */
import { ref } from 'vue'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { withBase } from '@/composables/useContent'

/** JSZip 实例的类型。zip/epub 的解包句柄都是它 */
type ZipHandle = Awaited<ReturnType<(typeof import('jszip'))['loadAsync']>>

/* ── 数据结构 ─────────────────────────────────────────────── */

export type MangaFormat = 'zip' | 'cbz' | 'epub' | 'pdf' | 'folder'

/** 一本书的登记信息。local 书存在 IndexedDB 的 meta 栈，repo 书由清单生成 */
export interface MangaBookMeta {
  id: string
  title: string
  source: 'local' | 'repo'
  format: MangaFormat
  /** 原始文件字节数（repo 书是估算的页图总量，仅供展示） */
  size: number
  pageCount: number
  /** 每一页的地址：zip 内路径、epub 内路径，或 repo 的相对文件名 */
  pageNames: string[]
  addedAt: number
  /** 封面缩略图（本地书生成，repo 书由清单给地址） */
  cover: Blob | null
  coverUrl?: string
  slug?: string
}

export class MangaImportError extends Error {}

/* ── IndexedDB：'site:manga:v1' ───────────────────────────── */

const DB_NAME = 'site:manga:v1'
const META_STORE = 'meta'
const FILE_STORE = 'files'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new MangaImportError('这个浏览器不支持本地数据库，漫画存不进来'))
      return
    }
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(META_STORE))
        db.createObjectStore(META_STORE, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(FILE_STORE))
        db.createObjectStore(FILE_STORE, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(new MangaImportError('本地书架打不开（隐私模式可能拦着）'))
  })
  return dbPromise
}

function reqAs<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 读写失败'))
  })
}

/* ── 书架状态（组件直接用它渲染） ───────────────────────────── */

/** 本地书（IndexedDB 里的）。ready 后才有值 */
export const localBooks = ref<MangaBookMeta[]>([])
/** 仓库书（/manga/index.json）。站点还没放过漫画时是空数组 */
export const repoBooks = ref<MangaBookMeta[]>([])
/** IndexedDB 打不开（隐私模式等）：书架要显示原因而不是空白 */
export const shelfBroken = ref<string | null>(null)

/** 书架加载：两路并行，谁失败都不拖垮另一路 */
export async function loadShelf(): Promise<void> {
  await Promise.all([loadLocalBooks(), loadRepoBooks()])
}

async function loadLocalBooks(): Promise<void> {
  try {
    const db = await openDb()
    const all = await reqAs(
      db.transaction(META_STORE).objectStore(META_STORE).getAll() as IDBRequest<MangaBookMeta[]>,
    )
    localBooks.value = all.sort((a, b) => b.addedAt - a.addedAt)
  } catch (e) {
    shelfBroken.value = e instanceof Error ? e.message : '本地书架打不开'
  }
}

async function loadRepoBooks(): Promise<void> {
  try {
    const res = await fetch(withBase('/manga/index.json'))
    if (!res.ok) {
      repoBooks.value = []
      return
    }
    const list = (await res.json()) as {
      books?: { slug: string; title: string; pages: string[]; cover?: string; size?: number }[]
    }
    repoBooks.value = (list.books ?? []).map((b) => ({
      id: `repo:${b.slug}`,
      title: b.title,
      source: 'repo',
      format: 'folder',
      size: b.size ?? 0,
      pageCount: b.pages.length,
      pageNames: b.pages,
      addedAt: 0,
      cover: null,
      coverUrl: b.cover ? withBase(`/manga/${b.slug}/${b.cover}`) : undefined,
      slug: b.slug,
    }))
  } catch {
    /* 清单取不到：当站点没放过漫画，不算错误 */
    repoBooks.value = []
  }
}

export async function deleteLocalBook(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction([META_STORE, FILE_STORE], 'readwrite')
  tx.objectStore(META_STORE).delete(id)
  tx.objectStore(FILE_STORE).delete(id)
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  localBooks.value = localBooks.value.filter((b) => b.id !== id)
}

/* ── 导入 ─────────────────────────────────────────────────── */

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp|avif)$/i
/** 按文件名里的数字排（2.jpg 在 10.jpg 前面），别的字符也照常比 */
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function naturalSort(names: string[]): string[] {
  return [...names].sort(collator.compare)
}

function detectFormat(name: string): MangaFormat | null {
  const lower = name.toLowerCase()
  if (lower.endsWith('.cbz')) return 'cbz'
  if (lower.endsWith('.zip')) return 'zip'
  if (lower.endsWith('.epub')) return 'epub'
  if (lower.endsWith('.pdf')) return 'pdf'
  if (lower.endsWith('.mobi') || lower.endsWith('.azw3')) return null // 走专用报错
  return null
}

/**
 * 导入一个文件：解析页清单、生成封面、存进 IndexedDB。
 * file 来自 <input type="file"> 或拖拽。
 */
export async function importMangaFile(file: File): Promise<MangaBookMeta> {
  const format = detectFormat(file.name)
  if (!format) {
    throw new MangaImportError(
      /mobi|azw3/i.test(file.name)
        ? 'mobi 暂时读不了：先转成 PDF 再丢进来'
        : `认不出 ${file.name} 的格式，要 zip / cbz / epub / pdf`,
    )
  }
  if (file.size === 0) throw new MangaImportError(`${file.name} 是空文件`)

  const title = file.name.replace(/\.(zip|cbz|epub|pdf)$/i, '')
  const pages =
    format === 'pdf' ? await listPdfPages(file) : await listArchivePages(file, format === 'epub')
  if (pages.length === 0) {
    throw new MangaImportError(`${file.name} 里没有翻得到的图页`)
  }

  const cover = await makeCover(file, format, pages[0]!)
  const meta: MangaBookMeta = {
    id: `local:${crypto.randomUUID()}`,
    title,
    source: 'local',
    format,
    size: file.size,
    pageCount: pages.length,
    pageNames: pages,
    addedAt: Date.now(),
    cover,
  }

  const db = await openDb()
  const tx = db.transaction([META_STORE, FILE_STORE], 'readwrite')
  tx.objectStore(FILE_STORE).put({ id: meta.id, blob: file })
  tx.objectStore(META_STORE).put(meta)
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('漫画没存进去'))
  })
  localBooks.value = [meta, ...localBooks.value]
  return meta
}

/* ── zip / cbz / epub：列页 ────────────────────────────────── */

async function listArchivePages(file: File, isEpub: boolean): Promise<string[]> {
  const JSZip = (await import('jszip')).default
  let zip: ZipHandle
  try {
    zip = await JSZip.loadAsync(file)
  } catch {
    throw new MangaImportError('这个包打不开——文件可能没下完整')
  }

  if (isEpub) {
    const pages = await listEpubPages(zip)
    if (pages.length) return pages
    throw new MangaImportError('这个 EPUB 里找不到一页一张图的漫画结构')
  }

  // zip / cbz：收所有图片，按名字里的数字排
  const images = Object.keys(zip.files).filter(
    (n) => IMAGE_EXT.test(n) && !zip.files[n]!.dir && !/(^|\/)(__MACOSX|\.)/i.test(n),
  )
  return naturalSort(images)
}

/**
 * EPUB 的页序按 spine 走，不按文件名走——
 * 文件名在制书工具手里是乱的，spine 才是作者排的阅读顺序。
 * 路径：container.xml → OPF → spine 的每一项 → 它引用的图片。
 */
async function listEpubPages(zip: ZipHandle): Promise<string[]> {
  const containerFile = zip.file('META-INF/container.xml')
  if (!containerFile) return []
  const container = await containerFile.async('text')
  const opfPath = /full-path="([^"]+)"/.exec(container)?.[1]
  if (!opfPath) return []
  const opfFile = zip.file(opfPath)
  if (!opfFile) return []
  const opf = await opfFile.async('text')
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : ''

  // manifest：id → href
  const items = new Map<string, { href: string; media: string; props: string }>()
  for (const m of opf.matchAll(/<item\b[^>]*>/g)) {
    const tag = m[0]
    const get = (attr: string) => new RegExp(`${attr}="([^"]*)"`).exec(tag)?.[1] ?? ''
    const id = get('id')
    if (id) items.set(id, { href: get('href'), media: get('media-type'), props: get('properties') })
  }
  const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/%20/g, ' ')

  // spine 顺序；spine 项是 xhtml 时，抠出里面引用的第一张图
  const pages: string[] = []
  for (const m of opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)) {
    const item = items.get(m[1]!)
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
  // 页面在 zip 里可能带 ./ 前缀，统一去掉再验存在
  const normalized = pages.map((p) => p.replace(/^\.\//, ''))
  return normalized.filter((p) => zip.file(p) && IMAGE_EXT.test(p))
}

/* ── pdf：页数用 pdfjs 数 ──────────────────────────────────── */

type PdfjsModule = typeof import('pdfjs-dist')
let pdfjsCache: PdfjsModule | null = null

/** 按需加载 pdfjs。动态 import 保证构建期预渲染不碰它（它要 DOM） */
async function ensurePdfjs(): Promise<PdfjsModule> {
  if (!pdfjsCache) {
    const mod = await import('pdfjs-dist')
    const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    mod.GlobalWorkerOptions.workerSrc = workerUrl
    pdfjsCache = mod
  }
  return pdfjsCache
}

async function withPdf<T>(file: File, fn: (doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
  const pdfjs = await ensurePdfjs()
  const data = new Uint8Array(await file.arrayBuffer())
  const task = pdfjs.getDocument({ data })
  let doc: PDFDocumentProxy
  try {
    doc = await task.promise
  } catch {
    throw new MangaImportError('这个 PDF 打不开——可能加了密码或文件损坏')
  }
  try {
    return await fn(doc)
  } finally {
    void task.destroy()
  }
}

async function listPdfPages(file: File): Promise<string[]> {
  const names = await withPdf(file, async (doc) =>
    Array.from({ length: doc.numPages }, (_, i) => `page-${String(i + 1).padStart(4, '0')}`),
  )
  return names
}

/* ── 封面：第一页缩成一张小图 ──────────────────────────────── */

async function makeCover(file: File, format: MangaFormat, firstPage: string): Promise<Blob | null> {
  try {
    let source: Blob
    if (format === 'pdf') {
      source = await renderPdfPageToBlob(file, 1, 480)
    } else {
      const JSZip = (await import('jszip')).default
      const zip = await JSZip.loadAsync(file)
      const entry = zip.file(firstPage) ?? zip.file(`./${firstPage}`)
      if (!entry) return null
      source = await entry.async('blob')
    }
    return await shrinkImage(source)
  } catch {
    return null // 封面失败不影响导入
  }
}

/** 图片压到 320 宽的 webp，省得原始封面几 MB 地躺在书架里 */
async function shrinkImage(source: Blob): Promise<Blob | null> {
  const bitmap = await createImageBitmap(source)
  const scale = Math.min(1, 320 / bitmap.width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return await new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/webp', 0.78)
  })
}

async function renderPdfPageToBlob(file: File, pageNo: number, height: number): Promise<Blob> {
  return await withPdf(file, async (doc) => {
    const page = await doc.getPage(pageNo)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: height / base.height })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const ctx = canvas.getContext('2d')!
    await page.render({ canvasContext: ctx, viewport, canvas }).promise
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('封面渲染失败'))), 'image/webp', 0.8)
    })
  })
}

/* ── 阅读会话：把一本书变成一串可翻的页 ────────────────────── */

export interface MangaSession {
  meta: MangaBookMeta
  /** 取第 index 页（0 起）的可显示地址；用完不用手动还，会话统一回收 */
  pageUrl(index: number): Promise<string>
  /** 离开书时释放全部 objectURL */
  release(): void
}

const PAGE_CACHE_LIMIT = 12

/**
 * 打开一本书。
 * local 的 zip/epub：JSZip 常驻内存，按页名提取；
 * local 的 pdf：pdfjs 文档常驻，按页渲染成图；
 * repo：页名就是远端地址，浏览器自己缓存。
 */
export async function openMangaBook(meta: MangaBookMeta): Promise<MangaSession> {
  if (meta.source === 'repo') {
    const base = withBase(`/manga/${meta.slug}/`)
    return {
      meta,
      async pageUrl(index: number) {
        return base + meta.pageNames[index]!
      },
      release() {},
    }
  }

  const db = await openDb()
  const record = (await reqAs(db.transaction(FILE_STORE).objectStore(FILE_STORE).get(meta.id))) as
    { id: string; blob: Blob } | undefined
  if (!record) throw new MangaImportError('这本书的文件不在了——重新导入一次吧')

  if (meta.format === 'pdf') {
    const pdfjs = await ensurePdfjs()
    const data = new Uint8Array(await record.blob.arrayBuffer())
    const task = pdfjs.getDocument({ data })
    const doc = await task.promise
    const urls = new Map<number, string>()

    return {
      meta,
      async pageUrl(index: number) {
        const cached = urls.get(index)
        if (cached) return cached
        const page = await doc.getPage(index + 1)
        const base = page.getViewport({ scale: 1 })
        // 以 1100px 高渲染：手机和桌面的一屏都够清晰，超过就浪费
        const viewport = page.getViewport({ scale: 1100 / base.height })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        const ctx = canvas.getContext('2d')!
        await page.render({ canvasContext: ctx, viewport, canvas }).promise
        const url = await new Promise<string>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(URL.createObjectURL(b)) : reject(new Error('页面渲染失败'))),
            'image/webp',
            0.86,
          )
        })
        cacheUrl(urls, index, url)
        return url
      },
      release() {
        for (const url of urls.values()) URL.revokeObjectURL(url)
        urls.clear()
        void task.destroy()
      },
    }
  }

  // zip / cbz / epub
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(record.blob)
  const urls = new Map<number, string>()

  return {
    meta,
    async pageUrl(index: number) {
      const cached = urls.get(index)
      if (cached) return cached
      const name = meta.pageNames[index]!
      const entry = zip.file(name) ?? zip.file(`./${name}`)
      if (!entry) throw new MangaImportError(`第 ${index + 1} 页找不到（${name}）`)
      const blob = await entry.async('blob')
      const url = URL.createObjectURL(blob)
      cacheUrl(urls, index, url)
      return url
    },
    release() {
      for (const url of urls.values()) URL.revokeObjectURL(url)
      urls.clear()
    },
  }
}

/** 页图缓存只留最近 PAGE_CACHE_LIMIT 张，防长漫画把内存吃满 */
function cacheUrl(cache: Map<number, string>, index: number, url: string): void {
  cache.set(index, url)
  while (cache.size > PAGE_CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    const stale = cache.get(oldest)!
    cache.delete(oldest)
    URL.revokeObjectURL(stale)
  }
}

/* ── 阅读进度 ─────────────────────────────────────────────── */

const PROGRESS_KEY = 'site:manga:progress:v1'

export function getProgress(id: string): number {
  try {
    const all = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? '{}') as Record<string, number>
    return all[id] ?? 0
  } catch {
    return 0
  }
}

export function saveProgress(id: string, index: number): void {
  try {
    const all = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? '{}') as Record<string, number>
    all[id] = index
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(all))
  } catch {
    /* 写不进去就下不保，阅读不受影响 */
  }
}
