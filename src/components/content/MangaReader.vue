<script setup lang="ts">
/**
 * 漫画架 —— 摸鱼分区第 6 页，能翻页的那种。
 *
 * 【和读本（NovelReader）的关系】
 *   外壳是同一套：一张纸、书口进度线、藏起来的上下工具条、
 *   点两侧翻页 / 点中间唤工具条 / 键盘 ← →。小说和漫画在同一块摸鱼区里，
 *   交互不一致会让人觉得"这两块不是一家人"。
 *   里面完全不同：漫画没有多列排版，一页就是一张图，撑满纸面居中。
 *
 * 【书从哪来】
 *   · 站内的：数据仓库 /manga/<slug>/，站主从 Studio 导入，所有访客能读。
 *   · 自己的：点"导入漫画"或直接把文件拖进书架。文件整个存进浏览器的
 *     IndexedDB（useMangaShelf），页是阅读时按需解出来的——服务器上没有
 *     副本，换台电脑也没有，删除也只是从这台浏览器里拿走。
 *
 * 【开本方向】
 *   国漫 / 韩漫从左往右翻（左开），日漫从右往左翻（右开）。
 *   工具条里那颗"右开 / 左开"按钮换的就是点哪边算下一页，
 *   记在 localStorage，所有书共用——一个人一般只追一种开本。
 *
 * 【全屏与上下滑】
 *   工具条里两颗新按钮：「全屏」把整个阅读器撑满显示器（Esc 退出），
 *   「上下滑 / 左右翻」换读法——上下滑时整本连成一条，滚到哪读到哪，
 *   页滚进视口才解析。读法记在 localStorage，所有书共用；
 *   进度不管哪种模式都照旧存页码。
 *
 * 【进度】
 *   'site:manga:progress:v1'，按书 id 存"停在第几页"（0 起）。
 *   漫画页不重排，存页码就够了，不像小说要存比例。
 */
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { ArrowLeft, ArrowRight, BookImage } from '@lucide/vue'
import {
  loadShelf,
  localBooks,
  repoBooks,
  shelfBroken,
  importMangaFile,
  deleteLocalBook,
  openMangaBook,
  getProgress,
  saveProgress,
  MangaImportError,
  type MangaBookMeta,
  type MangaSession,
} from '@/composables/useMangaShelf'

/* ── 书架状态 ───────────────────────────────────────────── */

/** 架上所有的书：站内的在前（人人能读），自己导入的在后 */
const books = computed(() => [...repoBooks.value, ...localBooks.value])

/*
 * 进度是 localStorage 里的东西，Vue 不会自动追踪它变了没有。
 * 每次翻页 / 删书就拨一下这个计数，书架卡片上的"读到第几页"跟着重算。
 */
const progressTick = ref(0)

/* ── 封面缩略图 ─────────────────────────────────────────── */

/*
 * 封面 Blob 的 objectURL 得现做，而且这个会话用完要还。
 * 按 id 缓存，组件卸载时统一 revoke。
 */
const coverUrls = new Map<string, string>()

function coverOf(b: MangaBookMeta): string | null {
  if (b.source === 'repo') return b.coverUrl ?? null
  if (!b.cover) return null
  let u = coverUrls.get(b.id)
  if (!u) {
    u = URL.createObjectURL(b.cover)
    coverUrls.set(b.id, u)
  }
  return u
}

/* ── 书架卡片上那些字 ───────────────────────────────────── */

const FORMAT_LABEL: Record<string, string> = {
  zip: 'ZIP',
  cbz: 'CBZ',
  epub: 'EPUB',
  pdf: 'PDF',
  folder: '站内',
}

function badgeOf(b: MangaBookMeta): string {
  return b.source === 'repo' ? '站内' : (FORMAT_LABEL[b.format] ?? b.format.toUpperCase())
}

function metaOf(b: MangaBookMeta): string {
  const pages = `${b.pageCount} 页`
  if (b.source === 'repo') return pages
  const size =
    b.size >= 1048576
      ? `${(b.size / 1048576).toFixed(1)} MB`
      : b.size >= 1024
        ? `${Math.round(b.size / 1024)} KB`
        : `${b.size} B`
  return `${pages} · ${size}`
}

function progressOf(b: MangaBookMeta): string {
  void progressTick.value
  const saved = getProgress(b.id)
  if (saved <= 0) return ''
  return `读到 ${Math.min(saved + 1, b.pageCount)} / ${b.pageCount}`
}

/* ── 导入：选文件 + 拖拽 ─────────────────────────────────── */

const fileInput = ref<HTMLInputElement | null>(null)
const importing = ref(false)
const importMsg = ref('')
/** 出错也走这一条（导入失败、书打不开都算），书架头上亮一句 */
const notice = ref('')
const dragging = ref(false)

function pickFiles() {
  notice.value = ''
  fileInput.value?.click()
}

function onPick(e: Event) {
  const input = e.target as HTMLInputElement
  if (input.files?.length) void handleFiles(input.files)
  input.value = '' // 同一个文件还能再选一次
}

function onDrop(e: DragEvent) {
  dragging.value = false
  notice.value = ''
  if (e.dataTransfer?.files?.length) void handleFiles(e.dataTransfer.files)
}

