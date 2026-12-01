/**
 * 列出下一批待机翻的番剧简介，写到 tmp/mt-next.json。
 *
 * 用法：node scripts/anime/mt-next.mjs [数量]   默认 50
 *
 * 【为什么要有这一步】
 *   5570 条不可能一次翻完。这个脚本按"有 AniList 英文简介 + 当前无中文简介 +
 *   还没进 mt-report"筛出下一批，翻完写进 raw/anime/copywriting/ 并登记 mt-report，
 *   再跑一次本脚本就是下一批。中途断了也不会重复或漏掉。
 */
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RAW, ITEMS_DIR, readJson } from './lib.mjs'

const N = Number(process.argv[2]) || 50
const reportPath = join(RAW, 'mt-report.json')
const report = existsSync(reportPath) ? readJson(reportPath) : {}

const items = []
for (const f of readdirSync(ITEMS_DIR).filter((f) => f.endsWith('.json'))) {
  const it = readJson(join(ITEMS_DIR, f))
  if (it.summary && it.summary.trim()) continue
  if (report[it.id]) continue
  items.push(it)
}

const byId = new Map()
for (const f of readdirSync(join(RAW, 'anilist')).filter((f) => f.endsWith('.json'))) {
  const d = readJson(join(RAW, 'anilist', f))
  for (const a of d.items ?? []) byId.set(String(a.id), a)
}

const pending = []
for (const it of items.sort((a, b) => b.year - a.year)) {
  const a = byId.get(String(it.anilistId))
  if (!a?.description) continue
  const desc = String(a.description)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&mdash;/g, '—')
    .replace(/\s+/g, ' ')
    .trim()
  if (desc.length < 30) continue
  pending.push({ id: it.id, title: it.title, year: it.year, desc })
  if (pending.length >= N) break
}

const dest = join(process.cwd(), 'tmp', 'mt-next.json')
writeFileSync(dest, JSON.stringify(pending, null, 2), 'utf8')
console.log(`本批 ${pending.length} 条 -> ${dest}`)
console.log(`总剩余（无简介且未登记）: ${items.length}`)
