<script setup lang="ts">
/**
 * 动漫年表 —— 全站动漫 IP 资料库的浏览页（/anime）。
 *
 * 【性能契约】
 *   首次进入只拉 index.json + latest.json（首屏 40 条）；
 *   点年份才拉那一年；"显示全部"和搜索才拉 browse.json 全库摘要，
 *   而且渲染按批铺开，不让 DOM 和图片请求瞬间爆炸。
 *
 * 【为什么不把筛选放在首屏】
 *   搜索和类型筛选必须覆盖全库才有意义——只在已加载的 40 条里搜，
 *   结果会随"加载更多"变来变去，是骗人的。所以一激活筛选就切到
 *   browse 模式（全库摘要），已加载的年份缓存继续生效。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Bookmark, ChevronDown, Search, X } from '@lucide/vue'
import { loadAnimeIndex, loadBrowse, loadLatest, loadYear } from '@/composables/useAnimeChronicle'
import { useBangumiSync, watchTypeLabel } from '@/composables/useBangumiSync'
import { withBase } from '@/composables/useContent'
import { useSeo } from '@/composables/useSeo'
import { STATUS_LABEL, type AnimeCard, type AnimeIndex } from '@/types/anime'
import TapeLabel from '@/components/ui/TapeLabel.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import RevealOnScroll from '@/components/motion/RevealOnScroll.vue'
import WatchlistDrawer from '@/components/content/WatchlistDrawer.vue'
import { useRhythmEntry } from '@/lib/rhythm/entry'

useSeo({
  title: '动漫年表',
  description: '1995—2027 的动漫 IP 资料库：按年份浏览，附站主评分与简介。',
})

/* ── 数据 ───────────────────────────────────────────────── */

const route = useRoute()
const router = useRouter()
const { totalCount: watchlistCount, isConnected: bgmConnected, findEntry } = useBangumiSync()
const drawerOpen = ref(false)

watch(
  () => route.query.watchlist,
  (q) => {
    if (q === '1') drawerOpen.value = true
  },
  { immediate: true },
)

function closeDrawer(): void {
  drawerOpen.value = false
  if (route.query.watchlist) {
    const nextQuery = { ...route.query }
    delete nextQuery.watchlist
    void router.replace({ query: nextQuery })
  }
}

const index = ref<AnimeIndex | null>(null)
const latest = ref<AnimeCard[]>([])
const browse = ref<AnimeCard[] | null>(null) // 惰性：第一次需要时才拉
const loading = ref(true)
const error = ref(false)

onMounted(async () => {
  try {
    const [idx, lat] = await Promise.all([loadAnimeIndex(), loadLatest()])
    index.value = idx
    latest.value = lat
  } catch {
    error.value = true
  } finally {
    loading.value = false
    // 年份轴渲染完之后才知道有没有溢出，这里补一次两端渐隐的判断
    await nextTick()
    syncAxisEdges()
    window.addEventListener('resize', syncAxisEdges, { passive: true })
  }
})

onUnmounted(() => {
  window.removeEventListener('resize', syncAxisEdges)
})

/* ── 视图模式 ────────────────────────────────────────────── */

type Mode = 'latest' | 'year' | 'all'

const mode = ref<Mode>('latest')
const selectedYear = ref<number | null>(null)
const yearList = ref<AnimeCard[]>([])

/** 已按年份加载过的年份集合（点过一次就缓存，来回切换不重复请求） */
const loadedYears = ref(new Set<number>())

/** 搜索 / 类型筛选激活时强制全库模式 */
const query = ref('')
const selectedTag = ref('')

/**
 * 秘密入口：在年表搜索框输入 lingjueding 回车进节奏地牢。
 * 【为什么要把值清空】这一页的判断靠 watch(filtering) 触发全库加载，
 * 不清空的话回车后留在原地会白拉一次 browse.json，还顺手把查询留在框里。
 */
const tryEnterRhythm = useRhythmEntry()

function onQueryEnter(): void {
  if (!tryEnterRhythm(query.value)) return
  query.value = ''
}

const filtering = computed(() => query.value.trim() !== '' || selectedTag.value !== '')

/** 总目（browse.json）首次加载中：空网格时显示"正在翻总目"而不是"没找到" */
const browseLoading = ref(false)