/**
 * 逐本导入。大的 PDF 要几十秒（读文件 → 数页数 → 存 IndexedDB），
 * 头上那行字就是给这几十秒看的。全部收完翻开最后进来那本。
 */
async function handleFiles(list: FileList | File[]) {
  const files = Array.from(list)
  importing.value = true
  let last: MangaBookMeta | null = null
  for (const f of files) {
    importMsg.value = `正在收《${f.name}》……大文件要等一会儿`
    try {
      last = await importMangaFile(f)
      notice.value = ''
    } catch (err) {
      notice.value = err instanceof MangaImportError ? err.message : `《${f.name}》没收进来`
    }
  }
  importMsg.value = ''
  importing.value = false
  progressTick.value++
  if (last) void openBook(last)
}

async function removeBook(b: MangaBookMeta) {
  const ok = window.confirm(`把《${b.title}》从书架拿掉？\n只是从这台浏览器里删，不影响别人的。`)
  if (!ok) return
  try {
    await deleteLocalBook(b.id)
    coverUrls.delete(b.id)
    notice.value = ''
  } catch (err) {
    notice.value = err instanceof Error ? err.message : '没删掉，再试一次'
  }
  progressTick.value++
}

/* ── 夜间 / 开本方向 ────────────────────────────────────── */

const NIGHT_KEY = 'site:manga:night'
const night = ref(readFlag(NIGHT_KEY, true))

function toggleNight() {
  night.value = !night.value
  writeFlag(NIGHT_KEY, night.value)
}

/** false = 左开（国漫，点右边是下一页）；true = 右开（日漫，点左边） */
const RTL_KEY = 'site:manga:rtl'
const rtl = ref(readFlag(RTL_KEY, false))

function toggleRtl() {
  rtl.value = !rtl.value
  writeFlag(RTL_KEY, rtl.value)
}

function readFlag(key: string, fallback: boolean): boolean {
  if (typeof localStorage === 'undefined') return fallback
  try {
    const saved = localStorage.getItem(key)
    return saved === null ? fallback : saved === '1'
  } catch {
    return fallback
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? '1' : '0')
  } catch {
    /* 隐私模式写不进去，本轮仍然能切 */
  }
}

/* ── 全屏 ───────────────────────────────────────────────── */

/*
 * 整个阅读器（书架 + 纸面）撑满显示器。浏览器在全屏时会自己
 * 藏掉系统条，Esc 退出也归它管——这里只负责切换和记录状态。
 */
const readerEl = ref<HTMLElement | null>(null)
const isFullscreen = ref(false)

function toggleFullscreen() {
  if (typeof document === 'undefined') return
  if (document.fullscreenElement === readerEl.value) {
    void document.exitFullscreen()
    return
  }
  readerEl.value?.requestFullscreen().catch(() => {
    /* 浏览器拒了（权限、嵌入限制）就当没按 */
  })
}

function syncFullscreen() {
  isFullscreen.value =
    typeof document !== 'undefined' && document.fullscreenElement === readerEl.value
}

/* ── 上下滑 ─────────────────────────────────────────────── */

/*
 * 'page' = 一页一张图左右翻；'scroll' = 整本连成一条上下滑。
 * 和纸色、开本一样记在 localStorage，所有书共用。
 */
const MODE_KEY = 'site:manga:mode'
const mode = ref<'page' | 'scroll'>('page')

if (typeof localStorage !== 'undefined') {
  try {
    if (localStorage.getItem(MODE_KEY) === 'scroll') mode.value = 'scroll'
  } catch {
    /* 读不了就用默认的翻页 */
  }
}

function toggleMode() {
  mode.value = mode.value === 'scroll' ? 'page' : 'scroll'
  try {
    localStorage.setItem(MODE_KEY, mode.value)
  } catch {
    /* 隐私模式写不进去，本轮仍然能切 */
  }
  if (mode.value === 'page') {
    /* 切回翻页：让单图对齐刚才滑停的那一页 */
    void showPage(page.value)
  } else {
    /* 切到上下滑：把当前这页滚到眼前 */
    void syncScrollFromPage()
  }
}

/*
 * 滚动模式的页地址按需解析：占位滚进视口（前后各多看 600px）
 * 才去解图，几百页的书也不会一上来全解一遍。
 */
const scrollEl = ref<HTMLElement | null>(null)
const scrollPages = ref<string[]>([])
const resolvingPages = new Set<number>()
let scrollObserver: IntersectionObserver | null = null

async function resolveScrollPage(idx: number, bookId: string) {
  if (!session || idx < 0 || idx >= pageCount.value) return
  if (scrollPages.value[idx] || resolvingPages.has(idx)) return
  resolvingPages.add(idx)
  try {
    /* 预载过就直接用本地的，不再碰网络 */
    const url = prefetched.get(idx) ?? (await session.pageUrl(idx))
    /* 期间可能已经换书：对不上号就丢掉 */
    if (reading.value?.id === bookId) scrollPages.value[idx] = url
  } catch {
    /* 这一页取不出来就先空着，别的页照常看 */
  } finally {
    resolvingPages.delete(idx)
  }
}

/** 滚到第 idx 页：靠占位上的 data-idx 找到它，滚到容器顶 */
async function scrollToPage(idx: number) {
  await nextTick()
  scrollEl.value?.querySelector(`[data-idx="${idx}"]`)?.scrollIntoView({ block: 'start' })
}

