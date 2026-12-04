/**
 * 一次性迁移：把评分表 174 条并入动漫年表主数据 items/{id}.json。
 *
 * 【它做什么】
 *   1. 读 data-repo/data/anime.json（评分/年份/封面）+ hints + aliases
 *   2. 每条到 AniList 挂上官方资料（romaji / 原名 / 制作公司 / 类型）
 *      —— 有 anilistId 的直接查，没有的按别名或中文名搜索、年份校对
 *   3. 生成稳定英文 slug（重名追加年份）
 *   4. 原复合 status 拆成 media[]（媒介）和 watch（观看状态）
 *   5. 封面从 /art/anime/{bid}.webp 复制为 /images/anime/{id}.webp（不重压缩，原图已达标）
 *   6. 写 items/{id}.json + 迁移报告 raw/anime/migration-report.json
 *
 * 【它不做什么】
 *   - 不动原 data-repo/data/anime.json（派生脚本会从 items 重新生成它）
 *   - 不写正式简介：summary 先用猜番提示占位、introduction 留空，
 *     正式文案由站主/AI 审定后写进 items（见 docs/anime-pipeline.md）
 *
 * 【怎么跑】node scripts/anime/migrate-174.mjs [--force]
 *   可重复执行：已存在的 items/{id}.json 不会被覆盖（除非 --force）。
 */
import { existsSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  PUBLIC,
  RAW,
  ITEMS_DIR,
  IMAGES_DIR,
  anilistQuery,
  slugify,
  readJson,
  writeJson,
  ensureDir,
  prettierWrite,
  ipKey,
} from './lib.mjs'
import { GENRE_ZH, TAG_ZH, FORMAT_ROLE } from './genres-map.mjs'

const FORCE = process.argv.includes('--force')
const REPORT_PATH = join(RAW, 'migration-report.json')

/** 底表三条硬伤的手工修正（越狱兔无年份等），写理由便于以后核对 */
const TWEAKS = {
  越狱兔: { year: 2006, note: '底表缺年份；Usavich 2006 年起在 canal+ 系播出，取首播年' },
}

/* ── AniList 查询 ────────────────────────────────────────── */

const MEDIA_QUERY = `
query ($id: Int) {
  Media(id: $id, type: ANIME) {
    id format startDate { year month day } endDate { year month day }
    title { romaji english native }
    studios(isMain: true) { nodes { name } }
    genres tags { name rank }
    averageScore siteUrl
  }
}`

const SEARCH_QUERY = `
query ($search: String) {
  Page(page: 1, perPage: 6) {
    media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
      id format startDate { year month day }
      title { romaji english native }
      studios(isMain: true) { nodes { name } }
      genres tags { name rank }
      averageScore siteUrl
    }
  }
}`

/** 从 AniList 条目里挑主要制作公司 */
function mainStudio(media) {
  return media.studios?.nodes?.[0]?.name ?? ''
}

/** 按词条 + 大致年份搜索 AniList，返回最匹配的一条（或 null） */
async function searchMatch(term, year) {
  if (!term) return null
  const data = await anilistQuery(SEARCH_QUERY, { search: term })
  const candidates = (data.Page?.media ?? []).filter((m) => FORMAT_ROLE[m.format] !== 'skip')
  if (!candidates.length) return null
  // 计分：年份贴近 +2，标题互含 +1
  let best = null
  let bestScore = -1
  for (const m of candidates) {
    const y = m.startDate?.year ?? 0
    let score = 0
    if (year && Math.abs(y - year) <= 1) score += 2
    else if (year && Math.abs(y - year) <= 3) score += 1
    const titles = [m.title.romaji, m.title.english, m.title.native].filter(Boolean)
    if (titles.some((t) => t.includes(term) || term.includes(t))) score += 1
    if (score > bestScore) {
      bestScore = score
      best = m
    }
  }
  // 完全无依据的候选不要——宁缺毋滥，失败的条目进报告人工处理
  return bestScore > 0 ? best : null
}

/* ── status 拆解与枚举 ───────────────────────────────────── */

const MEDIA_WORDS = ['动漫', '小说', '游戏', '漫画']
const WATCH_WORDS = ['未看', '未完', '忘了', '云']

/** 复合 status（"动漫+小说"/"未完"…）拆成 media 数组和观看状态 */
function splitLegacyStatus(status) {
  const media = MEDIA_WORDS.filter((w) => status.includes(w))
  const watch = WATCH_WORDS.find((w) => status.includes(w)) ?? ''
  return { media: media.length ? media : ['动漫'], watch }
}