watch(filtering, (on) => {
  if (on && browse.value === null) {
    browseLoading.value = true
    loadBrowse()
      .then((all) => (browse.value = all))
      .catch(() => (browse.value = []))
      .finally(() => (browseLoading.value = false))
  }
})

/** 当前展示的原始列表（未套筛选） */
const baseList = computed<AnimeCard[]>(() => {
  if (filtering.value) return browse.value ?? []
  if (mode.value === 'year' && selectedYear.value !== null) return yearList.value
  if (mode.value === 'all') return browse.value ?? []
  return latest.value
})

/** 筛选：标题/原名/别名/简介里找词，类型取交集 */
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  const tag = selectedTag.value
  if (!q && !tag) return baseList.value
  return baseList.value.filter((c) => {
    if (tag && !c.tags.includes(tag)) return false
    if (!q) return true
    const aliases = c.aliases?.length ? c.aliases.join(' ') : ''
    const haystack = `${c.title} ${c.originalTitle} ${aliases} ${c.summary}`.toLowerCase()
    return haystack.includes(q)
  })
})

/* ── 分批渲染 ────────────────────────────────────────────── */

/** 每页显示条数：年份/全部模式下用户自己选（工具行下拉），默认 40 */
const PAGE_SIZES = [40, 100, 200] as const
const pageSize = ref<number | 'all'>(40)

/**
 * 全库可能有上千条：一次性塞进响应式数组会让主线程和图片
 * 请求一起炸。选"全部"时走铺开器每 60ms 放 30 条；
 * 期间底部显示"正在铺开 x / y"。
 */
const shown = ref<AnimeCard[]>([])
const spreading = ref(false)

/**
 * 长列表模式：条目超过这个数就不再逐条播入场。
 * 上千条时逐条淡入没人看得过来，却要为每条付一次组件实例和观察登记，
 * 铺开的瞬间主线程就满了——鼠标跟随、滚动都会掉帧。
 */
const BULK_THRESHOLD = 120
const bulkMode = computed(() => filtered.value.length > BULK_THRESHOLD)

/**
 * 铺开器的代次。筛选条件在铺开途中改变时，旧的回调必须作废，
 * 否则它会把上一份列表继续推进 shown，和新筛选结果混在一起。
 */
let spreadSeq = 0

function resetShown() {
  spreadSeq++
  spreading.value = false
  if (pageSize.value === 'all') {
    spreadAll()
  } else {
    spreadDone.value = true
    shown.value = filtered.value.slice(0, pageSize.value)
  }
}

/** 底部"再显示一页"：在当前基础上追加 pageSize 条 */
function showNextBatch() {
  if (pageSize.value === 'all') {
    spreadAll()
    return
  }
  shown.value = filtered.value.slice(0, shown.value.length + pageSize.value)
}

watch(pageSize, () => resetShown())

function spreadAll() {
  const all = filtered.value
  const seq = ++spreadSeq
  spreadDone.value = false
  shown.value = []
  spreading.value = true
  let cursor = 0
  const step = () => {
    // 期间筛选条件变了或又点了一次"全部"：这一轮直接作废
    if (seq !== spreadSeq) return
    const next = all.slice(cursor, cursor + 30)
    cursor += next.length
    shown.value.push(...next)
    if (cursor < all.length) {
      setTimeout(step, 60)
    } else {
      spreading.value = false
      spreadDone.value = true
    }
  }
  setTimeout(step, 60)
}

/* ── 加载更多（latest 模式按年份段追加）─────────────────── */

const spreadDone = ref(true)
/** 当前列表还有没铺出来的条目（latest 模式走"加载更多年份"，这里只管年份/全部模式） */
const hasMore = computed(
  () => mode.value !== 'latest' && !spreading.value && shown.value.length < filtered.value.length,
)
/** 加载更多时每次追加 2 个年份（约 10—30 条），拉完为止 */
const YEARS_PER_MORE = 2

/** 还有多少年份可以追加（按年份倒序，跳过空年份） */
const remainingYears = computed(() => {
  if (!index.value) return []
  const loadedMin = loadedYears.value.size ? Math.min(...loadedYears.value) : Infinity
  return index.value.years
    .filter((y) => y.count > 0 && y.year < loadedMin && y.year >= 1995)
    .map((y) => y.year)
    .sort((a, b) => b - a)
})