/** 切到上下滑 / 刚翻开书时，把当前页滚到眼前，再手动补解这一屏 */
async function syncScrollFromPage() {
  const b = reading.value
  if (!b) return
  await scrollToPage(page.value)
  for (let i = page.value; i <= Math.min(b.pageCount - 1, page.value + 2); i++) {
    void resolveScrollPage(i, b.id)
  }
}

/** 滑动时把页码跟着换算出来：书口线、页码、进度都吃它 */
let scrollStamp = 0

function onScrollRoll() {
  const el = scrollEl.value
  if (!el || !reading.value) return
  const now = Date.now()
  if (now - scrollStamp < 120) return
  scrollStamp = now
  const max = el.scrollHeight - el.clientHeight
  if (max <= 0) return
  const idx = Math.round((el.scrollTop / max) * (reading.value.pageCount - 1))
  if (idx !== page.value) {
    page.value = Math.min(Math.max(0, idx), reading.value.pageCount - 1)
    saveProgress(reading.value.id, page.value)
    progressTick.value++
  }
}

/* ── 阅读 ───────────────────────────────────────────────── */

const reading = ref<MangaBookMeta | null>(null)
const chromeOpen = ref(false)
const hint = ref(false)
let hintTimer = 0
let hintShown = false

let session: MangaSession | null = null
const page = ref(0)
const pageUrl = ref('')
const pageLoading = ref(false)
const pageError = ref('')

const pageCount = computed(() => reading.value?.pageCount ?? 0)

/* ── 预载整本 ───────────────────────────────────────────── */

/*
 * 站内的书页图住在数据仓库，一张一百多 KB，GitHub 的缓存只保十分钟。
 * 按需一页页拉的话，跳着翻、往回翻都得重新走一遍网络。
 *
 * 【为什么自己攥一份】
 *   会话层的 pageUrl() 缓存只有 12 张（防长漫画把内存吃满）。
 *   预载的这份是"把整本下完再读"的独立缓存，只在这种主动预载时用。
 *   每页读成 Blob 再包一层 objectURL，页就彻底不碰网络了。
 *
 * 【为什么不改会话层的缓存上限】
 *   那样等于让所有浏览都强制整本驻留内存。预载是用户自己点的，
 *   不用就该一页都不多占。
 */
const prefetching = ref(false)
const prefetchDone = ref(0)
const prefetchTotal = ref(0)
/** 预载下来的页：index → objectURL。换书、离开书架时整批回收 */
const prefetched = new Map<number, string>()
/** 正在预载的那本书的 id：换书之后旧任务要能自己停 */
let prefetchFor = ''

const prefetchPct = computed(() =>
  prefetchTotal.value > 0 ? Math.round((prefetchDone.value / prefetchTotal.value) * 100) : 0,
)

function clearPrefetch() {
  for (const url of prefetched.values()) URL.revokeObjectURL(url)
  prefetched.clear()
  prefetchFor = ''
  prefetching.value = false
  prefetchDone.value = 0
  prefetchTotal.value = 0
}

function abortPrefetch() {
  /* 把书的 id 抹掉，正在跑的那个循环下一轮就会退出 */
  prefetchFor = ''
  prefetching.value = false
  prefetchDone.value = 0
  prefetchTotal.value = 0
}

async function prefetchBook() {
  const b = reading.value
  if (!b || !session || prefetching.value) return

  const live = session
  prefetching.value = true
  prefetchDone.value = 0
  prefetchTotal.value = b.pageCount
  prefetchFor = b.id

  const bookId = b.id

  /* 已经拿到的页不算，剩下的才下 */
  const need: number[] = []
  for (let i = 0; i < b.pageCount; i++) {
    if (!prefetched.has(i)) need.push(i)
  }
  prefetchDone.value = b.pageCount - need.length

  /*
   * 并发池：一页一页串着下，18 页就要小二十秒，一本 92 页能等到放弃。
   * 同时开 6 路，既快又不会把 HTTP/1.1 的六连接打满后互相排队。
   */
  const POOL = 6
  let cursor = 0

  const worker = async (): Promise<void> => {
    while (cursor < need.length) {
      if (prefetchFor !== bookId) return
      const idx = need[cursor++]!
      try {
        const url = await live.pageUrl(idx)
        /* repo 书给的是远端地址，下成 Blob；本地书本来就是 objectURL，直接用 */
        const local = url.startsWith('blob:') ? url : await urlToObjectUrl(url)
        if (prefetchFor !== bookId) {
          if (local !== url) URL.revokeObjectURL(local)
          return
        }
        const old = prefetched.get(idx)
        if (old && old !== local) URL.revokeObjectURL(old)
        prefetched.set(idx, local)
      } catch {
        /* 这一页没下下来，翻到它时再走原路兜一次；不影响别的页 */
      }
      /* 单线程里 await 之间递增，不会真的撞车 */
      prefetchDone.value += 1
    }
  }

  try {
    await Promise.all(Array.from({ length: Math.min(POOL, need.length) }, () => worker()))
  } finally {
    if (prefetchFor === bookId) {
      prefetching.value = false
      prefetchFor = ''
    }
  }
}

