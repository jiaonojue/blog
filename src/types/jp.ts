/**
 * 摸鱼区日语学习系统核心类型定义（覆盖 Phase 0~3 全量功能）。
 */

export type JpWork = 'terra' | 'kivotos'
export type JpAtmosphere = 'terra' | 'kivotos'
export type JpFuriganaMode = 'all' | 'n3plus' | 'vocab' | 'off'
export type JpSpeechRate = 0.6 | 0.8 | 1 | 1.25

/**
 * 离线紧凑分词元组：
 * [表层词, 振假名(非汉字省为空), 辞书形原型(与表层相同时为空), 词性代码, 活用/助词说明, 词典ID, 标记位(1=专名/2=口语), 口语还原提示?]
 */
export type JpTokenTuple = [
  surface: string,
  furigana: string,
  lemma: string,
  pos: string,
  conjLabel: string,
  dictId: number,
  flags: number,
  colloquialHint?: string,
]

export interface JpLineAnnotation {
  /** 逐词元组列表 */
  t: JpTokenTuple[]
  /** 文节起始 token 下标（100% 覆盖整句） */
  b: number[]
  /** 命中的 JLPT 语法 ID 列表（无命中时可省略） */
  g?: string[]
  /** 句式语体标签（如「简体·疑问」「敬体·陈述」） */
  s: string
}

export interface JpSectionAnnotation {
  v: number
  work: JpWork
  bookId?: string
  chapId?: string
  groupId?: string
  epId?: number
  lines: Record<string, JpLineAnnotation>
}

/** 词典例句元组：[作品, 目标章节路径, 行标识, 说话人, 日文, 中文] */
export type JpExampleTuple = [
  work: JpWork,
  target: string,
  lineKey: string,
  speaker: string,
  ja: string,
  zh: string,
]

export interface JpDictEntry {
  id: number
  /** 辞书形词条 */
  w: string
  /** 平假名读音 */
  r: string
  /** 东京标准声调核：0=平板, 1=头高, 2+=中高/尾高, -1=无/助词 */
  p: number
  /** 简明中文释义 */
  z: string
  /** JLPT 等级（5=N5 .. 1=N1, 0=分级外） */
  j: number
  /** 词性代码 */
  pos: string
  /** 活用类型（如 v5-カ行, v1, vs, vk, adj-i） */
  ct: string
  /** 1 表示世界观专有名词 */
  prop?: number
  /** 双作真实例句 */
  ex: JpExampleTuple[]
}

export interface JpManifest {
  version: number
  phase: number
  fullCoverage?: boolean
  generatedAt: string
  stats: {
    terraBooks?: number
    terraChapters?: number
    terraLines: number
    kivotosEpisodes?: number
    kivotosLines: number
    kivotosVoLines: number
    totalLines?: number
    dictEntries: number
    dictShards: number
    searchTerms?: number
    grammarPatterns: number
    characters?: number
    properNouns: number
  }
  terra: Record<string, string[]>
  kivotos: number[]
}

export interface JpGrammarItem {
  id: string
  level: string
  title: string
  formula: string
  meaning: string
  note: string
  examples: JpExampleTuple[]
}

export interface JpKanaRow {
  row: string
  items: [string, string, string][]
}

export interface JpKanaConfusable {
  group: string
  tip: string
  pairs: [string, string, string][]
}

export interface JpKanaBook {
  version: number
  seion: JpKanaRow[]
  dakuon: JpKanaRow[]
  yoon: JpKanaRow[]
  confusables: JpKanaConfusable[]
}

export interface JpPreviewIndex {
  version: number
  chapters: Record<string, number[]>
}

/** 章节难度元组：[句数, 平均句长, 汉字密度%, 难度星级1..5, 官配原声句数, 核心词dictId列表] */
export type JpDifficultyTuple = [
  lines: number,
  avgLen: number,
  kanjiPct: number,
  stars: number,
  voCount: number,
  coreWordIds: number[],
]

export interface JpDifficultyIndex {
  version: number
  chapters: Record<string, JpDifficultyTuple>
}

/** TOP 2000 词表条目：[dictId, 总频次, 方舟频次, 蔚蓝频次] */
export type JpTopWordTuple = [dictId: number, total: number, terra: number, kivotos: number]

export interface JpTop2000Payload {
  version: number
  items: JpTopWordTuple[]
}