const loadingMore = ref(false)

async function loadMore() {
  if (mode.value !== 'latest' || loadingMore.value) return
  loadingMore.value = true
  try {
    const years = remainingYears.value.slice(0, YEARS_PER_MORE)
    const extra = await Promise.all(years.map((y) => loadYear(y)))
    years.forEach((y) => loadedYears.value.add(y))
    const seen = new Set(latest.value.map((c) => c.id))
    for (const list of extra) {
      for (const card of list) {
        if (!seen.has(card.id)) {
          seen.add(card.id)
          latest.value.push(card)
        }
      }
    }
  } finally {
    loadingMore.value = false
  }
}

const canLoadMore = computed(() => mode.value === 'latest' && remainingYears.value.length > 0)

/* ── 交互 ────────────────────────────────────────────────── */

function pickYear(y: number | null) {
  query.value = ''
  selectedTag.value = ''
  if (y === null) {
    mode.value = 'latest'
    selectedYear.value = null
    resetShown()
    return
  }
  mode.value = 'year'
  selectedYear.value = y
  if (loadedYears.value.has(y)) {
    yearList.value = yearCache[y] ?? []
    resetShown()
  } else {
    loadYear(y)
      .then((list) => {
        yearCache[y] = list
        loadedYears.value.add(y)
        if (selectedYear.value === y) {
          yearList.value = list
          resetShown()
        }
      })
      .catch(() => {
        yearList.value = []
        resetShown()
      })
  }
}

/** 年份缓存（loadYear 内部有 Promise 缓存，这里存结果方便同步取） */
const yearCache: Record<number, AnimeCard[]> = {}

/* ── 年份轴：横向拖动 / 滚轮横移 ─────────────────────────── */

/*
 * 【为什么要自己写拖动】
 *   33 个年份一行放不下，滚动条又被藏起来了（胶囊里横一条灰杠很难看）。
 *   结果是超出的年份"看不见也点不到"，用起来像年份不全。
 *   这里补三件事：按住拖动、滚轮转横向、两端渐隐提示还有内容。
 *
 *   触摸屏不接管：浏览器原生的横向滑动比手写 pointer 更跟手，
 *   所以只在 pointerType === 'mouse' 时启用。
 */
const axisEl = ref<HTMLElement | null>(null)
const axisAtStart = ref(true)
const axisAtEnd = ref(true)

function syncAxisEdges() {
  const el = axisEl.value
  if (!el) return
  const max = el.scrollWidth - el.clientWidth
  axisAtStart.value = el.scrollLeft <= 1
  axisAtEnd.value = max <= 1 || el.scrollLeft >= max - 1
}

let dragStartX = 0
let dragStartLeft = 0
let dragging = false
let dragMoved = false

function onAxisPointerDown(e: PointerEvent) {
  if (e.pointerType !== 'mouse' || e.button !== 0) return
  const el = axisEl.value
  if (!el) return
  dragging = true
  dragMoved = false
  dragStartX = e.clientX
  dragStartLeft = el.scrollLeft
  el.setPointerCapture(e.pointerId)
}

function onAxisPointerMove(e: PointerEvent) {
  if (!dragging) return
  const el = axisEl.value
  if (!el) return
  const dx = e.clientX - dragStartX
  if (Math.abs(dx) > 4) dragMoved = true
  el.scrollLeft = dragStartLeft - dx
}

function onAxisPointerUp(e: PointerEvent) {
  if (!dragging) return
  dragging = false
  if (axisEl.value?.hasPointerCapture(e.pointerId)) {
    axisEl.value.releasePointerCapture(e.pointerId)
  }
  syncAxisEdges()
}

/** 拖动结束时紧跟的那次 click 要吞掉，否则一拖就误选年份 */
function onAxisClickCapture(e: MouseEvent) {
  if (!dragMoved) return
  dragMoved = false
  e.preventDefault()
  e.stopPropagation()
}

/** 滚轮竖着滚也能横移年份轴（桌面没有触控板时最顺手的办法） */
function onAxisWheel(e: WheelEvent) {
  const el = axisEl.value
  if (!el || el.scrollWidth <= el.clientWidth) return
  const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
  if (!delta) return
  e.preventDefault()
  el.scrollLeft += delta
  syncAxisEdges()
}