/** 远端图 → Blob 地址 */
async function urlToObjectUrl(url: string): Promise<string> {
  const res = await fetch(url, { cache: 'force-cache' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const blob = await res.blob()
  return URL.createObjectURL(blob)
}

function cancelPrefetch() {
  abortPrefetch()
  clearPrefetch()
}

/* 滚动容器挂出来后，给页占位接上"进视口才解图"的观察器 */
watch(
  [scrollEl, mode, reading],
  () => {
    scrollObserver?.disconnect()
    scrollObserver = null
    const el = scrollEl.value
    if (!el || mode.value !== 'scroll' || !reading.value) return
    const bookId = reading.value.id
    scrollObserver = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (!en.isIntersecting) continue
          const idx = Number((en.target as HTMLElement).dataset.idx)
          if (Number.isInteger(idx)) void resolveScrollPage(idx, bookId)
        }
      },
      { root: el, rootMargin: '600px 0px' },
    )
    for (const child of Array.from(el.children)) scrollObserver.observe(child)
  },
  { flush: 'post' },
)

/** 书口那条线 */
const bookProgress = computed(() => {
  const n = pageCount.value
  return n > 1 ? page.value / (n - 1) : 0
})

/** 同一本书的重复 showPage 只认最后一次：翻快了不会旧图盖新图 */
let showToken = 0

async function openBook(b: MangaBookMeta) {
  session?.release()
  session = null
  /* 换书了：上一本的预载整批作废，别把内存留给已经合上的书 */
  cancelPrefetch()
  notice.value = ''
  pageError.value = ''
  pageUrl.value = ''
  page.value = 0

  try {
    session = await openMangaBook(b)
  } catch (err) {
    notice.value = err instanceof Error ? err.message : '这本书打不开'
    return
  }

  reading.value = b
  scrollPages.value = []
  resolvingPages.clear()
  const saved = getProgress(b.id)
  page.value = Math.min(Math.max(0, saved), b.pageCount - 1)
  /* 上下滑模式下不走单图路径，直接把恢复的那页滚到眼前 */
  if (mode.value === 'scroll') void syncScrollFromPage()
  else void showPage(page.value)

  if (!hintShown) {
    hintShown = true
    hint.value = true
    window.clearTimeout(hintTimer)
    hintTimer = window.setTimeout(() => (hint.value = false), 8000)
  }
}

async function showPage(index: number) {
  if (!session || !reading.value) return
  const token = ++showToken
  pageLoading.value = true
  pageError.value = ''
  try {
    /* 预载过就直接用本地的，不再碰网络 */
    const url = prefetched.get(index) ?? (await session.pageUrl(index))
    if (token !== showToken) return
    pageUrl.value = url
    page.value = index
    saveProgress(reading.value.id, index)
    progressTick.value++
    /* 预取后面两页：pdf 渲染、zip 解包都提前做，翻过去时已经是现成的 */
    if (!prefetched.has(index + 1)) void session.pageUrl(index + 1).catch(() => {})
    if (!prefetched.has(index + 2)) void session.pageUrl(index + 2).catch(() => {})
  } catch (err) {
    if (token !== showToken) return
    pageError.value = err instanceof Error ? err.message : '这一页取不出来'
  } finally {
    if (token === showToken) pageLoading.value = false
  }
}

function turn(delta: number) {
  if (!reading.value) return
  hint.value = false
  const target = page.value + delta
  if (target < 0 || target > reading.value.pageCount - 1) return
  /* 上下滑模式下"翻页"就是滚到那一页 */
  if (mode.value === 'scroll') void scrollToPage(target)
  else void showPage(target)
}

function backToShelf() {
  /* 还在全屏里就先退出来，别让书架缩在一张小窗里 */
  if (typeof document !== 'undefined' && document.fullscreenElement) {
    void document.exitFullscreen()
  }
  session?.release()
  session = null
  reading.value = null
  pageUrl.value = ''
  pageError.value = ''
  scrollPages.value = []
  resolvingPages.clear()
  chromeOpen.value = false
  progressTick.value++
}

/* ── 交互 ───────────────────────────────────────────────── */

function onPaperClick(e: MouseEvent) {
  const sel = window.getSelection()
  if (sel && !sel.isCollapsed) return

  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const rel = (e.clientX - rect.left) / rect.width

  // 右开时方向整个反过来：点左边是下一页
  const nextDir = rtl.value ? -1 : 1
  if (rel < 0.16) turn(-nextDir)
  else if (rel > 0.84) turn(nextDir)
  else chromeOpen.value = !chromeOpen.value
}

function onKey(e: KeyboardEvent) {
  // 焦点在页码滑杆上时，方向键归滑杆管
  const t = e.target as HTMLElement | null
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return

  const nextDir = rtl.value ? -1 : 1
  if (e.key === 'ArrowRight' || e.key === 'PageDown') {
    e.preventDefault()
    turn(nextDir)
  } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
    e.preventDefault()
    turn(-nextDir)
  } else if (e.key === 'Escape') {
    if (isFullscreen.value) void document.exitFullscreen()
    else if (chromeOpen.value) chromeOpen.value = false
    else backToShelf()
  }
}

