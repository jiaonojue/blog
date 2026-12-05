<script setup lang="ts">
/**
 * 番剧评分表 —— 从"一张表"变成"一间个人藏品展厅"。
 *
 * 【和旧版的关系】
 *   分数公式、FLIP 让位、距离渐变高亮、列参照、滚动水印这些都留着。
 *   新加的：四种视图 / 侧边筛选面板 / 统计看板 / 行内编辑 / 右键标记 /
 *   详情弹窗 / 碎片彩蛋 / canvas 海报。
 *
 * 【数据从哪来】
 *   底表 public/data/anime.json；本地新增存在 localStorage。
 *   新标记（收藏 / 未看 / 忘了 / 备注）走 useAnimeLibrary 的叠加层，
 *   底表一个字都不改 —— 导出 anime.json 时才合并进去。
 */
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Check,
  ChevronDown,
  Eye,
  FileDown,
  Filter,
  GalleryVerticalEnd,
  ImageOff,
  LayoutList,
  Pencil,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from '@lucide/vue'
import InkFrame from '@/components/ui/InkFrame.vue'
import { motionEnabled } from '@/composables/useSettings'
import {
  DEFAULT_PREFS,
  DIMENSIONS,
  applyMarks,
  clampScore,
  computeScore,
  getMark,
  isFavorite,
  loadAnimePrefs,
  marks,
  mediaOf,
  mediumColor,
  noteOf,
  rankMap,
  saveAnimePrefs,
  setMark,
  watchOf,
  withBase,
  type AnimePrefs,
  type AnimeRow,
  type DimKey,
  type Medium,
  type WatchStatus,
} from '@/composables/useAnimeLibrary'
import { useRhythmEntry } from '@/lib/rhythm/entry'
import {
  appendLocalRow,
  findDuplicate,
  makeLocalId,
  mergeExtras,
  parseExtra,
  patchLocalRow,
  removeLocalRow,
  rowKey,
  serializeExtra,
} from '@/lib/anime-local.mjs'
import type { MatchHit } from '@/lib/anime-match.mjs'
import {
  fetchAnimeDetail,
  loadAnimeMatcher,
  matchAnime,
  matchIndexError,
  matchIndexStatus,
} from '@/composables/useAnimeMatch'
import AnimeStats from '@/components/tools/AnimeStats.vue'
import AnimeGallery from '@/components/tools/AnimeGallery.vue'
import AnimeTimeline from '@/components/tools/AnimeTimeline.vue'
import AnimeDetail from '@/components/tools/AnimeDetail.vue'
import AnimeShards from '@/components/tools/AnimeShards.vue'
import AnimePoster from '@/components/tools/AnimePoster.vue'
import AnimePeek from '@/components/tools/AnimePeek.vue'

/* ── 数据 ─────────────────────────────────────────────────── */

const base = ref<AnimeRow[]>([])
const extra = ref<AnimeRow[]>([])
const loading = ref(true)
const error = ref('')

const rows = computed(() => {
  const merged = [...base.value, ...extra.value]
  // 本地分数覆盖套在底表行上；extra 是本地条目本身，不需要再套
  return merged.map((r) => (r.local ? r : applyMarks(r, marks.value)))
})

const STORAGE_KEY = 'anime:extra:v1'

/**
 * 写入 localStorage，并且**读回校验**。
 *
 * 【为什么要读回】
 *   手机 Safari 隐私模式、存储配额满、企业策略都可能让 setItem 抛错；
 *   更隐蔽的情况是 setItem 不抛错但写不进去。旧代码 catch 之后只把
 *   error 塞到页面底部，表单照常清空、行照常闪一下 —— 用户看到"加进去了"，
 *   刷新后却什么都没有。这就是"提示已插入、实际未插入"。
 *   现在只有"写完再读、内容一致"才算成功，失败会给出显眼的提示。
 */
function persistExtra(): { ok: boolean; error: string } {
  if (typeof localStorage === 'undefined') {
    return { ok: false, error: '当前环境没有本地存储，条目只在本页有效。' }
  }
  try {
    const payload = serializeExtra(extra.value)
    localStorage.setItem(STORAGE_KEY, payload)
    if (localStorage.getItem(STORAGE_KEY) !== payload) {
      throw new Error('写入后读回的内容不一致')
    }
    storageError.value = ''
    return { ok: true, error: '' }
  } catch (err) {
    const message =
      err instanceof DOMException && /quota/i.test(err.name)
        ? '本机存储空间已满，删掉几条旧条目或换一个浏览器再试。'
        : err instanceof Error
          ? err.message
          : String(err)
    storageError.value = `没能写入本机存储（${message}）。这条只在本页有效，刷新会丢。`
    return { ok: false, error: storageError.value }
  }
}

/** 旧的 saveExtra 调用点（补封面、改分、删除）统一走这里 */
function saveExtra(): boolean {
  return persistExtra().ok
}

/** 写不进 localStorage 时的常驻提示；表单里也会显示一份 */
const storageError = ref('')

/** 中文名 → 罗马字名，提高 AniList 命中率 */
const aliases = ref<Record<string, string>>({})

onMounted(async () => {
  extra.value = loadExtra()

  // 另一个标签页也在加条目时，把它的写合并进内存，避免下次保存覆盖掉。
  window.addEventListener('storage', onStorage)
  // 系统从后台切回来时重新读一次：移动端浏览器可能在后台被挂起，
  // localStorage 里的内容比内存新。
  document.addEventListener('visibilitychange', onVisible)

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

/**
 * 跨标签页同步。
 *
 * 【只合并不覆盖】
 *   B 标签页的旧快照晚到，如果直接 extra = incoming，会抹掉 A 刚加的条目。
 *   合并按 localId 去重、后到的同 id 覆盖，只增不减；
 *   删除由用户在当前标签页显式操作，另有 removeLocalRow 负责。
 */
function onStorage(e: StorageEvent): void {
  if (e.key !== STORAGE_KEY) return
  extra.value = mergeExtras(extra.value, loadExtra())
}

function onVisible(): void {
  if (document.visibilityState !== 'visible') return
  const stored = loadExtra()
  if (stored.length !== extra.value.length) {
    extra.value = mergeExtras(extra.value, stored)
  }
}

function loadExtra(): AnimeRow[] {
  if (typeof localStorage === 'undefined') return []
  try {
    return parseExtra(localStorage.getItem(STORAGE_KEY) ?? '') as AnimeRow[]
  } catch {
    return []
  }
}

/* ── 封面查询 ────────────────────────────────────────────── */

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

function cleanTitle(name: string): string {
  return name
    .replace(/[（(].*?[)）]/g, '')
    .replace(/(第[一二三四五六七八九十\d]+[季期部章]|剧场版|OVA|OAD)$/i, '')
    .replace(/[!！?？~～、，,。.：:\s]+$/, '')
    .trim()
}

async function lookup(name: string): Promise<{ year: number | null; cover: string | null }> {
  const known = base.value.find((r) => r.name === name)
  if (known?.cover) return { year: known.year ?? null, cover: known.cover }

  const ask = async (keyword: string) => {
    const res = await fetch(ANILIST, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: MEDIA_QUERY, variables: { search: keyword } }),
    })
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
      return {
        year: hit.seasonYear ?? null,
        // 0.4.0 起不再探测本地 /art/anime（封面已迁到 images/anime 且按作品 ID 命名），
        // 本地新增直接用 AniList 的 CDN 图；合并进主数据时由 apply-patch 下载转存
        cover: hit.coverImage?.large ?? null,
      }
    }
    await new Promise((r) => setTimeout(r, 700))
  }
  return { year: null, cover: null }
}

/* ── 新增表单 ────────────────────────────────────────────── */

const adding = ref(false)
const busy = ref(false)
const formError = ref('')

/**
 * 表单字段。
 * year / cover / summary 是这一版新加的：标题匹配成功后自动填，
 * 匹配不到时用户可以手动传封面、手写简介，也可以直接跳过。
 */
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
  year: '' as number | '',
  cover: '',
  summary: '',
  /** 匹配到的资料库 id；只用于取资料，不会写进本地条目的 id */
  matchId: '',
  matchScore: 0,
  aliases: [] as string[],
  anilistId: null as number | null,
  /** 用户手动改过简介之后，异步匹配回来的简介不再覆盖 */
  summaryTouched: false,
})

