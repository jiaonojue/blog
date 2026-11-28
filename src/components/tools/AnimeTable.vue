<script setup lang="ts">
/**
 * 番剧评分表 —— 把 anima.xlsx 搬进网页。
 *
 * 【评分公式】和原表一致，写在 SCORE_WEIGHTS 里：
 *   画面 0.24 · 音效 0.12 · 角色 0.11 · 逻辑 0.13 · 主旨 0.45 · 喜好 0.30 · 情节 0.45
 *   加起来乘 1000 就是最终分（所以满分的上限比 10000 高，因为权重总和是 1.8）。
 *   改权重只改这一个常量，全表重新排序。
 *
 * 【数据从哪来】
 *   底表读 public/data/anime.json —— 那是你一条条手填的评分，封面和年份
 *   已经用 AniList 补好了。这份文件是"已发布的"，所有人的浏览器看到的都一样。
 *
 * 【加一部新番】
 *   不用换整张表。在下面填名字、选状态、填七项分数就行：
 *     1. 立刻按公式算出总分，按分数插到正确名次（其余行用 FLIP 动画让位）
 *     2. 同时去 AniList 查封面和年份，查到就自动补上
 *     3. 新条目存在你的浏览器里（localStorage），刷新不丢
 *   想让所有人都看到，点「导出 anime.json」，用它覆盖 public/data/anime.json
 *   再提交一次即可 —— 这一步是可选的，不做也一直有效，只是只对你这台电脑有效。
 */
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { withBase } from '@/composables/useContent'
import { motionEnabled } from '@/composables/useSettings'
import { FileDown, Search, ArrowUpDown, ImageOff, Plus, RotateCw, Trash2, X } from '@lucide/vue'
import InkFrame from '@/components/ui/InkFrame.vue'

interface AnimeRow {
  name: string
  status: string
  art: number
  sound: number
  char: number
  logic: number
  plot: number
  theme: number
  taste: number
  score: number
  year?: number | null
  cover?: string | null
  /** 本地新增（存在 localStorage，不在 anime.json 里） */
  local?: boolean
}

/** 七项权重。改这里就等于改评分标准 */
const W = {
  art: 0.24,
  sound: 0.12,
  char: 0.11,
  logic: 0.13,
  theme: 0.45,
  taste: 0.3,
  plot: 0.45,
} as const

const DIMENSIONS = [
  { key: 'art', label: '画面' },
  { key: 'sound', label: '音效' },
  { key: 'char', label: '角色' },
  { key: 'logic', label: '逻辑' },
  { key: 'plot', label: '情节' },
  { key: 'theme', label: '主旨' },
  { key: 'taste', label: '喜好' },
] as const

type DimKey = (typeof DIMENSIONS)[number]['key']

/** 按权重算总分。原始数据里 score 是 Excel 算好的，新增条目用这个算 */
function computeScore(r: Record<DimKey, number>): number {
  return (
    (r.art * W.art +
      r.sound * W.sound +
      r.char * W.char +
      r.logic * W.logic +
      r.theme * W.theme +
      r.taste * W.taste +
      r.plot * W.plot) *
    1000
  )
}

/* ── 数据 ─────────────────────────────────────────────── */

/** 底表：public/data/anime.json */
const base = ref<AnimeRow[]>([])
/** 本地新增的条目，存在 localStorage */
const extra = ref<AnimeRow[]>([])

const loading = ref(true)
const error = ref('')

/** 合并后的全表 */
const rows = computed(() => [...base.value, ...extra.value])

const STORAGE_KEY = 'anime:extra:v1'

/** 读出本地新增。SSR 阶段没有 localStorage，直接返回空 */
function loadExtra(): AnimeRow[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const list = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    return list
      .filter((r) => r && typeof r.name === 'string' && r.name.trim())
      .map((r) => ({ ...r, local: true }))
  } catch {
    return []
  }
}

function saveExtra(): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(extra.value))
  } catch {
    error.value = '浏览器不让写本地存储（可能是隐私模式），新增的条目刷新后会丢。'
  }
}

/**
 * 中文名 → 日文/罗马字名的对照表。
 *
 * 【为什么需要】
 *   AniList 的搜索对简体中文很不友好：搜「葬送的芙莉莲」返回空，
 *   搜「Sousou no Frieren」立刻命中。而且它搜到之后返回的封面是远程 URL，
 *   我们想存成本地文件，所以这个表只用来"翻译名字"。
 *
 * 表在 public/data/anime-aliases.json，可以随时往里加。
 * 新增一部番时：如果它在表里，一次就查准；不在就退回原名去搜。
 */
const aliases = ref<Record<string, string>>({})

onMounted(async () => {
  // 本地新增放到 mounted 再读：预渲染出来的 HTML 是 173 行，
  // 如果在 setup 阶段就多出几行，Vue 水合时会对不上。
  extra.value = loadExtra()

  // 别名表读不到不影响主流程，静默忽略
  void fetch(withBase('/data/anime-aliases.json'))
    .then((r) => (r.ok ? r.json() : {}))
    .then((j) => {
      if (j && typeof j === 'object') aliases.value = j as Record<string, string>
    })
    .catch(() => {})

  try {
    const res = await fetch(withBase('/data/anime.json'))
    if (!res.ok) throw new Error(String(res.status))
    base.value = (await res.json()) as AnimeRow[]
  } catch {
    error.value = '读不到内置评分表 public/data/anime.json。'
  } finally {
    loading.value = false
  }
})

/* ── 查询：封面 + 年份 ────────────────────────────────── */

const ANILIST = 'https://graphql.anilist.co'

const MEDIA_QUERY = `query ($search: String) {
  Page(perPage: 3) {
    media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
      id
      seasonYear
      coverImage { large }
    }
  }
}`

/** 去掉季数、括号、结尾标点，得到"更可能被搜到"的名字 */
function cleanTitle(name: string): string {
  return name
    .replace(/[（(].*?[)）]/g, '')
    .replace(/(第[一二三四五六七八九十\d]+[季期部章]|剧场版|OVA|OAD)$/i, '')
    .replace(/[!！?？~～、，,。.：:\s]+$/, '')
    .trim()
}

/**
 * 拿名字去 AniList 查封面和年份。
 *
 * 【查询顺序】
 *   1. 底表里已有同名条目 → 直接继承，一个请求都不发
 *   2. 别名表里有 → 用罗马字名查（命中率最高）
 *   3. 原名直接查（有些番 AniList 收录了中文名）
 *   4. 去掉季数、括号再查一次
 *
 * 【关于封面地址】
 *   AniList 返回的是它自己 CDN 上的图。但我们早就把常用番的封面
 *   下载到 public/art/anime/<AniList ID>.webp 了，本地那份更快、
 *   也不依赖外网。所以查到 ID 之后先探一下本地有没有，有就用本地，
 *   没有才退回远程地址（网页工具没法把文件写进你的项目目录，
 *   想永久存本地就把图放进 public/art/anime/ 再改 anime.json）。
 *
 * 【为什么查不到也不报错】
 *   封面是锦上添花。查不到就显示占位图标，分数和名次照常。
 *   行内有一个「重查」按钮，随时可以再试。
 */
