/**
 * 本地追番清单 & Kazumi 同款 Bangumi v0 双向同步（B4）。
 *
 * 【隐私与安全约定】
 *   - Bangumi Access Token（在 https://next.bgm.tv/demo/access-token 生成）
 *     仅存于访客自己浏览器的 localStorage（site:bangumi:config:v1），绝不写入仓库、
 *     绝不经由第三方中转服务器；请求直接发往 api.bgm.tv（或用户自填的镜像地址）。
 *   - Bangumi v0 API 原生开放 CORS（Access-Control-Allow-Origin: * + Authorization），
 *     纯静态 GitHub Pages 即可完成鉴权、拉取收藏与回推进度。
 */
import { computed, ref } from 'vue'
import { withBase } from '@/composables/useContent'
import { unlockStamp } from '@/composables/useStampBook'

/** Bangumi 收藏状态枚举：1 想看 / 2 看过 / 3 在看 / 4 搁置 / 5 抛弃 */
export type WatchType = 1 | 2 | 3 | 4 | 5

export const WATCH_TYPES: readonly { type: WatchType; label: string; short: string }[] = [
  { type: 3, label: '在看', short: '在看' },
  { type: 1, label: '想看', short: '想看' },
  { type: 2, label: '看过', short: '看过' },
  { type: 4, label: '搁置', short: '搁置' },
  { type: 5, label: '抛弃', short: '抛弃' },
] as const

export function watchTypeLabel(type: WatchType): string {
  return WATCH_TYPES.find((x) => x.type === type)?.label ?? '在看'
}

export interface WatchEntry {
  /** 稳定主键：优先站内 anime id，站内未收录则用 bgm:<subject_id> */
  key: string
  id?: string
  bgmId?: number
  title: string
  originalTitle?: string
  cover?: string
  year?: number
  type: WatchType
  epStatus: number
  totalEps?: number
  rate?: number
  comment?: string
  updatedAt: number
  syncedAt?: number
}

export interface BangumiUser {
  id: number
  username: string
  nickname: string
  avatar?: string
}

export interface BangumiConfig {
  token: string
  apiBase: string
  autoSync: boolean
  user: BangumiUser | null
}

interface BgmMapPayload {
  count: number
  byId: Record<string, number>
  byBgm: Record<string, string>
}

const WATCHLIST_KEY = 'site:anime:watchlist:v1'
const CONFIG_KEY = 'site:bangumi:config:v1'
const RESOLVED_KEY = 'site:bangumi:resolved-ids:v1'
const DEFAULT_API_BASE = 'https://api.bgm.tv'

/* ── 单例响应式状态（客户端懒初始化，避免 SSR 水合不一致） ── */

const watchlistMap = ref<Record<string, WatchEntry>>({})
const config = ref<BangumiConfig>({
  token: '',
  apiBase: DEFAULT_API_BASE,
  autoSync: true,
  user: null,
})
const syncBusy = ref(false)
const syncMessage = ref('')
const syncError = ref('')
let initialized = false

function hydrate(): void {
  if (initialized || typeof window === 'undefined') return
  initialized = true
  try {
    const rawList = localStorage.getItem(WATCHLIST_KEY)
    if (rawList) {
      const parsed = JSON.parse(rawList) as Record<string, WatchEntry>
      if (parsed && typeof parsed === 'object') watchlistMap.value = parsed
    }
  } catch {
    /* ignore */
  }
  try {
    const rawCfg = localStorage.getItem(CONFIG_KEY)
    if (rawCfg) {
      const parsed = JSON.parse(rawCfg) as Partial<BangumiConfig>
      config.value = {
        token: typeof parsed.token === 'string' ? parsed.token : '',
        apiBase:
          typeof parsed.apiBase === 'string' && parsed.apiBase.trim()
            ? parsed.apiBase.trim().replace(/\/+$/, '')
            : DEFAULT_API_BASE,
        autoSync: parsed.autoSync !== false,
        user: parsed.user ?? null,
      }
    }
  } catch {
    /* ignore */
  }
}

function persistList(): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(WATCHLIST_KEY, JSON.stringify(watchlistMap.value))
  } catch {
    /* ignore */
  }
}

function persistConfig(): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config.value))
  } catch {
    /* ignore */
  }
}

function loadResolvedCache(): Record<string, number> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(RESOLVED_KEY)
    return raw ? (JSON.parse(raw) as Record<string, number>) : {}
  } catch {
    return {}
  }
}