async function showAll() {
  query.value = ''
  selectedTag.value = ''
  if (browse.value === null) {
    try {
      browse.value = await loadBrowse()
    } catch {
      browse.value = []
    }
  }
  mode.value = 'all'
  spreadAll()
}

function clearFilter() {
  query.value = ''
  selectedTag.value = ''
  resetShown()
  if (mode.value === 'all') mode.value = 'latest'
}

/* 筛选条件变化时重铺当前列表（铺开途中也重铺，旧的代次会自行作废） */
watch(filtered, () => {
  resetShown()
})

/** 类型筛选的下拉选项：优先用 index.json 的全量计数，旧数据退回本地统计 */
const tagOptions = computed(() => {
  if (index.value?.tags?.length) return index.value.tags
  const source = browse.value ?? latest.value
  const count = new Map<string, number>()
  for (const c of source) for (const t of c.tags) count.set(t, (count.get(t) ?? 0) + 1)
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ tag: t, count: n }))
})

const statusLabel = STATUS_LABEL
const yearNow = new Date().getFullYear()
</script>

<template>
  <div class="container chronicle-page">
    <header class="page-head">
      <TapeLabel>chronicle</TapeLabel>
      <h1 data-vt-dst class="page-title t-display">动漫年表</h1>
      <p class="page-desc">
        全站动漫 IP 资料库。一年一格，一个 IP 一条；有评分的作品带站主雷达。
        <span v-if="index" class="head-count">
          当前收录 {{ index.total }} 部，其中 {{ index.rated }} 部有评分。
        </span>
      </p>
    </header>

    <p v-if="error" class="chron-state">年表数据没加载出来，刷新试试。</p>

    <template v-else>
      <!-- ── 年份轴 ─────────────────────────────────────── -->
      <nav class="year-axis" aria-label="年份轴">
        <button
          type="button"
          class="axis-btn axis-all"
          :class="{ active: mode === 'latest' }"
          @click="pickYear(null)"
        >
          最新
        </button>
        <span
          ref="axisEl"
          class="axis-track"
          :class="{ 'is-fade-start': !axisAtStart, 'is-fade-end': !axisAtEnd }"
          @scroll.passive="syncAxisEdges"
          @pointerdown="onAxisPointerDown"
          @pointermove="onAxisPointerMove"
          @pointerup="onAxisPointerUp"
          @pointercancel="onAxisPointerUp"
          @wheel="onAxisWheel"
          @click.capture="onAxisClickCapture"
        >
          <button
            v-for="y in index?.years ?? []"
            :key="y.year"
            type="button"
            class="axis-btn"
            :class="{ active: selectedYear === y.year, empty: y.count === 0 }"
            :disabled="y.count === 0 && y.year < 1995"
            :aria-label="`${y.year} 年 ${y.count} 部`"
            @click="pickYear(y.year)"
          >
            {{ String(y.year).slice(2) }}
            <i class="axis-dot" :class="{ future: y.year > yearNow }" aria-hidden="true" />
          </button>
        </span>
        <button
          type="button"
          class="axis-btn axis-all"
          :class="{ active: mode === 'all' }"
          :aria-label="`显示全部 ${index?.total ?? ''} 条`"
          @click="showAll"
        >
          全部{{ index ? ` ${index.total}` : '' }}
        </button>
      </nav>

      <!-- ── 工具行 ─────────────────────────────────────── -->
      <div class="toolbar">
        <label class="search-box">
          <Search :size="14" :stroke-width="2" aria-hidden="true" />
          <input
            v-model="query"
            type="search"
            placeholder="搜标题 / 原名 / 别名 / 简介…"
            aria-label="搜索作品"
            @keydown.enter="onQueryEnter"
          />
          <button
            v-if="query"
            type="button"
            class="search-clear"
            aria-label="清空搜索"
            @click="query = ''"
          >
            <X :size="12" :stroke-width="2" />
          </button>
        </label>

        <select v-model="selectedTag" class="tag-select" aria-label="按类型筛选">
          <option value="">全部类型</option>
          <option v-for="t in tagOptions" :key="t.tag" :value="t.tag">
            {{ t.tag }} · {{ t.count }}
          </option>
        </select>

        <label v-if="mode !== 'latest'" class="page-size">
          显示
          <select v-model.number="pageSize" aria-label="每页显示条数">
            <option v-for="n in PAGE_SIZES" :key="n" :value="n">{{ n }} 条</option>
            <option value="all">全部</option>
          </select>
        </label>

        <button v-if="filtering" type="button" class="clear-btn" @click="clearFilter">
          <X :size="12" :stroke-width="2" />
          清除筛选
        </button>

        <button
          type="button"
          class="watchlist-trigger"
          :class="{ connected: bgmConnected }"
          @click="drawerOpen = true"
        >
          <Bookmark :size="13" :stroke-width="2" aria-hidden="true" />
          <span>我的追番</span>
          <span v-if="watchlistCount" class="wl-badge">{{ watchlistCount }}</span>
          <span
            v-if="bgmConnected"
            class="bgm-dot"
            title="已连接 Bangumi 同步"
            aria-hidden="true"
          />
        </button>

        <p v-if="index" class="view-state">
          {{
            mode === 'latest'
              ? `最近 ${latest.length} 条 · 全库 ${index.total} 部`
              : mode === 'year'
                ? selectedYear + ' 年'
                : `全部年份 · ${index.total} 部`
          }}
        </p>
      </div>

      <!-- ── 网格 ───────────────────────────────────────── -->
      <EmptyState
        v-if="!loading && !shown.length"
        :title="browseLoading ? '正在翻总目' : '这里还没有作品'"
        :desc="
          browseLoading
            ? '第一次搜索要先把全库目录取下来，稍等一下。'
            : filtering
              ? '换个词试试，或者清除筛选。'
              : '等下次入库。'
        "
      />

      <div class="chron-grid">
        <RevealOnScroll
          v-for="(card, i) in shown"
          :key="card.id"
          :delay="Math.min(i * 30, 180)"
          :disabled="bulkMode"
        >
          <RouterLink :to="`/anime/${card.id}`" class="chron-card">
            <div class="chron-cover">
              <img
                :src="withBase(card.cover)"
                :alt="`${card.title} 的封面`"
                width="300"
                height="450"
                loading="lazy"
                decoding="async"
              />
              <span v-if="card.status === 'upcoming'" class="badge badge-upcoming">
                {{ statusLabel.upcoming }}
              </span>
              <span v-else-if="findEntry(card.id)" class="badge badge-watch">
                {{ watchTypeLabel(findEntry(card.id)!.type) }}
              </span>
              <span v-else-if="card.status === 'ongoing'" class="badge badge-ongoing">
                {{ statusLabel.ongoing }}
              </span>
              <span v-if="card.score10 !== undefined" class="chron-score">
                {{ card.score10.toFixed(1) }}
              </span>
            </div>
            <div class="chron-body">
              <h2 class="chron-title">{{ card.title }}</h2>
              <p class="chron-meta">
                <span class="chron-year">{{ card.year }}</span>
                <span v-if="card.studio" class="chron-studio">{{ card.studio }}</span>
              </p>
              <p class="chron-summary">{{ card.summary }}</p>
              <p v-if="card.tags.length" class="chron-tags">
                <span v-for="t in card.tags.slice(0, 3)" :key="t" class="chron-tag">{{ t }}</span>
              </p>
            </div>
          </RouterLink>
        </RevealOnScroll>
      </div>

      <!-- ── 底部操作 ───────────────────────────────────── -->
      <div v-if="spreading" class="chron-more">
        <p class="spread-note">正在铺开 {{ shown.length }} / {{ filtered.length }} …</p>
      </div>
      <div v-else-if="!spreadDone" class="chron-more">
        <button type="button" class="more-btn" @click="spreadAll">继续铺开</button>
      </div>
      <div v-else-if="hasMore" class="chron-more">
        <button type="button" class="more-btn" @click="showNextBatch">
          <ChevronDown :size="14" :stroke-width="2" aria-hidden="true" />
          再显示 {{ pageSize === 'all' ? '' : pageSize + ' 条' }}
        </button>
        <button
          v-if="shown.length < filtered.length"
          type="button"
          class="more-btn"
          @click="
            () => {
              pageSize = 'all'
              spreadAll()
            }
          "
        >
          一次铺开剩余 {{ filtered.length - shown.length }} 条
        </button>
      </div>
      <div v-else-if="canLoadMore && !filtering" class="chron-more">
        <button type="button" class="more-btn" :disabled="loadingMore" @click="loadMore">
          <ChevronDown :size="14" :stroke-width="2" aria-hidden="true" />
          {{
            loadingMore
              ? '正在取年份…'
              : `加载更多（再取 ${Math.min(2, remainingYears.length)} 个年份）`
          }}
        </button>
        <button v-if="index" type="button" class="more-btn" @click="showAll">
          一次看全部 · {{ index.total }} 部
        </button>
      </div>

      <p v-if="loading" class="chron-state">正在翻年表……</p>
    </template>

    <WatchlistDrawer :open="drawerOpen" @close="closeDrawer" />
  </div>