async function lookup(name: string): Promise<{ year: number | null; cover: string | null }> {
  const known = base.value.find((r) => r.name === name)
  if (known?.cover) return { year: known.year ?? null, cover: known.cover }

  const ask = async (keyword: string) => {
    const res = await fetch(ANILIST, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: MEDIA_QUERY, variables: { search: keyword } }),
    })
    // 429 是 AniList 的限流，当作"这次没查到"，不要抛给用户
    if (!res.ok) return null
    const json = await res.json()
    const list = json?.data?.Page?.media
    return Array.isArray(list) && list.length ? list[0] : null
  }

  const candidates = [aliases.value[name], name, cleanTitle(name)].filter(
    (s, i, arr): s is string => Boolean(s) && arr.indexOf(s) === i,
  )

  for (const keyword of candidates) {
    const hit = await ask(keyword)
    if (hit) {
      const local = typeof hit.id === 'number' ? await probeLocal(hit.id) : null
      return {
        year: hit.seasonYear ?? null,
        cover: local ?? hit.coverImage?.large ?? null,
      }
    }
    // 连着打会被限流，间隔一下
    await new Promise((r) => setTimeout(r, 700))
  }

  return { year: null, cover: null }
}

/**
 * 探一下本地有没有这张封面。
 *
 * 浏览器没法列目录，所以只能用 Image 试加载：
 * 能解码就用本地路径，失败就返回 null 让调用方退回远程地址。
 * 这一步只发生在"新增一部番"的时候，不影响表格首屏。
 *
 * 返回的是不带 base 的路径（和 anime.json 里 cover 字段同一种写法），
 * 交给模板里的 withBase 统一处理 —— 这里自己拼 base 会拼两次。
 */
function probeLocal(id: number): Promise<string | null> {
  const path = `/art/anime/${id}.webp`
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(path)
    img.onerror = () => resolve(null)
    img.src = withBase(path)
  })
}

/* ── 新增表单 ─────────────────────────────────────────── */

const adding = ref(false)
const busy = ref(false)
const formError = ref('')

const form = reactive({
  name: '',
  status: '动漫',
  art: 8,
  sound: 8,
  char: 8,
  logic: 8,
  plot: 8,
  theme: 8,
  taste: 8,
})

/** 表单里的实时总分，让填分的时候就知道会排到哪 */
const previewScore = computed(() =>
  computeScore({
    art: form.art,
    sound: form.sound,
    char: form.char,
    logic: form.logic,
    plot: form.plot,
    theme: form.theme,
    taste: form.taste,
  }),
)

/** 这个总分大概会落在第几名（只是提示，真正名次由全表算） */
const previewRank = computed(() => {
  const s = previewScore.value
  return rows.value.filter((r) => r.score > s).length + 1
})

/** 正在查封面的条目名，用来在行里显示转圈 */
const lookingUp = ref<Set<string>>(new Set())
/** 刚添加的条目名，用来闪一下高亮 */
const justAdded = ref('')
/** 图片加载失败的条目：本地文件可能被删了，退回占位图标 */
const brokenCovers = reactive(new Set<string>())

function openForm(): void {
  adding.value = true
  formError.value = ''
}

function closeForm(): void {
  adding.value = false
  formError.value = ''
}

function clampScore(v: unknown): number {
  const n = Number(v)
  if (!Number.isFinite(n)) return 0
  return Math.min(10, Math.max(0, Math.round(n * 10) / 10))
}

async function submit(): Promise<void> {
  const name = form.name.trim()
  if (!name) {
    formError.value = '番名不能空着。'
    return
  }
  if (rows.value.some((r) => r.name === name)) {
    formError.value = `「${name}」已经在表里了，换一个名字或者直接改它。`
    return
  }

  formError.value = ''
  busy.value = true

  const scores = {
    art: clampScore(form.art),
    sound: clampScore(form.sound),
    char: clampScore(form.char),
    logic: clampScore(form.logic),
    plot: clampScore(form.plot),
    theme: clampScore(form.theme),
    taste: clampScore(form.taste),
  }

  const row: AnimeRow = {
    name,
    status: form.status.trim(),
    ...scores,
    score: computeScore(scores),
    year: null,
    cover: null,
    local: true,
  }

  // 先插进去：分数立刻生效，名次立刻排好，动效也立刻播。
  // 封面是后补的，不让网络请求挡住"看到它进了榜"这件事。
  extra.value = [...extra.value, row]
  saveExtra()
  justAdded.value = name
  window.setTimeout(() => {
    if (justAdded.value === name) justAdded.value = ''
  }, 1600)

  // 重置表单，保持"连续录入"的手感
  form.name = ''
  form.status = '动漫'
  for (const d of DIMENSIONS) form[d.key] = 8
  busy.value = false

  // 后台补封面和年份
  lookingUp.value = new Set(lookingUp.value).add(name)
  try {
    const info = await lookup(name)
    patchRow(name, info)
  } catch {
    // 网络不通就留着占位图，行里的「重查」随时能再试
  } finally {
    const next = new Set(lookingUp.value)
    next.delete(name)
    lookingUp.value = next
  }
}

function patchRow(name: string, patch: Partial<AnimeRow>): void {
  extra.value = extra.value.map((r) => (r.name === name ? { ...r, ...patch } : r))
  saveExtra()
}

async function retryCover(name: string): Promise<void> {
  if (lookingUp.value.has(name)) return
  lookingUp.value = new Set(lookingUp.value).add(name)
  try {
    patchRow(name, await lookup(name))
  } catch {
    /* 忽略，用户可以再点一次 */
  } finally {
    const next = new Set(lookingUp.value)
    next.delete(name)
    lookingUp.value = next
  }
}

function removeRow(name: string): void {
  extra.value = extra.value.filter((r) => r.name !== name)
  saveExtra()
}

/** 把合并后的全表导出成 anime.json，覆盖 public/data/anime.json 就永久生效 */
function exportJson(): void {
  const clean = rows.value.map((r) => ({
    name: r.name,
    status: r.status,
    art: r.art,
    sound: r.sound,
    char: r.char,
    logic: r.logic,
    plot: r.plot,
    theme: r.theme,
    taste: r.taste,
    score: r.score,
    year: r.year ?? null,
    cover: r.cover ?? null,
  }))
  const blob = new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'anime.json'
  a.click()
  URL.revokeObjectURL(url)
}

/* ── 筛选 / 排序 ───────────────────────────────────────── */

const keyword = ref('')
/** 排序方式：score 按分数，year 按年份，name 按名称 */
const sortBy = ref<'score' | 'year' | 'name'>('score')
const statusFilter = ref('')

