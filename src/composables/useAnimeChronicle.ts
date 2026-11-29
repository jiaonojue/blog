/**
 * 动漫年表的数据加载层 —— 全站唯一一个"分片 + 内存缓存"的 fetch 入口。
 *
 * 【性能契约（docs/anime-data-rules.md / 年表验收标准）】
 *   - 首次进入年表页只拉 index.json + latest.json，绝不拉全库
 *   - 点某一年 → 拉 years/{year}.json；"显示全部"/搜索 → 拉 browse.json（全库卡片摘要，几百 KB）
 *   - 同一片片在一次页面会话里只 fetch 一次：Promise 存模块级 Map，
 *     失败时清掉，滚回来还能重试（和 useAnimeList 同一套约定）
 *   - 单部作品详情 items/{id}.json 同样缓存——文章卡片引用也走这里
 *
 * 【为什么不用 localStorage 存这些】
 *   数据随主数据更新，缓存太久会显示旧封面旧译名；内存缓存
 *   生命周期 = 页面会话，正好匹配"一次访问内不重复请求"的需求。
 */
import { site } from '@/data/site.config'
import type { AnimeCard, AnimeIndex, AnimeItem } from '@/types/anime'

function withBase(path: string): string {
  const base = site.base.endsWith('/') ? site.base.slice(0, -1) : site.base
  return `${base}${path.startsWith('/') ? path : `/${path}`}`
}

/** 通用"单例 Promise"缓存：成功锁定，失败清空以便重试 */
function singleton<T>(
  store: Map<string, Promise<T>>,
  key: string,
  make: () => Promise<T>,
): Promise<T> {
  const cached = store.get(key)
  if (cached) return cached
  const p = make().catch((err: unknown) => {
    store.delete(key)
    throw err
  })
  store.set(key, p)
  return p
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
  return res.json() as Promise<T>
}

/* ── index / latest ─────────────────────────────────────── */

const metaStore = new Map<string, Promise<unknown>>()

export function loadAnimeIndex(): Promise<AnimeIndex> {
  return singleton(metaStore as Map<string, Promise<AnimeIndex>>, 'index', () =>
    getJson<AnimeIndex>(withBase('/data/anime/index.json')),
  )
}

export function loadLatest(): Promise<AnimeCard[]> {
  return singleton(metaStore as Map<string, Promise<AnimeCard[]>>, 'latest', () =>
    getJson<AnimeCard[]>(withBase('/data/anime/latest.json')),
  )
}

/* ── 按年份 ─────────────────────────────────────────────── */

const yearStore = new Map<string, Promise<AnimeCard[]>>()

export function loadYear(year: number): Promise<AnimeCard[]> {
  return singleton(yearStore, String(year), () =>
    getJson<AnimeCard[]>(withBase(`/data/anime/years/${year}.json`)).catch(() => {
      // 没有作品的年份没有对应文件：空数组，不是错误
      return [] as AnimeCard[]
    }),
  )
}

/* ── 全库卡片摘要（显示全部 / 搜索 / 类型筛选）───────────── */

const browseStore = new Map<string, Promise<AnimeCard[]>>()

/**
 * 全库卡片摘要（不含 introduction / ratings 明细，几百 KB）。
 * 只在用户明确点了"显示全部"、搜索或类型筛选时才拉——
 * 首屏永远不碰这个文件。
 */
export function loadBrowse(): Promise<AnimeCard[]> {
  return singleton(browseStore, 'browse', () =>
    getJson<AnimeCard[]>(withBase('/data/anime/browse.json')),
  )
}

/* ── 单部作品详情 ───────────────────────────────────────── */

const itemStore = new Map<string, Promise<AnimeItem>>()

export function loadAnimeItem(id: string): Promise<AnimeItem> {
  return singleton(itemStore, id, () =>
    getJson<AnimeItem>(withBase(`/data/anime/items/${id}.json`)),
  )
}

/** 文章引用一批作品卡片时的批量入口（详情字段按 id 并发拉，天然去重） */
export function loadAnimeCards(ids: string[]): Promise<AnimeCard[]> {
  return Promise.all(ids.map((id) => loadAnimeItem(id).then((it) => it as AnimeCard)))
}

/* ── 分数显示 ───────────────────────────────────────────── */

/**
 * score 是"权重 × 1000"的加权和（权重和 1.8，满分 18000），
 * 换算十分制的口径与评分表保持一致。
 */
export function scoreTo10(score: number): number {
  return Math.round((score / 1800) * 10) / 10
}
