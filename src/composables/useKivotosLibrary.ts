/**
 * 蔚蓝档案全剧情（主线 + 活动 + 社团支线 + 迷你 + 学生羁绊 + 其他）数据加载与自有分片路由层。
 *
 * 【100% 自有仓库托管（零第三方外链）】
 *   · 索引、映射表、分片路由表 shards.json 与全部剧情脚本住在 `jiaonojue-assets/blog-kivotos`；
 *   · 背景 WebP、Spine 4.2 模型与 BGM/音效/语音按 <= 650 MB/仓自动分片住在
 *     `jiaonojue-assets/blog-kivotos-*`，通过 shards.json 动态路由，零硬编码。
 *   · 本地 `npm run dev` 时优先走 Vite 中间件 `/__dev_kivotos__/` 与 `/__dev_kivotos_shard__/`
 *     直读 `E:\blog-assets\blog-kivotos*`。
 */
import { site } from '@/data/site.config'

export type KivotosCategory = 'main' | 'event' | 'group' | 'mini' | 'favor' | 'other'

export interface KivotosEpisodeMeta {
  id: number
  code: string
  titleZh: string
  titleJa: string
  summaryZh?: string
  lines: number
  cover?: string
}

export interface KivotosGroupMeta {
  id: string
  cat: KivotosCategory
  catLabel: string
  volume?: string
  titleZh: string
  titleJa: string
  cover?: string
  episodes: KivotosEpisodeMeta[]
}

export interface KivotosIndexPayload {
  version: number
  generatedAt: string
  totalGroups: number
  totalEpisodes: number
  counts: Record<KivotosCategory, number>
  groups: KivotosGroupMeta[]
}

export interface KivotosBgEntry {
  /** 相对路径，例如 "bg/BG_WinterRoad.webp" 或 Spine 文件夹 "spine/lobbyhoshino_home" */
  f: string
  /** 1 = 静态图片，3 = Spine 动态背景 */
  t: number
  anim?: string
}

export interface KivotosCharEntry {
  zh: string
  ja: string
  clubZh?: string
  clubJa?: string
  /** Spine 模型目录名（如 "hasumi_spr"），位于 spine/<sp>/<sp>.skel */
  sp?: string
  /** 静态头像/立绘兜底（如 "avatar/Student_Portrait_Hasumi.webp"） */
  av?: string
}

export interface KivotosBgmEntry {
  /** 音频相对路径，如 "audio/bgm/Theme_01.mp3" */
  p: string
  v: number
}

export interface KivotosTablesPayload {
  bgs: Record<string, KivotosBgEntry>
  chars: Record<string, KivotosCharEntry>
  bgms: Record<string, KivotosBgmEntry>
}

export interface KivotosShardsPayload {
  defaultBgRepo: string
  map: Record<string, string>
}

/**
 * 5 槽位 Spine 舞台快照单条记录：
 *   [slot(1..5), charHash, expr("01".."99"), focus(1|0), flags(0=常,1=剪影,2=全息), action?, emotion?]
 */
export type KivotosActorTuple = [number, string, string, number, number, string?, string?]

export interface KivotosStep {
  t: 'l' | 'o' | 'title' | 'place'
  sg?: number
  spk?: string
  nz?: string
  nj?: string
  z?: string
  j?: string
  bg?: string
  pop?: string
  bgm?: number
  se?: string
  vo?: string
  fx?: string
  ch?: KivotosActorTuple[]
  /** 选项按钮：[中文文案, 日文文案, 目标 SelectionGroup] */
  opts?: [string, string, number][]
}

export interface KivotosStoryPayload {
  id: number
  steps: KivotosStep[]
}

let useDevLocal = false
let shardsState: KivotosShardsPayload = { defaultBgRepo: 'blog-kivotos-bg', map: {} }

const indexCache = new Map<string, Promise<KivotosIndexPayload>>()
const tablesCache = new Map<string, Promise<KivotosTablesPayload>>()
const shardsCache = new Map<string, Promise<KivotosShardsPayload>>()
const storyCache = new Map<number, Promise<KivotosStoryPayload>>()