function jump(e: Event) {
  const v = Number((e.target as HTMLInputElement).value)
  if (!Number.isInteger(v)) return
  if (mode.value === 'scroll') void scrollToPage(v)
  else void showPage(v)
}

/* ── 挂载 / 卸载 ────────────────────────────────────────── */

onMounted(() => {
  void loadShelf()
  document.addEventListener('fullscreenchange', syncFullscreen)
})

onUnmounted(() => {
  document.removeEventListener('fullscreenchange', syncFullscreen)
  scrollObserver?.disconnect()
  scrollObserver = null
  session?.release()
  session = null
  cancelPrefetch()
  window.clearTimeout(hintTimer)
  for (const url of coverUrls.values()) URL.revokeObjectURL(url)
  coverUrls.clear()
})
</script>

<template>
  <div
    ref="readerEl"
    class="reader"
    :class="{ 'is-night': night }"
    tabindex="0"
    role="region"
    aria-label="漫画阅读器"
    @keydown="onKey"
  >
    <!-- 书口进度线 -->
    <div class="reader-bar" aria-hidden="true">
      <span class="reader-bar-fill" :style="{ transform: `scaleX(${bookProgress})` }" />
    </div>

    <!-- ── 书架 ─────────────────────────────────────────── -->
    <div v-if="!reading" class="shelf-view">
      <header class="shelf-head">
        <p class="shelf-kicker">manga shelf</p>
        <p class="shelf-heading">漫画架</p>
        <p class="shelf-sub">zip · cbz · epub · pdf —— 拖进来的书只存在这台浏览器里</p>
        <div class="shelf-actions">
          <button type="button" class="ctrl-btn ctrl-wide" :disabled="importing" @click="pickFiles">
            导入漫画
          </button>
          <span v-if="importMsg" class="shelf-msg">{{ importMsg }}</span>
          <span v-else-if="notice" class="shelf-msg is-err">{{ notice }}</span>
        </div>
      </header>

      <div v-if="shelfBroken" class="reader-notice">{{ shelfBroken }}</div>

      <div
        v-else
        class="book-grid"
        :class="{ 'is-drag': dragging }"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="onDrop"
      >
        <article v-for="b in books" :key="b.id" class="book-card" @click="openBook(b)">
          <div class="book-cover">
            <img v-if="coverOf(b)" :src="coverOf(b)!" alt="" loading="lazy" draggable="false" />
            <BookImage v-else :size="22" :stroke-width="1.5" aria-hidden="true" />
            <span class="book-badge">{{ badgeOf(b) }}</span>
            <span v-if="progressOf(b)" class="book-progress">{{ progressOf(b) }}</span>
            <button
              v-if="b.source === 'local'"
              type="button"
              class="book-del"
              aria-label="从书架移除"
              @click.stop="removeBook(b)"
            >
              ×
            </button>
          </div>
          <p class="book-title">{{ b.title }}</p>
          <p class="book-meta">{{ metaOf(b) }}</p>
        </article>

        <div v-if="!books.length" class="book-empty">
          <BookImage :size="26" :stroke-width="1.4" aria-hidden="true" />
          <p>架子上还是空的。</p>
          <p>把漫画文件拖到这里，或者点上面的「导入漫画」。</p>
        </div>
      </div>

      <input
        ref="fileInput"
        type="file"
        accept=".zip,.cbz,.epub,.pdf"
        multiple
        hidden
        @change="onPick"
      />
    </div>

    <!-- ── 纸面 ─────────────────────────────────────────── -->
    <div v-else class="reader-body" @click="onPaperClick">
      <!-- 翻页：一页一张图，撑满纸面居中 -->
      <div v-if="mode === 'page'" class="stage">
        <img
          v-if="pageUrl"
          class="stage-img"
          :src="pageUrl"
          :alt="`第 ${page + 1} 页`"
          draggable="false"
        />
        <span v-if="pageLoading" class="page-loading">正在取第 {{ page + 1 }} 页……</span>
        <p v-if="pageError" class="reader-notice">{{ pageError }}</p>
      </div>

      <!-- 上下滑：整本连成一条，滚到哪读到哪。页滚进视口才解析 -->
      <div v-else ref="scrollEl" class="stage-scroll" @scroll.passive="onScrollRoll">
        <div v-for="i in pageCount" :key="i" class="scroll-page" :data-idx="i - 1">
          <img
            v-if="scrollPages[i - 1]"
            :src="scrollPages[i - 1] || ''"
            :alt="`第 ${i} 页`"
            draggable="false"
          />
        </div>
      </div>

      <!-- 页码：书页自己的东西，一直留着 -->
      <span v-if="!chromeOpen && !pageLoading && !pageError" class="page-no">
        {{ page + 1 }} / {{ pageCount }}
      </span>

      <Transition name="hint">
        <p v-if="hint && !chromeOpen" class="page-hint">点两侧翻页 · 点中间唤出工具条</p>
      </Transition>

      <!-- 顶部工具条 -->
      <header class="chrome chrome-top" :class="{ open: chromeOpen }" @click.stop>
        <div class="chrome-id">
          <p class="chrome-kicker">reading</p>
          <p class="chrome-title">{{ reading.title }}</p>
        </div>
        <div class="chrome-ctrl">
          <button type="button" class="ctrl-btn ctrl-wide" @click="backToShelf">书架</button>
          <!-- 预载整本：一次把全书画成本地，翻页不再等网络 -->
          <button
            v-if="prefetching"
            type="button"
            class="ctrl-btn ctrl-wide ctrl-prefetch"
            :aria-label="`正在预载整本，已完成 ${prefetchPct}%`"
            :style="{ '--fill': `${prefetchPct}%` }"
            @click="cancelPrefetch"
          >
            预载 {{ prefetchPct }}%
          </button>
          <button
            v-else
            type="button"
            class="ctrl-btn ctrl-wide"
            :aria-label="
              prefetchDone >= prefetchTotal && prefetchTotal > 0
                ? '整本已备好'
                : '预载整本，翻页不再等'
            "
            :disabled="prefetchDone >= prefetchTotal && prefetchTotal > 0"
            @click="prefetchBook"
          >
            {{ prefetchDone >= prefetchTotal && prefetchTotal > 0 ? '已备好' : '预载整本' }}
          </button>
          <button type="button" class="ctrl-btn ctrl-wide" :aria-pressed="rtl" @click="toggleRtl">
            {{ rtl ? '左开' : '右开' }}
          </button>
          <button
            type="button"
            class="ctrl-btn ctrl-wide"
            :aria-pressed="mode === 'scroll'"
            aria-label="在上下滑动和左右翻页之间切换"
            @click="toggleMode"
          >
            {{ mode === 'scroll' ? '上下滑' : '左右翻' }}
          </button>
          <button
            type="button"
            class="ctrl-btn ctrl-wide"
            :aria-pressed="isFullscreen"
            :aria-label="isFullscreen ? '退出全屏' : '全屏阅读'"
            @click="toggleFullscreen"
          >
            {{ isFullscreen ? '退出' : '全屏' }}
          </button>
          <button
            type="button"
            class="ctrl-btn ctrl-wide"
            :aria-label="night ? '切换到纸色（浅色）' : '切换到夜间（深色）'"
            @click="toggleNight"
          >
            {{ night ? '纸色' : '夜间' }}
          </button>
        </div>
      </header>

      <!-- 底部工具条：翻页 + 页码滑杆 -->
      <footer class="chrome chrome-bottom" :class="{ open: chromeOpen }" @click.stop>
        <button type="button" class="foot-btn" :disabled="page <= 0" @click="turn(-1)">
          <ArrowLeft :size="14" :stroke-width="2" aria-hidden="true" />
          上一页
        </button>
        <input
          class="page-slider"
          type="range"
          min="0"
          :max="Math.max(0, pageCount - 1)"
          :value="page"
          aria-label="跳到某一页"
          @change="jump"
        />
        <span class="foot-pos">{{ page + 1 }} / {{ pageCount }}</span>
        <button type="button" class="foot-btn" :disabled="page >= pageCount - 1" @click="turn(1)">
          下一页
          <ArrowRight :size="14" :stroke-width="2" aria-hidden="true" />
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
/*
 * 变量方案和 NovelReader 一致：纸色自洽，不借站点的 --surface，
 * 站点切主题时阅读器里永远是"一张纸 + 一圈稍深的纸边"。
 */