const statuses = computed(() => {
  const set = new Set<string>()
  for (const r of rows.value) if (r.status) set.add(r.status)
  return [...set].sort()
})

/** 按分数排名：不管怎么筛选，名次都按全表算，这样"第几名"是稳定的 */
const rankOf = computed(() => {
  const sorted = [...rows.value].sort((a, b) => b.score - a.score)
  const map = new Map<string, number>()
  sorted.forEach((r, i) => map.set(r.name, i + 1))
  return map
})

const view = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  let list = rows.value.filter((r) => {
    if (statusFilter.value && r.status !== statusFilter.value) return false
    if (kw && !r.name.toLowerCase().includes(kw)) return false
    return true
  })

  list = [...list]
  if (sortBy.value === 'score') list.sort((a, b) => b.score - a.score)
  else if (sortBy.value === 'year') list.sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
  else list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))

  return list
})

const topScore = computed(() => Math.max(1, ...rows.value.map((r) => r.score)))

function fmtScore(n: number): string {
  return n.toFixed(0)
}

/** 把分数画成小横条，一眼看出强弱 */
function barWidth(v: number): string {
  return `${Math.min(100, (v / topScore.value) * 100)}%`
}

/* ══ 行级指针交互 ═════════════════════════════════════════
 *
 * 三件事共用一个 pointermove 监听、一个 rAF：
 *
 *   1. 距离渐变行高亮 —— 光标落在两行缝隙里时，离谁近谁亮。
 *      不用 :hover 的二元判断，而是把"到每一行中心的距离"
 *      连续写进该行的 --row-near，透明度跟着走。
 *   2. 列参照 —— 悬停某一列（画面/音效/…），该列全部单元格
 *      按分数高低同步调亮或压暗，一眼横向对比。
 *   3. 分数描边 —— 悬停单个单元格超过 120ms，画一圈按分数比例的
 *      描边。快速扫过不触发，避免滚动时上百个 DOM 一起动。
 *
 * 【为什么不用每行一个监听】
 *   174 行 × 7 列 = 1218 个单元格。逐元素绑定会在鼠标移动时
 *   触发上千次回调。这里全部走事件委托，每帧只处理光标附近
 *   那几行，其余不碰。
 */
/**
 * 列表容器的 ref 不能挂在 <TransitionGroup> 上 —— 那是组件实例，不是 DOM。
 * 挂在外层 <section> 上，再往下查 .anime-list。
 */
const rootEl = ref<HTMLElement | null>(null)
function listHost(): HTMLElement | null {
  return rootEl.value?.querySelector<HTMLElement>('.anime-list') ?? null
}

/**
 * 当前悬停的维度列（'' 表示没有）。
 *
 * 【为什么不是 ref】
 *   它只用来给整列加一个 class。做成响应式后，从名字区移进评分格会触发
 *   TransitionGroup 整体重渲染（174 行 × 7 列 = 1218 个格子），实测单帧
 *   113ms —— 这就是"鼠标一放到评分上就卡"的直接原因。改成命令式写 class
 *   之后，只有当前那一列的格子会变。
 */
let scanDim: DimKey | '' = ''
/** 当前被扫亮的格子，命令式维护，不走响应式 */
let scannedEls: HTMLElement[] = []
/** 正在画描边的那个格子 */
let inkedEl: HTMLElement | null = null

interface RowProbe {
  el: HTMLElement
  name: string
  index: number
  top: number
  /** 上一帧写入的强度，避免重复写同样的值 */
  lit: number
}

let rowProbes: RowProbe[] = []
let pmY = -9999
/** 行高亮的循环用 setTimeout 驱动，原因同 FollowTip：rAF 在 IAB 里整段不触发 */
let pmTimer = 0
/** 每帧的间隔：和 60fps 对齐 */
const PM_STEP_MS = 16
let pmMoved = false
let pmActive = false

/** 停留计时：换行/换格就重置 */
let inkTimer = 0

/** 高亮的作用半径：到行中心的距离超过这个值就完全不亮 */
const NEAR_RADIUS = 26

function measureRows(): void {
  const host = listHost()
  if (!host) return
  rowProbes = Array.from(host.querySelectorAll<HTMLElement>('.anime-row')).map((el, index) => {
    const r = el.getBoundingClientRect()
    return {
      el,
      name: el.dataset.rowName ?? '',
      index,
      top: r.top + r.height / 2,
      lit: Number(el.dataset.rowNear ?? 0),
    }
  })
}

/**
 * 每帧按"到行中心的距离"给附近的几行写强度。
 *
 * 【为什么不是只挑最近的一行】
 *   只挑最近的一行，光标走到两行中间时高亮会"交接"一下——旧的灭、
 *   新的亮，中间有一个都不到半亮的瞬间。给每一行算自己的强度，
 *   缝隙两侧的行各亮一半，合起来是连续的，看起来就是光在流动。
 *
 * 【为什么是二次曲线】
 *   线性衰减会让上下十几行都泛着一点亮，整屏发灰。
 *   平方之后只有贴着光标的 2~3 行明显，远处迅速归零。
 */
function pmTick() {
  const litNow = new Set<RowProbe>()

  for (const row of rowProbes) {
    const dist = Math.abs(pmY - row.top)
    const raw = dist >= NEAR_RADIUS ? 0 : Math.pow(1 - dist / NEAR_RADIUS, 2)
    if (raw > 0.01) litNow.add(row)
    if (Math.abs(raw - row.lit) > 0.008) {
      row.lit = raw
      row.el.style.setProperty('--row-near', raw.toFixed(3))
      row.el.dataset.rowNear = raw.toFixed(3)
    }
  }

  // 上一帧亮着、这一帧不亮的行：清回 0，别留一条亮线
  for (const row of rowProbes) {
    if (!litNow.has(row) && row.lit !== 0) {
      row.lit = 0
      row.el.style.setProperty('--row-near', '0')
      row.el.dataset.rowNear = '0'
    }
  }

  pmTimer = pmActive || pmMoved ? window.setTimeout(pmTick, PM_STEP_MS) : 0
  pmMoved = false
}

/**
 * 给当前列"在视口附近"的格子加 is-scanning。
 *
 * 【为什么不是整列 174 个格子都加】
 *   即使不走响应式，一次切给 174 个格子加 class 仍要 25ms —— 浏览器得把
 *   整棵列表的样式重算一遍。人一次只看得到十几行，视口外的格子亮了也没人看见。
 *   所以只点亮上下各多留半屏的范围，滚动时再补。
 */
function armScan(): void {
  for (const el of scannedEls) el.classList.remove('is-scanning')
  scannedEls = []
  if (!scanDim) return
  const host = listHost()
  if (!host) return
  const all = host.querySelectorAll<HTMLElement>(`.anime-dim[data-dim="${scanDim}"]`)
  const margin = window.innerHeight * 0.5
  for (const el of all) {
    const r = el.getBoundingClientRect()
    if (r.bottom < -margin || r.top > window.innerHeight + margin) continue
    el.classList.add('is-scanning')
    scannedEls.push(el)
  }
}