function remoteRoot(): string {
  return site.kivotos.url.replace(/\/+$/, '')
}

function orgRoot(): string {
  return site.kivotos.orgBase.replace(/\/+$/, '')
}

function encodeRelPath(relPath: string): string {
  return relPath
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/')
}

async function fetchKivotosJson<T>(relPath: string): Promise<T> {
  const clean = relPath.replace(/^\/+/, '')
  if (import.meta.env.DEV) {
    try {
      const devRes = await fetch(`/__dev_kivotos__/${clean}`)
      if (devRes.ok) {
        useDevLocal = true
        return (await devRes.json()) as T
      }
    } catch {
      /* 退回远端自有仓库 */
    }
  }
  const url = `${remoteRoot()}/${clean}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
  return (await res.json()) as T
}

export function loadKivotosIndex(): Promise<KivotosIndexPayload> {
  const hit = indexCache.get('index')
  if (hit) return hit
  const p = fetchKivotosJson<KivotosIndexPayload>('index.json').catch((err: unknown) => {
    indexCache.delete('index')
    throw err
  })
  indexCache.set('index', p)
  return p
}

export function loadKivotosTables(): Promise<KivotosTablesPayload> {
  const hit = tablesCache.get('tables')
  if (hit) return hit
  const p = fetchKivotosJson<KivotosTablesPayload>('tables.json').catch((err: unknown) => {
    tablesCache.delete('tables')
    throw err
  })
  tablesCache.set('tables', p)
  return p
}

export function loadKivotosShards(): Promise<KivotosShardsPayload> {
  const hit = shardsCache.get('shards')
  if (hit) return hit
  const p = fetchKivotosJson<KivotosShardsPayload>('shards.json')
    .then((data) => {
      shardsState = data
      return data
    })
    .catch(() => {
      shardsCache.delete('shards')
      return shardsState
    })
  shardsCache.set('shards', p)
  return p
}

export function loadKivotosStory(groupId: number): Promise<KivotosStoryPayload> {
  const hit = storyCache.get(groupId)
  if (hit) return hit
  const p = fetchKivotosJson<KivotosStoryPayload>(`stories/${groupId}.json`).catch(
    (err: unknown) => {
      storyCache.delete(groupId)
      throw err
    },
  )
  storyCache.set(groupId, p)
  return p
}

function lookupShardRepo(relPath: string): string {
  const clean = relPath.replace(/^\/+/, '')
  const map = shardsState.map
  if (map[clean]) return map[clean]!
  const parts = clean.split('/')
  // Spine 模型按目录原子分片：spine/<folder>/... -> 查 map["spine/<folder>"]
  if (parts.length >= 2) {
    const twoSeg = `${parts[0]}/${parts[1]}`
    if (map[twoSeg]) return map[twoSeg]!
  }
  if (parts[0] && map[parts[0]]) return map[parts[0]]!
  return shardsState.defaultBgRepo || 'blog-kivotos-bg'
}

/** 将相对素材路径解析为自有仓库（或本地开发中间件）的完整 URL */
export function kivotosShardUrl(relPath: string): string {
  const clean = relPath.replace(/^\/+/, '')
  if (!clean) return ''
  const repo = lookupShardRepo(clean)
  const enc = encodeRelPath(clean)
  if (import.meta.env.DEV && useDevLocal) {
    return `/__dev_kivotos_shard__/${repo}/${enc}`
  }
  return `${orgRoot()}/${repo}/${enc}`
}

export function kivotosSpineSkelUrl(spineFolder: string): string {
  const id = spineFolder.trim().toLowerCase()
  if (!id) return ''
  return kivotosShardUrl(`spine/${id}/${id}.skel`)
}

export function kivotosSpineAtlasUrl(spineFolder: string): string {
  const id = spineFolder.trim().toLowerCase()
  if (!id) return ''
  return kivotosShardUrl(`spine/${id}/${id}.atlas`)
}
