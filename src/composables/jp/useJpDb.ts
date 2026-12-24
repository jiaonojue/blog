/**
 * 日语学习纯前端持久化与生态层（IndexedDB + 集章解锁 + Gist 云同步 + Anki/MD 导出 + 可选 AI 深度精讲）。
 */
import { computed, reactive, ref, watch } from 'vue'
import {
  applyPassiveRecognized,
  createNewVocabCard,
  isWeakOrDueCard,
  pickChillReviewBatch,
  reviewFsrsCard,
} from '@/composables/jp/useJpFsrs'
import { unlockStamp } from '@/composables/useStampBook'
import type {
  FsrsRating,
  JpCorpusItem,
  JpDictEntry,
  JpJumpRequest,
  JpSettings,
  JpStudyLogDay,
  JpVocabCard,
} from '@/types/jp'

const DB_NAME = 'site-jp-study-v1'
const DB_VERSION = 1
const SETTINGS_KEY = 'site:jp:settings:v1'
const LEGACY_TERRA_BM_KEY = 'site:terra:bookmarks:v1'
const MIGRATED_KEY = 'site:jp:migrated-terra-bm:v1'
const GIST_FILENAME = 'echo-jp-study-backup.json'

const defaultSettings: JpSettings = {
  furiganaMode: 'all',
  speechRate: 1,
  loopPauseSec: 2,
  voiceName: '',
  voicevoxUrl: '',
  gistToken: '',
  gistId: '',
  lastSyncAt: 0,
  aiApiBase: '',
  aiModel: 'gpt-4o-mini',
  aiApiKey: '',
  favoriteCharId: '',
  showCompanion: true,
  hotkeys: {
    toggleZh: 'e',
    speak: 'r',
    bookmark: 's',
  },
}

export const jpSettings = reactive<JpSettings>({
  ...defaultSettings,
  hotkeys: { ...defaultSettings.hotkeys },
})

/** 全局跨组件跳转请求（例如从工作台点击「跳回原剧场」） */
export const pendingJpJump = ref<JpJumpRequest | null>(null)

export function requestJpJump(req: JpJumpRequest): void {
  pendingJpJump.value = req
}

const vocabMap = ref<Record<number, JpVocabCard>>({})
const corpusMap = ref<Record<string, JpCorpusItem>>({})
const logsMap = ref<Record<string, JpStudyLogDay>>({})
const dbReady = ref(false)

let dbPromise: Promise<IDBDatabase | null> | null = null
let initPromise: Promise<void> | null = null

function todayKey(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function loadSettings(): void {
  if (typeof localStorage === 'undefined') return
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<JpSettings>
      const hk = parsed.hotkeys
      Object.assign(jpSettings, parsed)
      jpSettings.hotkeys = { ...defaultSettings.hotkeys, ...(hk || {}) }
    }
  } catch {
    /* ignore */
  }
}

loadSettings()

watch(
  jpSettings,
  () => {
    if (typeof localStorage === 'undefined') return
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(jpSettings))
    } catch {
      /* ignore */
    }
  },
  { deep: true },
)

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('vocab')) {
          db.createObjectStore('vocab', { keyPath: 'dictId' })
        }
        if (!db.objectStoreNames.contains('corpus')) {
          db.createObjectStore('corpus', { keyPath: 'key' })
        }
        if (!db.objectStoreNames.contains('logs')) {
          db.createObjectStore('logs', { keyPath: 'day' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

async function idbGetAll<T>(storeName: 'vocab' | 'corpus' | 'logs'): Promise<T[]> {
  const db = await openDb()
  if (!db) return []
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly')
      const req = tx.objectStore(storeName).getAll()
      req.onsuccess = () => resolve((req.result as T[]) || [])
      req.onerror = () => resolve([])
    } catch {
      resolve([])
    }
  })
}