function setScanDim(next: DimKey | ''): void {
  if (next === scanDim) return
  scanDim = next
  armScan()
}

function onListMove(e: PointerEvent): void {
  if (!motionEnabled.value) return
  pmY = e.clientY
  pmMoved = true
  pmActive = true

  const cell = (e.target as Element | null)?.closest<HTMLElement>('.anime-dim')
  const dim = cell?.dataset.dim as DimKey | undefined
  setScanDim(dim ?? '')

  // 单个单元格：停留 120ms 才画描边
  if (cell && dim) {
    if (inkedEl !== cell) {
      inkedEl?.classList.remove('is-lit')
      inkedEl = cell
      window.clearTimeout(inkTimer)
      inkTimer = window.setTimeout(() => {
        inkedEl?.classList.add('is-lit')
      }, 120)
    }
  }

  if (!pmTimer) pmTimer = window.setTimeout(pmTick, PM_STEP_MS)
}

function onListLeave(): void {
  pmActive = false
  setScanDim('')
  inkedEl?.classList.remove('is-lit')
  inkedEl = null
  window.clearTimeout(inkTimer)
  for (const row of rowProbes) {
    if (row.lit !== 0) {
      row.lit = 0
      row.el.style.setProperty('--row-near', '0')
      row.el.dataset.rowNear = '0'
    }
  }
  window.clearTimeout(pmTimer)
  pmTimer = 0
}

/**
 * 单元格描边的 dashoffset：分数越高画得越满。
 * 10 分 → 0（整圈），0 分 → 100（完全空）。
 * pathLength 固定 100，所以不用量周长。
 */
function inkOffset(v: number): number {
  return 100 - Math.max(0, Math.min(10, v)) * 10
}

/**
 * 列参照的亮度：把这一列的分数映射成 0~1。
 *
 * 【为什么用 5 分抬基线】
 *   这表的分数普遍在 6~10 之间，直接按 0~10 归一，整列都会挤在
 *   60%~100%，看不出差别。先减掉 5 分再除以 5，让"6 分"和"9 分"
 *   之间的距离拉开，对比才明显。
 */
function dimLevel(v: number): number {
  return Math.max(0, Math.min(1, (v - 5) / 5))
}

/** 筛选是否处于"被筛过"的状态：用来决定比例环画多长 */
const filtered = computed(
  () => Boolean(keyword.value.trim()) || Boolean(statusFilter.value) || sortBy.value !== 'score',
)
/** 筛选结果占全表的比例（0~100），画在状态胶囊外的环上 */
const viewRatio = computed(() => {
  const total = rows.value.length
  if (!total) return 0
  return Math.round((view.value.length / total) * 100)
})

/* ── 筛选变更的数据流反馈 ────────────────────────────────
 *
 * 切换筛选/排序时给列表一个短暂的"正在重排"状态：
 * 行先轻微压暗、错峰重新入场，让访客看见"这一百多条在重新排列"，
 * 而不是页面直接跳变。
 *
 * 【为什么是 420ms】
 *   刚好覆盖 TransitionGroup 的 leave（160ms）+ 行入场（420ms）的
 *   前半段。再长会盖住用户接着做的操作。
 */
const refreshing = ref(false)
let refreshTimer = 0

/* ── 滚动水印 + 视口交错入场 ──────────────────────────────
 *
 * 水印回答"我看到哪了"：取离视口 42% 高度那条线最近的行，
 * 把它的名次显示出来。174 行没有虚拟滚动，但视觉上一样能定位。
 *
 * 交错入场只动"刚进视口的那几行"：
 *   - 一次回调里涌进来超过 8 行，判定为快速滚动，整批跳过动画；
 *   - 动画本身从 opacity .35 起步，不是从 0 —— 就算观察器失效，
 *     内容也只是"没做动画"，不会消失。
 */
const currentPos = ref(1)
/** 分母跟着当前筛选结果走，不是全表 */
const totalCount = computed(() => view.value.length)
const watermarkVisible = ref(false)

/** 滚动/筛选后的重量都用 setTimeout —— rAF 在 IAB 里整段不触发 */
let watermarkTimer = 0
let rowObserver: IntersectionObserver | null = null

function updateWatermark(): void {
  if (!rowProbes.length) {
    currentPos.value = 1
    return
  }
  /*
   * 锚线取视口 42% 高度处，找中心点离它最近的那一行 —— 也就是"眼睛正在看的那行"。
   * 行中心是 measureRows() 量的视口坐标，滚动后必须重量才有意义。
   */
  const anchor = window.innerHeight * 0.42
  let best = rowProbes[0]
  let bestDist = Infinity
  for (const row of rowProbes) {
    const d = Math.abs(row.top - anchor)
    if (d < bestDist) {
      bestDist = d
      best = row
    }
  }
  currentPos.value = Math.min(best.index + 1, view.value.length)
}

/** 滚动/缩放共用一次调度：先重量，再更新水印 */
function onTableScroll(): void {
  if (watermarkTimer) return
  watermarkTimer = window.setTimeout(() => {
    watermarkTimer = 0
    measureRows()
    updateWatermark()
    // 扫描列只亮视口附近的格子，滚远了要补上新进来的那几行
    if (scanDim) armScan()
  }, PM_STEP_MS)
}

function armRowEntrance(): void {
  rowObserver?.disconnect()
  rowObserver = null
  const host = listHost()
  if (!motionEnabled.value || !host || typeof IntersectionObserver === 'undefined') return

  rowObserver = new IntersectionObserver(
    (entries) => {
      const incoming = entries.filter((e) => e.isIntersecting)
      if (!incoming.length) return
      // 快速滚动：一次进来一大片，直接显示，不排队做动画
      const skip = incoming.length > 8 || !motionEnabled.value
      for (const entry of incoming) {
        const el = entry.target as HTMLElement
        rowObserver?.unobserve(el)
        if (skip) continue
        el.classList.add('is-entering')
        window.setTimeout(() => el.classList.remove('is-entering'), 560)
      }
    },
    { threshold: 0.08, rootMargin: '0px 0px -8% 0px' },
  )

  for (const el of host.querySelectorAll<HTMLElement>('.anime-row')) {
    rowObserver.observe(el)
  }
}

function armWatermark(): void {
  const host = listHost()
  if (!host || typeof IntersectionObserver === 'undefined') {
    watermarkVisible.value = true
    return
  }
  const io = new IntersectionObserver(
    (entries) => {
      watermarkVisible.value = entries.some((e) => e.isIntersecting)
    },
    { threshold: 0 },
  )
  io.observe(host)
}

