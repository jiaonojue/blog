/**
 * BMS 4K 查谱与下落游玩 —— 核心类型定义。
 *
 * 与 src/lib/rhythm/types.ts 一致，只声明数据结构，不碰 DOM。
 */

export type BmsAudioShard = 'a' | 'b' | ''
export type BmsAudioSource = '_m' | '_s' | ''
export type BmsDiff = 'NM' | 'HD' | 'MX' | ''
export type BmsViewMode = 'overview' | 'preview'
export type BmsDirection = 'down' | 'up'

/** 索引条目（来自 data-repo/bms/index.json，或拖入本地文件生成的临时条目） */
export interface BmsChartMeta {
  file: string
  title: string
  artist: string
  diff: BmsDiff
  level: number
  bpm: string
  notes: number
  longs: number
  dur: number
  chunk: string
  audio: string
  audioShard: BmsAudioShard
  audioSource: BmsAudioSource
  /** 拖入或打开的本地 BMS 原文 */
  localText?: string
}

export interface BmsIndexPayload {
  version: number
  generatedAt: string
  totalCharts: number
  totalAudio: number
  chunkCount: number
  charts: BmsChartMeta[]
}

export type BmsNoteState = 0 | 'hit' | 'miss' | 'skip'

export interface BmsNote {
  tick: number
  /** 长条结束 tick，单点为 0 */
  end: number
  obj: string
  /** 预计算的起始时间（秒） */
  time: number
  /** 预计算的长条结束时间（秒，单点为 0） */
  endTime: number
  /** 手动游玩判定状态 */
  state: BmsNoteState
}

export interface BmsLane {
  ch: string
  notes: BmsNote[]
}

export interface BmsBpmSeg {
  tick: number
  bpm: number
  time: number
}

export interface BmsTimedNote {
  t: number
  lane: number
  note: BmsNote
}

export interface BmsChart {
  uid: number
  title: string
  artist: string
  subtitle: string
  bpm: number
  level: string
  difficulty: string
  lnobj: string | null
  audioWav: string
  audio: string
  filename: string
  lanes: BmsLane[]
  segs: BmsBpmSeg[]
  bpmChanges: { tick: number; bpm: number }[]
  measureCount: number
  noteCount: number
  longCount: number
  maxTick: number
  totalTime: number
  timedNotes: BmsTimedNote[]
  /** 每秒音符密度曲线（NPS），供缩略图热力波形与难点定位使用 */
  npsCurve: number[]
  peakNps: number
  rawText: string
  meta?: BmsChartMeta
  timeAtTick: (tick: number) => number
  tickAtTime: (sec: number) => number
  bpmAtTick: (tick: number) => number
  bpmAtTime: (sec: number) => number
}

export interface BmsHoverTarget {
  lane: number
  note: BmsNote
}

export interface BmsOverviewLayout {
  laneX: number
  chartW: number
  W: number
  H: number
  dpr: number
  yOf: (tick: number) => number
}

export type BmsHotkeyAction = 'pause' | 'restart' | 'prev' | 'next' | 'mode'

export interface BmsBindings {
  gamepad: [number, number, number, number]
  keyboard: [string, string, string, string]
  hotkeys: Record<BmsHotkeyAction, string>
}

export type BmsJudgeKind = 'PERFECT' | 'GREAT' | 'GOOD' | 'MISS'

export interface BmsJudgeStats {
  perfect: number
  great: number
  good: number
  miss: number
  score: number
}

export interface BmsLastJudge {
  text: BmsJudgeKind
  ts: number
  lane: number
}

export interface BmsPlayState {
  t: number
  playing: boolean
  /** 读谱流速（Hi-Speed）：只拉开音符纵向视觉间距，不改曲速 */
  speed: number
  /** 曲速倍率（Playback Rate）：音频与音符下落时间同步放慢/加快（变速不变调） */
  rate: number
  /** A-B 区间循环练谱的小节范围（1 起，null 表示未开启） */
  loopA: number | null
  loopB: number | null
  combo: number
  maxCombo: number
  flash: number[]
  finished: boolean
  manual: boolean
  judge: BmsJudgeStats
  lastJudge: BmsLastJudge | null
}

/** 从 tokens.css 读取的画布配色，禁止在 Canvas 代码里写死未登记颜色 */
export interface BmsThemePalette {
  stage: string
  stageTop: string
  stageBot: string
  surface: string
  ink: string
  inkSoft: string
  line: string
  accent: string
  bpmMark: string
  lanes: readonly string[]
  judge: Record<BmsJudgeKind, string>
  fontDisplay: string
  fontBody: string
  fontMono: string
}
