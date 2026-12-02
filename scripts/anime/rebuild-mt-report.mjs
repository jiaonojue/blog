/**
 * 从 items 的 note 标记重建 raw/anime/mt-report.json。
 *
 * 用法：node scripts/anime/rebuild-mt-report.mjs [--dry-run]
 *
 * 【为什么需要这个脚本】
 *   mt-report.json 住在 raw/ 里，而 raw/ 整个目录被 .gitignore 排除
 *   （里面是几百 MB 的抓取缓存和原图，不该进仓库）。换电脑、重装或
 *   clone 一份新的工作区之后，这个文件就没了 —— 而 mt-next.mjs 靠它
 *   去重，没有它会把已经翻过的条目当成新的一批再翻一遍。
 *
 *   好在机翻身份本来就写在 items 的 note 里（mark-mt.mjs 打的
 *   【简介由 AniList 英文简介机器翻译并润色】），这是跟着仓库走的事实。
 *   所以 mt-report.json 本质上是 note 的派生缓存，随时可以重建。
 *
 * 【时间戳怎么办】
 *   note 里没有记录翻译时间。重建时 at 统一填 "unknown"，source 照旧。
 *   这个字段只用于人看，mt-next.mjs 只判断 id 是否存在，不影响去重。
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { RAW, ITEMS_DIR, readJson, writeJson } from './lib.mjs'

const TAG = '【简介由 AniList 英文简介机器翻译并润色】'
const dryRun = process.argv.includes('--dry-run')
const reportPath = join(RAW, 'mt-report.json')

const rebuilt = {}
for (const f of readdirSync(ITEMS_DIR).filter((f) => f.endsWith('.json'))) {
  const it = readJson(join(ITEMS_DIR, f))
  if (!(it.note || '').includes(TAG)) continue
  rebuilt[it.id] = { source: 'AniList/en -> zh (AI 翻译润色)', at: 'unknown' }
}

const before = existsSync(reportPath) ? Object.keys(readJson(reportPath)).length : 0
const after = Object.keys(rebuilt).length

if (dryRun) {
  console.log(`[重建 mt-report] 模拟运行：现有 ${before} 条 → 重建 ${after} 条`)
} else {
  writeJson(reportPath, rebuilt)
  console.log(
    `[重建 mt-report] 现有 ${before} 条 → 重建 ${after} 条，已写入 raw/anime/mt-report.json`,
  )
}

if (after === 0) {
  console.warn('⚠️ 一条都没找到。item 的 note 里没有机翻标记，确认工作区数据是否完整。')
}