watch([keyword, sortBy, statusFilter], () => {
  // 换了一批行：旧节点的 class/引用全作废，扫描态从零开始
  scanDim = ''
  scannedEls = []
  inkedEl = null

  // 动效可以关，但"数据变了要重量"是正确性，不能跟着关
  if (motionEnabled.value) {
    refreshing.value = true
    window.clearTimeout(refreshTimer)
    refreshTimer = window.setTimeout(() => {
      refreshing.value = false
      // 重排动画结束后再挂交错入场，两套动画不要叠在一起
      measureRows()
      updateWatermark()
      armRowEntrance()
    }, 420)
  }
  // 数据换了一批，行位置全变了，先重量给水印用
  window.clearTimeout(watermarkTimer)
  watermarkTimer = window.setTimeout(() => {
    watermarkTimer = 0
    measureRows()
    updateWatermark()
  }, 0)
})

onMounted(() => {
  // 行高亮依赖每行的位置：首帧量一次，滚动/缩放时重量
  measureRows()
  updateWatermark()
  armRowEntrance()
  armWatermark()
  window.addEventListener('scroll', onTableScroll, { passive: true })
  window.addEventListener('resize', onTableScroll, { passive: true })
})

onUnmounted(() => {
  window.removeEventListener('scroll', onTableScroll)
  window.removeEventListener('resize', onTableScroll)
  rowObserver?.disconnect()
  window.clearTimeout(inkTimer)
  window.clearTimeout(refreshTimer)
  window.clearTimeout(watermarkTimer)
  window.clearTimeout(pmTimer)
})
</script>

<template>
  <section ref="rootEl" class="anime-tool">
    <!-- ── 工具栏 ─────────────────────────────────────── -->
    <div class="anime-bar">
      <label class="anime-search">
        <Search :size="14" :stroke-width="2" aria-hidden="true" />
        <input v-model="keyword" type="search" placeholder="搜番名…" aria-label="搜索番剧" />
      </label>

      <label class="anime-sort">
        <ArrowUpDown :size="13" :stroke-width="2" aria-hidden="true" />
        <select v-model="sortBy" aria-label="排序方式">
          <option value="score">按分数</option>
          <option value="year">按年份</option>
          <option value="name">按名称</option>
        </select>
      </label>

      <label class="anime-sort">
        <select v-model="statusFilter" aria-label="按状态筛选">
          <option value="">全部状态</option>
          <option v-for="s in statuses" :key="s" :value="s">{{ s }}</option>
        </select>
      </label>

      <span
        class="anime-count"
        :class="{ 'is-filtered': filtered }"
        :style="{ '--ratio': viewRatio }"
        :aria-label="`筛选后 ${view.length} 部，全表 ${rows.length} 部`"
      >
        <svg class="count-ring" viewBox="0 0 36 36" aria-hidden="true">
          <circle class="count-ring-bg" cx="18" cy="18" r="16" />
          <circle
            class="count-ring-fill"
            cx="18"
            cy="18"
            r="16"
            pathLength="100"
            :style="{ strokeDashoffset: 100 - viewRatio }"
          />
        </svg>
        {{ view.length }} / {{ rows.length }} 部
      </span>
    </div>

    <!-- ── 加一部 ─────────────────────────────────────── -->
    <div class="add-wrap">
      <button
        v-if="!adding"
        v-ink
        v-magnetic
        type="button"
        class="add-open"
        data-cursor="pointer"
        data-tip="加一部 · 分数只存在这台电脑"
        @click="openForm"
      >
        <InkFrame :radius="9" />
        <Plus :size="15" :stroke-width="2.2" aria-hidden="true" />
        加一部
      </button>

      <form v-else class="add-form" @submit.prevent="submit">
        <div class="add-head">
          <span class="add-title">
            <Plus :size="14" :stroke-width="2.2" aria-hidden="true" />
            加一部
          </span>
          <button type="button" class="add-close" aria-label="收起" @click="closeForm">
            <X :size="14" :stroke-width="2" aria-hidden="true" />
          </button>
        </div>

        <div class="add-row">
          <label class="add-field grow">
            <span class="add-label">番名</span>
            <input
              v-model="form.name"
              type="text"
              placeholder="照你记得的写就行"
              autocomplete="off"
            />
          </label>

          <label class="add-field">
            <span class="add-label">状态</span>
            <input v-model="form.status" type="text" list="anime-statuses" placeholder="动漫" />
            <datalist id="anime-statuses">
              <option v-for="s in statuses" :key="s" :value="s" />
            </datalist>
          </label>
        </div>

        <div class="add-scores">
          <label v-for="d in DIMENSIONS" :key="d.key" class="add-score">
            <span class="add-label">{{ d.label }}</span>
            <input
              v-model.number="form[d.key]"
              type="number"
              min="0"
              max="10"
              step="0.1"
              inputmode="decimal"
            />
          </label>
        </div>

        <div class="add-foot">
          <span class="add-preview">
            总分
            <strong>{{ fmtScore(previewScore) }}</strong>
            <span class="add-rank">约第 {{ previewRank }} 名</span>
          </span>

          <p v-if="formError" class="add-error">{{ formError }}</p>

          <button
            v-ripple
            type="submit"
            class="add-submit"
            data-cursor="pointer"
            data-tip="加入榜单 · 会按分数插到正确名次"
            :disabled="busy"
          >
            {{ busy ? '正在加入…' : '加入榜单' }}
          </button>
        </div>

        <p class="add-hint">
          分数填完就自动排好名次。封面和年份会在后台去 AniList 查，查不到不影响排序。
        </p>
      </form>
    </div>

    <p v-if="error" class="anime-error">{{ error }}</p>

    <!-- ── 表格 ───────────────────────────────────────── -->
    <div v-if="loading" class="anime-loading">正在读评分表…</div>

    <TransitionGroup
      v-else-if="view.length"
      tag="ol"
      name="row"
      class="anime-list"
      :class="{ 'is-refreshing': refreshing }"
      @pointermove="onListMove"
      @pointerleave="onListLeave"
    >
      <li
        v-for="(row, i) in view"
        :key="row.name"
        class="anime-row"
        :class="{ 'is-new': justAdded === row.name }"
        :data-row-name="row.name"
        data-fx="row"
        :style="{ '--i': Math.min(i, 24) }"
      >
        <!-- 名次 -->
        <span class="anime-rank" :class="{ top: (rankOf.get(row.name) ?? 99) <= 3 }">
          {{ rankOf.get(row.name) ?? i + 1 }}
        </span>

        <!-- 封面 -->
        <span class="anime-cover" :class="{ 'is-loading': lookingUp.has(row.name) }">
          <img
            v-if="row.cover && !brokenCovers.has(row.name)"
            :src="withBase(row.cover)"
            :alt="`${row.name} 封面`"
            :loading="row.local ? 'eager' : 'lazy'"
            decoding="async"
            referrerpolicy="no-referrer"
            @error="brokenCovers.add(row.name)"
          />
          <span v-else class="anime-cover-empty" aria-hidden="true">
            <ImageOff :size="16" :stroke-width="1.6" />
          </span>
        </span>

        <!-- 标题 + 状态 -->
        <span class="anime-main">
          <span class="anime-name">
            {{ row.name }}
            <span v-if="row.local" class="anime-local">本地</span>
          </span>
          <span class="anime-meta">
            <span v-if="row.year" class="anime-year">{{ row.year }}</span>
            <span v-if="row.status" class="anime-status">{{ row.status }}</span>
          </span>
        </span>

        <!-- 分数 -->
        <span class="anime-score">
          <span class="anime-score-num">{{ fmtScore(row.score) }}</span>
          <span class="anime-score-track" aria-hidden="true">
            <span class="anime-score-fill" :style="{ width: barWidth(row.score) }" />
          </span>
        </span>

        <!-- 七项明细：桌面端展开成一小排 -->
        <span class="anime-dims">
          <span
            v-for="d in DIMENSIONS"
            :key="d.key"
            class="anime-dim"
            :data-dim="d.key"
            :data-row="row.name"
            data-fx="dim"
            :style="{ '--lvl': dimLevel(row[d.key]) }"
            :title="`${d.label} ${row[d.key]}`"
          >
            <span class="dim-label">{{ d.label }}</span>
            <span class="dim-val">{{ row[d.key] }}</span>
            <!--
              描边：一圈 SVG，长度按分数比例。停留 120ms 才画出来，
              快速扫过时不触发——否则滚动时会有一百多个格子同时动。
            -->
            <svg class="dim-ink" viewBox="0 0 24 24" aria-hidden="true">
              <rect
                x="1"
                y="1"
                width="22"
                height="22"
                rx="6"
                pathLength="100"
                :style="{ strokeDashoffset: inkOffset(row[d.key]) }"
              />
            </svg>
          </span>
        </span>

        <!-- 本地条目的两个小动作：重查封面 / 删掉 -->
        <span v-if="row.local" class="anime-actions">
          <button
            v-if="!row.cover"
            type="button"
            class="row-act"
            :disabled="lookingUp.has(row.name)"
            title="重查封面"
            :aria-label="`重查 ${row.name} 的封面`"
            @click="retryCover(row.name)"
          >
            <RotateCw :size="12" :stroke-width="2" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="row-act danger"
            title="删除这条"
            :aria-label="`删除 ${row.name}`"
            @click="removeRow(row.name)"
          >
            <Trash2 :size="12" :stroke-width="2" aria-hidden="true" />
          </button>
        </span>
      </li>
    </TransitionGroup>

    <p v-else class="anime-empty">没有符合条件的番。</p>

    <!--
      滚动水印：只在表格出现在视口里时才显示。
      它不是导航，只是"我读到第几名"的一个旁注，所以 pointer-events: none。
    -->
    <Transition name="wm">
      <div v-if="watermarkVisible && view.length" class="anime-watermark" aria-hidden="true">
        <span class="wm-mark">现在看到</span>
        <strong class="wm-pos">#{{ currentPos }}</strong>
        <span class="wm-sep">/</span>
        <span class="wm-total">{{ totalCount }} 部</span>
      </div>
    </Transition>

    <!-- ── 导出 ───────────────────────────────────────── -->
    <div v-if="extra.length" class="anime-export">
      <p class="export-note">
        新增的 {{ extra.length }} 条存在这台电脑的浏览器里。想让所有人看到，导出后覆盖
        <code>public/data/anime.json</code>
        ，再提交一次。
      </p>
      <button
        v-ink
        v-magnetic
        type="button"
        class="export-btn"
        data-cursor="pointer"
        data-tip="导出 anime.json · 再覆盖 public/data 提交"
        @click="exportJson"
      >
        <InkFrame :radius="9" />
        <FileDown :size="14" :stroke-width="2" aria-hidden="true" />
        导出 anime.json
      </button>
    </div>
  </section>