function saveResolvedId(animeId: string, bgmId: number): void {
  if (typeof window === 'undefined') return
  try {
    const map = loadResolvedCache()
    map[animeId] = bgmId
    localStorage.setItem(RESOLVED_KEY, JSON.stringify(map))
  } catch {
    /* ignore */
  }
}

/* ── bgm-map.json 懒加载缓存 ──────────────────────────────── */

let bgmMapPromise: Promise<BgmMapPayload> | null = null

export function loadBgmMap(): Promise<BgmMapPayload> {
  if (bgmMapPromise) return bgmMapPromise
  bgmMapPromise = (async () => {
    if (import.meta.env.DEV) {
      try {
        const devRes = await fetch('/__dev_data__/anime/bgm-map.json')
        if (devRes.ok) return (await devRes.json()) as BgmMapPayload
      } catch {
        /* fallback */
      }
    }
    const res = await fetch(withBase('/data/anime/bgm-map.json'))
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as BgmMapPayload
  })().catch(() => {
    bgmMapPromise = null
    return { count: 0, byId: {}, byBgm: {} }
  })
  return bgmMapPromise
}

/* ── Bangumi v0 REST 客户端 ──────────────────────────────── */

function normalizeBase(base?: string): string {
  const clean = (base || config.value.apiBase || DEFAULT_API_BASE).trim().replace(/\/+$/, '')
  return /^https?:\/\//i.test(clean) ? clean : DEFAULT_API_BASE
}