.reader {
  --paper: var(--reader-paper);
  --paper-hi: var(--reader-paper-hi);
  --text: var(--reader-ink);
  --text-soft: var(--reader-ink-soft);
  --rule: var(--reader-line);
  --mark: var(--reader-accent);
  --chrome: color-mix(in srgb, var(--paper) 86%, var(--text) 8%);

  display: flex;
  flex-direction: column;
  border: 1px solid var(--rule);
  border-radius: var(--r-card);
  background: var(--paper);
  overflow: hidden;
  outline: none;
  height: 100%;
  min-height: 0;
  transition:
    --paper 460ms var(--ease-in-out),
    --paper-hi 460ms var(--ease-in-out),
    --text 460ms var(--ease-in-out),
    --text-soft 460ms var(--ease-in-out),
    --rule 460ms var(--ease-in-out),
    --mark 460ms var(--ease-in-out),
    background-color 460ms var(--ease-in-out),
    border-color 460ms var(--ease-in-out);
}

.reader:focus-visible {
  box-shadow: 0 0 0 2px var(--mark);
}

.reader.is-night {
  --paper: var(--reader-night);
  --paper-hi: var(--reader-night-hi);
  --text: var(--reader-night-ink);
  --text-soft: var(--reader-night-soft);
  --rule: var(--reader-night-line);
  --mark: var(--reader-night-accent);
  --chrome: color-mix(in srgb, var(--paper) 80%, var(--text) 13%);
}

/* 全屏：撑满显示器，去掉纸面的圆角和描边 */
.reader:fullscreen {
  width: 100vw;
  height: 100vh;
  border: none;
  border-radius: 0;
}

/* ── 书口进度线 ─────────────────────────────────────────── */
.reader-bar {
  flex: 0 0 auto;
  height: 2px;
  background: var(--rule);
}

.reader-bar-fill {
  display: block;
  height: 100%;
  background: var(--mark);
  transform-origin: left center;
  transition: transform 160ms linear;
}

/* ── 书架 ───────────────────────────────────────────────── */
.shelf-view {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.shelf-head {
  flex: 0 0 auto;
  padding: 14px 16px 10px;
  border-bottom: 1px solid var(--rule);
}

.shelf-kicker {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--text-soft);
}