</template>

<style scoped>
.chronicle-page {
  padding-top: 24px;
}

.page-head {
  max-width: 720px;
  margin-bottom: 30px;
}

.page-title {
  margin-top: 12px;
}

.page-desc {
  margin-top: 14px;
  color: var(--ink-soft);
  font-size: 15px;
  line-height: 1.8;
}

.head-count {
  font-family: var(--font-mono);
  font-size: 12px;
  opacity: 0.8;
}

/* ── 年份轴 ─────────────────────────────────────────────── */
.year-axis {
  position: sticky;
  top: 64px;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 26px;
  padding: 10px 14px;
  border: 1px solid var(--line);
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  backdrop-filter: blur(8px);
}

.axis-track {
  display: flex;
  flex: 1;
  /*
   * 【这一行是关键】flex 子项默认 min-width: auto，含义是"不许比内容更窄"。
   * 33 个年份 nowrap 排下来约 1100px，缺了这行，整条年份轴会把胶囊
   * 撑到 1100px 宽，超出的年份既看不见也点不到——看起来就像年份不全。
   */
  min-width: 0;
  gap: 1px;
  overflow-x: auto;
  scrollbar-width: none;
  cursor: grab;
  /* 拖动时别把年份文字一起选中 */
  user-select: none;
}

.axis-track:active {
  cursor: grabbing;
}