/** items.status 枚举：按首播日期对当前时刻判定，规则见 docs/anime-data-rules.md §6 */
function chronicleStatus(startDate, year) {
  if (!startDate?.year) return 'finished'
  const start = new Date(startDate.year, (startDate.month ?? 1) - 1, startDate.day ?? 1)
  const now = new Date()
  if (start > now) return 'upcoming'
  const days = (now - start) / 86_400_000
  if (days <= 100) return 'ongoing'
  return year <= 2010 ? 'classic' : 'finished'
}

/* ── 标签 ────────────────────────────────────────────────── */

/** AniList genres + 高 rank tags → 中文标签（没映射的丢弃，规则见 genres-map.mjs） */
function chineseTags(media, extraAliases) {
  const out = []
  for (const g of media.genres ?? []) {
    const zh = GENRE_ZH[g]
    if (zh && !out.includes(zh)) out.push(zh)
  }
  const hotTags = (media.tags ?? [])
    .filter((t) => t.rank >= 60)
    .map((t) => TAG_ZH[t.name])
    .filter(Boolean)
  for (const zh of hotTags) {
    if (out.length >= 6) break
    if (!out.includes(zh)) out.push(zh)
  }
  // 底表 status 里自带的媒介信息也进标签（评分表用户已习惯这个维度）
  for (const m of extraAliases) {
    if (out.length >= 6) break
    if (!out.includes(m)) out.push(m)
  }
  return out
}

/* ── 主流程 ──────────────────────────────────────────────── */

const legacy = readJson(join(PUBLIC, 'data', 'anime.json'))
const hints = readJson(join(PUBLIC, 'data', 'anime-hints.json'), {})
const aliasesFile = readJson(join(PUBLIC, 'data', 'anime-aliases.json'), {})

ensureDir(ITEMS_DIR)
ensureDir(IMAGES_DIR)

const usedSlugs = new Set()
/** 同 IP 撞车的条目先记下，报告里人工裁决 */
const ipKeySeen = new Map()

/* 断点续传：上次成功的条目直接跳过，不重复消耗 AniList 配额。
   报告里的 name→id 映射同时用来补齐 usedSlugs，防止重跑时 slug 被新条目抢注。 */
const report = { ok: [], manual: [], skipped: [], at: new Date().toISOString() }
if (existsSync(REPORT_PATH) && !FORCE) {
  const prev = readJson(REPORT_PATH, { ok: [], manual: [] })
  for (const prevOk of prev.ok ?? []) {
    if (existsSync(join(ITEMS_DIR, `${prevOk.id}.json`))) {
      report.ok.push(prevOk)
      usedSlugs.add(prevOk.id)
    }
  }
  const alreadyOk = new Set(report.ok.map((r) => r.name))
  console.log(
    `断点续传：已入库 ${report.ok.length} 条，本次只处理剩余 ${legacy.length - alreadyOk.size} 条`,
  )
  for (let i = legacy.length - 1; i >= 0; i--) {
    if (alreadyOk.has(legacy[i].name)) legacy.splice(i, 1)
  }
}

