/**
 * 构建站内动漫年表 ID ↔ Bangumi subject_id 映射表。
 *
 * 读取：
 *   - data-repo/data/anime/browse.json（9,312 部站内作品摘要）
 *   - tmp/bangumi-data/data.json（bangumi-data 开源番剧索引，含 bgm.tv subject_id）
 *   - raw/anime/bgm/*.json（本地已抓的 Bangumi 详情缓存，若有）
 *
 * 输出：
 *   - data-repo/data/anime/bgm-map.json（紧凑 JSON：{ byId, byBgm, count }）
 *     供 B4 追番清单与 Bangumi 双向同步在浏览器端零延迟互译 ID；
 *     未命中的冷门条目会在浏览器端按需走 Bangumi /v0/search/subjects 兜底并缓存。
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const BROWSE_PATH = join(ROOT, 'data-repo', 'data', 'anime', 'browse.json')
const BGM_DATA_PATH = join(ROOT, 'tmp', 'bangumi-data', 'data.json')
const RAW_BGM_DIR = join(ROOT, 'raw', 'anime', 'bgm')
const OUT_PATH = join(ROOT, 'data-repo', 'data', 'anime', 'bgm-map.json')

function norm(raw) {
  if (!raw) return ''
  return String(raw)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u3000]/g, '')
    .replace(/[\p{P}\p{S}]/gu, '')
}

const byTitleYear = new Map()
const byTitle = new Map()

function registerCandidate(title, year, bgmId) {
  const k = norm(title)
  if (!k || k.length < 2) return
  if (year > 0) {
    const ty = `${k}|${year}`
    if (!byTitleYear.has(ty)) byTitleYear.set(ty, bgmId)
  }
  const arr = byTitle.get(k) ?? []
  if (!arr.some((x) => x.bgmId === bgmId)) {
    arr.push({ bgmId, year })
    byTitle.set(k, arr)
  }
}

// 1. 解析 tmp/bangumi-data/data.json
if (existsSync(BGM_DATA_PATH)) {
  const bd = JSON.parse(readFileSync(BGM_DATA_PATH, 'utf8'))
  const items = Array.isArray(bd.items) ? bd.items : []
  for (const it of items) {
    const bgmSite = Array.isArray(it.sites)
      ? it.sites.find((s) => s && s.site === 'bangumi' && s.id)
      : null
    if (!bgmSite) continue
    const bgmId = Number(bgmSite.id)
    if (!Number.isFinite(bgmId) || bgmId <= 0) continue

    const year =
      typeof it.begin === 'string' && /^\d{4}/.test(it.begin) ? Number(it.begin.slice(0, 4)) : 0
    registerCandidate(it.title, year, bgmId)

    const tr = it.titleTranslate
    if (tr && typeof tr === 'object') {
      for (const lang of ['zh-Hans', 'zh-Hant', 'ja', 'en']) {
        const list = tr[lang]
        if (Array.isArray(list)) {
          for (const t of list) registerCandidate(t, year, bgmId)
        }
      }
    }
  }
}

// 2. 补充 raw/anime/bgm/*.json
if (existsSync(RAW_BGM_DIR)) {
  for (const file of readdirSync(RAW_BGM_DIR)) {
    if (!file.endsWith('.json')) continue
    try {
      const obj = JSON.parse(readFileSync(join(RAW_BGM_DIR, file), 'utf8'))
      const bgmId = Number(obj.id)
      if (!Number.isFinite(bgmId) || bgmId <= 0) continue
      const year =
        typeof obj.date === 'string' && /^\d{4}/.test(obj.date) ? Number(obj.date.slice(0, 4)) : 0
      registerCandidate(obj.name, year, bgmId)
      registerCandidate(obj.name_cn, year, bgmId)
    } catch {
      /* 忽略异常文件 */
    }
  }
}

// 3. 匹配站内 9,312 条动漫年表
const browse = JSON.parse(readFileSync(BROWSE_PATH, 'utf8'))
const byId = {}
const byBgm = {}

function matchCard(card) {
  const names = [
    card.originalTitle,
    card.title,
    ...(Array.isArray(card.aliases) ? card.aliases : []),
  ]
    .map((x) => (typeof x === 'string' ? x.trim() : ''))
    .filter(Boolean)
  const year = Number(card.year) || 0

  // 优先级 1：规范名 + 精确年份
  for (const name of names) {
    const k = norm(name)
    if (!k || k.length < 2) continue
    if (year > 0 && byTitleYear.has(`${k}|${year}`)) {
      return byTitleYear.get(`${k}|${year}`)
    }
  }

  // 优先级 2：规范名 + 年份 ±1（跨年番 / 季度偏差）
  for (const name of names) {
    const k = norm(name)
    if (!k || k.length < 2) continue
    if (year > 0) {
      if (byTitleYear.has(`${k}|${year - 1}`)) return byTitleYear.get(`${k}|${year - 1}`)
      if (byTitleYear.has(`${k}|${year + 1}`)) return byTitleYear.get(`${k}|${year + 1}`)
    }
  }

  // 优先级 3：全库唯一标题匹配且年份相近（≤ 2 年或缺失年份）
  for (const name of names) {
    const k = norm(name)
    if (!k || k.length < 3) continue
    const arr = byTitle.get(k)
    if (!arr || arr.length !== 1) continue
    const only = arr[0]
    if (!year || !only.year || Math.abs(only.year - year) <= 2) {
      return only.bgmId
    }
  }

  return null
}

let matched = 0
for (const card of browse) {
  const bgmId = matchCard(card)
  if (!bgmId) continue
  byId[card.id] = bgmId
  if (!byBgm[String(bgmId)]) {
    byBgm[String(bgmId)] = card.id
  }
  matched += 1
}

const payload = { count: matched, byId, byBgm }
writeFileSync(OUT_PATH, JSON.stringify(payload), 'utf8')
const sizeKb = Math.round((Buffer.byteLength(JSON.stringify(payload), 'utf8') / 1024) * 10) / 10
console.log(`[bgm-map] 已匹配 ${matched} / ${browse.length} 部作品 → ${OUT_PATH} (${sizeKb} KB)`)