.axis-track::-webkit-scrollbar {
  display: none;
}

/* 两端渐隐：提示"这边还有年份"，滚到头就消失 */
.axis-track.is-fade-start {
  mask-image: linear-gradient(90deg, transparent 0, #000 20px);
  -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 20px);
}

.axis-track.is-fade-end {
  mask-image: linear-gradient(270deg, transparent 0, #000 20px);
  -webkit-mask-image: linear-gradient(270deg, transparent 0, #000 20px);
}

.axis-track.is-fade-start.is-fade-end {
  mask-image: linear-gradient(
    90deg,
    transparent 0,
    #000 20px,
    #000 calc(100% - 20px),
    transparent 100%
  );
  -webkit-mask-image: linear-gradient(
    90deg,
    transparent 0,
    #000 20px,
    #000 calc(100% - 20px),
    transparent 100%
  );
}

.axis-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  /* 不许被压缩：年份按钮窄到看不清就没法点了 */
  flex: none;
  min-height: 30px;
  padding: 0 8px;
  border-radius: var(--r-pill);
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--ink-soft);
  white-space: nowrap;
  transition:
    color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.axis-btn:hover {
  color: var(--accent);
}

.axis-btn.active {
  background: var(--accent);
  color: var(--accent-ink);
}

.axis-btn.empty {
  opacity: 0.35;
}

/* 年份下方的小刻度点：有作品实心、空年份空心、未来年份描边 */
.axis-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--accent);
}

.axis-btn.empty .axis-dot {
  background: transparent;
  border: 1px solid var(--line);
}

.axis-dot.future {
  background: transparent;
  border: 1px solid var(--accent);
}

/* ── 工具行 ─────────────────────────────────────────────── */
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 28px;
  padding-bottom: 18px;
  border-bottom: 1px dashed var(--line);
}

.search-box {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 200px;
  max-width: 340px;
  min-height: 38px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: var(--r-pill);
  color: var(--ink-soft);
  transition: border-color var(--t-fast) var(--ease-out);
}

.search-box:focus-within {
  border-color: var(--accent);
}

