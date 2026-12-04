/**
 * IP 聚合 + 生成 items/{id}.json —— "添加 xxxx 年到 xxxx 年的所有番剧"的主工序。
 *
 * 【怎么跑】
 *   npm run anime:items -- --from 1995 --to 1997
 *   （前置：anime:fetch 和 anime:zh 已把这两段年份的原始数据抓完）
 *
 * 【它做什么】
 *   1. 读 raw/anilist/{year}-{season}.json 全部条目
 *   2. 过滤：adult 已在 fetch 时剔除；MUSIC/OTHER 不收；SPECIAL 不单独建条
 *   3. IP 归并（docs/anime-data-rules.md §1/§2）：
 *        - 先建"主体"条目（TV / TV_SHORT / ONA），归并键 = ipKey(原名)
 *        - MOVIE / OVA 用剥离续作标记后的键去挂靠已有主体；挂不上 → 独立成条
 *          （"IP 只有剧场版"的收录场景）
 *        - year 一律取最早动画化年份
 *   4. slug = romaji → kebab-case，冲突加年份
 *   5. 中文资料从 raw/moegirl/ 缓存取（低置信条目在报告里列出）
 *   6. 封面下载 AniList extraLarge → raw/covers/{id}.(jpg|png)
 *   7. 写 items/{id}.json —— merge 策略：已存在的文件只补缺失字段，
 *      站主/AI 手写的 summary / introduction / aliases 永不被覆盖
 *
 * 【它不做什么】
 *   - 不写正式简介（summary 只用萌娘摘要截断占位，introduction 留空）
 *   - 不动评分：ratings 只来自评分表迁移或站主手工
 *   - 转码 webp 由 scripts/anime/optimize-covers.py 单独跑（Python + PIL）
 *
 * 【人工复核】跑完看 raw/anime/items-report.json：
 *   - moegirlLowConfidence：中文资料疑似匹配错的
 *   - movieOrphan：独立成条的剧场版（确认是否真该独立）
 *   - specialDropped：被丢弃的特别篇（确认不属于任何已收 IP）
 */
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  RAW,
  ITEMS_DIR,
  IMAGES_DIR,
  anilistQuery,
  slugify,
  ipKey,
  readJson,
  writeJson,
  ensureDir,
  prettierWrite,
} from './lib.mjs'
import { GENRE_ZH, TAG_ZH, FORMAT_ROLE } from './genres-map.mjs'

const COVER_QUERY = `
query ($id: Int) {
  Media(id: $id, type: ANIME) { coverImage { extraLarge } }
}`

function parseArgs() {
  const args = process.argv.slice(2)
  const get = (k) => {
    const i = args.indexOf(k)
    return i >= 0 ? Number(args[i + 1]) : undefined
  }
  return { from: get('--from') ?? 1995, to: get('--to') ?? 2027 }
}

/** status 枚举（docs/anime-data-rules.md §6）：按首播日期对当前时刻判定 */
function chronicleStatus(startDate, year) {
  if (!startDate?.year) return 'finished'
  const start = new Date(startDate.year, (startDate.month ?? 1) - 1, startDate.day ?? 1)
  const now = new Date()
  if (start > now) return 'upcoming'
  const days = (now - start) / 86_400_000
  if (days <= 100) return 'ongoing'
  return year <= 2010 ? 'classic' : 'finished'
}

function chineseTags(genres, tags) {
  const out = []
  for (const g of genres ?? []) {
    const zh = GENRE_ZH[g]
    if (zh && !out.includes(zh)) out.push(zh)
  }
  for (const t of tags ?? []) {
    if (out.length >= 6) break
    if (t.rank < 60) continue
    const zh = TAG_ZH[t.name]
    if (zh && !out.includes(zh)) out.push(zh)
  }
  return out
}

/** 萌娘摘要截断成 summary 占位（正式文案后续人工/改写） */
function placeholderSummary(extract) {
  const clean = (extract ?? '').replace(/\s+/g, '').slice(0, 80)
  return clean
}

const { from, to } = parseArgs()
const anilistDir = join(RAW, 'anilist')
const moegirlDir = join(RAW, 'moegirl')
const coversDir = join(RAW, 'covers')
ensureDir(coversDir)
ensureDir(ITEMS_DIR)
ensureDir(IMAGES_DIR)

