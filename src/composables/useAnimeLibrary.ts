/**
 * 番剧数据层的共享工具 —— 分数、媒介、观看状态、本地叠加层、偏好记忆。
 *
 * 【为什么要单独一层】
 *   同一份 anime.json 现在被三处使用：首页抽签 / 猜番 / 十佳（useAnimeList）、
 *   工具箱的评分表（AnimeTable）、以及新加的统计看板与画廊。
 *   以前每处各写一遍七项权重和颜色映射，改一个权重就要翻四个文件。
 *   这里把它们收在一处，任何视图都从同一份数据算同一个结果。
 *
 * 【零运行时依赖】
 *   全是纯函数 + localStorage 读写，不引入 Chart.js 之类。
 *   图表和海报都在组件里用手写 SVG / canvas 完成。
 */
import { ref } from 'vue'
import { site } from '@/data/site.config'

/* ── 类型 ─────────────────────────────────────────────────── */

export interface AnimeRow {
  /** 主数据里的稳定 id（items/{id}.json 的文件名）。本地新增的条目没有 */
  id?: string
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
  anilistId?: number
  /** 本地新增 / 本地修改过的条目，导出主数据补丁时会带上 */
  local?: boolean
  /** 本地条目的稳定 id：同毫秒连续添加也不会撞，替换/删除都按它找 */
  localId?: string
  /** 匹配到的资料库作品 id（不是本地条目自己的 id，导出时不会混进主数据） */
  libraryId?: string
  /** 匹配到的简介（主数据里的 summary） */
  summary?: string
  /** 主数据的别名，参与去重与搜索 */
  aliases?: string[]
  /** 自动匹配的置信度 0~1，仅用于界面说明 */
  matchScore?: number
}

/** 底表 status 里不属于"媒介"的那几种观看状态 */
export type WatchStatus = '未看' | '未完' | '忘了' | '收藏' | '云'

/** 新加的三类本地标记，全部走叠加层，不改 anime.json 原始字段 */
export interface AnimeMarks {
  /** 观看状态覆盖；空字符串表示沿用底表 status 里的那部分 */
  watch?: WatchStatus | ''
  /** 收藏（星标）——本次需求里和 watch 分开的一个独立标记 */
  favorite?: boolean
  /** 一句话备注，双击备注格编辑 */
  note?: string
  /** 七项分数的覆盖（底表条目双击编辑时写这里，不动原始 json） */
  scores?: Partial<Record<DimKey, number>>
  /** 总分覆盖：和 scores 一起用，导出时合并 */
  scoreOverride?: number
}

export type MarkMap = Record<string, AnimeMarks>

/* ── 七项权重 ────────────────────────────────────────────── */

/**
 * 和原 Excel 表一致：画面 .24 · 音效 .12 · 角色 .11 · 逻辑 .13 ·
 * 主旨 .45 · 喜好 .30 · 情节 .45，乘 1000 得总分。
 * 权重总和 1.8，所以满分上限比 10000 高。
 */
export const SCORE_WEIGHTS = {
  art: 0.24,
  sound: 0.12,
  char: 0.11,
  logic: 0.13,
  theme: 0.45,
  taste: 0.3,
  plot: 0.45,
} as const

export const DIMENSIONS = [
  { key: 'art', label: '画面' },
  { key: 'sound', label: '音效' },
  { key: 'char', label: '角色' },
  { key: 'logic', label: '逻辑' },
  { key: 'plot', label: '情节' },
  { key: 'theme', label: '主旨' },
  { key: 'taste', label: '喜好' },
] as const

/** 雷达图只用六维：把「喜好」留作单独的心头好标记，不画进形状 */
export const RADAR_DIMENSIONS = DIMENSIONS.filter((d) => d.key !== 'taste')

export type DimKey = (typeof DIMENSIONS)[number]['key']

export function computeScore(r: Record<DimKey, number>): number {
  return (
    (r.art * SCORE_WEIGHTS.art +
      r.sound * SCORE_WEIGHTS.sound +
      r.char * SCORE_WEIGHTS.char +
      r.logic * SCORE_WEIGHTS.logic +
      r.theme * SCORE_WEIGHTS.theme +
      r.taste * SCORE_WEIGHTS.taste +
      r.plot * SCORE_WEIGHTS.plot) *
    1000
  )
}

export function clampScore(v: unknown): number {
  const n = Number(v)
  if (!Number.isFinite(n)) return 0
  return Math.min(10, Math.max(0, Math.round(n * 10) / 10))
}

/* ── 媒介 / 观看状态 ────────────────────────────────────── */

/**
 * 底表 status 是复合字段，媒介和观看状态混在一起：
 *   "动漫" / "动漫+小说" / "未完" / "忘了" / "未看" / "云" / "" …
 * 拆出媒介时只认前缀里出现的关键词；观看状态则是"非媒介"的那一截。
 */
const MEDIA_KEYS = ['动漫', '小说', '游戏', '漫画'] as const
export type Medium = (typeof MEDIA_KEYS)[number]

const MEDIA_COLORS: Record<Medium, string> = {
  // 媒介色是固定的语义色，不随主题变 —— 它要像藏品标签上的色纸
  动漫: '#ff5c8a',
  小说: '#6aa9ff',
  游戏: '#b98bff',
  漫画: '#ffab5c',
}

/** 从复合 status 里解析出所有媒介 */
export function mediaOf(status: string): Medium[] {
  const found = MEDIA_KEYS.filter((k) => status.includes(k))
  // "未完小说" 这种也含小说，照样算
  return found.length ? found : []
}