.search-box input {
  flex: 1;
  border: none;
  background: none;
  font-size: 13.5px;
  color: var(--ink);
}

.search-box input:focus {
  outline: none;
}

.search-clear {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  color: var(--ink-soft);
}

.tag-select {
  min-height: 38px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: var(--r-pill);
  background: var(--surface);
  font-size: 13px;
  color: var(--ink);
}

.page-size {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--ink-soft);
  white-space: nowrap;
}

.page-size select {
  min-height: 38px;
  padding: 0 8px;
  border: 1px solid var(--line);
  border-radius: var(--r-pill);
  background: var(--surface);
  font-size: 13px;
  color: var(--ink);
  cursor: pointer;
}

.clear-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 34px;
  padding: 0 12px;
  border-radius: var(--r-pill);
  border: 1px dashed var(--line);
  font-size: 12.5px;
  color: var(--ink-soft);
}

.clear-btn:hover {
  color: var(--accent);
  border-color: var(--accent);
}

.view-state {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--ink-soft);
}

/* ── 网格与卡片 ─────────────────────────────────────────── */
.chron-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 24px;
}

/*
 * 【为什么给每张卡片加 content-visibility】
 *   铺开全部时页面上有九千多张卡片，但它们绝大多数在视口外。
 *   不加这一条，浏览器仍要为每张算布局、解码封面、合成图层，
 *   滚动时一卡一卡、鼠标跟随也掉帧。
 *   auto 让"不在视口的卡片"整块跳过渲染；contain-intrinsic-size
 *   给它一个占位高度，滚动条不会因为跳过渲染而跳来跳去。
 */
.chron-grid > * {
  content-visibility: auto;
  contain-intrinsic-size: auto 420px;
}

.chron-card {
  display: block;
}

.chron-cover {
  position: relative;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  border-radius: 12px;
  background: var(--bg-soft);
  margin-bottom: 11px;
}

.chron-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform var(--t-slow) var(--ease-out);
}

.chron-card:hover .chron-cover img {
  transform: scale(1.04);
}

.badge {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 2px 8px;
  border-radius: var(--r-pill);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.08em;
}

/* 待播：虚线描边，一眼能看出"还没播" */
.badge-upcoming {
  color: var(--accent);
  border: 1px dashed var(--accent);
  background: color-mix(in srgb, var(--bg) 72%, transparent);
}

.badge-ongoing {
  color: var(--accent-ink);
  background: var(--accent);
}

.chron-score {
  position: absolute;
  right: 8px;
  bottom: 8px;
  padding: 2px 7px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--bg) 82%, transparent);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--accent);
}

.chron-title {
  font-size: 14.5px;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.chron-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 5px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
}

.chron-studio {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 列表简介固定单行省略号：卡片行距一致，完整原文留给详情页 */
.chron-summary {
  margin-top: 7px;
  height: 1.65em;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chron-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 8px;
}

.chron-tag {
  padding: 1px 8px;
  border-radius: var(--r-pill);
  background: var(--bg-soft);
  font-size: 10.5px;
  color: var(--ink-soft);
}

/* ── 底部操作 ───────────────────────────────────────────── */
.chron-more {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
  margin: 40px 0 10px;
}

.more-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 42px;
  padding: 0 22px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  font-size: 13.5px;
  color: var(--ink-soft);
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.more-btn:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent);
}

.more-btn:disabled {
  opacity: 0.6;
}

.spread-note {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink-soft);
}

.chron-state {
  margin-top: 30px;
  text-align: center;
  font-size: 13.5px;
  color: var(--ink-soft);
}

.watchlist-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 13px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12.5px;
  cursor: pointer;
  transition:
    border-color 0.16s var(--ease-out),
    color 0.16s var(--ease-out);
}

.watchlist-trigger:hover,
.watchlist-trigger.connected {
  border-color: var(--accent);
  color: var(--accent);
}

.wl-badge {
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
}

.bgm-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--local-ink);
}

.badge-watch {
  background: color-mix(in srgb, var(--accent) 88%, var(--bg));
  color: var(--bg);
}

@media (max-width: 899px) {
  .year-axis {
    top: 56px;
  }

  .chron-grid {
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 18px;
  }

  .chron-summary {
    height: 1.65em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}
</style>