.shelf-heading {
  margin-top: 3px;
  font-family: var(--font-display);
  font-size: 15px;
  line-height: 1.4;
  color: var(--text);
}

.shelf-sub {
  margin-top: 3px;
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-soft);
}

.shelf-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 9px;
  min-height: 30px;
}

.shelf-msg {
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-soft);
}

.shelf-msg.is-err {
  color: var(--mark);
}

/* ── 书堆 ───────────────────────────────────────────────── */
.book-grid {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
  gap: 12px 10px;
  align-content: start;
  padding: 12px 16px 16px;
  border-radius: var(--r-input);
}

/* 拖着文件悬在书堆上：一圈虚线亮出来，表示"松手就收" */
.book-grid.is-drag {
  outline: 2px dashed var(--mark);
  outline-offset: -6px;
  background: color-mix(in srgb, var(--mark) 6%, transparent);
}

.book-card {
  cursor: pointer;
  min-width: 0;
}

.book-cover {
  position: relative;
  aspect-ratio: 3 / 4;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border: 1px solid var(--rule);
  border-radius: 6px;
  background: color-mix(in srgb, var(--text) 4%, var(--paper));
  color: var(--text-soft);
  transition: border-color var(--t-fast) var(--ease-out);
}

.book-card:hover .book-cover {
  border-color: var(--mark);
}

.book-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.book-badge {
  position: absolute;
  left: 0;
  bottom: 0;
  padding: 1px 6px;
  font-family: var(--font-mono);
  font-size: 8.5px;
  letter-spacing: 0.08em;
  border-top-right-radius: 6px;
  background: color-mix(in srgb, var(--paper) 82%, transparent);
  color: var(--text-soft);
}

/* 读到一半的书：右下角别着一行小进度，像夹在书里的书签 */
.book-progress {
  position: absolute;
  right: 0;
  bottom: 0;
  padding: 1px 6px;
  font-family: var(--font-mono);
  font-size: 8.5px;
  border-top-left-radius: 6px;
  background: color-mix(in srgb, var(--mark) 18%, var(--paper) 70%);
  color: var(--mark);
}

.book-del {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 1px solid var(--rule);
  background: color-mix(in srgb, var(--paper) 88%, transparent);
  color: var(--text-soft);
  font-size: 12px;
  line-height: 1;
  opacity: 0.55;
  transition:
    opacity var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out);
}

.book-card:hover .book-del,
.book-del:focus-visible {
  opacity: 1;
}

.book-del:hover {
  border-color: var(--mark);
  color: var(--mark);
}

.book-title {
  margin-top: 5px;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--text);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.book-meta {
  margin-top: 1px;
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.04em;
  color: var(--text-soft);
}

.book-empty {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 34px 12px;
  text-align: center;
  color: var(--text-soft);
}

.book-empty p:first-of-type {
  font-size: 12.5px;
  color: var(--text);
}

.book-empty p:last-of-type {
  font-size: 11px;
  line-height: 1.7;
}

/* ── 纸面 ───────────────────────────────────────────────── */
.reader-body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  background: radial-gradient(
    120% 100% at 18% 0%,
    var(--paper-hi) 0%,
    var(--paper) 58%,
    var(--paper) 100%
  );
  overflow: hidden;
  cursor: default;
}

/*
 * 舞台：一页就是一张图，撑满纸面居中。
 * object-fit: contain 保证任何比例的页都完整可见，不裁边。
 */
.stage {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: clamp(14px, 2.6vw, 30px);
}

.stage-img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 2px;
  /* 一层很轻的投影：让"页"从纸面上浮起来一点 */
  box-shadow: 0 6px 26px color-mix(in srgb, var(--text) 14%, transparent);
}

/*
 * 夜间模式下的漫画页压一点亮度，理由同 NovelReader：
 * 白纸黑线在深色纸面上是一块刺眼的白。
 */
.is-night .stage-img {
  filter: brightness(0.82) contrast(0.96);
}

/* ── 上下滑模式 ─────────────────────────────────────────── */
/*
 * 整本连成一条竖列，滚到哪读到哪。条漫（长图页）不设高度上限——
 * 压到一屏高就失去上下滑的意义了，宽的只约束 max-width。
 */
.stage-scroll {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: clamp(14px, 2.6vw, 30px);
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--text) 22%, transparent) transparent;
}