// 预览分和提交走同一套 clamp：手输 900 时预览不会虚高到"第 1 名"，
// 提交进去的分数和看到的预览一致
const previewScore = computed(() =>
  computeScore({
    art: clampScore(form.art),
    sound: clampScore(form.sound),
    char: clampScore(form.char),
    logic: clampScore(form.logic),
    plot: clampScore(form.plot),
    theme: clampScore(form.theme),
    taste: clampScore(form.taste),
  }),
)

const previewRank = computed(
  () => rows.value.filter((r) => r.score > previewScore.value).length + 1,
)

/** 正在查资料的条目（key 用 localId，和条目的稳定 id 保持一致） */
const lookingUp = ref<Set<string>>(new Set())
const justAdded = ref('')
const brokenCovers = reactive(new Set<string>())

/* ── 标题自动匹配 ──────────────────────────────────────────
 *
 * 输入停顿 320ms 后查一次资料库：
 *   · 命中 → 自动填年份、封面、简介、别名，并显示匹配卡片
 *   · 没命中 → 明确告诉用户"没找到"，给「上传封面」「跳过」两个选项
 * 索引在第一次查询时才下载，不拖慢评分表首屏。
 */
const matchState = reactive({
  loading: false,
  /** 最佳命中；用户可以从候选里换一个 */
  hit: null as MatchHit | null,
  candidates: [] as MatchHit[],
  /** 至少查过一次（决定界面显示"没找到"还是"等待输入"） */
  searched: false,
  error: '',
})

let matchTimer = 0
/** 查询代次：名字改了之后，旧请求回来不许覆盖新结果 */
let matchSeq = 0

function resetMatch(clearFields = true): void {
  matchSeq += 1
  matchState.loading = false
  matchState.hit = null
  matchState.candidates = []
  matchState.searched = false
  matchState.error = ''
  if (clearFields) {
    form.year = ''
    form.cover = ''
    form.summary = ''
    form.matchId = ''
    form.matchScore = 0
    form.aliases = []
    form.anilistId = null
    form.summaryTouched = false
  }
}

function onNameInput(): void {
  formError.value = ''
  const q = form.name.trim()
  window.clearTimeout(matchTimer)
  if (q.length < 2) {
    resetMatch()
    return
  }
  // 改了名字，旧匹配立即作废；等停顿后再查
  resetMatch()
  matchTimer = window.setTimeout(() => void runMatch(), 320)
}

/** 把一条命中套进表单；detail 回来后再补简介 */
async function applyHit(hit: MatchHit, seq = matchSeq): Promise<void> {
  matchState.hit = hit
  form.matchId = hit.entry.id
  form.matchScore = hit.score
  form.year = hit.entry.year ?? ''
  form.cover = hit.entry.cover
  form.aliases = hit.entry.aliases
  formError.value = ''
  const detail = await fetchAnimeDetail(hit.entry.id)
  if (seq !== matchSeq) return
  if (!detail) return
  if (detail.summary && !form.summaryTouched) form.summary = detail.summary
  if (detail.cover) form.cover = detail.cover
  if (detail.year) form.year = detail.year
  if (detail.anilistId) form.anilistId = detail.anilistId
  if (detail.aliases.length) form.aliases = detail.aliases
}

async function runMatch(): Promise<void> {
  const q = form.name.trim()
  if (q.length < 2) return
  const seq = ++matchSeq
  matchState.loading = true
  matchState.error = ''
  await loadAnimeMatcher()
  if (seq !== matchSeq) return
  if (matchIndexStatus.value === 'error') {
    matchState.loading = false
    matchState.searched = true
    matchState.error = `资料库没载入（${matchIndexError.value || '网络错误'}），不影响只存分数。`
    return
  }
  const hits = matchAnime(q, { limit: 5 })
  if (seq !== matchSeq) return
  matchState.candidates = hits
  matchState.loading = false
  matchState.searched = true
  if (!hits[0]) {
    matchState.hit = null
    form.matchId = ''
    form.matchScore = 0
    return
  }
  await applyHit(hits[0], seq)
}

/** 候选列表里换一个 */
function chooseHit(hit: MatchHit): void {
  // 手动选候选，意味着用户确认覆盖当前自动填的封面/简介
  form.summaryTouched = false
  void applyHit(hit, matchSeq)
}

/* ── 手动封面 ───────────────────────────────────────────── */

const coverInput = ref<HTMLInputElement | null>(null)
const coverBusy = ref(false)

/** 本地封面可能是 data URL，不能再拼站点 base */
function coverSrc(src: string): string {
  if (!src) return ''
  if (/^(?:data:|https?:|blob:)/.test(src)) return src
  return withBase(src)
}

function pickCover(): void {
  coverInput.value?.click()
}

/**
 * 上传的封面压成 WebP data URL 再存 localStorage。
 *
 * 【为什么压到 420px】
 *   localStorage 通常只有 5MB；900px 的 WebP 也能到 100KB+，
 *   几部作品就能把配额吃光。420px 在列表里只有 44px 宽、
 *   详情里也不过 200px，够用，单张约 15—30KB。
 */
function compressCover(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      try {
        const max = 420
        const scale = Math.min(1, max / Math.max(img.width, img.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.width * scale))
        canvas.height = Math.max(1, Math.round(img.height * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('浏览器不支持 canvas')
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        let out = canvas.toDataURL('image/webp', 0.72)
        // 老浏览器不认 webp 时会退回 PNG 的 data URL，体积大但至少能显示
        if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/jpeg', 0.78)
        resolve(out)
      } catch (err) {
        reject(err)
      } finally {
        URL.revokeObjectURL(url)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('这张图读不出来'))
    }
    img.src = url
  })
}

async function onCoverChange(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!file.type.startsWith('image/')) {
    formError.value = '请选一张图片（jpg / png / webp）。'
    return
  }
  coverBusy.value = true
  formError.value = ''
  try {
    form.cover = await compressCover(file)
    // 手动换了封面：不再声称这是资料库匹配的结果
    form.matchId = ''
    form.matchScore = 0
  } catch (err) {
    formError.value = err instanceof Error ? err.message : String(err)
  } finally {
    coverBusy.value = false
  }
}

function clearCover(): void {
  form.cover = ''
  form.matchId = ''
  form.matchScore = 0
}

/* ── 加入 / 请求反馈 ─────────────────────────────────────── */

type NoticeKind = 'ok' | 'warn' | 'err'
const notice = ref<{
  kind: NoticeKind
  text: string
  label?: string
  run?: () => void
} | null>(null)
let noticeTimer = 0

function showNotice(
  kind: NoticeKind,
  text: string,
  action?: { label: string; run: () => void },
): void {
  window.clearTimeout(noticeTimer)
  notice.value = { kind, text, ...action }
  // 错误停留更久：用户需要时间读完并决定怎么办
  noticeTimer = window.setTimeout(
    () => {
      notice.value = null
    },
    kind === 'err' ? 10_000 : 5_200,
  )
}

function runNotice(): void {
  const n = notice.value
  notice.value = null
  window.clearTimeout(noticeTimer)
  n?.run?.()
}

function openForm(): void {
  adding.value = true
  formError.value = ''
}

function closeForm(): void {
  adding.value = false
  formError.value = ''
}

/** 把表单恢复成"下一部"的空白状态：连续录入时不会把上一部带进来 */
function resetForm(): void {
  form.name = ''
  form.status = '动漫'
  for (const d of DIMENSIONS) form[d.key] = 8
  form.year = ''
  form.cover = ''
  form.summary = ''
  form.matchId = ''
  form.matchScore = 0
  form.aliases = []
  form.anilistId = null
  form.summaryTouched = false
  resetMatch(false)
}

function patchRow(key: string, patch: Partial<AnimeRow>): boolean {
  const next = patchLocalRow(extra.value, key, patch)
  if (next === extra.value) return false
  extra.value = next
  saveExtra()
  return true
}

/** 插入后没有封面时，再去 AniList 补一次；按 localId 定位，不会改错行 */
async function lookupAndPatch(localId: string, name: string): Promise<void> {
  if (lookingUp.value.has(localId)) return
  lookingUp.value = new Set(lookingUp.value).add(localId)
  try {
    patchRow(localId, await lookup(name))
  } catch {
    /* 网络不通就留着占位图，用户可以点「重查」 */
  } finally {
    const next = new Set(lookingUp.value)
    next.delete(localId)
    lookingUp.value = next
  }
}