/* ── 1. 读原始条目 ───────────────────────────────────────── */

const all = []
let skippedCountry = 0
for (const f of readdirSync(anilistDir).filter((f) => f.endsWith('.json'))) {
  const [y] = f.split('-')
  if (Number(y) < from || Number(y) > to) continue
  const { items } = readJson(join(anilistDir, f))
  for (const m of items) {
    // 站主要日本动画；countryOfOrigin 是 AniList 的权威字段，
    // 没有该字段的旧缓存由 tmp/anime-country.mjs 补齐后才进管道。
    if (m.countryOfOrigin && m.countryOfOrigin !== 'JP') {
      skippedCountry++
      continue
    }
    all.push(m)
  }
}
console.log(`原始条目：${all.length}（${from}—${to}，按日本动画过滤掉 ${skippedCountry} 条）`)

/* ── 2/3. 过滤 + IP 归并 ─────────────────────────────────── */

/** @type {Map<string, {ids:number[], main:object|null, earliest:object, roles:Set<string>}>} */
const ips = new Map()
const report = {
  at: new Date().toISOString(),
  main: 0,
  movieOrphan: [],
  ovaOrphan: [],
  specialDropped: [],
  moegirlLowConfidence: [],
  mergedInto: {}, // ipKey → 主条目 id
}

function ipBucketOf(m) {
  const key = ipKey(m.title.native || m.title.romaji || m.title.english || `id-${m.id}`)
  if (!ips.has(key)) {
    ips.set(key, { key, ids: [], main: null, earliest: m, roles: new Set() })
  }
  const bucket = ips.get(key)
  bucket.ids.push(m.id)
  bucket.roles.add(FORMAT_ROLE[m.format] ?? 'extra')
  // 最早动画化年份的代表条目：TV 优先于 MOVIE，再比 startDate
  const startOf = (x) =>
    (x.startDate?.year ?? 9999) * 10000 +
    (x.startDate?.month ?? 12) * 100 +
    (x.startDate?.day ?? 31)
  const rankOf = (x) => (FORMAT_ROLE[x.format] === 'main' ? 0 : 1)
  if (
    rankOf(m) < rankOf(bucket.earliest) ||
    (rankOf(m) === rankOf(bucket.earliest) && startOf(m) < startOf(bucket.earliest))
  ) {
    bucket.earliest = m
  }
  if (FORMAT_ROLE[m.format] === 'main' && !bucket.main) bucket.main = m
  return bucket
}

// 第一遍：主体（TV / TV_SHORT / ONA）
const extras = []
for (const m of all) {
  const role = FORMAT_ROLE[m.format] ?? 'extra'
  if (role === 'skip') continue
  if (role === 'main') ipBucketOf(m)
  else extras.push(m)
}

// 第二遍：MOVIE / OVA / SPECIAL 挂靠；挂不上按规则处理
for (const m of extras) {
  const role = FORMAT_ROLE[m.format] ?? 'extra'
  const key = ipKey(m.title.native || m.title.romaji || m.title.english || `id-${m.id}`)
  if (ips.has(key)) {
    ipBucketOf(m)
    continue
  }
  if (role === 'movie') {
    ipBucketOf(m) // 独立成条："IP 只有剧场版"的收录场景
    report.movieOrphan.push({ anilistId: m.id, title: m.title.native || m.title.romaji })
  } else if (role === 'ova') {
    ipBucketOf(m)
    report.ovaOrphan.push({ anilistId: m.id, title: m.title.native || m.title.romaji })
  } else {
    report.specialDropped.push({ anilistId: m.id, title: m.title.native || m.title.romaji })
  }
}

console.log(`IP 聚合：${all.length} 条 → ${ips.size} 个 IP`)

/* ── 4-7. 生成 items ─────────────────────────────────────── */

const usedSlugs = new Set()
let created = 0
let merged = 0

