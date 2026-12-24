/**
 * 日语学习离线分片懒加载层（Phase 0~3 全量能力：分片缓存 + 50 万句秒搜 + 章节难度/可读懂率 + 词书/角色/题库 + 12 形态活用器 + 自由文本前端轻分词）。
 */
import { site } from '@/data/site.config'
import type {
  JpCharactersPayload,
  JpConjugationRow,
  JpDictEntry,
  JpDifficultyIndex,
  JpDifficultyTuple,
  JpGrammarItem,
  JpJlptPayload,
  JpKanaBook,
  JpLineAnnotation,
  JpManifest,
  JpPreviewIndex,
  JpQuizPoolPayload,
  JpSearchHit,
  JpSearchRawRow,
  JpSectionAnnotation,
  JpTokenTuple,
  JpTop2000Payload,
  JpWork,
} from '@/types/jp'

const manifestCache = new Map<string, Promise<JpManifest | null>>()
const sectionCache = new Map<string, Promise<JpSectionAnnotation | null>>()
const shardCache = new Map<string, Promise<Record<string, JpDictEntry>>>()
const searchShardCache = new Map<string, Promise<Record<string, JpSearchRawRow[]>>>()
const kanaCache = new Map<string, Promise<JpKanaBook | null>>()
const grammarListCache = new Map<string, Promise<JpGrammarItem[]>>()
const grammarMapCache = new Map<string, Promise<Record<string, JpGrammarItem>>>()
const previewCache = new Map<string, Promise<JpPreviewIndex | null>>()
const difficultyCache = new Map<string, Promise<JpDifficultyIndex | null>>()
const top2000Cache = new Map<string, Promise<JpTop2000Payload | null>>()
const jlptCache = new Map<string, Promise<JpJlptPayload | null>>()
const charsCache = new Map<string, Promise<JpCharactersPayload | null>>()
const quizCache = new Map<string, Promise<JpQuizPoolPayload | null>>()

function remoteBase(): string {
  return site.jp.url.replace(/\/+$/, '')
}