/** 封面文件名（Bangumi subject id）→ 本地旧路径 */
function legacyCoverPath(entry) {
  return join(PUBLIC, entry.cover.replace(/^\//, ''))
}

let done = 0
for (const entry of legacy) {
  done++
  const label = `${done}/${legacy.length} ${entry.name}`

  // 同一 IP 的两条不同名条目（规则不允许）：不自动合并，人工裁决
  const tweak = TWEAKS[entry.name] ?? {}
  const year = entry.year ?? tweak.year
  void ipKeySeen // 报告阶段统一检查（见文件末尾）

  if (!year) {
    report.manual.push({ name: entry.name, reason: '无年份且无 TWEAKS 修正' })
    console.warn(`! ${label}：无年份，跳过（进报告人工处理）`)
    continue
  }

  /* 1. 挂 AniList 资料 */
  let media = null
  if (entry.anilistId) {
    try {
      media = await anilistQuery(MEDIA_QUERY, { id: entry.anilistId })
      if (media?.Media) media = media.Media
      else media = null
    } catch (err) {
      console.warn(`  ${label}：anilistId ${entry.anilistId} 查询失败（${err.message}），转搜索`)
      media = null
    }
  }
  if (!media) {
    const aliasEnglish = [aliasesFile[entry.name], entry.name]
      .flat()
      .find((t) => /^[\x20-\x7e]+$/.test(t))
    media = (await searchMatch(aliasEnglish, year)) ?? (await searchMatch(entry.name, year))
    if (!media) {
      report.manual.push({ name: entry.name, reason: 'AniList 未匹配到（别名与中文名搜索均失败）' })
      console.warn(`! ${label}：AniList 未匹配，跳过`)
      continue
    }
  }

  /* 2. slug：romaji 优先，english 兜底；冲突加年份 */
  const base = slugify(media.title.romaji || media.title.english || entry.name)
  let id = base
  if (usedSlugs.has(id)) {
    id = `${base}-${year}`
    if (usedSlugs.has(id)) {
      report.manual.push({ name: entry.name, reason: `slug 三连冲突：${base}` })
      console.warn(`! ${label}：slug 冲突无法自动处理，跳过`)
      continue
    }
  }
  usedSlugs.add(id)

  /* 3. 拆字段、写 items */
  const { media: mediaArr, watch } = splitLegacyStatus(entry.status)
  const hint = hints[entry.name] ?? null
  const status = chronicleStatus(media.startDate, year)
  const noteParts = []
  if (tweak.note) noteParts.push(tweak.note)
  if (watch) noteParts.push(`观看状态：${watch}`)

  const item = {
    id,
    title: entry.name,
    originalTitle: media.title.native || media.title.romaji || entry.name,
    aliases: [
      ...(media.title.romaji && media.title.romaji !== entry.name ? [media.title.romaji] : []),
      ...(media.title.english && media.title.english !== entry.name ? [media.title.english] : []),
      ...(hint?.aliases ?? []),
    ],
    year,
    status,
    cover: `/images/anime/${id}.webp`,
    /** summary 先用猜番提示占位（谜语气后续统一改写）；introduction 留空待补 */
    summary: hint?.hint ?? '',
    introduction: '',
    studio: mainStudio(media),
    tags: chineseTags(media, mediaArr),
    note: noteParts.join('；'),
    media: mediaArr,
    watch,
    ratings: {
      art: entry.art,
      sound: entry.sound,
      char: entry.char,
      logic: entry.logic,
      plot: entry.plot,
      theme: entry.theme,
      taste: entry.taste,
      score: entry.score,
    },
    hint: hint?.hint ?? '',
    legacy: {
      /** 底表 name（叠加层以它为键）与旧封面路径，评分表派生要用 */
      name: entry.name,
      legacyCover: entry.cover,
      anilistId: media.id,
    },
  }

  const target = join(ITEMS_DIR, `${id}.json`)
  if (existsSync(target) && !FORCE) {
    report.skipped.push({ id, name: entry.name, reason: 'items 已存在（--force 可覆盖）' })
    continue
  }
  writeJson(target, item)

  /* 4. 封面：原图已 ≤80KB，直接改名复制 */
  const srcCover = legacyCoverPath(entry)
  if (existsSync(srcCover)) {
    copyFileSync(srcCover, join(IMAGES_DIR, `${id}.webp`))
  } else {
    report.manual.push({ id, name: entry.name, reason: `旧封面不存在：${entry.cover}` })
  }

  report.ok.push({ id, name: entry.name, year, anilistId: media.id, status })
  console.log(`+ ${label} → ${id} (${status})`)
}

/* 5. 同 IP 撞车检查：不同名字但 ipKey 相同的两条要人工裁决 */
for (const entry of legacy) {
  const mediaRow = report.ok.find((r) => r.name === entry.name)
  if (!mediaRow) continue
  const item = readJson(join(ITEMS_DIR, `${mediaRow.id}.json`))
  const key = ipKey(item.originalTitle)
  if (ipKeySeen.has(key) && ipKeySeen.get(key) !== mediaRow.id) {
    report.manual.push({
      name: entry.name,
      reason: `与 ${ipKeySeen.get(key)} 原名归并键相同（疑似同 IP 拆了两条），按规则应合并`,
    })
  } else {
    ipKeySeen.set(key, mediaRow.id)
  }
}

prettierWrite(['data-repo/data/anime/items'])

writeJson(REPORT_PATH, report)
console.log(
  `\n迁移完成：成功 ${report.ok.length}，跳过 ${report.skipped.length}，人工 ${report.manual.length}`,
)
if (report.manual.length) {
  console.log('人工处理清单 →', REPORT_PATH)
  for (const m of report.manual) console.log(`  - ${m.name}: ${m.reason}`)
}
