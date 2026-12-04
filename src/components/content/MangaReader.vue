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
 * 【进度】
 *   'site:manga:progress:v1'，按书 id 存"停在第几页"（0 起）。
 *   漫画页不重排，存页码就够了，不像小说要存比例。
 */
import { ref, computed, onMounted, onUnmounted } from 'vue'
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
  const saved = getProgress(b.id)
  void showPage(Math.min(Math.max(0, saved), b.pageCount - 1))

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
    const url = await session.pageUrl(index)
    if (token !== showToken) return
    pageUrl.value = url
    page.value = index
    saveProgress(reading.value.id, index)
    progressTick.value++
    /* 预取后面两页：pdf 渲染、zip 解包都提前做，翻过去时已经是现成的 */
    void session.pageUrl(index + 1).catch(() => {})
    void session.pageUrl(index + 2).catch(() => {})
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
  void showPage(target)
}

function backToShelf() {
  session?.release()
  session = null
  reading.value = null
  pageUrl.value = ''
  pageError.value = ''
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
    if (chromeOpen.value) chromeOpen.value = false
    else backToShelf()
  }
}

function jump(e: Event) {
  const v = Number((e.target as HTMLInputElement).value)
  if (Number.isInteger(v)) void showPage(v)
}

/* ── 挂载 / 卸载 ────────────────────────────────────────── */

onMounted(() => {
  void loadShelf()
})

onUnmounted(() => {
  session?.release()
  session = null
  window.clearTimeout(hintTimer)
  for (const url of coverUrls.values()) URL.revokeObjectURL(url)
  coverUrls.clear()
})
</script>

<template>
  <div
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
      <div class="stage">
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
          <button type="button" class="ctrl-btn ctrl-wide" :aria-pressed="rtl" @click="toggleRtl">
            {{ rtl ? '左开' : '右开' }}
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