async function bgmRequest<T>(
  path: string,
  options: {
    method?: string
    body?: unknown
    token?: string
    apiBase?: string
  } = {},
): Promise<T> {
  const token = (options.token ?? config.value.token).trim()
  const base = normalizeBase(options.apiBase)
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (token) headers.Authorization = `Bearer ${token}`
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'

  const res = await fetch(`${base}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })

  if (!res.ok) {
    let detail = `HTTP ${res.status}`
    try {
      const errJson = (await res.json()) as { title?: string; description?: string }
      if (errJson.description || errJson.title) {
        detail = `${res.status}: ${errJson.description || errJson.title}`
      }
    } catch {
      /* ignore */
    }
    throw new Error(detail)
  }

  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

/* ── 公开 Composable ─────────────────────────────────────── */

export function useBangumiSync() {
  hydrate()

  const entries = computed(() =>
    Object.values(watchlistMap.value).sort((a, b) => b.updatedAt - a.updatedAt),
  )

  const totalCount = computed(() => entries.value.length)
  const watchingCount = computed(() => entries.value.filter((x) => x.type === 3).length)
  const isConnected = computed(() => Boolean(config.value.token && config.value.user))

  function findEntry(animeId?: string, bgmId?: number): WatchEntry | null {
    if (animeId && watchlistMap.value[animeId]) return watchlistMap.value[animeId]!
    if (bgmId) {
      const byKey = watchlistMap.value[`bgm:${bgmId}`]
      if (byKey) return byKey
      const hit = Object.values(watchlistMap.value).find((x) => x.bgmId === bgmId)
      if (hit) return hit
    }
    return null
  }

  async function resolveBgmId(target: {
    id?: string
    bgmId?: number
    title: string
    originalTitle?: string
  }): Promise<number | null> {
    if (target.bgmId && target.bgmId > 0) return target.bgmId
    if (target.id) {
      const cached = loadResolvedCache()[target.id]
      if (cached) return cached
      const map = await loadBgmMap()
      const mapped = map.byId[target.id]
      if (mapped) return mapped
    }
    // 兜底：走 Bangumi v0 搜索接口按原名或中文名匹配（仅需公开/令牌请求）
    const keyword = (target.originalTitle || target.title || '').trim()
    if (!keyword) return null
    try {
      const res = await bgmRequest<{
        data?: Array<{ id: number; name?: string; name_cn?: string }>
      }>('/v0/search/subjects?limit=3', {
        method: 'POST',
        body: { keyword, filter: { type: [2] } },
      })
      const hit = res?.data?.[0]?.id
      if (hit && target.id) saveResolvedId(target.id, hit)
      return hit ?? null
    } catch {
      return null
    }
  }

  async function verifyAndBind(tokenInput: string, apiBaseInput?: string): Promise<boolean> {
    const cleanToken = tokenInput.trim()
    if (!cleanToken) {
      syncError.value = '请先粘贴 Bangumi Access Token'
      return false
    }
    const base = normalizeBase(apiBaseInput)
    syncBusy.value = true
    syncError.value = ''
    syncMessage.value = '正在向 Bangumi 验证身份…'
    try {
      const me = await bgmRequest<{
        id: number
        username: string
        nickname: string
        avatar?: { medium?: string; small?: string; large?: string }
      }>('/v0/me', { token: cleanToken, apiBase: base })

      config.value = {
        token: cleanToken,
        apiBase: base,
        autoSync: config.value.autoSync,
        user: {
          id: me.id,
          username: me.username,
          nickname: me.nickname || me.username,
          avatar: me.avatar?.medium || me.avatar?.small || me.avatar?.large,
        },
      }
      persistConfig()
      syncMessage.value = `已绑定 Bangumi 账号：${config.value.user?.nickname}`
      return true
    } catch (err) {
      syncError.value =
        err instanceof Error
          ? `验证失败（${err.message}），请检查令牌是否有效或网络是否可达`
          : '验证失败，请稍后重试'
      syncMessage.value = ''
      return false
    } finally {
      syncBusy.value = false
    }
  }

  function disconnect(): void {
    config.value = {
      ...config.value,
      token: '',
      user: null,
    }
    persistConfig()
    syncError.value = ''
    syncMessage.value = '已清除本地 Bangumi 令牌（本地追番记录已保留）'
  }

  function setAutoSync(val: boolean): void {
    config.value = { ...config.value, autoSync: val }
    persistConfig()
  }

  async function pushEntry(entry: WatchEntry): Promise<boolean> {
    if (!config.value.token) return false
    syncError.value = ''
    try {
      const bgmId = await resolveBgmId(entry)
      if (!bgmId) {
        syncError.value = `未在 Bangumi 匹配到「${entry.title}」，仅保存在本地`
        return false
      }

      // 1. 先写入收藏类型（POST 对新建/更新均幂等，参考 Kazumi 实现）
      const postBody: Record<string, unknown> = { type: entry.type }
      if (typeof entry.rate === 'number' && entry.rate >= 0 && entry.rate <= 10) {
        postBody.rate = entry.rate
      }
      if (typeof entry.comment === 'string') {
        postBody.comment = entry.comment
      }
      await bgmRequest(`/v0/users/-/collections/${bgmId}`, {
        method: 'POST',
        body: postBody,
      })

      // 2. 再用 PATCH 同步已看话数 ep_status
      if (Number.isFinite(entry.epStatus) && entry.epStatus >= 0) {
        await bgmRequest(`/v0/users/-/collections/${bgmId}`, {
          method: 'PATCH',
          body: { type: entry.type, ep_status: Math.floor(entry.epStatus) },
        })
      }

      const now = Date.now()
      const current = watchlistMap.value[entry.key]
      if (current) {
        watchlistMap.value = {
          ...watchlistMap.value,
          [entry.key]: { ...current, bgmId, syncedAt: now },
        }
        persistList()
      }
      syncMessage.value = `已同步「${entry.title}」到 Bangumi（${watchTypeLabel(entry.type)} · 第 ${entry.epStatus} 话）`
      return true
    } catch (err) {
      syncError.value =
        err instanceof Error ? `同步到 Bangumi 失败（${err.message}）` : '同步到 Bangumi 失败'
      return false
    }
  }

  async function pullFromBangumi(): Promise<number> {
    if (!config.value.token || !config.value.user) {
      syncError.value = '请先绑定 Bangumi 令牌'
      return 0
    }
    syncBusy.value = true
    syncError.value = ''
    syncMessage.value = '正在从 Bangumi 拉取动画收藏…'
    try {
      const map = await loadBgmMap()
      const username = encodeURIComponent(config.value.user.username)
      const limit = 50
      let offset = 0
      let total = 1
      let imported = 0
      const next = { ...watchlistMap.value }

      interface BgmCollectionItem {
        subject_id: number
        type: WatchType
        ep_status?: number
        rate?: number
        comment?: string
        updated_at?: string
        subject?: {
          name?: string
          name_cn?: string
          eps?: number
          date?: string
          images?: { medium?: string; common?: string; small?: string }
        }
      }

      while (offset < total && offset < 500) {
        const res = await bgmRequest<{
          total?: number
          data?: BgmCollectionItem[]
        }>(`/v0/users/${username}/collections?subject_type=2&limit=${limit}&offset=${offset}`)

        const rows = res?.data ?? []
        total = typeof res?.total === 'number' ? res.total : rows.length
        if (!rows.length) break

        for (const row of rows) {
          const bgmId = row.subject_id
          const localId = map.byBgm[String(bgmId)]
          const key = localId || `bgm:${bgmId}`
          const prev = next[key]
          const sub = row.subject
          const remoteTs = row.updated_at ? Date.parse(row.updated_at) || Date.now() : Date.now()
          const year =
            sub?.date && /^\d{4}/.test(sub.date) ? Number(sub.date.slice(0, 4)) : prev?.year

          next[key] = {
            key,
            id: localId ?? prev?.id,
            bgmId,
            title: sub?.name_cn || sub?.name || prev?.title || `Bangumi #${bgmId}`,
            originalTitle: sub?.name || prev?.originalTitle,
            cover:
              prev?.cover ||
              (localId
                ? `/images/anime/${localId}.webp`
                : sub?.images?.medium || sub?.images?.common),
            year,
            type: row.type,
            epStatus: typeof row.ep_status === 'number' ? row.ep_status : (prev?.epStatus ?? 0),
            totalEps: sub?.eps || prev?.totalEps,
            rate: typeof row.rate === 'number' && row.rate > 0 ? row.rate : prev?.rate,
            comment: row.comment ?? prev?.comment,
            updatedAt: remoteTs,
            syncedAt: Date.now(),
          }
          imported += 1
        }

        offset += rows.length
        syncMessage.value = `正在拉取 Bangumi 收藏（${Math.min(offset, total)} / ${total}）…`
      }

      watchlistMap.value = next
      persistList()
      syncMessage.value = `已从 Bangumi 同步 ${imported} 部动画记录`
      if (imported > 0) unlockStamp('watchlist-add')
      return imported
    } catch (err) {
      syncError.value = err instanceof Error ? `拉取失败（${err.message}）` : '从 Bangumi 拉取失败'
      syncMessage.value = ''
      return 0
    } finally {
      syncBusy.value = false
    }
  }

  function upsertEntry(input: {
    id?: string
    bgmId?: number
    title: string
    originalTitle?: string
    cover?: string
    year?: number
    type: WatchType
    epStatus?: number
    totalEps?: number
    rate?: number
    comment?: string
  }): WatchEntry {
    const key = input.id || (input.bgmId ? `bgm:${input.bgmId}` : input.title)
    const prev = watchlistMap.value[key]
    const entry: WatchEntry = {
      key,
      id: input.id ?? prev?.id,
      bgmId: input.bgmId ?? prev?.bgmId,
      title: input.title || prev?.title || key,
      originalTitle: input.originalTitle ?? prev?.originalTitle,
      cover: input.cover ?? prev?.cover,
      year: input.year ?? prev?.year,
      type: input.type,
      epStatus: input.epStatus ?? prev?.epStatus ?? 0,
      totalEps: input.totalEps ?? prev?.totalEps,
      rate: input.rate ?? prev?.rate,
      comment: input.comment ?? prev?.comment,
      updatedAt: Date.now(),
      syncedAt: prev?.syncedAt,
    }
    watchlistMap.value = { ...watchlistMap.value, [key]: entry }
    persistList()
    unlockStamp('watchlist-add')

    if (config.value.token && config.value.autoSync) {
      void pushEntry(entry)
    }
    return entry
  }

  function stepEpisode(key: string, delta: number): void {
    const cur = watchlistMap.value[key]
    if (!cur) return
    const nextEp = Math.max(0, cur.epStatus + delta)
    const nextType: WatchType =
      cur.totalEps && nextEp >= cur.totalEps && cur.type === 3 ? 2 : cur.type
    upsertEntry({ ...cur, epStatus: nextEp, type: nextType })
  }

  function removeEntry(key: string): void {
    if (!watchlistMap.value[key]) return
    const next = { ...watchlistMap.value }
    delete next[key]
    watchlistMap.value = next
    persistList()
  }

  function exportJson(): void {
    const payload = {
      exportedAt: new Date().toISOString(),
      count: entries.value.length,
      entries: entries.value,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `anime-watchlist-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return {
    watchlistMap,
    entries,
    totalCount,
    watchingCount,
    config,
    isConnected,
    syncBusy,
    syncMessage,
    syncError,
    findEntry,
    resolveBgmId,
    verifyAndBind,
    disconnect,
    setAutoSync,
    pullFromBangumi,
    pushEntry,
    upsertEntry,
    stepEpisode,
    removeEntry,
    exportJson,
  }
}