async function fetchJpJson<T>(relPath: string): Promise<T | null> {
  if (!site.jp.enabled) return null
  const clean = relPath.replace(/^\/+/, '')
  if (import.meta.env.DEV) {
    try {
      const devRes = await fetch(`/__dev_jp__/${clean}`)
      if (devRes.ok) {
        return (await devRes.json()) as T
      }
    } catch {
      /* 退回远端独立仓库 */
    }
  }
  try {
    const res = await fetch(`${remoteBase()}/${clean}`)
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

/** 与 Python 端 build_helpers.fnv1a_hex 完全一致的 32-bit FNV-1a 分桶哈希 */
export function fnv1aHex(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return (h & 0xff).toString(16).padStart(2, '0')
}

export function loadJpManifest(): Promise<JpManifest | null> {
  const hit = manifestCache.get('m')
  if (hit) return hit
  const p = fetchJpJson<JpManifest>('manifest.json')
  manifestCache.set('m', p)
  return p
}

export async function loadJpTerraChapter(
  bookId: string,
  chapId: string,
): Promise<JpSectionAnnotation | null> {
  const manifest = await loadJpManifest()
  if (manifest && !manifest.fullCoverage && !(manifest.terra[bookId] || []).includes(chapId)) {
    return null
  }
  const key = `terra:${bookId}:${chapId}`
  const hit = sectionCache.get(key)
  if (hit) return hit
  const p = fetchJpJson<JpSectionAnnotation>(`ann/terra/${bookId}/${chapId}.json`)
  sectionCache.set(key, p)
  return p
}

export async function loadJpKivotosEpisode(epId: number): Promise<JpSectionAnnotation | null> {
  const manifest = await loadJpManifest()
  if (manifest && !manifest.fullCoverage && !manifest.kivotos.includes(epId)) {
    return null
  }
  const key = `kivotos:${epId}`
  const hit = sectionCache.get(key)
  if (hit) return hit
  const p = fetchJpJson<JpSectionAnnotation>(`ann/kivotos/${epId}.json`)
  sectionCache.set(key, p)
  return p
}

function shardHex(dictId: number): string {
  return (dictId & 0xff).toString(16).padStart(2, '0')
}

async function loadDictShard(hex: string): Promise<Record<string, JpDictEntry>> {
  const hit = shardCache.get(hex)
  if (hit) return hit
  const p = fetchJpJson<Record<string, JpDictEntry>>(`dict/shards/${hex}.json`).then((d) => d ?? {})
  shardCache.set(hex, p)
  return p
}

export async function loadJpDictEntry(dictId: number): Promise<JpDictEntry | null> {
  if (!dictId || dictId <= 0) return null
  const shard = await loadDictShard(shardHex(dictId))
  return shard[String(dictId)] ?? null
}

export async function loadJpDictBatch(dictIds: number[]): Promise<JpDictEntry[]> {
  const unique = Array.from(new Set(dictIds.filter((id) => id > 0)))
  if (!unique.length) return []
  const hexes = Array.from(new Set(unique.map((id) => shardHex(id))))
  const shards = await Promise.all(hexes.map((h) => loadDictShard(h)))
  const merged: Record<string, JpDictEntry> = {}
  for (const s of shards) Object.assign(merged, s)
  return unique.map((id) => merged[String(id)]).filter((e): e is JpDictEntry => Boolean(e))
}

async function loadSearchShard(hex: string): Promise<Record<string, JpSearchRawRow[]>> {
  const hit = searchShardCache.get(hex)
  if (hit) return hit
  const p = fetchJpJson<Record<string, JpSearchRawRow[]>>(`search/${hex}.json`).then((d) => d ?? {})
  searchShardCache.set(hex, p)
  return p
}

/** 50 万句双语台词秒搜（按词元/双字 bigram 拉 1~2 个几十 KB 分片） */
export async function searchJpLines(
  rawQuery: string,
  opts?: { work?: 'all' | JpWork; voOnly?: boolean; speaker?: string },
): Promise<JpSearchHit[]> {
  const q = rawQuery.trim()
  if (!q) return []

  const keys = new Set<string>([q])
  // 若输入中文长词（>=3字），同步查首尾 2 字 bigram 提高召回率
  if (/^[\u4e00-\u9fff]{3,}$/.test(q)) {
    keys.add(q.slice(0, 2))
    keys.add(q.slice(-2))
  } else if (q.length >= 2) {
    // 兼顾部分日语输入去尾标点
    const stripped = q.replace(/[。、！？?!\s]+/g, '')
    if (stripped) keys.add(stripped)
  }

  const hexes = Array.from(new Set(Array.from(keys).map((k) => fnv1aHex(k))))
  const shards = await Promise.all(hexes.map((h) => loadSearchShard(h)))

  const seenJa = new Set<string>()
  const out: JpSearchHit[] = []
  const spkQ = opts?.speaker?.trim().toLowerCase() || ''

  const pushRows = (rows: JpSearchRawRow[] | undefined, requireSubstring: boolean) => {
    if (!rows) return
    for (const r of rows) {
      const work: JpWork = r[0] === 0 ? 'terra' : 'kivotos'
      if (opts?.work && opts.work !== 'all' && work !== opts.work) continue
      if (opts?.voOnly && !r[6]) continue
      if (spkQ && !r[3].toLowerCase().includes(spkQ)) continue
      if (requireSubstring && !r[4].includes(q) && !r[5].includes(q)) continue
      if (seenJa.has(r[4])) continue
      seenJa.add(r[4])
      out.push({
        work,
        target: r[1],
        lineKey: r[2],
        speaker: r[3],
        ja: r[4],
        zh: r[5],
        vo: r[6],
      })
    }
  }

  for (const s of shards) {
    if (s[q]) pushRows(s[q], false)
    for (const k of keys) {
      if (k !== q && s[k]) pushRows(s[k], true)
    }
  }

  // 有官配原声的台词优先排前，其次按双作均衡与句子简洁度排序
  return out
    .sort((a, b) => Number(Boolean(b.vo)) - Number(Boolean(a.vo)) || a.ja.length - b.ja.length)
    .slice(0, 80)
}

export function loadJpKanaBook(): Promise<JpKanaBook | null> {
  const hit = kanaCache.get('kana')
  if (hit) return hit
  const p = fetchJpJson<JpKanaBook>('books/kana.json')
  kanaCache.set('kana', p)
  return p
}

export function loadJpGrammarList(): Promise<JpGrammarItem[]> {
  const hit = grammarListCache.get('list')
  if (hit) return hit
  const p = fetchJpJson<{ items: JpGrammarItem[] }>('books/grammar.json').then(
    (payload) => payload?.items ?? [],
  )
  grammarListCache.set('list', p)
  return p
}

export function loadJpGrammarMap(): Promise<Record<string, JpGrammarItem>> {
  const hit = grammarMapCache.get('grammar')
  if (hit) return hit
  const p = loadJpGrammarList().then((items) => {
    const map: Record<string, JpGrammarItem> = {}
    for (const item of items) map[item.id] = item
    return map
  })
  grammarMapCache.set('grammar', p)
  return p
}

export function loadJpPreviewIndex(): Promise<JpPreviewIndex | null> {
  const hit = previewCache.get('preview')
  if (hit) return hit
  const p = fetchJpJson<JpPreviewIndex>('books/preview-index.json')
  previewCache.set('preview', p)
  return p
}

export function loadJpDifficultyIndex(): Promise<JpDifficultyIndex | null> {
  const hit = difficultyCache.get('diff')
  if (hit) return hit
  const p = fetchJpJson<JpDifficultyIndex>('meta/difficulty.json')
  difficultyCache.set('diff', p)
  return p
}

/** 根据章节难度元组与用户已掌握词集，动态估算个人可读懂率（%） */
export function computePersonalReadability(
  tuple: JpDifficultyTuple | undefined,
  knownVocabIds: Set<number>,
): number {
  if (!tuple) return 0
  const [, avgLen, kanjiPct, stars, , coreIds] = tuple
  // 基础可读率：由汉字密度与句长推算入门基线（照顾“前几课+平假名有把握”的起点）
  const base = Math.max(
    28,
    Math.min(82, Math.round(92 - kanjiPct * 0.9 - avgLen * 0.65 - stars * 4)),
  )
  if (!coreIds.length) return base
  const matched = coreIds.filter((id) => knownVocabIds.has(id)).length
  const bonus = Math.round((matched / coreIds.length) * (98 - base))
  return Math.max(20, Math.min(99, base + bonus))
}

export function loadJpTop2000(): Promise<JpTop2000Payload | null> {
  const hit = top2000Cache.get('top2000')
  if (hit) return hit
  const p = fetchJpJson<JpTop2000Payload>('books/top2000.json')
  top2000Cache.set('top2000', p)
  return p
}

export function loadJpJlptBook(): Promise<JpJlptPayload | null> {
  const hit = jlptCache.get('jlpt')
  if (hit) return hit
  const p = fetchJpJson<JpJlptPayload>('books/jlpt.json')
  jlptCache.set('jlpt', p)
  return p
}

export function loadJpCharacters(): Promise<JpCharactersPayload | null> {
  const hit = charsCache.get('chars')
  if (hit) return hit
  const p = fetchJpJson<JpCharactersPayload>('books/characters.json')
  charsCache.set('chars', p)
  return p
}

export function loadJpQuizPool(): Promise<JpQuizPoolPayload | null> {
  const hit = quizCache.get('quiz')
  if (hit) return hit
  const p = fetchJpJson<JpQuizPoolPayload>('books/quiz-pool.json')
  quizCache.set('quiz', p)
  return p
}

/* ── 自由文本精读区：轻量前端日语分词（零外部巨型字典包） ─────── */

const FREE_SEGMENT_RE =
  /[\u4e00-\u9fff\u3400-\u4dbf々]+[\u3041-\u3096]*|[\u30a1-\u30faー]+|[\u3041-\u3096]+|[A-Za-z0-9]+|[^\s]/g

const COMMON_PARTICLES = new Set([
  'は',
  'が',
  'を',
  'に',
  'で',
  'と',
  'へ',
  'も',
  'の',
  'か',
  'ね',
  'よ',
  'から',
  'まで',
  'けど',
  'ので',
  'のに',
  'って',
  'だけ',
  'しか',
])

/** 在浏览器端即时切分任意粘贴日文（歌词/推文/字幕），并联动词典分片提供查词支持 */
export function tokenizeFreeTextLine(line: string): JpLineAnnotation {
  const rawMatches = line.match(FREE_SEGMENT_RE) ?? []
  const tokens: JpTokenTuple[] = []
  const bun: number[] = []

  for (const seg of rawMatches) {
    const isSym = /^[。、！？!?…「」『』（）()\s・—―.,:;-]+$/.test(seg)
    if (isSym) {
      tokens.push([seg, '', '', 'sym', '', 0, 0])
      continue
    }
    const isKanjiWord = /[\u4e00-\u9fff\u3400-\u4dbf々]/.test(seg)
    const isKata = /^[\u30a1-\u30faー]+$/.test(seg)
    const isPrt = COMMON_PARTICLES.has(seg)
    const pos = isPrt ? 'prt' : isKanjiWord ? 'n' : isKata ? 'n' : 'oth'
    if (!isPrt) bun.push(tokens.length)
    // 使用临时负 ID 或 0 标记自由文本词块（点选后通过 searchJpLines 反查双作语境与词典）
    tokens.push([seg, '', '', pos, isPrt ? '助词' : '', 0, 0])
  }

  const polite = /(?:です|ます|でした|ました)/.test(line)
  const mood = /[？?]|か$/.test(line) ? '疑问' : /[！!]/.test(line) ? '感叹' : '陈述'
  return {
    t: tokens,
    b: bun.length ? bun : [0],
    g: [],
    s: `${polite ? '敬体' : '简体'}·${mood}`,
  }
}

/* ── 纯前端动词/形容词 12 形态活用器 ──────────────────────────── */

const GODAN_ROWS: Record<
  string,
  { a: string; i: string; u: string; e: string; o: string; te: string; ta: string }
> = {
  う: { a: 'わ', i: 'い', u: 'う', e: 'え', o: 'お', te: 'って', ta: 'った' },
  く: { a: 'か', i: 'き', u: 'く', e: 'け', o: 'こ', te: 'いて', ta: 'いた' },
  ぐ: { a: 'が', i: 'ぎ', u: 'ぐ', e: 'げ', o: 'ご', te: 'いで', ta: 'いだ' },
  す: { a: 'さ', i: 'し', u: 'す', e: 'せ', o: 'そ', te: 'して', ta: 'した' },
  つ: { a: 'た', i: 'ち', u: 'つ', e: 'て', o: 'と', te: 'って', ta: 'った' },
  ぬ: { a: 'な', i: 'に', u: 'ぬ', e: 'ね', o: 'の', te: 'んで', ta: 'んだ' },
  ぶ: { a: 'ば', i: 'び', u: 'ぶ', e: 'べ', o: 'ぼ', te: 'んで', ta: 'んだ' },
  む: { a: 'ま', i: 'み', u: 'む', e: 'め', o: 'も', te: 'んで', ta: 'んだ' },
  る: { a: 'ら', i: 'り', u: 'る', e: 'れ', o: 'ろ', te: 'って', ta: 'った' },
}

/** 计算日语动词 / 形容词的完整 12 形态活用表（非活用词返回空数组） */
export function conjugateJapaneseWord(
  word: string,
  reading: string,
  pos: string,
  conjType: string,
): JpConjugationRow[] {
  if (!word) return []
  const r = reading || word

  if (conjType === 'vs' || word === 'する' || word.endsWith('する')) {
    const stem = word.endsWith('する') ? word.slice(0, -2) : word
    const rStem = r.endsWith('する') ? r.slice(0, -2) : r
    return [
      { label: '辞书形', form: `${stem}する`, reading: `${rStem}する`, hint: '原形/简体现在' },
      { label: 'ます形', form: `${stem}します`, reading: `${rStem}します`, hint: '敬体现在' },
      { label: 'ない形', form: `${stem}しない`, reading: `${rStem}しない`, hint: '简体否定' },
      { label: 'て形', form: `${stem}して`, reading: `${rStem}して`, hint: '接续/请求' },
      { label: 'た形', form: `${stem}した`, reading: `${rStem}した`, hint: '简体过去' },
      { label: '可能形', form: `${stem}できる`, reading: `${rStem}できる`, hint: '能够做……' },
      { label: '意志形', form: `${stem}しよう`, reading: `${rStem}しよう`, hint: '……吧/打算' },
      { label: 'ば假定', form: `${stem}すれば`, reading: `${rStem}すれば`, hint: '如果……' },
      { label: '命令形', form: `${stem}しろ`, reading: `${rStem}しろ`, hint: '命令口气' },
      { label: '被动形', form: `${stem}される`, reading: `${rStem}される`, hint: '被……' },
      { label: '使役形', form: `${stem}させる`, reading: `${rStem}させる`, hint: '让……做' },
      { label: 'たい形', form: `${stem}したい`, reading: `${rStem}したい`, hint: '想要……' },
    ]
  }

  if (conjType === 'vk' || word === '来る' || word === 'くる') {
    const k = word === '来る' ? '来' : ''
    return [
      { label: '辞书形', form: k ? '来る' : 'くる', reading: 'くる', hint: '原形' },
      { label: 'ます形', form: k ? '来ます' : 'きます', reading: 'きます', hint: '敬体' },
      { label: 'ない形', form: k ? '来ない' : 'こない', reading: 'こない', hint: '否定' },
      { label: 'て形', form: k ? '来て' : 'きて', reading: 'きて', hint: '接续' },
      { label: 'た形', form: k ? '来た' : 'きた', reading: 'きた', hint: '过去' },
      { label: '可能形', form: k ? '来られる' : 'こられる', reading: 'こられる', hint: '能来' },
      { label: '意志形', form: k ? '来よう' : 'こよう', reading: 'こよう', hint: '来吧' },
      { label: 'ば假定', form: k ? '来れば' : 'くれば', reading: 'くれば', hint: '如果来' },
      { label: '命令形', form: k ? '来い' : 'こい', reading: 'こい', hint: '过来！' },
      { label: '被动形', form: k ? '来られる' : 'こられる', reading: 'こられる', hint: '被动' },
      { label: '使役形', form: k ? '来させる' : 'こさせる', reading: 'こさせる', hint: '让……来' },
      { label: 'たい形', form: k ? '来たい' : 'きたい', reading: 'きたい', hint: '想来' },
    ]
  }

  if (conjType === 'v1' && word.endsWith('る')) {
    const stem = word.slice(0, -1)
    const rStem = r.endsWith('る') ? r.slice(0, -1) : r
    return [
      { label: '辞书形', form: word, reading: r, hint: '原形/简体现在' },
      { label: 'ます形', form: `${stem}ます`, reading: `${rStem}ます`, hint: '敬体现在' },
      { label: 'ない形', form: `${stem}ない`, reading: `${rStem}ない`, hint: '简体否定' },
      { label: 'て形', form: `${stem}て`, reading: `${rStem}て`, hint: '接续/请求' },
      { label: 'た形', form: `${stem}た`, reading: `${rStem}た`, hint: '简体过去' },
      { label: '可能形', form: `${stem}られる`, reading: `${rStem}られる`, hint: '能够……' },
      { label: '意志形', form: `${stem}よう`, reading: `${rStem}よう`, hint: '……吧/打算' },
      { label: 'ば假定', form: `${stem}れば`, reading: `${rStem}れば`, hint: '如果……' },
      { label: '命令形', form: `${stem}ろ`, reading: `${rStem}ろ`, hint: '命令口气' },
      { label: '被动形', form: `${stem}られる`, reading: `${rStem}られる`, hint: '被……' },
      { label: '使役形', form: `${stem}させる`, reading: `${rStem}させる`, hint: '让……做' },
      { label: 'たい形', form: `${stem}たい`, reading: `${rStem}たい`, hint: '想要……' },
    ]
  }

  if (conjType.startsWith('v5') || (pos === 'v' && GODAN_ROWS[word.slice(-1)])) {
    const last = word.slice(-1)
    const row = GODAN_ROWS[last]
    if (!row) return []
    const stem = word.slice(0, -1)
    const rStem = r.endsWith(last) ? r.slice(0, -1) : r
    const isIku = word === '行く' || word === 'いく'
    const teEnd = isIku ? 'って' : row.te
    const taEnd = isIku ? 'った' : row.ta
    const naiForm = word === 'ある' || word === '有る' ? 'ない' : `${stem}${row.a}ない`
    const naiRead = word === 'ある' || word === '有る' ? 'ない' : `${rStem}${row.a}ない`
    return [
      { label: '辞书形', form: word, reading: r, hint: '原形/简体现在' },
      {
        label: 'ます形',
        form: `${stem}${row.i}ます`,
        reading: `${rStem}${row.i}ます`,
        hint: '敬体现在',
      },
      { label: 'ない形', form: naiForm, reading: naiRead, hint: '简体否定' },
      { label: 'て形', form: `${stem}${teEnd}`, reading: `${rStem}${teEnd}`, hint: '接续/请求' },
      { label: 'た形', form: `${stem}${taEnd}`, reading: `${rStem}${taEnd}`, hint: '简体过去' },
      { label: '可能形', form: `${stem}${row.e}る`, reading: `${rStem}${row.e}る`, hint: '能够……' },
      {
        label: '意志形',
        form: `${stem}${row.o}う`,
        reading: `${rStem}${row.o}う`,
        hint: '……吧/打算',
      },
      { label: 'ば假定', form: `${stem}${row.e}ば`, reading: `${rStem}${row.e}ば`, hint: '如果……' },
      { label: '命令形', form: `${stem}${row.e}`, reading: `${rStem}${row.e}`, hint: '命令口气' },
      {
        label: '被动形',
        form: `${stem}${row.a}れる`,
        reading: `${rStem}${row.a}れる`,
        hint: '被……',
      },
      {
        label: '使役形',
        form: `${stem}${row.a}せる`,
        reading: `${rStem}${row.a}せる`,
        hint: '让……做',
      },
      {
        label: 'たい形',
        form: `${stem}${row.i}たい`,
        reading: `${rStem}${row.i}たい`,
        hint: '想要……',
      },
    ]
  }

  if ((conjType === 'adj-i' || pos === 'adj') && word.endsWith('い')) {
    const isIi = word === 'いい' || word === '良い' || word === 'よい'
    const stem = isIi ? 'よ' : word.slice(0, -1)
    const rStem = isIi ? 'よ' : r.endsWith('い') ? r.slice(0, -1) : r
    return [
      { label: '辞书形', form: word, reading: r, hint: '原形' },
      { label: '敬体', form: `${word}です`, reading: `${r}です`, hint: '礼貌肯定' },
      { label: '否定形', form: `${stem}くない`, reading: `${rStem}くない`, hint: '不……' },
      { label: '过去形', form: `${stem}かった`, reading: `${rStem}かった`, hint: '曾经……' },
      {
        label: '过去否定',
        form: `${stem}くなかった`,
        reading: `${rStem}くなかった`,
        hint: '曾经不……',
      },
      { label: 'て形', form: `${stem}くて`, reading: `${rStem}くて`, hint: '并列/原因' },
      { label: '副词化', form: `${stem}く`, reading: `${rStem}く`, hint: '修饰动词' },
      { label: 'ば假定', form: `${stem}ければ`, reading: `${rStem}ければ`, hint: '如果……' },
    ]
  }

  if (pos === 'na') {
    return [
      { label: '词干', form: word, reading: r, hint: '原形词干' },
      { label: '修饰名词', form: `${word}な`, reading: `${r}な`, hint: '+ 名词' },
      { label: '敬体', form: `${word}です`, reading: `${r}です`, hint: '礼貌肯定' },
      { label: '否定形', form: `${word}じゃない`, reading: `${r}じゃない`, hint: '口语否定' },
      { label: '过去形', form: `${word}だった`, reading: `${r}だった`, hint: '简体过去' },
      { label: 'て形', form: `${word}で`, reading: `${r}で`, hint: '并列/原因' },
      { label: '副词化', form: `${word}に`, reading: `${r}に`, hint: '修饰动词' },
      { label: '假定形', form: `${word}なら`, reading: `${r}なら`, hint: '如果……' },
    ]
  }

  return []
}

/** 根据声调核数值生成每个拍(mora)的高低电平序列（true=高, false=低），用于绘制声调折线图 */
export function buildPitchPattern(
  reading: string,
  pitch: number,
): { mora: string; high: boolean; drop: boolean }[] {
  if (!reading || pitch < 0) return []
  const SMALL = new Set([
    'ゃ',
    'ゅ',
    'ょ',
    'ぁ',
    'ぃ',
    'ぅ',
    'ぇ',
    'ぉ',
    'ャ',
    'ュ',
    'ョ',
    'ァ',
    'ィ',
    'ゥ',
    'ェ',
    'ォ',
  ])
  const moras: string[] = []
  for (const ch of reading) {
    if (SMALL.has(ch) && moras.length > 0) {
      moras[moras.length - 1] += ch
    } else {
      moras.push(ch)
    }
  }
  return moras.map((mora, idx) => {
    const pos = idx + 1
    const high = pitch === 0 ? pos >= 2 : pitch === 1 ? pos === 1 : pos >= 2 && pos <= pitch
    return { mora, high, drop: pitch > 0 && pos === pitch }
  })
}