</template>

<style scoped>
.anime-tool {
  display: grid;
  gap: 18px;
}

/* ── 工具栏 ─────────────────────────────────────────────── */
.anime-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.anime-search {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
}

.anime-search input {
  width: 150px;
  border: 0;
  background: transparent;
  color: var(--ink);
  font-size: 13px;
  outline: none;
}

.anime-search:focus-within {
  border-color: var(--accent);
}

.anime-sort {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
}

.anime-sort select {
  border: 0;
  background: transparent;
  color: var(--ink);
  font-size: 12.5px;
  outline: none;
  cursor: pointer;
}

.anime-count {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin-left: auto;
  padding: 3px 10px 3px 4px;
  border-radius: var(--r-pill);
  font-family: var(--font-mono);
  font-size: 11.5px;
  letter-spacing: 0.06em;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
  transition: color var(--t-fast) var(--ease-out);
}

/*
 * 比例环：描边长度 = 当前筛选结果占全表的比例。
 * 全表时是完整一圈，筛到一半就只画一半——
 * 一眼看到"还剩多少体量"，不用读数字。
 */
.count-ring {
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
  transform: rotate(-90deg);
}

.count-ring-bg,
.count-ring-fill {
  fill: none;
  stroke-width: 3;
}

.count-ring-bg {
  stroke: var(--line);
}

.count-ring-fill {
  stroke: var(--accent);
  stroke-linecap: round;
  stroke-dasharray: 100;
  transition: stroke-dashoffset var(--t-slow) var(--ease-out);
}

/* 筛过之后数字变色，提醒"这不是全表" */
.anime-count.is-filtered {
  color: var(--accent);
}

/* 没筛选时环是满的，收得淡一点，别抢戏 */
.anime-count:not(.is-filtered) .count-ring-fill {
  opacity: 0.45;
}

.anime-error {
  padding: 10px 14px;
  border-radius: var(--r-input);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 13px;
}

.anime-loading,
.anime-empty {
  padding: 40px 0;
  text-align: center;
  font-size: 13.5px;
  color: var(--ink-soft);
}

/* ── 新增表单 ───────────────────────────────────────────── */
.add-open {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: var(--r-pill);
  border: 1px dashed var(--line);
  background: transparent;
  color: var(--ink-soft);
  font-size: 12.5px;
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.add-open:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.add-form {
  display: grid;
  gap: 14px;
  padding: 16px 18px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow);
}

.add-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.add-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  letter-spacing: 0.08em;
  color: var(--accent);
  text-transform: uppercase;
}

.add-close {
  margin-left: auto;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  color: var(--ink-soft);
  transition: color var(--t-fast) var(--ease-out);
}

.add-close:hover {
  color: var(--accent);
}

.add-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.add-field {
  display: grid;
  gap: 5px;
  width: 120px;
}

.add-field.grow {
  flex: 1 1 220px;
  width: auto;
}

.add-label {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.06em;
  color: var(--ink-soft);
}

.add-field input,
.add-score input {
  width: 100%;
  padding: 7px 10px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  font-size: 13px;
  outline: none;
  transition: border-color var(--t-fast) var(--ease-out);
}

.add-field input:focus,
.add-score input:focus {
  border-color: var(--accent);
}

