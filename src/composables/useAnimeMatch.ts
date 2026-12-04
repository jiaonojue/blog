/**
 * 资料库匹配的浏览器侧封装 —— 懒加载索引、查作品、取简介。
 *
 * 【为什么索引要懒加载】
 *   match-index.json 有 9312 条（minified 约 0.8MB，gzip 后约 0.5MB）。
 *   访客只是来看看评分表，不该为"加一部"付出这份流量。
 *   只有点开「加一部」、并且输入了两个以上字符时才真正 fetch。
 *
 * 【为什么匹配到之后还要再请求一次】
 *   索引里只放标题/别名/年份，不放简介（9312 段长文本会把文件撑到 4MB+）。
 *   命中后按 id 取 items/{id}.json，单条几 KB，拿到完整简介与封面。
 *   结果按 id 缓存，连续输入同一部作品不会重复请求。
 */
import { ref } from 'vue'
import {
  createAnimeMatcher,
  type MatchHit,
  type MatchIndexTuple,
  type MatchOptions,
} from '@/lib/anime-match.mjs'
import { withBase } from '@/composables/useAnimeLibrary'

interface MatchIndexFile {
  version: number
  generatedAt: string
  /** [id, 中文名, 原名, 别名[], 年份]——元组格式直接喂给匹配器，由它自己还原 */
  items: MatchIndexTuple[]
}

export interface AnimeDetail {
  summary: string
  introduction: string
  cover: string
  year: number | null
  aliases: string[]
  anilistId: number | null
}

/** idle / loading / ready / error，界面按这个显示"正在载入资料库" */
export const matchIndexStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
export const matchIndexError = ref('')

let matcher: ((query: string, options?: MatchOptions) => MatchHit[]) | null = null
let pending: Promise<void> | null = null
const detailCache = new Map<string, AnimeDetail>()

/** 加载并建索引。重复调用共享同一个 Promise。 */
export function loadAnimeMatcher(): Promise<void> {
  if (matcher) return Promise.resolve()
  if (pending) return pending
  matchIndexStatus.value = 'loading'
  matchIndexError.value = ''
  pending = (async () => {
    try {
      const res = await fetch(withBase('/data/anime/match-index.json'))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as MatchIndexFile
      if (!Array.isArray(data.items)) throw new Error('索引格式不对')
      matcher = createAnimeMatcher(data.items)
      matchIndexStatus.value = 'ready'
    } catch (err) {
      matchIndexStatus.value = 'error'
      matchIndexError.value = err instanceof Error ? err.message : String(err)
    } finally {
      pending = null
    }
  })()
  return pending
}

/** 同步查询；索引没准备好时返回空数组（调用方先 await loadAnimeMatcher） */
export function matchAnime(query: string, options?: MatchOptions): MatchHit[] {
  if (!matcher) return []
  return matcher(query, options)
}

/** 取单条作品的完整资料；失败返回 null，不抛错打断新增流程 */
export async function fetchAnimeDetail(id: string): Promise<AnimeDetail | null> {
  const cached = detailCache.get(id)
  if (cached) return cached
  try {
    const res = await fetch(withBase(`/data/anime/items/${encodeURIComponent(id)}.json`))
    if (!res.ok) return null
    const it = (await res.json()) as Record<string, unknown>
    const detail: AnimeDetail = {
      summary: typeof it.summary === 'string' ? it.summary : '',
      introduction: typeof it.introduction === 'string' ? it.introduction : '',
      cover: typeof it.cover === 'string' ? it.cover : `/images/anime/${id}.webp`,
      year: typeof it.year === 'number' ? it.year : null,
      aliases: Array.isArray(it.aliases)
        ? it.aliases.filter((a): a is string => typeof a === 'string')
        : [],
      anilistId:
        it.legacy &&
        typeof it.legacy === 'object' &&
        typeof (it.legacy as { anilistId?: unknown }).anilistId === 'number'
          ? (it.legacy as { anilistId: number }).anilistId
          : null,
    }
    detailCache.set(id, detail)
    return detail
  } catch {
    return null
  }
}