/** 媒介对应的固定色相，给 badge 和时间轴色块用 */
export function mediumColor(m: Medium): string {
  return MEDIA_COLORS[m]
}

/** 底表里自带的观看状态（不含媒介关键词的那些词） */
export function baseWatchOf(status: string): string {
  const words = ['未看', '未完', '忘了', '云']
  for (const w of words) if (status.includes(w)) return w
  return ''
}

/* ── 本地叠加层 ─────────────────────────────────────────── */

const MARKS_KEY = 'anime:marks:v1'

function loadMarks(): MarkMap {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(MARKS_KEY)
    if (!raw) return {}
    const obj = JSON.parse(raw) as unknown
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? (obj as MarkMap) : {}
  } catch {
    return {}
  }
}

/** 全站共享的一份标记：组件里只读它，改动统一走 setMark */
export const marks = ref<MarkMap>(loadMarks())

function persistMarks(): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(MARKS_KEY, JSON.stringify(marks.value))
  } catch {
    /* 隐私模式写不进去：本次会话里仍然有效 */
  }
}

export function getMark(name: string): AnimeMarks {
  return marks.value[name] ?? {}
}

export function setMark(name: string, patch: Partial<AnimeMarks>): void {
  marks.value = {
    ...marks.value,
    [name]: { ...getMark(name), ...patch },
  }
  persistMarks()
}

/** 最终生效的观看状态：本地覆盖优先，其次底表 */
export function watchOf(row: AnimeRow): string {
  const local = getMark(row.name).watch
  if (local) return local
  return baseWatchOf(row.status)
}

export function isFavorite(row: AnimeRow): boolean {
  return getMark(row.name).favorite === true
}

export function noteOf(row: AnimeRow): string {
  return getMark(row.name).note ?? ''
}

/**
 * 把本地覆盖层套到底表行上，得到"当前真正显示的那一行"。
 * 只改分数相关字段，其余（封面 / 年份 / 名字）保持底表原样。
 * 每次 marks 变化都会重新计算，所以编辑后列表立刻按新分数重排。
 */
export function applyMarks(row: AnimeRow, markMap: MarkMap): AnimeRow {
  const m = markMap[row.name]
  if (!m?.scores && m?.scoreOverride === undefined) return row
  const next: AnimeRow = { ...row, ...m.scores }
  next.score = m.scoreOverride ?? computeScore(next)
  return next
}

/* ── 视图 / 筛选偏好 ────────────────────────────────────── */

export type AnimeViewMode = 'list' | 'gallery' | 'timeline'
export type AnimeSortKey = 'score' | 'year' | 'name'

export interface AnimePrefs {
  view: AnimeViewMode
  sort: AnimeSortKey
  /** 选中的媒介（空数组 = 全部） */
  media: Medium[]
  /** 选中的观看状态（空数组 = 全部） */
  watch: string[]
  /** 只看收藏 */
  favoriteOnly: boolean
  /** 年份区间（null = 不限） */
  yearFrom: number | null
  yearTo: number | null
  /** 喜好分区间（0~10，默认不限） */
  tasteFrom: number
  tasteTo: number
  /** 筛选面板是否展开 */
  filterOpen: boolean
  /** 碎片彩蛋是否开启 */
  shards: boolean
}

const PREFS_KEY = 'anime:prefs:v1'

export const DEFAULT_PREFS: AnimePrefs = {
  view: 'list',
  sort: 'score',
  media: [],
  watch: [],
  favoriteOnly: false,
  yearFrom: null,
  yearTo: null,
  tasteFrom: 0,
  tasteTo: 10,
  filterOpen: false,
  shards: false,
}

/** SSR 阶段没有 localStorage，直接给默认值，避免水合不一致 */

function loadPrefs(): AnimePrefs {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_PREFS }
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return { ...DEFAULT_PREFS }
    const saved = JSON.parse(raw) as Partial<AnimePrefs>
    return { ...DEFAULT_PREFS, ...saved }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

/** 组件 mounted 后从这里取；不要用模块级 localStorage 读值参与首屏渲染 */
export function loadAnimePrefs(): AnimePrefs {
  return loadPrefs()
}

export function saveAnimePrefs(p: AnimePrefs): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p))
  } catch {
    /* 忽略 */
  }
}

/* ── 工具箱最近使用 ────────────────────────────────────── */

const RECENT_KEY = 'tools:recent:v1'

export function loadRecentTools(): string[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    if (!raw) return []
    const list: unknown = JSON.parse(raw)
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function touchTool(key: string): string[] {
  const next = [key, ...loadRecentTools().filter((k) => k !== key)].slice(0, 4)
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next))
    } catch {
      /* 忽略 */
    }
  }
  return next
}

/* ── 路径 ───────────────────────────────────────────────── */

/** 和 useContent.withBase 一样，但不把整份文章索引拖进来 */
export function withBase(path: string): string {
  const base = site.base.endsWith('/') ? site.base.slice(0, -1) : site.base
  return `${base}${path.startsWith('/') ? path : `/${path}`}`
}

/** 全表按分数排序后的名次映射 —— 筛选不影响名次 */
export function rankMap(rows: AnimeRow[]): Map<string, number> {
  const sorted = [...rows].sort((a, b) => b.score - a.score)
  return new Map(sorted.map((r, i) => [r.name, i + 1]))
}