.add-scores {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 8px;
}

.add-score {
  display: grid;
  gap: 5px;
}

.add-score input {
  padding: 6px 6px;
  text-align: center;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

@media (max-width: 639px) {
  .add-scores {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.add-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.add-preview {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--ink-soft);
  font-variant-numeric: tabular-nums;
}

.add-preview strong {
  font-size: 15px;
  color: var(--accent);
  font-weight: 600;
}

.add-rank {
  margin-left: 8px;
  opacity: 0.75;
}

.add-error {
  font-size: 12.5px;
  color: var(--accent);
}

.add-submit {
  margin-left: auto;
  padding: 8px 20px;
  border-radius: var(--r-pill);
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 500;
  transition: opacity var(--t-fast) var(--ease-out);
}

.add-submit:hover {
  opacity: 0.88;
}

.add-submit:disabled {
  opacity: 0.5;
  cursor: default;
}

.add-hint {
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--ink-soft);
  opacity: 0.8;
}

/* ── 列表 ───────────────────────────────────────────────── */
.anime-list {
  position: relative;
  display: grid;
  gap: 2px;
  margin: 0;
  /* 行高亮要"冲出"圆角容器：左右各留出一点负边距的余量 */
  padding: 0;
  list-style: none;
}

.anime-row {
  position: relative;
  display: grid;
  grid-template-columns: 30px 44px minmax(0, 1fr) 92px;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  border-radius: var(--r-input);
  transition: background-color var(--t-fast) var(--ease-out);
}

/*
 * 距离渐变行高亮：--row-near 由 AnimeTable 的 rAF 每帧写入（0~1）。
 *
 * 【为什么用伪元素而不是直接改 background】
 *   行本身已经有 hover 的 --bg-soft 和 is-new 的闪光动画。
 *   叠一层独立的伪元素，三个效果互不覆盖，
 *   而且伪元素可以往左右各多伸出去一点，做出"高亮冲出表格"的纵深。
 */
.anime-row::before {
  content: '';
  position: absolute;
  inset: 0 -10px;
  border-radius: var(--r-input);
  background: var(--bg-soft);
  opacity: calc(var(--row-near, 0) * 0.9);
  pointer-events: none;
  z-index: 0;
  transition: opacity 90ms linear;
}

/* 行内的内容要压在伪元素上面 */
.anime-row > * {
  position: relative;
  z-index: 1;
}

/* 真正的 hover 作为"落在行内"时的加强版；不再需要 transition 抢帧 */
.anime-row:hover::before {
  opacity: 1;
}

/*
 * 新条目：底色闪一下自己退掉。
 *
 * 【为什么用 animation 而不是 transition】
 *   这条是刚创建的元素，没有"上一个颜色"可以过渡。
 *   如果用 transition，类名移除的那一刻过渡属性也一起没了，颜色会直接跳回去。
 *   animation 只播一次、播完自己停在透明，类名什么时候摘都不影响观感。
 */
.anime-row.is-new::before {
  background: var(--accent-soft);
  animation: row-flash 1500ms var(--ease-out) forwards;
  opacity: 1;
}

@keyframes row-flash {
  0% {
    background-color: var(--accent-soft);
  }
  100% {
    background-color: transparent;
  }
}

/* ── 重排动效（FLIP）─────────────────────────────────────
 * Vue 的 TransitionGroup 在元素位置变化时会自动算出前后位移，
 * 我们只要给 move 类一个过渡即可。新条目入场从上方落下，
 * 其余行同时往上/往下让位 —— 这就是"插进榜里"的观感。
 */
.row-move {
  transition: transform var(--t-slow) var(--ease-out);
}

.row-enter-active {
  transition:
    opacity var(--t-slow) var(--ease-out),
    transform var(--t-slow) var(--ease-out);
}

.row-enter-from {
  opacity: 0;
  transform: translateY(-14px) scale(0.97);
}

/* 离场：脱离文档流，别让下面的行先跳一下再动 */
.row-leave-active {
  position: absolute;
  left: 0;
  right: 0;
  transition: opacity var(--t-fast) var(--ease-out);
}

.row-leave-to {
  opacity: 0;
}

/* 名次 */
.anime-rank {
  font-family: var(--font-mono);
  font-size: 12px;
  text-align: right;
  color: var(--ink-soft);
  opacity: 0.7;
  font-variant-numeric: tabular-nums;
}

.anime-rank.top {
  color: var(--accent);
  opacity: 1;
  font-weight: 600;
}

/* 封面 */
.anime-cover {
  width: 44px;
  height: 60px;
  border-radius: 6px;
  overflow: hidden;
  background: var(--bg-soft);
  display: grid;
  place-items: center;
}

/* 正在查封面：轻轻呼吸，让人知道"还没完" */
.anime-cover.is-loading {
  animation: cover-breathe 1.2s var(--ease-in-out) infinite;
}

@keyframes cover-breathe {
  0%,
  100% {
    opacity: 0.5;
  }
  50% {
    opacity: 1;
  }
}

.anime-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.anime-cover-empty {
  color: var(--ink-soft);
  opacity: 0.35;
}

/* 标题 */
.anime-main {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.anime-name {
  font-size: 14px;
  line-height: 1.45;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 「本地」小标：提醒这条只存在你的浏览器里 */
.anime-local {
  margin-left: 6px;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.04em;
  color: var(--ink-soft);
  vertical-align: 1px;
}

.anime-meta {
  display: flex;
  gap: 8px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.04em;
  color: var(--ink-soft);
}

.anime-status {
  opacity: 0.85;
}

/* 分数 */
.anime-score {
  display: grid;
  gap: 4px;
  justify-items: end;
}

.anime-score-num {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 600;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}

.anime-score-track {
  width: 72px;
  height: 3px;
  border-radius: 2px;
  background: var(--line);
  overflow: hidden;
}

.anime-score-fill {
  display: block;
  height: 100%;
  background: var(--accent);
  opacity: 0.75;
  border-radius: 2px;
}

/* 七项明细：宽屏才显示 */
.anime-dims {
  display: none;
  grid-column: 3 / 5;
  gap: 14px;
  padding-top: 2px;
}

@media (min-width: 900px) {
  .anime-row {
    grid-template-columns: 30px 44px minmax(0, 1fr) 92px auto;
  }

  .anime-dims {
    display: flex;
    grid-column: auto;
  }
}

/*
 * 窄屏：一行的四列挤不下（名次 30 + 封面 44 + 分数 92 + 间距 36），
 * 375px 上留给番名的只剩不到 100px，名字全被截成「中二病也…」。
 * 这里收窄名次和封面、去掉进度条只留数字，并把名字放宽到两行。
 */
@media (max-width: 639px) {
  .anime-row {
    grid-template-columns: 22px 38px minmax(0, 1fr) auto;
    gap: 9px;
    padding: 8px 6px;
  }

  .anime-cover {
    width: 38px;
    height: 52px;
  }

  .anime-rank {
    font-size: 11px;
  }

  .anime-name {
    font-size: 13.5px;
    /* 两行封顶，超出还是省略号 */
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    white-space: normal;
  }

  /* 进度条在这个宽度下只剩装饰作用，去掉给名字让位 */
  .anime-score-track {
    display: none;
  }

  .anime-score-num {
    font-size: 12.5px;
  }
}

.anime-dim {
  position: relative;
  display: grid;
  gap: 1px;
  justify-items: center;
  padding: 3px 4px;
  border-radius: 8px;
  /*
   * 列参照：--lvl 是这个格子自己的分数（0~1，5 分抬基线）。
   * 只有鼠标所在那一列会被 .is-scanning 点亮，平时保持透明。
   * 高分更亮、低分更暗，鼠标放在一列上就能横向比较。
   *
   * 【为什么不是在 .anime-dim 上写背景再靠父级 class 关掉】
   *   那样 1218 个格子都会在整列切换时重算 color-mix + transition，
   *   实测单帧 31ms。现在中性态不声明背景/过渡，只有被扫的列才付这笔钱。
   */
  transition: background-color var(--t-fast) var(--ease-out);
}

/* 扫到的整列都有底色，当前悬停的那一格最亮 */
.anime-dim.is-scanning {
  background: color-mix(in srgb, var(--accent) calc(var(--lvl, 0) * 16%), transparent);
  opacity: calc(0.72 + var(--lvl, 0) * 0.28);
}

.anime-dim.is-scanning:not(:hover) {
  background: color-mix(in srgb, var(--accent) calc(var(--lvl, 0) * 10%), transparent);
}

/* 描边：一圈 24×24 的路径，长度按分数比例画出来 */
.dim-ink {
  position: absolute;
  inset: -1px;
  width: calc(100% + 2px);
  height: calc(100% + 2px);
  overflow: visible;
  pointer-events: none;
  opacity: 0;
  transition: opacity 140ms var(--ease-out);
}

.dim-ink rect {
  fill: none;
  stroke: var(--accent);
  stroke-width: 1.4;
  stroke-dasharray: 100;
  transition: stroke-dashoffset 520ms var(--ease-out);
}

/* 停留够了才出现，出现时沿路径画一圈 */
.anime-dim.is-lit .dim-ink {
  opacity: 0.95;
}

.dim-label {
  font-size: 9.5px;
  letter-spacing: 0.02em;
  color: var(--ink-soft);
  opacity: 0.72;
  white-space: nowrap;
}

.dim-val {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink);
  opacity: 0.8;
  font-variant-numeric: tabular-nums;
}

/* 本地条目的小按钮 */
.anime-actions {
  display: flex;
  gap: 4px;
  opacity: 0;
  transition: opacity var(--t-fast) var(--ease-out);
}

.anime-row:hover .anime-actions,
.anime-row:focus-within .anime-actions {
  opacity: 1;
}

@media (hover: none) {
  /* 触屏没有 hover，直接常显 */
  .anime-actions {
    opacity: 1;
  }
}

.row-act {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px solid var(--line);
  color: var(--ink-soft);
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.row-act:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.row-act.danger:hover {
  border-color: var(--stamp-ink);
  color: var(--stamp-ink);
}

.row-act:disabled {
  opacity: 0.4;
  cursor: default;
}

/* ── 滚动水印 ───────────────────────────────────────────── */
.anime-watermark {
  position: sticky;
  bottom: 14px;
  z-index: 2;
  justify-self: end;
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 5px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  backdrop-filter: blur(6px);
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink-soft);
  pointer-events: none;
}

.wm-mark,
.wm-sep,
.wm-total {
  opacity: 0.7;
}

.wm-pos {
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
}

.wm-enter-active,
.wm-leave-active {
  transition:
    opacity 180ms var(--ease-out),
    transform 180ms var(--ease-out);
}

.wm-enter-from,
.wm-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

/* ── 视口交错入场 ─────────────────────────────────────────
 * 观察器只给刚进视口的那几行加 is-entering，560ms 后摘掉。
 * 从 .35 起步而不是 0：就算动画没跑，内容也只是"没入场"而不是消失。
 */
.anime-row.is-entering {
  animation: row-in 520ms var(--ease-out) both;
  animation-delay: calc(var(--i, 0) * 14ms);
}

@keyframes row-in {
  from {
    opacity: 0.35;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

/* ── 导出 ───────────────────────────────────────────────── */
.anime-export {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-radius: var(--r-input);
  border: 1px dashed var(--line);
}

.export-note {
  flex: 1 1 320px;
  font-size: 11.5px;
  line-height: 1.75;
  color: var(--ink-soft);
}

.export-note code {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--bg-soft);
  font-family: var(--font-mono);
  font-size: 10.5px;
}

.export-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  color: var(--ink-soft);
  font-size: 12px;
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.export-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}

/* ── 筛选变更：数据流反馈 ─────────────────────────────────
 *
 * 切换筛选/排序时，列表短暂进入"重排中"：
 * 每行按 --i 错峰重新入场，像数据一格一格落位。
 *
 * 【为什么要错峰】
 *   一百多条同时淡出淡入，观感是"闪了一下"，反而看不出发生了什么。
 *   按顺序延迟，才读得出"它在重新排"。
 *
 * 【为什么封顶在 24 行】
 *   超出视口的部分没人看得见，全部延迟只会让最后几行等太久。
 */
.anime-list.is-refreshing .anime-row {
  animation: row-settle 420ms var(--ease-out) both;
  animation-delay: calc(var(--i, 0) * 12ms);
}

@keyframes row-settle {
  from {
    opacity: 0.25;
    transform: translateY(-5px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

/* 减少动效：让位和入场都不动，直接换位置 */
@media (prefers-reduced-motion: reduce) {
  .row-move,
  .row-enter-active {
    transition: none;
  }

  .row-enter-from {
    transform: none;
  }

  .anime-cover.is-loading,
  .anime-row.is-new::before {
    animation: none;
  }

  .anime-list.is-refreshing .anime-row,
  .anime-row.is-entering {
    animation: none;
  }

  .wm-enter-active,
  .wm-leave-active {
    transition: none;
  }

  .anime-row::before {
    transition: none;
  }
}

[data-motion='off'] .row-move,
[data-motion='off'] .row-enter-active {
  transition: none;
}

[data-motion='off'] .row-enter-from {
  transform: none;
}

[data-motion='off'] .anime-cover.is-loading,
[data-motion='off'] .anime-row.is-new::before {
  animation: none;
}

[data-motion='off'] .anime-list.is-refreshing .anime-row,
[data-motion='off'] .anime-row.is-entering {
  animation: none;
}

[data-motion='off'] .wm-enter-active,
[data-motion='off'] .wm-leave-active {
  transition: none;
}

[data-motion='off'] .anime-row::before {
  transition: none;
}
</style>