async function idbPut<T>(storeName: 'vocab' | 'corpus' | 'logs', item: T): Promise<void> {
  const db = await openDb()
  if (!db) return
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite')
      tx.objectStore(storeName).put(JSON.parse(JSON.stringify(item)))
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

async function idbDelete(storeName: 'vocab' | 'corpus' | 'logs', key: IDBValidKey): Promise<void> {
  const db = await openDb()
  if (!db) return
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite')
      tx.objectStore(storeName).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

async function migrateLegacyTerraBookmarks(): Promise<void> {
  if (typeof localStorage === 'undefined') return
  if (localStorage.getItem(MIGRATED_KEY)) return
  try {
    const raw = localStorage.getItem(LEGACY_TERRA_BM_KEY)
    if (raw) {
      const list = JSON.parse(raw) as Array<{
        bookId: string
        bookTitle: string
        chapterId: string
        chapterTitle: string
        lineId: string
        speaker?: string
        zh: string
        ja: string
        savedAt: number
      }>
      if (Array.isArray(list)) {
        for (const bm of list) {
          if (!bm.ja && !bm.zh) continue
          const target = `${bm.bookId}/${bm.chapterId}`
          const key = `terra:${target}:${bm.lineId}`
          if (!corpusMap.value[key]) {
            const item: JpCorpusItem = {
              key,
              work: 'terra',
              target,
              workTitle: bm.bookTitle || '明日方舟',
              chapterTitle: bm.chapterTitle || '',
              lineKey: bm.lineId,
              speaker: bm.speaker,
              ja: bm.ja || '',
              zh: bm.zh || '',
              tags: ['迁移收藏'],
              note: '',
              savedAt: bm.savedAt || Date.now(),
            }
            corpusMap.value[key] = item
            await idbPut('corpus', item)
          }
        }
      }
    }
    localStorage.setItem(MIGRATED_KEY, '1')
  } catch {
    /* ignore */
  }
}

function checkJpStamps(silent = false): void {
  const vLen = Object.keys(vocabMap.value).length
  const cLen = Object.keys(corpusMap.value).length
  const days = Object.values(logsMap.value).filter(
    (d) => d.reviews + d.addedWords + d.linesRead > 0,
  )
  const totalLines = days.reduce((s, d) => s + d.linesRead, 0)

  if (vLen >= 1) unlockStamp('jp-starter', silent)
  if (vLen + cLen >= 100) unlockStamp('jp-100', silent)
  if (days.length >= 7) unlockStamp('jp-7days', silent)
  if (totalLines >= 500) unlockStamp('jp-sea', silent)
}

export function ensureJpDbReady(): Promise<void> {
  if (initPromise) return initPromise
  initPromise = (async () => {
    const [vocabs, corpora, logs] = await Promise.all([
      idbGetAll<JpVocabCard>('vocab'),
      idbGetAll<JpCorpusItem>('corpus'),
      idbGetAll<JpStudyLogDay>('logs'),
    ])
    const vm: Record<number, JpVocabCard> = {}
    for (const v of vocabs) vm[v.dictId] = v
    vocabMap.value = vm

    const cm: Record<string, JpCorpusItem> = {}
    for (const c of corpora) cm[c.key] = c
    corpusMap.value = cm

    const lm: Record<string, JpStudyLogDay> = {}
    for (const l of logs) lm[l.day] = l
    logsMap.value = lm

    await migrateLegacyTerraBookmarks()
    checkJpStamps(true)
    dbReady.value = true
  })()
  return initPromise
}

async function bumpTodayLog(delta: Partial<Omit<JpStudyLogDay, 'day'>>): Promise<void> {
  const day = todayKey()
  const prev = logsMap.value[day] ?? { day, reviews: 0, addedWords: 0, linesRead: 0, charsRead: 0 }
  const next: JpStudyLogDay = {
    day,
    reviews: prev.reviews + (delta.reviews ?? 0),
    addedWords: prev.addedWords + (delta.addedWords ?? 0),
    linesRead: prev.linesRead + (delta.linesRead ?? 0),
    charsRead: (prev.charsRead ?? 0) + (delta.charsRead ?? 0),
  }
  logsMap.value = { ...logsMap.value, [day]: next }
  await idbPut('logs', next)
  checkJpStamps(false)
}

/** 请求可选用户自带 OpenAI 兼容 AI 长难句精讲（绝不自动触发，仅用户主动点击时发送） */
export async function requestAiSentenceExplain(
  ja: string,
  zh: string,
  style?: string,
): Promise<string> {
  const base = jpSettings.aiApiBase.trim().replace(/\/+$/, '')
  const key = jpSettings.aiApiKey.trim()
  const model = jpSettings.aiModel.trim() || 'gpt-4o-mini'
  if (!base || !key) {
    throw new Error('请先在「工作台 → 看板与设置」中填写你的 OpenAI 兼容 API Base 与 API Key。')
  }
  const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
  const prompt = [
    '你是一位友善的日语老师，面向“新标日学到动词但遗忘较多”的中文学习者。',
    '请用简洁清晰的中文精讲下面这句二次元游戏台词（控制在 220 字以内）：',
    '1) 主干结构与省略补全；2) 关键助词/动词活用或口语缩略；3) 语境语气与中文译文对照亮点。',
    `日文：${ja}`,
    zh ? `参考译文：${zh}` : '',
    style ? `语体：${style}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      messages: [{ role: 'user', content: prompt }],
    }),
  })
  if (!res.ok) {
    throw new Error(`AI 接口返回 HTTP ${res.status}，请检查端点地址、模型名或 Key。`)
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const content = data.choices?.[0]?.message?.content?.trim()
  if (!content) throw new Error('AI 未返回有效精讲内容。')
  return content
}

export function useJpDb() {
  void ensureJpDbReady()

  const vocabList = computed<JpVocabCard[]>(() =>
    Object.values(vocabMap.value).sort((a, b) => b.addedAt - a.addedAt),
  )

  const corpusList = computed<JpCorpusItem[]>(() =>
    Object.values(corpusMap.value).sort((a, b) => b.savedAt - a.savedAt),
  )

  const logsList = computed<JpStudyLogDay[]>(() =>
    Object.values(logsMap.value).sort((a, b) => a.day.localeCompare(b.day)),
  )

  const weakVocabIds = computed<Set<number>>(() => {
    const now = Date.now()
    const out = new Set<number>()
    for (const card of Object.values(vocabMap.value)) {
      if (isWeakOrDueCard(card, now)) out.add(card.dictId)
    }
    return out
  })

  const savedVocabIds = computed<Set<number>>(
    () => new Set(Object.keys(vocabMap.value).map((k) => Number(k))),
  )

  /** 已熟悉/稳固词 ID 集合（用于动态估算个人可读懂率 %） */
  const masteredVocabIds = computed<Set<number>>(() => {
    const out = new Set<number>()
    for (const card of Object.values(vocabMap.value)) {
      if (card.reps >= 1 && card.stability >= 1) out.add(card.dictId)
    }
    return out
  })

  const chillDueCount = computed(() => pickChillReviewBatch(vocabList.value, 99).length)

  const todayLog = computed<JpStudyLogDay>(
    () =>
      logsMap.value[todayKey()] ?? {
        day: todayKey(),
        reviews: 0,
        addedWords: 0,
        linesRead: 0,
        charsRead: 0,
      },
  )

  const totalLinesRead = computed(() => logsList.value.reduce((s, d) => s + d.linesRead, 0))
  const totalCharsRead = computed(() => logsList.value.reduce((s, d) => s + (d.charsRead ?? 0), 0))
  const activeStudyDays = computed(
    () => logsList.value.filter((d) => d.reviews + d.addedWords + d.linesRead > 0).length,
  )

  /** 连续打卡天数（若今天还没学，允许从昨天延续，绝不搞焦虑清零） */
  const streakDays = computed(() => {
    const active = new Set(
      logsList.value.filter((d) => d.reviews + d.addedWords + d.linesRead > 0).map((d) => d.day),
    )
    if (!active.size) return 0
    const d = new Date()
    if (!active.has(todayKey(d))) d.setDate(d.getDate() - 1)
    let streak = 0
    while (active.has(todayKey(d))) {
      streak += 1
      d.setDate(d.getDate() - 1)
    }
    return streak
  })

  /** JLPT N5~N1 收集进度统计 */
  const jlptCounts = computed(() => {
    const res = { N5: 0, N4: 0, N3: 0, N2: 0, N1: 0 }
    for (const c of vocabList.value) {
      if (c.jlpt === 5) res.N5 += 1
      else if (c.jlpt === 4) res.N4 += 1
      else if (c.jlpt === 3) res.N3 += 1
      else if (c.jlpt === 2) res.N2 += 1
      else if (c.jlpt === 1) res.N1 += 1
    }
    return res
  })

  function hasVocab(dictId: number): boolean {
    return Boolean(vocabMap.value[dictId])
  }

  function getVocab(dictId: number): JpVocabCard | undefined {
    return vocabMap.value[dictId]
  }

  async function addVocabFromDict(
    entry: JpDictEntry,
    source?: JpVocabCard['source'],
  ): Promise<JpVocabCard> {
    const existing = vocabMap.value[entry.id]
    if (existing) return existing
    const card = createNewVocabCard({
      dictId: entry.id,
      word: entry.w,
      reading: entry.r,
      pitch: entry.p,
      zh: entry.z,
      jlpt: entry.j,
      pos: entry.pos,
      conjType: entry.ct,
      source,
    })
    vocabMap.value = { ...vocabMap.value, [card.dictId]: card }
    await idbPut('vocab', card)
    await bumpTodayLog({ addedWords: 1 })
    return card
  }

  async function removeVocab(dictId: number): Promise<void> {
    if (!vocabMap.value[dictId]) return
    const next = { ...vocabMap.value }
    delete next[dictId]
    vocabMap.value = next
    await idbDelete('vocab', dictId)
  }

  async function rateVocab(dictId: number, rating: FsrsRating): Promise<JpVocabCard | null> {
    const cur = vocabMap.value[dictId]
    if (!cur) return null
    const updated = reviewFsrsCard(cur, rating)
    vocabMap.value = { ...vocabMap.value, [dictId]: updated }
    await idbPut('vocab', updated)
    await bumpTodayLog({ reviews: 1 })
    return updated
  }

  async function markVocabPassiveKnown(dictId: number): Promise<JpVocabCard | null> {
    const cur = vocabMap.value[dictId]
    if (!cur) return null
    const updated = applyPassiveRecognized(cur)
    vocabMap.value = { ...vocabMap.value, [dictId]: updated }
    await idbPut('vocab', updated)
    await bumpTodayLog({ reviews: 1 })
    return updated
  }

  function recordLineRead(jaText: string): void {
    const clean = jaText.trim()
    if (!clean) return
    void bumpTodayLog({ linesRead: 1, charsRead: clean.length })
  }

  function unlockSearchStamp(): void {
    unlockStamp('jp-sea', false)
  }

  function hasCorpus(key: string): boolean {
    return Boolean(corpusMap.value[key])
  }

  async function toggleCorpusItem(
    item: Omit<JpCorpusItem, 'tags' | 'note' | 'savedAt'>,
  ): Promise<boolean> {
    if (corpusMap.value[item.key]) {
      const next = { ...corpusMap.value }
      delete next[item.key]
      corpusMap.value = next
      await idbDelete('corpus', item.key)
      return false
    }
    const full: JpCorpusItem = {
      ...item,
      tags: [],
      note: '',
      savedAt: Date.now(),
    }
    corpusMap.value = { ...corpusMap.value, [full.key]: full }
    await idbPut('corpus', full)
    checkJpStamps(false)
    return true
  }

  async function updateCorpusMeta(
    key: string,
    patch: { tags?: string[]; note?: string },
  ): Promise<void> {
    const cur = corpusMap.value[key]
    if (!cur) return
    const next: JpCorpusItem = {
      ...cur,
      tags: patch.tags ?? cur.tags,
      note: patch.note ?? cur.note,
    }
    corpusMap.value = { ...corpusMap.value, [key]: next }
    await idbPut('corpus', next)
  }

  async function removeCorpusItem(key: string): Promise<void> {
    if (!corpusMap.value[key]) return
    const next = { ...corpusMap.value }
    delete next[key]
    corpusMap.value = next
    await idbDelete('corpus', key)
  }

  function exportBackupJson(): string {
    // 导出备份时剔除本机私密凭据（Gist Token / AI Key），防止误分享泄露
    const safeSettings = {
      ...jpSettings,
      gistToken: '',
      aiApiKey: '',
    }
    return JSON.stringify(
      {
        version: 2,
        exportedAt: new Date().toISOString(),
        settings: safeSettings,
        vocab: vocabList.value,
        corpus: corpusList.value,
        logs: logsList.value,
      },
      null,
      2,
    )
  }

  async function importBackupJson(rawText: string): Promise<{ vocab: number; corpus: number }> {
    const parsed = JSON.parse(rawText) as {
      settings?: Partial<JpSettings>
      vocab?: JpVocabCard[]
      corpus?: JpCorpusItem[]
      logs?: JpStudyLogDay[]
    }
    let vCount = 0
    let cCount = 0
    if (parsed.settings) {
      const { gistToken: _gt, aiApiKey: _ak, hotkeys, ...rest } = parsed.settings
      Object.assign(jpSettings, rest)
      if (hotkeys) jpSettings.hotkeys = { ...jpSettings.hotkeys, ...hotkeys }
    }
    if (Array.isArray(parsed.vocab)) {
      const nextV = { ...vocabMap.value }
      for (const card of parsed.vocab) {
        if (typeof card.dictId === 'number' && card.word) {
          nextV[card.dictId] = card
          await idbPut('vocab', card)
          vCount += 1
        }
      }
      vocabMap.value = nextV
    }
    if (Array.isArray(parsed.corpus)) {
      const nextC = { ...corpusMap.value }
      for (const item of parsed.corpus) {
        if (item.key && (item.ja || item.zh)) {
          nextC[item.key] = item
          await idbPut('corpus', item)
          cCount += 1
        }
      }
      corpusMap.value = nextC
    }
    if (Array.isArray(parsed.logs)) {
      const nextL = { ...logsMap.value }
      for (const log of parsed.logs) {
        if (log.day) {
          nextL[log.day] = log
          await idbPut('logs', log)
        }
      }
      logsMap.value = nextL
    }
    checkJpStamps(true)
    return { vocab: vCount, corpus: cCount }
  }

  /** 导出 Anki 兼容制表符卡包（.tsv，可直接导入 Anki，支持读音/声调/双语例句） */
  function exportAnkiTsv(): string {
    const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ').trim()
    const rows = [
      '#separator:tab',
      '#html:true',
      '#columns:Front\tBack\tTags',
      ...vocabList.value.map((c) => {
        const pitchStr = c.pitch >= 0 ? ` [${c.pitch}]` : ''
        const ex = c.source?.ja
          ? `<br><small>${clean(c.source.ja)}<br>${clean(c.source.zh)}</small>`
          : ''
        const front = `${clean(c.word)}${c.source?.ja ? `<br><small>${clean(c.source.ja)}</small>` : ''}`
        const back = `<b>${clean(c.reading)}${pitchStr}</b><br>${clean(c.zh)}${ex}`
        const tags = [c.jlpt ? `JLPT_N${c.jlpt}` : '', c.source?.work || '']
          .filter(Boolean)
          .join(' ')
        return `${front}\t${back}\t${tags}`
      }),
    ]
    return rows.join('\n')
  }

  /** 导出 Markdown 学习笔记清单（生词表 + 双作语料本） */
  function exportMarkdownNotes(): string {
    const lines: string[] = [
      `# 日语沉浸学习笔记（${todayKey()}）`,
      '',
      `> 生词卡：${vocabList.value.length} 条 · 双作语料：${corpusList.value.length} 条 · 累计阅读：${totalLinesRead.value} 句（${totalCharsRead.value} 字）`,
      '',
      '## 一、生词本',
      '',
      '| 词条 | 读音 | 声调 | 等级 | 释义 | 出处例句 |',
      '| --- | --- | --- | --- | --- | --- |',
    ]
    for (const c of vocabList.value) {
      const p = c.pitch >= 0 ? String(c.pitch) : '-'
      const j = c.jlpt ? `N${c.jlpt}` : '-'
      const ex = c.source?.ja ? `${c.source.ja}（${c.source.zh}）`.replace(/\|/g, '/') : '-'
      lines.push(`| ${c.word} | ${c.reading} | ${p} | ${j} | ${c.zh.replace(/\|/g, '/')} | ${ex} |`)
    }
    lines.push('', '## 二、双作收藏语料本', '')
    for (const item of corpusList.value) {
      const workName = item.work === 'terra' ? '明日方舟' : '蔚蓝档案'
      lines.push(`### [${workName}] ${item.workTitle} · ${item.chapterTitle}`)
      if (item.speaker) lines.push(`- 角色：${item.speaker}`)
      lines.push(`- 日文：${item.ja}`)
      if (item.zh) lines.push(`- 中文：${item.zh}`)
      if (item.tags.length) lines.push(`- 标签：${item.tags.map((t) => `#${t}`).join(' ')}`)
      if (item.note) lines.push(`- 笔记：${item.note}`)
      lines.push('')
    }
    return lines.join('\n')
  }

  /** 上传备份到个人私有 GitHub Gist */
  async function pushToGist(): Promise<string> {
    const token = jpSettings.gistToken.trim()
    if (!token) throw new Error('请先填写带有 gist 权限的 GitHub Personal Access Token。')
    const content = exportBackupJson()
    const body = {
      description: '回声记录 · 日语沉浸学习同步备份',
      public: false,
      files: { [GIST_FILENAME]: { content } },
    }
    const gid = jpSettings.gistId.trim()
    const url = gid
      ? `https://api.github.com/gists/${encodeURIComponent(gid)}`
      : 'https://api.github.com/gists'
    const res = await fetch(url, {
      method: gid ? 'PATCH' : 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    if (!res.ok)
      throw new Error(`Gist 上传失败（HTTP ${res.status}），请检查 Token 权限或 Gist ID。`)
    const data = (await res.json()) as { id: string }
    jpSettings.gistId = data.id
    jpSettings.lastSyncAt = Date.now()
    return data.id
  }

  /** 从个人 GitHub Gist 拉取并合并学习记录 */
  async function pullFromGist(): Promise<{ vocab: number; corpus: number }> {
    const token = jpSettings.gistToken.trim()
    const gid = jpSettings.gistId.trim()
    if (!gid) throw new Error('请先填写 Gist ID（或先执行一次上传自动生成）。')
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json' }
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gid)}`, { headers })
    if (!res.ok) throw new Error(`Gist 拉取失败（HTTP ${res.status}）。`)
    const data = (await res.json()) as { files?: Record<string, { content?: string }> }
    const raw = data.files?.[GIST_FILENAME]?.content
    if (!raw) throw new Error(`未在 Gist 中找到 ${GIST_FILENAME}。`)
    const merged = await importBackupJson(raw)
    jpSettings.lastSyncAt = Date.now()
    return merged
  }

  return {
    dbReady,
    jpSettings,
    vocabMap,
    vocabList,
    corpusMap,
    corpusList,
    logsList,
    weakVocabIds,
    savedVocabIds,
    masteredVocabIds,
    chillDueCount,
    todayLog,
    totalLinesRead,
    totalCharsRead,
    activeStudyDays,
    streakDays,
    jlptCounts,
    hasVocab,
    getVocab,
    addVocabFromDict,
    removeVocab,
    rateVocab,
    markVocabPassiveKnown,
    recordLineRead,
    unlockSearchStamp,
    hasCorpus,
    toggleCorpusItem,
    updateCorpusMeta,
    removeCorpusItem,
    exportBackupJson,
    importBackupJson,
    exportAnkiTsv,
    exportMarkdownNotes,
    pushToGist,
    pullFromGist,
  }
}