async function submit(): Promise<void> {
  // 连续点按（手机双指、连点）时，第一下已经改完内存了，后面的直接忽略
  if (busy.value) return
  const name = form.name.trim()
  if (!name) {
    formError.value = '番名不能空着。'
    return
  }
  const duplicate = findDuplicate(rows.value, name)
  if (duplicate) {
    formError.value = `「${duplicate.name}」已经在表里了（${duplicate.local ? '本地条目' : '主数据'}），换一个名字或者直接改它。`
    return
  }

  formError.value = ''
  busy.value = true
  try {
    // 名字输入后还没来得及查（或直接粘贴回车）时，提交前补查一次
    if (!matchState.searched && name.length >= 2) await runMatch()

    // await 期间另一个标签页可能插了同名条目，提交前再查一次
    const again = findDuplicate(rows.value, name)
    if (again) {
      formError.value = `「${again.name}」刚刚已经在表里了。`
      return
    }

    const scores = {
      art: clampScore(form.art),
      sound: clampScore(form.sound),
      char: clampScore(form.char),
      logic: clampScore(form.logic),
      plot: clampScore(form.plot),
      theme: clampScore(form.theme),
      taste: clampScore(form.taste),
    }

    const localId = makeLocalId()
    const res = appendLocalRow(extra.value, {
      name,
      status: form.status.trim() || '动漫',
      ...scores,
      score: computeScore(scores),
      year: form.year === '' ? null : clampYear(form.year),
      cover: form.cover || null,
      summary: form.summary.trim(),
      aliases: form.aliases,
      libraryId: form.matchId || undefined,
      anilistId: form.anilistId ?? undefined,
      matchScore: form.matchScore || undefined,
      localId,
      local: true,
    })
    if (!res.row) {
      formError.value = res.duplicate
        ? `「${res.duplicate.name}」已经在表里了。`
        : '这条没能加进去，再试一次。'
      return
    }

    extra.value = res.list
    const saved = persistExtra()
    const rank = rankMap(rows.value).get(name) ?? 0
    const hasCover = Boolean(res.row.cover)
    justAdded.value = localId
    window.setTimeout(() => {
      if (justAdded.value === localId) justAdded.value = ''
    }, 2600)

    if (saved.ok) {
      showNotice(
        hasCover ? 'ok' : 'warn',
        `已加入「${name}」${rank ? ` · 第 ${rank} 名` : ''}${hasCover ? '' : ' · 没找到封面，可点查看后补'}`,
        { label: '查看这一条', run: () => revealRow(localId) },
      )
    } else {
      showNotice('err', storageError.value || '写入本机存储失败', {
        label: '重试保存',
        run: () => {
          const ok = persistExtra()
          showNotice(ok ? 'ok' : 'err', ok ? '这次的写入成功了' : storageError.value)
        },
      })
    }

    // 是否还要去 AniList 补封面 / 年份：匹配命中就不用了
    const needsLookup = !res.row.cover && !res.row.libraryId
    resetForm()
    if (needsLookup) void lookupAndPatch(localId, name)
  } finally {
    busy.value = false
  }
}

/** 年份输入收口：手机数字键盘可能给出小数或空串 */
function clampYear(v: number | string): number | null {
  const n = Number(v)
  if (!Number.isFinite(n) || n < 1900 || n > 2100) return null
  return Math.round(n)
}

async function retryCover(row: AnimeRow): Promise<void> {
  const key = row.localId ?? row.name
  if (lookingUp.value.has(key)) return
  lookingUp.value = new Set(lookingUp.value).add(key)
  try {
    patchRow(key, await lookup(row.name))
  } catch {
    /* 用户可以再点一次 */
  } finally {
    const next = new Set(lookingUp.value)
    next.delete(key)
    lookingUp.value = next
  }
}

function removeRow(row: AnimeRow): void {
  const next = removeLocalRow(extra.value, row.localId ?? row.name)
  if (next === extra.value) return
  extra.value = next
  saveExtra()
}

/**
 * 滚到刚加的那一条。
 *
 * 【为什么要先清筛选】
 *   手机上的筛选是持久化的：上次缩到 2020—2022 年，
 *   这次新增的条目 year 还是空，立刻就被筛掉。用户看不到，
 *   就以为"没插进去"。所以"查看"会先把会藏住它的条件清掉。
 */
async function revealRow(localId: string): Promise<void> {
  clearFilters()
  prefs.value.view = 'list'
  prefs.value.sort = 'score'
  await nextTick()
  const el = rootEl.value?.querySelector<HTMLElement>(`[data-row-key="local:${localId}"]`)
  if (!el) return
  el.scrollIntoView({ behavior: motionEnabled.value ? 'smooth' : 'auto', block: 'center' })
  el.classList.add('is-found')
  window.setTimeout(() => el.classList.remove('is-found'), 2400)
}

/* ── 行内编辑 ────────────────────────────────────────────── */

/** 正在编辑的单元格：番名 + 字段名 */
const editing = ref<{ name: string; field: DimKey | 'score' | 'note' } | null>(null)
const editDraft = ref('')

function startEdit(row: AnimeRow, field: DimKey | 'score' | 'note'): void {
  editing.value = { name: row.name, field }
  editDraft.value =
    field === 'note' ? noteOf(row) : String(field === 'score' ? row.score : row[field])
}

function commitEdit(row: AnimeRow): void {
  const e = editing.value
  if (!e) return
  editing.value = null

  if (e.field === 'note') {
    setMark(row.name, { note: editDraft.value.trim() })
    return
  }

  const val = Number(editDraft.value)
  if (!Number.isFinite(val)) return

  // 编辑总分：按比例回写七项，保持评分公式成立
  const scores: Partial<Record<DimKey, number>> = {}
  let finalScore: number
  if (e.field === 'score') {
    const old = row.score || 1
    const ratio = Math.max(0, val) / old
    for (const d of DIMENSIONS) scores[d.key] = clampScore(row[d.key] * ratio)
    finalScore = Math.max(0, val)
  } else {
    scores[e.field] = clampScore(val)
    finalScore = computeScore({ ...row, ...scores })
  }

  if (row.local) {
    patchRow(row.localId ?? row.name, { ...scores, score: finalScore })
  } else {
    // 底表条目：只写覆盖层，原始 json 一个字不动
    setMark(row.name, { scores, scoreOverride: finalScore })
  }
}

function cancelEdit(): void {
  editing.value = null
}

/* ── 右键标记 ────────────────────────────────────────────── */

const contextMenu = ref<{ x: number; y: number; name: string } | null>(null)

function openContext(e: MouseEvent, row: AnimeRow): void {
  e.preventDefault()
  contextMenu.value = { x: e.clientX, y: e.clientY, name: row.name }
}

function contextMark(status: WatchStatus): void {
  if (!contextMenu.value) return
  setMark(contextMenu.value.name, { watch: status })
  contextMenu.value = null
}

function contextFavorite(): void {
  if (!contextMenu.value) return
  const m = getMark(contextMenu.value.name)
  setMark(contextMenu.value.name, { favorite: !m.favorite })
  contextMenu.value = null
}

function onGlobalClick(): void {
  contextMenu.value = null
  disarmPeek()
  // 钉住的窗：点到卡片外面就关掉（卡片自己的 @click.stop 拦住这里）
  if (peekPinned.value) closePeek()
}

/* ── 筛选 / 排序 / 视图 ──────────────────────────────────── */

/** prefs 在 mounted 后从 localStorage 读，首屏用默认值避免水合不一致 */
const prefs = ref<AnimePrefs>({ ...DEFAULT_PREFS })
const keyword = ref('')

/**
 * 秘密入口：评分表搜索框输入 lingjueding 回车进节奏地牢。
 * 三处入口共用 src/lib/rhythm/entry.ts 的判定，改暗号只改那一处。
 */
const tryEnterRhythm = useRhythmEntry()

function onKeywordEnter(): void {
  if (!tryEnterRhythm(keyword.value)) return
  keyword.value = ''
}

onMounted(() => {
  prefs.value = loadAnimePrefs()
})

watch(prefs, (p) => saveAnimePrefs(p), { deep: true })

const MEDIA: Medium[] = ['动漫', '小说', '游戏', '漫画']
const WATCHES: WatchStatus[] = ['未看', '未完', '忘了', '收藏', '云']

/** 底表里出现过的年份范围，给滑块定边界 */
const yearRange = computed(() => {
  const years = rows.value.map((r) => r.year).filter((y): y is number => typeof y === 'number')
  return {
    min: years.length ? Math.min(...years) : 2000,
    max: years.length ? Math.max(...years) : 2026,
  }
})