.scroll-page {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* 没解出来的页先占大半屏的位置，滚动条不至于一加载就乱跳 */
.scroll-page:not(:has(img)) {
  min-height: 72vh;
}

.scroll-page img {
  max-width: 100%;
  display: block;
  border-radius: 2px;
  box-shadow: 0 6px 26px color-mix(in srgb, var(--text) 14%, transparent);
}

.is-night .scroll-page img {
  filter: brightness(0.82) contrast(0.96);
}

.page-loading {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.1em;
  color: var(--text-soft);
  pointer-events: none;
}

/* ── 页码与提示 ─────────────────────────────────────────── */
.page-no {
  position: absolute;
  bottom: 9px;
  left: 50%;
  transform: translateX(-50%);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.14em;
  color: var(--text-soft);
  opacity: 0.55;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.page-hint {
  position: absolute;
  left: 50%;
  bottom: 28px;
  transform: translateX(-50%);
  padding: 5px 13px;
  border-radius: var(--r-pill);
  border: 1px solid var(--rule);
  background: color-mix(in srgb, var(--chrome) 94%, transparent);
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-soft);
  white-space: nowrap;
  pointer-events: none;
}

.hint-enter-active,
.hint-leave-active {
  transition: opacity 300ms var(--ease-out);
}

.hint-enter-from,
.hint-leave-to {
  opacity: 0;
}

/* ── 上下工具条 ─────────────────────────────────────────── */
.chrome {
  position: absolute;
  left: 0;
  right: 0;
  z-index: 8;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  background: color-mix(in srgb, var(--chrome) 92%, transparent);
  backdrop-filter: blur(10px);
  opacity: 0;
  pointer-events: none;
  transition:
    transform 240ms var(--ease-out),
    opacity 180ms var(--ease-out);
}

.chrome-top {
  top: 0;
  transform: translateY(-100%);
  border-bottom: 1px solid var(--rule);
}

.chrome-bottom {
  bottom: 0;
  transform: translateY(100%);
  border-top: 1px solid var(--rule);
}

.chrome.open {
  transform: none;
  opacity: 1;
  pointer-events: auto;
}

.chrome-id {
  flex: 1 1 auto;
  min-width: 0;
}

.chrome-kicker {
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--text-soft);
}

.chrome-title {
  font-family: var(--font-display);
  font-size: 13.5px;
  line-height: 1.4;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chrome-ctrl {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 5px;
}

.ctrl-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 1px;
  min-width: 34px;
  min-height: 30px;
  padding: 0 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--rule);
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-soft);
  cursor: pointer;
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.ctrl-btn:hover:not(:disabled) {
  border-color: var(--mark);
  color: var(--mark);
}

.ctrl-btn:disabled {
  opacity: 0.35;
}

.ctrl-btn[aria-pressed='true'] {
  border-color: var(--mark);
  background: color-mix(in srgb, var(--mark) 16%, transparent);
  color: var(--mark);
}

.ctrl-wide {
  font-size: 11.5px;
}

/* 预载进行中：这颗钮会自己走百分比，给它一道进度底色 */
.ctrl-prefetch {
  position: relative;
  border-color: var(--mark);
  color: var(--mark);
  background: linear-gradient(
    to right,
    color-mix(in srgb, var(--mark) 18%, transparent) var(--fill, 0%),
    transparent var(--fill, 0%)
  );
}

.foot-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--rule);
  font-family: var(--font-display);
  font-size: 12px;
  color: var(--text);
  cursor: pointer;
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.foot-btn:hover:not(:disabled) {
  border-color: var(--mark);
  color: var(--mark);
}

.foot-btn:disabled {
  opacity: 0.32;
}

.foot-pos {
  flex: 0 0 auto;
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.06em;
  color: var(--text-soft);
  font-variant-numeric: tabular-nums;
}

/* 页码滑杆：细一条，圆头，章色 */
.page-slider {
  flex: 1 1 auto;
  min-width: 60px;
  height: 18px;
  appearance: none;
  background: transparent;
  cursor: pointer;
}

.page-slider::-webkit-slider-runnable-track {
  height: 2px;
  border-radius: 1px;
  background: var(--rule);
}

.page-slider::-webkit-slider-thumb {
  appearance: none;
  width: 11px;
  height: 11px;
  margin-top: -4.5px;
  border-radius: 50%;
  border: none;
  background: var(--mark);
}

.page-slider::-moz-range-track {
  height: 2px;
  border-radius: 1px;
  background: var(--rule);
}

.page-slider::-moz-range-thumb {
  width: 11px;
  height: 11px;
  border: none;
  border-radius: 50%;
  background: var(--mark);
}

/* ── 提示态 ─────────────────────────────────────────────── */
.reader-notice {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin: 14px 16px;
  padding: 12px 14px;
  border-radius: var(--r-input);
  background: color-mix(in srgb, var(--chrome) 70%, transparent);
  border: 1px solid var(--rule);
  font-size: 12px;
  line-height: 1.7;
  color: var(--text-soft);
}

/* ── 窄屏 ───────────────────────────────────────────────── */
@media (max-width: 560px) {
  .shelf-head {
    padding: 12px 12px 9px;
  }

  .book-grid {
    grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
    padding: 10px 12px 14px;
  }

  .chrome {
    padding: 8px 12px;
  }

  .chrome-kicker {
    display: none;
  }

  .chrome-title {
    font-size: 12.5px;
  }

  .foot-btn {
    padding: 0 9px;
  }

  .foot-pos {
    font-size: 10px;
  }

  .page-hint {
    font-size: 10.5px;
    bottom: 22px;
  }
}

/* ── 动效关掉 ───────────────────────────────────────────── */
@media (prefers-reduced-motion: reduce) {
  .reader,
  .chrome,
  .reader-bar-fill {
    transition: none;
  }

  .hint-enter-active,
  .hint-leave-active {
    transition: none;
  }
}

[data-motion='off'] .reader,
[data-motion='off'] .chrome,
[data-motion='off'] .reader-bar-fill {
  transition: none;
}
</style>
