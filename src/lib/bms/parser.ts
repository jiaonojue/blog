/**
 * BMS 文本解析器与时间/变速换算（纯函数，无 DOM 依赖）。
 *
 * 【兼容性修复】
 *   标准 BMS 规定频道 03 为 16 进制直接 BPM、频道 08 引用 #BPMxx；
 *   DJMAX 4K 转换产物把 #BPMxx 写在频道 03。
 *   这里先扫描整张谱是否出现频道 08：
 *     · 若存在频道 08 → 严格按标准 BMS 解析（03=16进制直值，08=查 #BPMxx）
 *     · 若不存在频道 08 → 频道 03 优先查 #BPMxx，查不到再按 16 进制直值解析
 *   因此站内 1470 张谱面与外部拖入的标准 BMS 变速谱都能准确解析。
 */
import type { BmsBpmSeg, BmsChart, BmsChartMeta, BmsLane, BmsNote, BmsTimedNote } from './types'

export const TPM = 192
export const PAD_TOP = 26
export const PAD_BOT = 26
export const GUTTER = 64
export const LANE_W = 58
export const LANE_GAP = 5
export const RIGHT_PAD = 96

export const NOTE_ORDER: readonly string[] = [
  '16',
  '11',
  '12',
  '13',
  '14',
  '15',
  '18',
  '19',
  '26',
  '21',
  '22',
  '23',
  '24',
  '25',
  '28',
  '29',
]

let nextChartUid = 0

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

/** 画布高度上限约 32767px，留余量后按小节数计算安全的最大 px/小节 */
export function maxPpmFor(chart: BmsChart | null): number {
  if (!chart) return 300
  return clamp(Math.floor((32000 - PAD_TOP - PAD_BOT) / Math.max(1, chart.measureCount)), 6, 300)
}

export function fmtNum(v: number): string {
  return Math.abs(v - Math.round(v)) < 1e-6
    ? String(Math.round(v))
    : String(Math.round(v * 1000) / 1000)
}