function toggleMedium(m: Medium): void {
  const set = new Set(prefs.value.media)
  if (set.has(m)) set.delete(m)
  else set.add(m)
  prefs.value.media = [...set]
}

function toggleWatch(w: string): void {
  const set = new Set(prefs.value.watch)
  if (set.has(w)) set.delete(w)
  else set.add(w)
  prefs.value.watch = [...set]
}

function clearFilters(): void {
  prefs.value.media = []
  prefs.value.watch = []
  prefs.value.favoriteOnly = false
  prefs.value.yearFrom = null
  prefs.value.yearTo = null
  prefs.value.tasteFrom = 0
  prefs.value.tasteTo = 10
  keyword.value = ''
}

const activeFilterCount = computed(() => {
  const p = prefs.value
  return (
    p.media.length +
    p.watch.length +
    (p.favoriteOnly ? 1 : 0) +
    (p.yearFrom !== null || p.yearTo !== null ? 1 : 0) +
    (p.tasteFrom > 0 || p.tasteTo < 10 ? 1 : 0)
  )
})

/** 图表联动：选中年份 / 媒介 / 喜好桶，再点一次取消 */
function pickYear(year: number): void {
  prefs.value.yearFrom = prefs.value.yearFrom === year && prefs.value.yearTo === year ? null : year
  prefs.value.yearTo = prefs.value.yearFrom
}

function pickMedium(m: Medium): void {
  const set = new Set(prefs.value.media)
  if (set.size === 1 && set.has(m)) set.clear()
  else {
    set.clear()
    set.add(m)
  }
  prefs.value.media = [...set]
}

function pickTaste(bucket: number): void {
  const from = bucket
  const to = bucket + 1
  if (prefs.value.tasteFrom === from && prefs.value.tasteTo === to) {
    prefs.value.tasteFrom = 0
    prefs.value.tasteTo = 10
  } else {
    prefs.value.tasteFrom = from
    prefs.value.tasteTo = to
  }
}

const rankOf = computed(() => rankMap(rows.value))

/** 筛选 + 排序后的列表：四种视图共用同一份 */
const view = computed(() => {
  const p = prefs.value
  const kw = keyword.value.trim().toLowerCase()
  let list = rows.value.filter((r) => {
    if (kw && !r.name.toLowerCase().includes(kw)) return false
    if (p.media.length && !mediaOf(r.status).some((m) => p.media.includes(m))) return false
    if (p.watch.length && !p.watch.includes(watchOf(r))) return false
    if (p.favoriteOnly && !isFavorite(r)) return false
    if (p.yearFrom !== null && (r.year ?? 0) < p.yearFrom) return false
    if (p.yearTo !== null && (r.year ?? 9999) > p.yearTo) return false
    if (r.taste < p.tasteFrom || r.taste >= p.tasteTo) return false
    return true
  })

  list = [...list]
  if (p.sort === 'score') list.sort((a, b) => b.score - a.score)
  else if (p.sort === 'year') list.sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
  else list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
  return list
})

const topScore = computed(() => Math.max(1, ...rows.value.map((r) => r.score)))

function fmtScore(n: number): string {
  return n.toFixed(0)
}

function barWidth(v: number): string {
  return `${Math.min(100, (v / topScore.value) * 100)}%`
}

function dimLevel(v: number): number {
  return Math.max(0, Math.min(1, (v - 5) / 5))
}

function inkOffset(v: number): number {
  return 100 - Math.max(0, Math.min(10, v)) * 10
}

const filtered = computed(
  () =>
    Boolean(keyword.value.trim()) || activeFilterCount.value > 0 || prefs.value.sort !== 'score',
)

const viewRatio = computed(() => {
  const total = rows.value.length
  if (!total) return 0
  return Math.round((view.value.length / total) * 100)
})

/* ── 详情弹窗 ────────────────────────────────────────────── */

const detailRow = ref<AnimeRow | null>(null)

/* ── 行速览悬浮窗 ────────────────────────────────────────── */
const peekRow = ref<AnimeRow | null>(null)
const peekPos = ref({ x: 0, y: 0 })
const peekPinned = ref(false)
let peekTimer = 0
const PEEK_DELAY = 1400

function placePeek(target: HTMLElement): void {
  const r = target.getBoundingClientRect()
  const w = 300
  const h = 340
  const x = Math.min(Math.max(12, r.left + 40), window.innerWidth - w - 12)
  const y = Math.min(Math.max(12, r.top - 40), window.innerHeight - h - 12)
  peekPos.value = { x, y }
}

function armPeek(row: AnimeRow, target: HTMLElement): void {
  if (peekPinned.value || window.matchMedia('(hover: none)').matches) return
  window.clearTimeout(peekTimer)
  const current = row
  peekTimer = window.setTimeout(() => {
    if (peekPinned.value) return
    placePeek(target)
    peekRow.value = current
    peekPinned.value = false
  }, PEEK_DELAY)
}

function disarmPeek(): void {
  window.clearTimeout(peekTimer)
  if (!peekPinned.value) peekRow.value = null
}

function pinPeek(row: AnimeRow, target: HTMLElement): void {
  window.clearTimeout(peekTimer)
  placePeek(target)
  peekRow.value = row
  peekPinned.value = true
}

function closePeek(): void {
  window.clearTimeout(peekTimer)
  peekRow.value = null
  peekPinned.value = false
}

/* ── 列表视图的行级指针交互 ──────────────────────────────── */

const rootEl = ref<HTMLElement | null>(null)
function listHost(): HTMLElement | null {
  return rootEl.value?.querySelector<HTMLElement>('.anime-list') ?? null
}

let scanDim: DimKey | '' = ''
let scannedEls: HTMLElement[] = []
let inkedEl: HTMLElement | null = null

interface RowProbe {
  el: HTMLElement
  index: number
  top: number
  lit: number
}

let rowProbes: RowProbe[] = []
let pmY = -9999
let pmTimer = 0
const PM_STEP_MS = 16
let pmMoved = false
let pmActive = false
let inkTimer = 0
const NEAR_RADIUS = 26

function measureRows(): void {
  const host = listHost()
  if (!host) return
  rowProbes = Array.from(host.querySelectorAll<HTMLElement>('.anime-row')).map((el, index) => {
    const r = el.getBoundingClientRect()
    return {
      el,
      index,
      top: r.top + r.height / 2,
      lit: Number(el.dataset.rowNear ?? 0),
    }
  })
}

