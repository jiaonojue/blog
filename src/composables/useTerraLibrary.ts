/**
 * 明日方舟双语剧情文库的数据加载层。
 *
 * 【独立静态仓分流（0 字节进主站、不占 blog-data 空间）】
 *   · 89 卷双语结构化 JSON + 跨卷去重 WebP 插图托管在独立 GitHub Pages 仓库
 *     `jiaonojue/blog-terra`（`site.terra.url`）。
 *   · 本地 `npm run dev` 时优先走 Vite 中间件 `/__dev_terra__/` 直读
 *     `tmp/blog-terra/`，未推仓前即可完整联调。
 *   · 单例 Promise 缓存：目录只拉一次，单卷按需拉取，同一卷内切节零网络请求。
 */
import { ref } from 'vue'
import { site } from '@/data/site.config'

export type TerraCategory = 'main' | 'event' | 'story'

export interface TerraChapterMeta {
  id: string
  tagZh: string
  tagJa: string
  titleZh: string
  titleJa: string
  lines: number
  imgs: number
}

export interface TerraBookMeta {
  id: string
  cat: TerraCategory
  catLabel: string
  code: string
  titleZh: string
  titleJa: string
  cover: string
  chapterCount: number
  chapters: TerraChapterMeta[]
}

export interface TerraIndexPayload {
  version: number
  generatedAt: string
  totalBooks: number
  totalChapters: number
  totalImages: number
  books: TerraBookMeta[]
}

export interface TerraLineItem {
  t: 'l'
  id?: string
  /** 中文发言人 */
  nz?: string
  /** 日文发言人 */
  nj?: string
  /** 中文正文 */
  z?: string
  /** 日文正文 */
  j?: string
  /** 1 表示同一人连续发言 */
  r?: number
  /** 1 表示对白（无则为旁白） */
  s?: number
  /** WebP 图片文件名（不含 img/ 前缀） */
  img?: string
  /** 官方脚本增量字段：当前句切换的场景背景图（"" 表示切黑屏） */
  bg?: string
  /** 官方脚本增量字段：当前句切换的全屏剧情 CG（"" 表示关闭 CG 露出背景） */
  cg?: string
  /** 官方脚本增量字段：三槽位角色差分立绘 [["l"|"m"|"r", "folder/sprite.webp", 1|0], ...] */
  ch?: [string, string, number][]
  /** 官方脚本增量字段：BGM 切换（"" 停曲，或 [introMp3, loopMp3, volume]） */
  bgm?: '' | [string, string, number]
  /** 官方脚本增量字段：当前 BGM 音量调节（0.0~1.0） */
  bmv?: number
  /** 官方脚本事件：本句触发的音效/环境音 [[mp3Path, volume, loopFlag, channel], ...] */
  se?: [string, number, number, string][]
  /** 官方脚本事件：本句停止的循环音效通道 ["bgs", ...] */
  ses?: string[]
}

export interface TerraOptionChoice {
  id?: string
  n?: string
  z?: string
  j?: string
  to?: string
}

export interface TerraOptionsItem {
  t: 'o'
  opts: TerraOptionChoice[]
}

export type TerraItem = TerraLineItem | TerraOptionsItem

export interface TerraChapter {
  id: string
  tagZh: string
  tagJa: string
  titleZh: string
  titleJa: string
  items: TerraItem[]
}

export interface TerraBookPayload {
  id: string
  cat: TerraCategory
  catLabel: string
  code: string
  titleZh: string
  titleJa: string
  cover: string
  /** 本卷专属角色名（中/日） -> 透明立绘 WebP 文件名 */
  cast?: Record<string, string>
  /** 本卷全部剧情 CG 插画文件名清单 */
  plates?: string[]
  chapters: TerraChapter[]
}

const indexCache = new Map<string, Promise<TerraIndexPayload>>()
const castCache = new Map<string, Promise<Record<string, string>>>()
const bookCache = new Map<string, Promise<TerraBookPayload>>()

/** 跨组件深链（如 Ctrl+K 命令面板）请求打开指定卷/节 */
export const pendingTerraTarget = ref<{ bookId: string; chapterId?: string } | null>(null)

export function requestOpenTerraBook(bookId: string, chapterId?: string): void {
  pendingTerraTarget.value = { bookId, chapterId }
}

/** 当前使用中的根地址：开发期若本地中间件可用会自动切到 /__dev_terra__ */
let useDevLocal = false

function remoteBase(): string {
  return site.terra.url.replace(/\/+$/, '')
}

export function terraAssetUrl(relPath: string): string {
  const clean = relPath.replace(/^\/+/, '')
  if (!clean) return ''
  if (import.meta.env.DEV && useDevLocal) {
    return `/__dev_terra__/${clean}`
  }
  return `${remoteBase()}/${clean}`
}

function encodeRelPath(relPath: string): string {
  return relPath
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/')
}

function bgBase(): string {
  if (import.meta.env.DEV && useDevLocal) return '/__dev_terra_bg__'
  return site.terra.bgUrl.replace(/\/+$/, '')
}

function chBase(): string {
  if (import.meta.env.DEV && useDevLocal) return '/__dev_terra_ch__'
  return site.terra.chUrl.replace(/\/+$/, '')
}

function audioBase(): string {
  if (import.meta.env.DEV && useDevLocal) return '/__dev_terra_audio__'
  return site.terra.audioUrl.replace(/\/+$/, '')
}

export function terraAvgBgUrl(file: string): string {
  return file ? `${bgBase()}/backgrounds/${encodeRelPath(file)}` : ''
}

export function terraAvgCgUrl(file: string): string {
  return file ? `${bgBase()}/images/${encodeRelPath(file)}` : ''
}

export function terraAvgCharUrl(relPath: string): string {
  return relPath ? `${chBase()}/characters/${encodeRelPath(relPath)}` : ''
}

export function terraAudioUrl(relPath: string): string {
  return relPath ? `${audioBase()}/${encodeRelPath(relPath)}` : ''
}

async function fetchTerraJson<T>(relPath: string): Promise<T> {
  const clean = relPath.replace(/^\/+/, '')
  if (import.meta.env.DEV) {
    try {
      const devRes = await fetch(`/__dev_terra__/${clean}`)
      if (devRes.ok) {
        useDevLocal = true
        return (await devRes.json()) as T
      }
    } catch {
      /* 退回远端独立仓库 */
    }
  }
  const url = `${remoteBase()}/${clean}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
  return (await res.json()) as T
}

export function loadTerraIndex(): Promise<TerraIndexPayload> {
  const cached = indexCache.get('index')
  if (cached) return cached
  const p = fetchTerraJson<TerraIndexPayload>('index.json').catch((err: unknown) => {
    indexCache.delete('index')
    throw err
  })
  indexCache.set('index', p)
  return p
}

export function loadTerraBook(bookId: string): Promise<TerraBookPayload> {
  const cached = bookCache.get(bookId)
  if (cached) return cached
  const p = fetchTerraJson<TerraBookPayload>(`books/${bookId}.json`).catch((err: unknown) => {
    bookCache.delete(bookId)
    throw err
  })
  bookCache.set(bookId, p)
  return p
}

export function loadTerraCast(): Promise<Record<string, string>> {
  const cached = castCache.get('cast')
  if (cached) return cached
  const p = fetchTerraJson<Record<string, string>>('cast.json').catch(() => {
    castCache.delete('cast')
    return {} as Record<string, string>
  })
  castCache.set('cast', p)
  return p
}