export function fmtTime(sec: number): string {
  const s0 = Math.max(0, sec)
  const m = Math.floor(s0 / 60)
  const s = Math.floor(s0 % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export function fmtTimeMs(sec: number): string {
  const s0 = Math.max(0, sec)
  const m = Math.floor(s0 / 60)
  const s = s0 - m * 60
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`
}

export function parseBms(text: string, filename: string, meta?: BmsChartMeta): BmsChart {
  const hdr = {
    title: filename.replace(/\.(bms|bme|bml|pms|txt)$/i, ''),
    artist: '',
    subtitle: '',
    bpm: 120,
    level: '',
    difficulty: '',
    lnobj: null as string | null,
    audioWav: '',
  }

  const bpmDefs: Record<string, number> = {}
  const rawLines: { meas: number; ch: string; data: string }[] = []
  let hasCh08 = false

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line.startsWith('#')) continue

    const measMatch = line.match(/^#(\d{3})([0-9A-Za-z]{2}):(.+)$/)
    if (measMatch) {
      const ch = measMatch[2]!.toUpperCase()
      if (ch === '08') hasCh08 = true
      rawLines.push({ meas: Number(measMatch[1]), ch, data: measMatch[3]!.trim() })
      continue
    }

    const hdrMatch = line.match(/^#([A-Za-z0-9_]+)(?:\s+(.*))?$/)
    if (!hdrMatch) continue
    const k = hdrMatch[1]!.toUpperCase()
    const v = (hdrMatch[2] ?? '').trim()

    if (/^BPM[0-9A-Z]{2}$/.test(k)) {
      const f = parseFloat(v)
      if (Number.isFinite(f) && f > 0) bpmDefs[k.slice(3)] = f
    } else if (k === 'WAV01') {
      hdr.audioWav = v
    } else if (k === 'BPM') {
      const f = parseFloat(v)
      if (Number.isFinite(f) && f > 0) hdr.bpm = f
    } else if (k === 'TITLE') {
      hdr.title = v
    } else if (k === 'ARTIST') {
      hdr.artist = v
    } else if (k === 'SUBTITLE') {
      hdr.subtitle = v
    } else if (k === 'PLAYLEVEL') {
      hdr.level = v
    } else if (k === 'DIFFICULTY') {
      hdr.difficulty = v
    } else if (k === 'LNOBJ') {
      hdr.lnobj = v.toUpperCase()
    }
  }

  const lnobj = hdr.lnobj
  const laneEvents = new Map<string, { tick: number; obj: string }[]>()
  const bpmChanges: { tick: number; bpm: number }[] = []

  for (const L of rawLines) {
    const ch = L.ch
    const count = Math.floor(L.data.length / 2)
    if (count <= 0) continue

    if (ch === '03' || ch === '08') {
      for (let i = 0; i < count; i++) {
        const obj = L.data.slice(i * 2, i * 2 + 2).toUpperCase()
        if (obj === '00') continue
        const tick = L.meas * TPM + (i * TPM) / count
        let bpm: number | undefined
        if (ch === '08') {
          bpm = bpmDefs[obj]
        } else if (!hasCh08 && bpmDefs[obj] !== undefined) {
          bpm = bpmDefs[obj]
        } else {
          bpm = parseInt(obj, 16)
        }
        if (bpm !== undefined && Number.isFinite(bpm) && bpm > 0) {
          bpmChanges.push({ tick, bpm })
        }
      }
      continue
    }

    if (!NOTE_ORDER.includes(ch)) continue
    let arr = laneEvents.get(ch)
    if (!arr) {
      arr = []
      laneEvents.set(ch, arr)
    }
    for (let i = 0; i < count; i++) {
      const obj = L.data.slice(i * 2, i * 2 + 2).toUpperCase()
      if (obj === '00') continue
      arr.push({ tick: L.meas * TPM + (i * TPM) / count, obj })
    }
  }

  bpmChanges.sort((a, b) => a.tick - b.tick)
  let base = Number.isFinite(hdr.bpm) ? hdr.bpm : 120
  const changesAfter: { tick: number; bpm: number }[] = []
  for (const c of bpmChanges) {
    if (c.tick <= 1e-9) base = c.bpm
    else changesAfter.push(c)
  }

  const segs: BmsBpmSeg[] = [{ tick: 0, bpm: base, time: 0 }]
  for (const c of changesAfter) {
    const lastSeg = segs[segs.length - 1]!
    if (Math.abs(c.tick - lastSeg.tick) < 1e-9) {
      lastSeg.bpm = c.bpm
    } else {
      segs.push({ tick: c.tick, bpm: c.bpm, time: 0 })
    }
  }

  // 先建立原始轨道音符，算出 maxTick 再完成各段时间戳与音符预计算
  const rawLanes: { ch: string; notes: { tick: number; end: number; obj: string }[] }[] = []
  let maxTick = segs[segs.length - 1]!.tick
  let noteCount = 0
  let longCount = 0

  for (const ch of NOTE_ORDER) {
    const evs = laneEvents.get(ch)
    if (!evs) continue
    evs.sort((a, b) => a.tick - b.tick)
    const notes: { tick: number; end: number; obj: string }[] = []
    let last: { tick: number; obj: string } | null = null
    for (const e of evs) {
      if (lnobj && e.obj === lnobj) {
        if (last) {
          notes.push({ tick: last.tick, end: e.tick, obj: last.obj })
          last = null
        }
      } else {
        if (last) notes.push({ tick: last.tick, end: 0, obj: last.obj })
        last = e
      }
    }
    if (last) notes.push({ tick: last.tick, end: 0, obj: last.obj })

    for (const n of notes) {
      maxTick = Math.max(maxTick, n.end > 0 ? n.end : n.tick)
      noteCount++
      if (n.end > 0) longCount++
    }
    rawLanes.push({ ch, notes })
  }

  const measureCount = Math.max(1, Math.ceil(maxTick / TPM))
  let acc = 0
  for (let i = 0; i < segs.length; i++) {
    segs[i]!.time = acc
    const nextTick = i + 1 < segs.length ? segs[i + 1]!.tick : maxTick
    acc += (Math.max(0, nextTick - segs[i]!.tick) * 60) / (segs[i]!.bpm * 48)
  }
  const totalTime = acc

  function segAtTick(tick: number): BmsBpmSeg {
    let lo = 0
    let hi = segs.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (segs[mid]!.tick <= tick) lo = mid
      else hi = mid - 1
    }
    return segs[lo]!
  }

  function segAtTime(sec: number): BmsBpmSeg {
    let lo = 0
    let hi = segs.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (segs[mid]!.time <= sec) lo = mid
      else hi = mid - 1
    }
    return segs[lo]!
  }

  const timeAtTick = (tick: number): number => {
    const s = segAtTick(tick)
    return s.time + ((tick - s.tick) * 60) / (s.bpm * 48)
  }
  const tickAtTime = (sec: number): number => {
    const s = segAtTime(Math.max(0, sec))
    return s.tick + (Math.max(0, sec - s.time) * s.bpm * 48) / 60
  }
  const bpmAtTick = (tick: number): number => segAtTick(tick).bpm
  const bpmAtTime = (sec: number): number => segAtTime(sec).bpm

  const timedNotes: BmsTimedNote[] = []
  const lanes: BmsLane[] = rawLanes.map((rl, laneIdx) => {
    const notes: BmsNote[] = rl.notes.map((rn) => {
      const t = timeAtTick(rn.tick)
      const te = rn.end > 0 ? timeAtTick(rn.end) : 0
      const note: BmsNote = {
        tick: rn.tick,
        end: rn.end,
        obj: rn.obj,
        time: t,
        endTime: te,
        state: 0,
      }
      timedNotes.push({ t, lane: laneIdx, note })
      return note
    })
    return { ch: rl.ch, notes }
  })
  timedNotes.sort((a, b) => a.t - b.t)

  // 预计算每秒按键密度（NPS）曲线，用来在缩略图侧边画爆发段热力波形
  const secBins = Math.max(1, Math.ceil(totalTime))
  const npsCurve = new Array<number>(secBins).fill(0)
  for (const item of timedNotes) {
    const idx = clamp(Math.floor(item.t), 0, secBins - 1)
    npsCurve[idx] = (npsCurve[idx] ?? 0) + 1
  }
  let peakNps = 1
  for (const v of npsCurve) {
    if (v > peakNps) peakNps = v
  }

  const audio = meta?.audio || hdr.audioWav || ''

  return {
    uid: ++nextChartUid,
    title: meta?.title || hdr.title,
    artist: meta?.artist || hdr.artist,
    subtitle: hdr.subtitle,
    bpm: base,
    level: hdr.level || (meta?.level ? String(meta.level) : ''),
    difficulty: hdr.difficulty,
    lnobj: hdr.lnobj,
    audioWav: hdr.audioWav,
    audio,
    filename,
    lanes,
    segs,
    bpmChanges: changesAfter,
    measureCount,
    noteCount,
    longCount,
    maxTick,
    totalTime,
    timedNotes,
    npsCurve,
    peakNps,
    rawText: text,
    meta,
    timeAtTick,
    tickAtTime,
    bpmAtTick,
    bpmAtTime,
  }
}

/** 命中判定窗口（秒） */
export const JUDGE_PERFECT = 0.045
export const JUDGE_GREAT = 0.09
export const JUDGE_GOOD = 0.16

/** 二分查找自动演示在 (prevT, curT] 区间内落线的音符 */
export function collectAutoHits(chart: BmsChart, prevT: number, curT: number): BmsTimedNote[] {
  const arr = chart.timedNotes
  let lo = 0
  let hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (arr[mid]!.t <= prevT) lo = mid + 1
    else hi = mid
  }
  const hits: BmsTimedNote[] = []
  for (let k = lo; k < arr.length && arr[k]!.t <= curT; k++) {
    hits.push(arr[k]!)
  }
  return hits
}
