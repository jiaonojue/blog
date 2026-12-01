/**
 * 把机翻标记写进 items 的 note 字段（详情页会显示），并登记到 mt-report.json。
 *
 * 用法：
 *   1) 把译文写进 raw/anime/copywriting/mt-*.json
 *   2) node scripts/anime/mark-mt.mjs raw/anime/copywriting/mt-001.json
 *   3) npm run anime:copy && npm run anime:build
 *
 * 【为什么单独一步】
 *   apply-copywriting 只碰 summary/introduction，不能改 note。
 *   机翻身份必须写进 note，读者在详情页能看见——这是用户明确要求的标注。
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { RAW, ITEMS_DIR, readJson, writeJson, prettierWrite } from './lib.mjs'

const file = process.argv[2]
if (!file) {
  console.error('用法：node scripts/anime/mark-mt.mjs raw/anime/copywriting/mt-001.json')
  process.exit(1)
}

const copy = readJson(file)
const reportPath = join(RAW, 'mt-report.json')
const report = existsSync(reportPath) ? readJson(reportPath) : {}
const TAG = '【简介由 AniList 英文简介机器翻译并润色】'

let marked = 0
for (const id of Object.keys(copy)) {
  const p = join(ITEMS_DIR, `${id}.json`)
  if (!existsSync(p)) continue
  const it = readJson(p)
  if (it.note && it.note.includes(TAG)) continue
  it.note = it.note ? `${it.note}；${TAG}` : TAG
  writeJson(p, it)
  report[id] = { source: 'AniList/en -> zh (AI 翻译润色)', at: new Date().toISOString() }
  marked++
}

writeJson(reportPath, report)
console.log(`[机翻标记] 写入 ${marked} 条到 note，并登记 mt-report.json`)