for (const bucket of ips.values()) {
  const rep = bucket.earliest
  const year = rep.startDate?.year
  if (!year || year < from || year > to) continue // 归并键撞上的跨批次年份：留到那个批次处理

  // slug
  const base = slugify(rep.title.romaji || rep.title.english || `anime-${rep.id}`)
  let id = base
  if (usedSlugs.has(id)) id = `${base}-${year}`
  if (usedSlugs.has(id)) id = `${base}-${rep.id}`
  if (usedSlugs.has(id)) {
    console.warn(`! slug 三连冲突，跳过 ${rep.title.romaji}`)
    continue
  }
  usedSlugs.add(id)

  // 中文资料（缓存可能不存在——anime:zh 没跑到这段）
  const zhFile = join(moegirlDir, `${bucket.main?.id ?? rep.id}.json`)
  let zhTitle = ''
  let zhExtract = ''
  if (existsSync(zhFile)) {
    const zh = readJson(zhFile, { chosen: null })
    if (zh.chosen?.title) {
      zhTitle = zh.chosen.title
      zhExtract = zh.chosen.extract ?? ''
      zhConfident = true
      // 只有单一候选且命中原名的算高置信；多候选低置信进报告
      if (
        zh.results?.length > 1 &&
        !zh.chosen.title.includes(rep.title.native?.slice(0, 4) ?? '')
      ) {
        report.moegirlLowConfidence.push({ id, candidates: zh.results.map((r) => r.title) })
      }
    }
  }

  const existingPath = join(ITEMS_DIR, `${id}.json`)
  const existing = existsSync(existingPath) ? readJson(existingPath, null) : null

  const status = chronicleStatus(rep.startDate, year)
  const noteParts = []
  const seasons = bucket.ids.length
  if (seasons > 1) noteParts.push(`包含 ${seasons} 个 AniList 条目（续作/OVA/剧场版归并）`)
  if (bucket.roles.has('movie') && bucket.roles.has('main')) noteParts.push('含剧场版')
  if (!bucket.main) noteParts.push('本 IP 仅有剧场版/OVA，无 TV 本篇')

  const item = existing ?? {
    id,
    anilistId: rep.id,
    title: zhTitle || rep.title.romaji || rep.title.native || '',
    originalTitle: rep.title.native || rep.title.romaji || '',
    aliases: [rep.title.romaji, rep.title.english].filter(
      (t) => t && t !== (zhTitle || rep.title.romaji),
    ),
    year,
    status,
    cover: `/images/anime/${id}.webp`,
    summary: placeholderSummary(zhExtract),
    introduction: '',
    studio: rep.studios?.nodes?.[0]?.name ?? '',
    tags: chineseTags(rep.genres, rep.tags),
    note: noteParts.join('；'),
  }

  // merge 策略：已有文件只补缺失字段，绝不覆盖手写内容
  let changed = false
  if (existing) {
    for (const k of ['anilistId', 'originalTitle', 'studio', 'year', 'status', 'tags']) {
      if ((existing[k] === undefined || existing[k] === '' || existing[k] === null) && item[k]) {
        existing[k] = item[k]
        changed = true
      }
    }
    if (!existing.aliases?.length && item.aliases.length) {
      existing.aliases = item.aliases
      changed = true
    }
    if (!existing.summary && item.summary) {
      existing.summary = item.summary
      changed = true
    }
    if (changed) {
      writeJson(existingPath, existing)
      merged++
    }
    continue
  }

  writeJson(existingPath, item)
  created++

  /* 封面：下载原图，转码交给 optimize-covers.py */
  try {
    const data = await anilistQuery(COVER_QUERY, { id: rep.id })
    const url = data.Media?.coverImage?.extraLarge
    if (url) {
      const ext = url.endsWith('.png') ? 'png' : 'jpg'
      const res = await fetch(url, {
        headers: { 'User-Agent': 'jiaonojue-blog-anime-pipeline/0.4' },
      })
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer())
        writeFileSync(join(coversDir, `${id}.${ext}`), buf)
      } else {
        console.warn(`! 封面下载失败 HTTP ${res.status}：${id}`)
      }
    }
  } catch (err) {
    console.warn(`! 封面查询失败：${id}（${err.message}）`)
  }
}

prettierWrite(['data-repo/data/anime/items'])

writeJson(join(RAW, 'items-report.json'), report)
console.log(`items 生成：新建 ${created}，补全已有 ${merged}`)
console.log(
  `人工复核清单 → raw/anime/items-report.json（低置信中文 ${report.moegirlLowConfidence.length}，独立剧场版 ${report.movieOrphan.length}，丢弃特别篇 ${report.specialDropped.length}）`,
)
console.log('封面还是原始 jpg/png？跑：node scripts/run-py.mjs scripts/anime/optimize-covers.py')
console.log('最后：npm run anime:build 派生下游文件')