function pmTick(): void {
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

/* ── 滚动水印 ────────────────────────────────────────────── */

const currentPos = ref(1)
const totalCount = computed(() => view.value.length)
const watermarkVisible = ref(false)
let watermarkTimer = 0
let rowObserver: IntersectionObserver | null = null

function updateWatermark(): void {
  if (!rowProbes.length) {
    currentPos.value = 1
    return
  }
  const anchor = window.innerHeight * 0.42
  let best = rowProbes[0]!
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

function onTableScroll(): void {
  if (watermarkTimer) return
  watermarkTimer = window.setTimeout(() => {
    watermarkTimer = 0
    measureRows()
    updateWatermark()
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

  for (const el of host.querySelectorAll<HTMLElement>('.anime-row')) rowObserver.observe(el)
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

const refreshing = ref(false)
let refreshTimer = 0

watch(
  [keyword, prefs],
  () => {
    scanDim = ''
    scannedEls = []
    inkedEl = null

    if (motionEnabled.value) {
      refreshing.value = true
      window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => {
        refreshing.value = false
        measureRows()
        updateWatermark()
        armRowEntrance()
      }, 420)
    }
    window.clearTimeout(watermarkTimer)
    watermarkTimer = window.setTimeout(() => {
      watermarkTimer = 0
      measureRows()
      updateWatermark()
    }, 0)
  },
  { deep: true },
)

onMounted(() => {
  measureRows()
  updateWatermark()
  armRowEntrance()
  armWatermark()
  window.addEventListener('scroll', onTableScroll, { passive: true })
  window.addEventListener('resize', onTableScroll, { passive: true })
  window.addEventListener('click', onGlobalClick)
})

onUnmounted(() => {
  window.removeEventListener('scroll', onTableScroll)
  window.removeEventListener('resize', onTableScroll)
  window.removeEventListener('click', onGlobalClick)
  window.removeEventListener('storage', onStorage)
  document.removeEventListener('visibilitychange', onVisible)
  window.clearTimeout(peekTimer)
  rowObserver?.disconnect()
  window.clearTimeout(inkTimer)
  window.clearTimeout(refreshTimer)
  window.clearTimeout(watermarkTimer)
  window.clearTimeout(pmTimer)
  window.clearTimeout(matchTimer)
  window.clearTimeout(noticeTimer)
})

/* ── 导出：主数据补丁 ────────────────────────────────────── */

/**
 * 底表 public/data/anime.json 现在是从 items/ 派生的构建产物，
 * 整份覆盖会被下次构建冲掉。所以导出的是"补丁"：
 *   - newItems：本地新增的条目（转成主数据条目的形状）
 *   - scoreOverrides：本地改过分的已有条目（按 name 找回 id）
 * 下载后放进 raw/anime/，跑 node scripts/anime/apply-patch.mjs 合并回 items/。
 * 教程：docs/anime-pipeline.md。
 */
function exportJson(): void {
  const seenIds = new Map(rows.value.filter((r) => r.id).map((r) => [r.name, r.id!]))

  const newItems = rows.value
    .filter((r) => r.local)
    .map((r) => {
      // 本地压缩出来的封面是 data URL，补丁里没法带走；标出来提醒手动补图
      const isInlineCover = Boolean(r.cover?.startsWith('data:'))
      return {
        title: r.name,
        originalTitle: '',
        aliases: r.aliases ?? [],
        year: r.year ?? null,
        cover: isInlineCover ? null : (r.cover ?? null),
        anilistId: r.anilistId ?? null,
        summary: r.summary ?? '',
        media: mediaOf(r.status).length ? mediaOf(r.status) : ['动漫'],
        ratings: {
          art: r.art,
          sound: r.sound,
          char: r.char,
          logic: r.logic,
          plot: r.plot,
          theme: r.theme,
          taste: r.taste,
          score: r.score,
        },
        ...(isInlineCover ? { needsLocalCover: true } : {}),
      }
    })

  const scoreOverrides = Object.entries(marks.value)
    .filter(([, m]) => m.scores || m.scoreOverride !== undefined)
    .map(([name, m]) => ({
      name,
      id: seenIds.get(name) ?? null,
      scores: m.scores ?? {},
      score: m.scoreOverride ?? null,
    }))

  const patch = {
    exportedAt: new Date().toISOString(),
    note: '评分表主数据补丁 —— 放到 raw/anime/anime-patch.json 后跑 node scripts/anime/apply-patch.mjs',
    newItems,
    scoreOverrides,
  }
  const blob = new Blob([JSON.stringify(patch, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'anime-patch.json'
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <section ref="rootEl" class="anime-tool">
    <!-- ── 工具栏 ─────────────────────────────────────── -->
    <div class="anime-bar">
      <label class="anime-search">
        <Search :size="14" :stroke-width="2" aria-hidden="true" />
        <input
          v-model="keyword"
          type="search"
          placeholder="搜番名…"
          aria-label="搜索番剧"
          @keydown.enter="onKeywordEnter"
        />
      </label>

      <!-- 视图切换 -->
      <div class="view-switch" role="group" aria-label="切换视图">
        <button
          type="button"
          class="view-btn"
          :class="{ active: prefs.view === 'list' }"
          title="列表视图"
          @click="prefs.view = 'list'"
        >
          <LayoutList :size="14" :stroke-width="1.9" />
          <span>列表</span>
        </button>
        <button
          type="button"
          class="view-btn"
          :class="{ active: prefs.view === 'gallery' }"
          title="卡片画廊"
          @click="prefs.view = 'gallery'"
        >
          <GalleryVerticalEnd :size="14" :stroke-width="1.9" />
          <span>画廊</span>
        </button>
        <button
          type="button"
          class="view-btn"
          :class="{ active: prefs.view === 'timeline' }"
          title="时间轴视图"
          @click="prefs.view = 'timeline'"
        >
          <BarChart3 :size="14" :stroke-width="1.9" />
          <span>时间轴</span>
        </button>
      </div>

      <label class="anime-sort">
        <ArrowUpDown :size="13" :stroke-width="2" aria-hidden="true" />
        <select v-model="prefs.sort" aria-label="排序方式">
          <option value="score">按分数</option>
          <option value="year">按年份</option>
          <option value="name">按名称</option>
        </select>
      </label>

      <button
        type="button"
        class="filter-toggle"
        :class="{ active: prefs.filterOpen || activeFilterCount > 0 }"
        :aria-expanded="prefs.filterOpen"
        @click="prefs.filterOpen = !prefs.filterOpen"
      >
        <Filter :size="13" :stroke-width="2" />
        筛选
        <span v-if="activeFilterCount" class="filter-badge">{{ activeFilterCount }}</span>
        <ChevronDown :size="12" class="filter-chev" :class="{ open: prefs.filterOpen }" />
      </button>

      <button
        type="button"
        class="shard-toggle"
        :class="{ active: prefs.shards }"
        :title="prefs.shards ? '关掉碎片模式' : '碎片模式：把收藏散成浮动卡片'"
        @click="prefs.shards = !prefs.shards"
      >
        <Sparkles :size="13" :stroke-width="1.9" />
        碎片
      </button>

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

    <!-- ── 筛选面板 ───────────────────────────────────── -->
    <Transition name="panel">
      <div v-if="prefs.filterOpen" class="filter-panel">
        <div class="filter-row">
          <span class="filter-label">媒介</span>
          <div class="filter-options">
            <button
              v-for="m in MEDIA"
              :key="m"
              type="button"
              class="filter-chip medium"
              :class="{ active: prefs.media.includes(m) }"
              :style="{ '--medium': mediumColor(m) }"
              @click="toggleMedium(m)"
            >
              {{ m }}
            </button>
          </div>
        </div>

        <div class="filter-row">
          <span class="filter-label">状态</span>
          <div class="filter-options">
            <button
              v-for="w in WATCHES"
              :key="w"
              type="button"
              class="filter-chip watch"
              :class="{ active: prefs.watch.includes(w) }"
              @click="toggleWatch(w)"
            >
              {{ w }}
            </button>
            <button
              type="button"
              class="filter-chip fav"
              :class="{ active: prefs.favoriteOnly }"
              @click="prefs.favoriteOnly = !prefs.favoriteOnly"
            >
              <Star :size="11" :stroke-width="2" />
              收藏
            </button>
          </div>
        </div>

        <div class="filter-row">
          <span class="filter-label">年份</span>
          <div class="filter-options range-options">
            <input
              v-model.number="prefs.yearFrom"
              type="range"
              :min="yearRange.min"
              :max="yearRange.max"
              aria-label="起始年份"
            />
            <span class="range-value">{{ prefs.yearFrom ?? yearRange.min }}</span>
            <span class="range-sep">—</span>
            <input
              v-model.number="prefs.yearTo"
              type="range"
              :min="yearRange.min"
              :max="yearRange.max"
              aria-label="结束年份"
            />
            <span class="range-value">{{ prefs.yearTo ?? yearRange.max }}</span>
          </div>
        </div>

        <div class="filter-row">
          <span class="filter-label">喜好</span>
          <div class="filter-options range-options">
            <input v-model.number="prefs.tasteFrom" type="range" min="0" max="10" step="0.5" />
            <span class="range-value">{{ prefs.tasteFrom }}</span>
            <span class="range-sep">—</span>
            <input v-model.number="prefs.tasteTo" type="range" min="0" max="10" step="0.5" />
            <span class="range-value">{{ prefs.tasteTo }}</span>
          </div>
        </div>

        <div class="filter-foot">
          <span>
            共匹配
            <strong>{{ view.length }}</strong>
            / {{ rows.length }} 部
          </span>
          <button type="button" class="clear-btn" @click="clearFilters">清空筛选</button>
        </div>
      </div>
    </Transition>

    <!-- ── 统计看板 ───────────────────────────────────── -->
    <AnimeStats
      v-if="!loading && rows.length && !prefs.shards"
      :rows="rows"
      :selected-year="prefs.yearFrom"
      :selected-medium="prefs.media.length === 1 ? prefs.media[0] : ''"
      :selected-taste="prefs.tasteFrom < prefs.tasteTo ? prefs.tasteFrom : null"
      @pick-year="pickYear"
      @pick-medium="pickMedium"
      @pick-taste="pickTaste"
    />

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

      <!--
        novalidate：分数手输 900 这类超限值时，浏览器原生校验会拦在
        submit 事件之前，按钮点了没反应、formError 也没机会显示。
        关掉它，让 submit() 里的 clampScore 把分数截回 0–10，行为才可预期。
      -->
      <form v-else class="add-form" novalidate @submit.prevent="submit">
        <div class="add-head">
          <span class="add-title">
            <Plus :size="14" :stroke-width="2.2" />
            加一部
          </span>
          <button type="button" class="add-close" aria-label="收起" @click="closeForm">
            <X :size="14" :stroke-width="2" />
          </button>
        </div>

        <div class="add-row">
          <label class="add-field grow">
            <span class="add-label">
              番名
              <span v-if="matchState.loading" class="add-probe">正在查资料库…</span>
            </span>
            <input
              v-model="form.name"
              type="text"
              placeholder="照你记得的写就行"
              autocomplete="off"
              enterkeyhint="next"
              @input="onNameInput"
            />
          </label>
          <label class="add-field">
            <span class="add-label">状态</span>
            <input v-model="form.status" type="text" placeholder="动漫 / 小说" />
          </label>
        </div>

        <!--
          匹配结果：命中就整块显示封面、年份、简介；
          没命中明确说"没找到"，不让用户以为系统在后台默默处理。
        -->
        <div v-if="matchState.hit" class="match-card">
          <img class="match-cover" :src="coverSrc(matchState.hit.entry.cover)" alt="" />
          <div class="match-main">
            <p class="match-name">
              {{ matchState.hit.entry.title }}
              <span class="match-badge">
                {{ matchState.hit.via === 'exact' ? '精确命中' : '相似匹配置信 ' }}
                <template v-if="matchState.hit.via !== 'exact'">
                  {{ Math.round(matchState.hit.score * 100) }}%
                </template>
              </span>
            </p>
            <p class="match-meta">
              <span v-if="matchState.hit.entry.year">{{ matchState.hit.entry.year }}</span>
              <span v-if="matchState.hit.entry.originalTitle">
                {{ matchState.hit.entry.originalTitle }}
              </span>
              <span class="match-lib">资料库已自动填好封面 / 简介</span>
            </p>
            <p v-if="form.summary" class="match-summary">{{ form.summary }}</p>
            <p v-else class="match-summary is-empty">正在取简介…</p>
            <div v-if="matchState.candidates.length > 1" class="match-alts">
              <span>不是这部？</span>
              <button
                v-for="alt in matchState.candidates.slice(1, 4)"
                :key="alt.entry.id"
                type="button"
                class="match-alt"
                @click="chooseHit(alt)"
              >
                {{ alt.entry.title }}
                <small>{{ Math.round(alt.score * 100) }}%</small>
              </button>
            </div>
          </div>
          <button type="button" class="match-clear" title="不使用匹配结果" @click="resetMatch()">
            <X :size="13" />
          </button>
        </div>

        <p v-else-if="matchState.searched && matchState.error" class="match-miss is-error">
          <AlertTriangle :size="14" aria-hidden="true" />
          {{ matchState.error }}
        </p>
        <p v-else-if="matchState.searched" class="match-miss">
          <AlertTriangle :size="14" aria-hidden="true" />
          资料库里没找到这一部。可以
          <button type="button" class="match-link" @click="pickCover">上传一张封面</button>
          ，或者直接加入（封面和简介留空）。
        </p>
        <p v-else class="match-idle">
          输入两个字符以上会查本机资料库（9312 部），自动填封面、简介和年份。
        </p>

        <!-- 封面 / 简介：命中后自动填，也可以手动换或手写 -->
        <div class="add-extra">
          <div class="add-cover">
            <img v-if="form.cover" :src="coverSrc(form.cover)" alt="封面预览" />
            <span v-else class="add-cover-empty">
              <ImageOff :size="16" aria-hidden="true" />
            </span>
            <div class="add-cover-actions">
              <button type="button" class="match-link" :disabled="coverBusy" @click="pickCover">
                <Upload :size="12" aria-hidden="true" />
                {{ coverBusy ? '压缩中…' : form.cover ? '换封面' : '上传封面' }}
              </button>
              <button v-if="form.cover" type="button" class="match-link" @click="clearCover">
                移除
              </button>
            </div>
            <input
              ref="coverInput"
              type="file"
              accept="image/*"
              class="sr-only"
              @change="onCoverChange"
            />
          </div>
          <label class="add-summary">
            <span class="add-label">简介（可留空）</span>
            <textarea
              v-model="form.summary"
              rows="2"
              placeholder="匹配不到时会空着；也可以自己写一句"
              @input="form.summaryTouched = true"
            ></textarea>
          </label>
        </div>

        <div class="add-scores">
          <label v-for="d in DIMENSIONS" :key="d.key" class="add-score">
            <span class="add-label">{{ d.label }}</span>
            <input v-model.number="form[d.key]" type="number" min="0" max="10" step="0.1" />
          </label>
        </div>

        <div class="add-foot">
          <span class="add-preview">
            总分
            <strong>{{ fmtScore(previewScore) }}</strong>
            <span class="add-rank">约第 {{ previewRank }} 名</span>
          </span>
          <p v-if="formError" class="add-error" role="alert">{{ formError }}</p>
          <button v-ripple type="submit" class="add-submit" :disabled="busy">
            {{ busy ? '正在加入…' : '加入榜单' }}
          </button>
        </div>
        <p v-if="storageError" class="add-storage-error" role="alert">
          <AlertTriangle :size="13" aria-hidden="true" />
          {{ storageError }}
        </p>
        <p class="add-hint">
          先查本机资料库：命中就自动填封面和简介；没命中可以上传封面，或直接跳过。
          分数填完自动排好名次。
        </p>
      </form>
    </div>

    <p v-if="error" class="anime-error">{{ error }}</p>
    <div v-if="loading" class="anime-loading">正在读评分表…</div>

    <!-- ── 碎片彩蛋 ───────────────────────────────────── -->
    <AnimeShards v-if="prefs.shards && !loading" :rows="rows" @open="detailRow = $event" />

    <!-- ── 卡片画廊 ───────────────────────────────────── -->
    <AnimeGallery
      v-else-if="!prefs.shards && prefs.view === 'gallery' && view.length"
      :rows="view"
      :rank-of="rankOf"
      :broken-covers="brokenCovers"
      @open="detailRow = $event"
    />

    <!-- ── 时间轴 ─────────────────────────────────────── -->
    <AnimeTimeline
      v-else-if="!prefs.shards && prefs.view === 'timeline' && view.length"
      :rows="view"
      @open="detailRow = $event"
    />

    <!-- ── 列表 ───────────────────────────────────────── -->
    <TransitionGroup
      v-else-if="!prefs.shards && view.length"
      tag="ol"
      name="row"
      class="anime-list"
      :class="{ 'is-refreshing': refreshing }"
      @pointermove="onListMove"
      @pointerleave="onListLeave"
    >
      <li
        v-for="(row, i) in view"
        :key="rowKey(row)"
        class="anime-row"
        :class="{
          'is-new': justAdded === (row.localId ?? row.name),
          'is-treasure': row.taste >= 9,
        }"
        :data-row-key="rowKey(row)"
        :data-row-name="row.name"
        data-fx="row"
        :style="{ '--i': Math.min(i, 24) }"
        @pointerenter="armPeek(row, $event.currentTarget as HTMLElement)"
        @pointerleave="disarmPeek"
        @dblclick="startEdit(row, 'score')"
        @contextmenu="openContext($event, row)"
      >
        <span class="anime-rank" :class="{ top: (rankOf.get(row.name) ?? 99) <= 3 }">
          {{ rankOf.get(row.name) ?? i + 1 }}
        </span>

        <span
          class="anime-cover"
          :class="{ 'is-loading': lookingUp.has(row.localId ?? row.name) }"
          role="button"
          tabindex="0"
          title="点封面速览这部番"
          @click.stop="pinPeek(row, $event.currentTarget as HTMLElement)"
          @keydown.enter.stop="pinPeek(row, $event.currentTarget as HTMLElement)"
        >
          <img
            v-if="row.cover && !brokenCovers.has(row.name)"
            :src="coverSrc(row.cover)"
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

        <span class="anime-main">
          <span class="anime-name">
            {{ row.name }}
            <span v-if="row.local" class="anime-local">本地</span>
            <Star v-if="isFavorite(row)" :size="11" class="row-fav" fill="currentColor" />
          </span>
          <span class="anime-meta">
            <span v-if="row.year" class="anime-year">{{ row.year }}</span>
            <span v-if="watchOf(row)" class="anime-status">{{ watchOf(row) }}</span>
            <span v-if="noteOf(row)" class="anime-note" :title="noteOf(row)">
              <Pencil :size="9" />
              {{ noteOf(row) }}
            </span>
          </span>
        </span>

        <span class="anime-score">
          <input
            v-if="editing?.name === row.name && editing.field === 'score'"
            v-model="editDraft"
            class="edit-input"
            type="number"
            step="0.1"
            @keydown.enter="commitEdit(row)"
            @keydown.esc="cancelEdit"
            @blur="commitEdit(row)"
          />
          <template v-else>
            <span class="anime-score-num">{{ fmtScore(row.score) }}</span>
            <span class="anime-score-track" aria-hidden="true">
              <span class="anime-score-fill" :style="{ width: barWidth(row.score) }" />
            </span>
          </template>
        </span>

        <span class="anime-dims">
          <span
            v-for="d in DIMENSIONS"
            :key="d.key"
            class="anime-dim"
            :data-dim="d.key"
            :style="{ '--lvl': dimLevel(row[d.key]) }"
            :title="`${d.label} ${row[d.key]}（双击编辑）`"
            @dblclick.stop="startEdit(row, d.key)"
          >
            <input
              v-if="editing?.name === row.name && editing.field === d.key"
              v-model="editDraft"
              class="dim-edit"
              type="number"
              step="0.1"
              @keydown.enter="commitEdit(row)"
              @keydown.esc="cancelEdit"
              @blur="commitEdit(row)"
            />
            <template v-else>
              <span class="dim-label">{{ d.label }}</span>
              <span class="dim-val">{{ row[d.key] }}</span>
            </template>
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

        <span v-if="row.local" class="anime-actions">
          <button
            v-if="!row.cover"
            type="button"
            class="row-act"
            :disabled="lookingUp.has(row.localId ?? row.name)"
            title="重查封面"
            @click="retryCover(row)"
          >
            <RotateCw :size="12" />
          </button>
          <button type="button" class="row-act danger" title="删除这条" @click="removeRow(row)">
            <Trash2 :size="12" />
          </button>
        </span>
      </li>
    </TransitionGroup>

    <p v-else-if="!prefs.shards && !loading" class="anime-empty">
      没有符合条件的番。
      <button type="button" class="inline-clear" @click="clearFilters">清空筛选</button>
    </p>

    <!-- 滚动水印：只在列表视图里有意义 -->
    <Transition name="wm">
      <div
        v-if="watermarkVisible && view.length && !prefs.shards && prefs.view === 'list'"
        class="anime-watermark"
        aria-hidden="true"
      >
        <span class="wm-mark">现在看到</span>
        <strong class="wm-pos">#{{ currentPos }}</strong>
        <span class="wm-sep">/</span>
        <span class="wm-total">{{ totalCount }} 部</span>
      </div>
    </Transition>

    <!-- 右键菜单：Teleport 到 body 避免被容器裁切 -->
    <Teleport to="body">
      <div
        v-if="contextMenu"
        class="context-menu"
        :style="{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }"
        @click.stop
      >
        <button type="button" @click="contextMark('未看')">标为未看</button>
        <button type="button" @click="contextMark('未完')">标为未完</button>
        <button type="button" @click="contextMark('忘了')">标为忘了</button>
        <button type="button" @click="contextFavorite">
          <Star :size="11" />
          {{ getMark(contextMenu.name).favorite ? '取消收藏' : '收藏' }}
        </button>
      </div>
    </Teleport>

    <AnimeDetail
      :row="detailRow"
      :all-rows="rows"
      :broken-covers="brokenCovers"
      @close="detailRow = null"
    />

    <AnimePeek
      :row="peekRow"
      :all-rows="rows"
      :broken-covers="brokenCovers"
      :x="peekPos.x"
      :y="peekPos.y"
      :pinned="peekPinned"
      @close="closePeek"
    />

    <!-- ── 导出 ───────────────────────────────────────── -->
    <div class="anime-export">
      <p class="export-note">
        新增的 {{ extra.length }} 条和你的标记都存在这台电脑的浏览器里。想让所有人看到，导出
        主数据补丁（本地新增 + 改过的分数），放到
        <code>raw/anime/anime-patch.json</code>
        再跑
        <code>npm run anime:patch</code>
        合并进年表主数据。教程见
        <code>docs/anime-pipeline.md</code>
        。
      </p>
      <div class="export-actions">
        <AnimePoster :rows="rows" />
        <button
          v-ink
          v-magnetic
          type="button"
          class="export-btn"
          :disabled="!rows.length"
          @click="exportJson"
        >
          <InkFrame :radius="9" />
          <FileDown :size="14" :stroke-width="2" />
          导出主数据补丁
        </button>
      </div>
    </div>

    <!--
      加入结果提示。
      用 Teleport 挂到 body：列表很长，提示必须固定可见；
      手机上它出现在底部 Dock 上方，不挡导航。
    -->
    <Teleport to="body">
      <Transition name="add-notice">
        <div v-if="notice" class="add-notice" :class="`is-${notice.kind}`" role="status">
          <Check v-if="notice.kind === 'ok'" :size="15" aria-hidden="true" />
          <AlertTriangle v-else :size="15" aria-hidden="true" />
          <span class="add-notice-text">{{ notice.text }}</span>
          <button v-if="notice.label" type="button" class="add-notice-action" @click="runNotice">
            <Eye :size="12" aria-hidden="true" />
            {{ notice.label }}
          </button>
          <button
            type="button"
            class="add-notice-close"
            aria-label="关闭提示"
            @click="notice = null"
          >
            <X :size="13" />
          </button>
        </div>
      </Transition>
    </Teleport>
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

/* ── 标题匹配 / 手动封面 ────────────────────────────────── */

.add-probe {
  margin-left: 6px;
  font-family: var(--font-body);
  font-size: 10px;
  letter-spacing: 0;
  color: var(--accent);
  animation: probe-pulse 1.2s var(--ease-in-out) infinite;
}

@keyframes probe-pulse {
  50% {
    opacity: 0.35;
  }
}

.match-card {
  position: relative;
  display: grid;
  grid-template-columns: 54px minmax(0, 1fr) 28px;
  gap: 12px;
  padding: 10px 12px;
  border-radius: var(--r-input);
  border: 1px solid color-mix(in srgb, var(--accent) 35%, var(--line));
  background: color-mix(in srgb, var(--accent) 5%, var(--surface));
}

.match-cover {
  width: 54px;
  height: 76px;
  border-radius: 6px;
  object-fit: cover;
  background: var(--bg-soft);
}

.match-main {
  min-width: 0;
}

.match-name {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}

.match-badge {
  padding: 1px 7px;
  border-radius: var(--r-pill);
  background: var(--accent-soft);
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 400;
}

.match-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin-top: 3px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
}

.match-lib {
  color: var(--accent);
}

.match-summary {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.match-summary.is-empty {
  opacity: 0.6;
  font-style: italic;
}

.match-alts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 7px;
  font-size: 10.5px;
  color: var(--ink-soft);
}

.match-alt {
  padding: 2px 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 10.5px;
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.match-alt:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.match-alt small {
  margin-left: 4px;
  opacity: 0.6;
}

.match-clear {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  color: var(--ink-soft);
}

.match-clear:hover {
  color: var(--accent);
}

.match-miss,
.match-idle {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 11px;
  border-radius: var(--r-input);
  border: 1px dashed var(--line);
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--ink-soft);
}

.match-miss {
  color: var(--warn, #a06a12);
  border-color: color-mix(in srgb, var(--warn, #a06a12) 34%, var(--line));
}

.match-miss.is-error {
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 34%, var(--line));
}

.match-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--r-pill);
  border: 1px solid color-mix(in srgb, var(--accent) 40%, var(--line));
  background: transparent;
  color: var(--accent);
  font-size: 11px;
  transition:
    background-color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out);
}

.match-link:hover {
  background: var(--accent-soft);
  border-color: var(--accent);
}

.match-link:disabled {
  opacity: 0.5;
  cursor: default;
}

.add-extra {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: 12px;
  align-items: start;
}

.add-cover {
  display: grid;
  gap: 5px;
  justify-items: start;
}

.add-cover img,
.add-cover-empty {
  width: 72px;
  height: 100px;
  border-radius: 6px;
  object-fit: cover;
  background: var(--bg-soft);
  border: 1px solid var(--line);
}

.add-cover-empty {
  display: grid;
  place-items: center;
  color: var(--ink-soft);
  opacity: 0.6;
}

.add-cover-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.add-summary {
  display: grid;
  gap: 5px;
}

.add-summary textarea {
  width: 100%;
  resize: vertical;
  min-height: 66px;
  padding: 8px 10px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  font: inherit;
  font-size: 12.5px;
  line-height: 1.7;
  outline: none;
}

.add-summary textarea:focus {
  border-color: var(--accent);
}

.add-storage-error {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 8px 11px;
  border-radius: var(--r-input);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11.5px;
  line-height: 1.7;
}

@media (max-width: 639px) {
  .add-extra {
    grid-template-columns: 1fr;
  }

  .add-cover {
    grid-auto-flow: column;
    align-items: center;
    justify-items: start;
  }

  .add-cover img,
  .add-cover-empty {
    width: 52px;
    height: 72px;
    grid-row: span 2;
  }
}

/* ── 加入结果提示（Teleport 到 body）────────────────────── */

.add-notice {
  position: fixed;
  left: 50%;
  bottom: calc(24px + env(safe-area-inset-bottom));
  z-index: calc(var(--z-nav) + 2);
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: min(92vw, 560px);
  padding: 10px 12px 10px 14px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  backdrop-filter: blur(10px);
  box-shadow: var(--shadow-lift);
  color: var(--ink);
  font-size: 12.5px;
  translate: -50% 0;
}

.add-notice.is-ok {
  border-color: color-mix(in srgb, var(--ok, #2f7d4f) 46%, var(--line));
  color: var(--ok, #2f7d4f);
}

.add-notice.is-warn {
  border-color: color-mix(in srgb, var(--warn, #a06a12) 46%, var(--line));
  color: var(--warn, #a06a12);
}

.add-notice.is-err {
  border-color: var(--accent);
  color: var(--accent);
}

.add-notice-text {
  flex: 1;
  min-width: 0;
  line-height: 1.55;
}

.add-notice-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  padding: 4px 10px;
  border-radius: var(--r-pill);
  border: 1px solid currentColor;
  background: transparent;
  color: inherit;
  font-size: 11px;
  white-space: nowrap;
}

.add-notice-close {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  color: var(--ink-soft);
}

.add-notice-close:hover {
  color: var(--accent);
}

.add-notice-enter-active,
.add-notice-leave-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}

.add-notice-enter-from,
.add-notice-leave-to {
  opacity: 0;
  transform: translateY(10px);
}

/* 手机上让开底部 Dock，别压住导航 */
@media (max-width: 767px) {
  .add-notice {
    bottom: calc(84px + env(safe-area-inset-bottom));
    width: calc(100vw - 24px);
    border-radius: var(--r-card);
  }
}

[data-motion='off'] .add-notice-enter-active,
[data-motion='off'] .add-notice-leave-active,
[data-motion='off'] .add-probe {
  transition: none;
  animation: none;
}

/* 点「查看这一条」后，目标行闪两下 */
.anime-row.is-found {
  animation: found-flash 1.2s var(--ease-out) 2;
}

@keyframes found-flash {
  0%,
  100% {
    background: transparent;
  }
  40% {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
  }
}

[data-motion='off'] .anime-row.is-found {
  animation: none;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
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

/* ══ 新增：视图切换 / 筛选面板 / 微交互 ═════════════════════ */

/* ── 视图切换 ─────────────────────────────────────────────── */
.view-switch {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
}

.view-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: var(--r-pill);
  color: var(--ink-soft);
  font-size: 12px;
  transition:
    color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.view-btn:hover {
  color: var(--ink);
  background: var(--bg-soft);
}

.view-btn.active {
  color: var(--accent-ink);
  background: var(--accent);
}

@media (max-width: 639px) {
  .view-btn span {
    display: none;
  }
  .view-btn {
    padding: 5px 8px;
  }
}

.filter-toggle,
.shard-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 12px;
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.filter-toggle:hover,
.shard-toggle:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.filter-toggle.active,
.shard-toggle.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.filter-badge {
  display: grid;
  place-items: center;
  min-width: 16px;
  height: 16px;
  padding: 0 3px;
  border-radius: 8px;
  background: var(--accent);
  color: var(--accent-ink);
  font-family: var(--font-mono);
  font-size: 9px;
}

.filter-chev {
  transition: transform var(--t-fast) var(--ease-out);
}

.filter-chev.open {
  transform: rotate(180deg);
}

/* ── 筛选面板 ─────────────────────────────────────────────── */
.filter-panel {
  display: grid;
  gap: 12px;
  padding: 16px 18px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow);
}

.panel-enter-active,
.panel-leave-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}

.panel-enter-from,
.panel-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

.filter-row {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr);
  align-items: center;
  gap: 12px;
}

.filter-label {
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.06em;
  color: var(--ink-soft);
}

.filter-options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.filter-chip {
  padding: 4px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink-soft);
  font-size: 11.5px;
  transition: all var(--t-fast) var(--ease-out);
}

.filter-chip:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.filter-chip.medium.active {
  border-color: var(--medium);
  background: color-mix(in srgb, var(--medium) 16%, transparent);
  color: var(--medium);
}

.filter-chip.watch.active,
.filter-chip.fav.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.filter-chip.fav {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.range-options {
  gap: 8px;
}

.range-options input[type='range'] {
  width: 120px;
  accent-color: var(--accent);
}

.range-value {
  min-width: 38px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.range-sep {
  color: var(--line);
}

.filter-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
  font-size: 12px;
  color: var(--ink-soft);
}

.filter-foot strong {
  font-family: var(--font-mono);
  color: var(--accent);
}

.clear-btn {
  padding: 4px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  font-size: 11px;
  color: var(--ink-soft);
}

.clear-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.inline-clear {
  margin-left: 6px;
  color: var(--accent);
  text-decoration: underline;
}

@media (max-width: 639px) {
  .filter-row {
    grid-template-columns: 1fr;
    gap: 5px;
  }
  .range-options input[type='range'] {
    width: 90px;
  }
}

/* ── 高分藏品呼吸 + 收藏星 + 备注 ────────────────────────── */
.anime-row.is-treasure::before {
  background: var(--bg-soft);
}

.anime-row.is-treasure .anime-score-num {
  position: relative;
}

.anime-row.is-treasure .anime-score-num::after {
  content: '';
  position: absolute;
  inset: -4px -6px;
  border-radius: var(--r-pill);
  box-shadow: 0 0 10px color-mix(in srgb, var(--accent) 45%, transparent);
  animation: treasure-pulse 3s var(--ease-in-out) infinite;
  pointer-events: none;
}

@keyframes treasure-pulse {
  0%,
  100% {
    opacity: 0.25;
  }
  50% {
    opacity: 1;
  }
}

.row-fav {
  color: var(--accent);
  vertical-align: -1px;
  margin-left: 4px;
}

.anime-note {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--accent);
  opacity: 0.85;
}

/* ── 行内编辑 ─────────────────────────────────────────────── */
.edit-input,
.dim-edit {
  width: 100%;
  padding: 2px 5px;
  border-radius: 5px;
  border: 1px solid var(--accent);
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 12px;
  outline: none;
}

.dim-edit {
  width: 36px;
  text-align: center;
  font-size: 10px;
}

/* ── 右键菜单 ─────────────────────────────────────────────── */
.context-menu {
  position: fixed;
  z-index: var(--z-tip);
  display: grid;
  min-width: 130px;
  padding: 5px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-lift);
}

.context-menu button {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 7px;
  text-align: left;
  font-size: 12px;
  color: var(--ink-soft);
}

.context-menu button:hover {
  background: var(--accent-soft);
  color: var(--accent);
}

/* ── 导出 ─────────────────────────────────────────────────── */
.export-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-left: auto;
}

@media (prefers-reduced-motion: reduce) {
  .anime-row.is-treasure .anime-score-num::after {
    animation: none;
    opacity: 0.6;
  }
  .panel-enter-active,
  .panel-leave-active {
    transition: none;
  }
}

[data-motion='off'] .anime-row.is-treasure .anime-score-num::after {
  animation: none;
  opacity: 0.6;
}
</style>
