/**
 * 4K BMS 谱面与音频的数据加载层。
 *
 * 【分流策略（方案 A1）】
 *   · 谱面元数据与 30 个分片（合计 ~10MB，gzip 后每片 ~65KB）：
 *     住进现有数据仓库 blog-data（/bms/index.json、/bms/chunks/cXX.json），
 *     通过 withBase('/bms/...') 加载；本地 npm run dev 时自动优先读
 *     data-repo/bms/，还没推上 GitHub 也能立刻测。
 *   · 536 首音频（合计 981MB）：
 *     按曲目均衡拆分到两个独立 GitHub Pages 音频仓（blog-audio-a / blog-audio-b，
 *     各 ~490MB），这里按 index.json 里的 audioShard 自动拼出对应 URL。
 *   · 本地音频目录挂接（兜底 / 离线零延迟）：
 *     支持用 File System Access API 或目录选择器挂载本机 audio/ 文件夹，
 *     选中后优先从本地读取音频，完全不走网络。
 */
import { ref } from 'vue'
import { withBase } from '@/composables/useContent'
import { site } from '@/data/site.config'
import { parseBms, type BmsChart, type BmsChartMeta, type BmsIndexPayload } from '@/lib/bms'

/* ── 单例 Promise 缓存（与 useAnimeChronicle 保持同一约定） ── */

const indexCache = new Map<string, Promise<BmsIndexPayload>>()
const chunkCache = new Map<string, Promise<Record<string, string>>>()
const parsedCache = new Map<string, BmsChart>()

/** 本地挂载的音频目录（filename.toLowerCase() -> File） */
export const localAudioMap = ref<Map<string, File>>(new Map())
export const localAudioCount = ref(0)

/** 跨板块（如 Ctrl+K 命令面板、文章内嵌谱面卡）请求查谱台自动打开的目标文件名 */
export const pendingBmsFile = ref<string | null>(null)

export function requestOpenBmsChart(file: string): void {
  pendingBmsFile.value = file.trim()
}

async function fetchBmsJson<T>(relPath: string): Promise<T> {
  // 本地开发期优先走 Vite 开发中间件直读 data-repo/bms/，线上直接走 withBase
  if (import.meta.env.DEV) {
    try {
      const devRes = await fetch(`/__dev_bms__/${relPath}`)
      if (devRes.ok) return (await devRes.json()) as T
    } catch {
      /* 本地未启动中间件或文件不在本地，退回线上数据仓库 */
    }
  }
  const url = withBase(`/bms/${relPath}`)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
  return (await res.json()) as T
}

export function loadBmsIndex(): Promise<BmsIndexPayload> {
  const cached = indexCache.get('index')
  if (cached) return cached
  const p = fetchBmsJson<BmsIndexPayload>('index.json').catch((err: unknown) => {
    indexCache.delete('index')
    throw err
  })
  indexCache.set('index', p)
  return p
}

export function loadBmsChunk(chunkKey: string): Promise<Record<string, string>> {
  const cached = chunkCache.get(chunkKey)
  if (cached) return cached
  const p = fetchBmsJson<Record<string, string>>(`chunks/${chunkKey}.json`).catch(
    (err: unknown) => {
      chunkCache.delete(chunkKey)
      throw err
    },
  )
  chunkCache.set(chunkKey, p)
  return p
}

export async function loadParsedChart(meta: BmsChartMeta): Promise<BmsChart> {
  const cached = parsedCache.get(meta.file)
  if (cached) return cached

  let text = meta.localText
  if (text === undefined) {
    if (!meta.chunk) throw new Error('谱面缺少分片信息')
    const chunk = await loadBmsChunk(meta.chunk)
    text = chunk[meta.file]
    if (!text) throw new Error(`分片 ${meta.chunk} 中找不到 ${meta.file}`)
  }

  const chart = parseBms(text, meta.file, meta)
  parsedCache.set(meta.file, chart)
  return chart
}

export function registerLocalChart(
  text: string,
  filename: string,
): { meta: BmsChartMeta; chart: BmsChart } {
  const chart = parseBms(text, filename)
  const meta: BmsChartMeta = {
    file: filename,
    title: chart.title,
    artist: chart.artist,
    diff: '',
    level: Number(chart.level) || 0,
    bpm: String(Math.round(chart.bpm * 100) / 100),
    notes: chart.noteCount,
    longs: chart.longCount,
    dur: Math.round(chart.totalTime * 100) / 100,
    chunk: '',
    audio: chart.audioWav || '',
    audioShard: '',
    audioSource: '',
    localText: text,
  }
  chart.meta = meta
  parsedCache.set(filename, chart)
  return { meta, chart }
}

/** 批量登记从本地音频目录选进来的音频文件 */
export function registerLocalAudioFiles(files: Iterable<File>): number {
  const next = new Map(localAudioMap.value)
  let added = 0
  for (const f of files) {
    if (!/\.(ogg|mp3|wav|m4a|flac|webm)$/i.test(f.name)) continue
    next.set(f.name.toLowerCase(), f)
    added++
  }
  localAudioMap.value = next
  localAudioCount.value = next.size
  return added
}

/** 解析某张谱面的音频来源：本地挂载目录优先，其次方案 A1 双音频仓 */
export function resolveChartAudio(chart: BmsChart): {
  kind: 'local' | 'remote' | 'none'
  name: string
  file?: File
  url?: string
} {
  const name =
    chart.audio ||
    chart.audioWav ||
    (chart.filename ? `${chart.filename.replace(/_(4b_hd|4b_mx|4b_nm)\.bms$/i, '')}.ogg` : '')
  if (!name) return { kind: 'none', name: '' }

  const localFile = localAudioMap.value.get(name.toLowerCase())
  if (localFile) {
    return { kind: 'local', name, file: localFile }
  }

  const shard = chart.meta?.audioShard
  if (site.bmsAudio.enabled && (shard === 'a' || shard === 'b')) {
    const base = site.bmsAudio.shards[shard].replace(/\/$/, '')
    return { kind: 'remote', name, url: `${base}/${encodeURIComponent(name)}` }
  }

  return { kind: 'none', name }
}