export interface JpJlptPayload {
  version: number
  levels: Record<'N5' | 'N4' | 'N3' | 'N2' | 'N1', number[]>
}

/** 角色专属台词行：[target, lineKey, ja, zh, vo?] */
export type JpCharLineTuple = [target: string, lineKey: string, ja: string, zh: string, vo?: string]

export interface JpCharacterPack {
  id: string
  work: JpWork
  nameZh: string
  nameJa: string
  avatar: string
  lineCount: number
  topWords: number[]
  lines: JpCharLineTuple[]
}

export interface JpCharactersPayload {
  version: number
  items: JpCharacterPack[]
}

/** 语序重组题库条目：[work, target, lineKey, speaker, ja, zh, vo, chunks[], level] */
export type JpQuizTuple = [
  work: JpWork,
  target: string,
  lineKey: string,
  speaker: string,
  ja: string,
  zh: string,
  vo: string,
  chunks: string[],
  level: string,
]

export interface JpQuizPoolPayload {
  version: number
  items: JpQuizTuple[]
}

/** 50 万句倒排搜索分片单条命中：[workFlag(0=terra,1=kivotos), target, lineKey, speaker, ja, zh, vo?] */
export type JpSearchRawRow = [
  workFlag: 0 | 1,
  target: string,
  lineKey: string,
  speaker: string,
  ja: string,
  zh: string,
  vo?: string,
]

export interface JpSearchHit {
  work: JpWork
  target: string
  lineKey: string
  speaker: string
  ja: string
  zh: string
  vo?: string
}

/** FSRS-5 复习卡片（生词本核心实体） */
export type FsrsRating = 1 | 2 | 3 | 4
export type FsrsState = 'new' | 'learning' | 'review' | 'relearning'

export interface JpVocabCard {
  dictId: number
  word: string
  reading: string
  pitch: number
  zh: string
  jlpt: number
  pos: string
  conjType: string
  /** 收词出处上下文 */
  source?: {
    work: JpWork
    target: string
    chapterTitle: string
    lineKey: string
    speaker?: string
    ja: string
    zh: string
  }
  /** FSRS-5 记忆参数 */
  state: FsrsState
  stability: number
  difficulty: number
  elapsedDays: number
  scheduledDays: number
  reps: number
  lapses: number
  dueAt: number
  lastReviewAt: number
  addedAt: number
}

/** 统一双作语料本条目（明日方舟 + 蔚蓝档案） */
export interface JpCorpusItem {
  /** 唯一键：`${work}:${target}:${lineKey}` */
  key: string
  work: JpWork
  /** terra 为 `bookId/chapId`，kivotos 为 `groupId/epId` */
  target: string
  workTitle: string
  chapterTitle: string
  lineKey: string
  speaker?: string
  ja: string
  zh: string
  /** 可选官配原声相对路径（蔚蓝档案 vo） */
  vo?: string
  /** 可选场景缩略图 URL */
  thumb?: string
  tags: string[]
  note: string
  savedAt: number
}

export interface JpStudyLogDay {
  /** YYYY-MM-DD */
  day: string
  reviews: number
  addedWords: number
  linesRead: number
  charsRead?: number
}

export interface JpHotkeys {
  toggleZh: string
  speak: string
  bookmark: string
}

export interface JpSettings {
  furiganaMode: JpFuriganaMode
  speechRate: JpSpeechRate
  loopPauseSec: number
  voiceName: string
  voicevoxUrl: string
  /** 可选 GitHub Gist 多设备同步（仅存本机） */
  gistToken: string
  gistId: string
  lastSyncAt: number
  /** 可选自带 OpenAI 兼容 AI 长难句精讲（仅存本机） */
  aiApiBase: string
  aiModel: string
  aiApiKey: string
  /** 本命角色伴学设置 */
  favoriteCharId: string
  showCompanion: boolean
  /** 自定义单手快捷键 */
  hotkeys: JpHotkeys
}

export interface JpSelectedTokenContext {
  token: JpTokenTuple
  tokenIndex: number
  lineKey: string
  ja: string
  zh: string
  speaker?: string
  vo?: string
  annotation: JpLineAnnotation | null
  anchorRect: {
    left: number
    top: number
    right: number
    bottom: number
    width: number
    height: number
  }
}

export interface JpJumpRequest {
  work: JpWork
  target: string
  lineKey?: string
}

export interface JpConjugationRow {
  label: string
  form: string
  reading: string
  hint: string
}
