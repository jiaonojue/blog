/**
 * 把审定文案合并进 items/{id}.json —— summary / introduction 只接受人工（或 AI 审定）版本。
 *
 * 【怎么跑】
 *   文案文件放 raw/anime/copywriting/*.json，形状：{ "作品id": { "summary": "...", "introduction": "..." } }
 *   然后 npm run anime:copy 合并；最后 npm run anime:build 派生。
 *
 * 【为什么单独一步】
 *   管道抓来的 summary 只是占位，正式简介要按 docs/anime-data-rules.md §7
 *   的字数与口吻逐条写。合并永远只写这两个字段，不碰评分 / 别名 / 封面。
 */
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { RAW, ITEMS_DIR, readJson, writeJson, prettierWrite } from './lib.mjs'

const dir = join(RAW, 'copywriting')
let files
try {
  files = readdirSync(dir).filter((f) => f.endsWith('.json'))
} catch {
  console.error(`找不到 ${dir}，先放文案文件进去`)
  process.exit(1)
}

const all = {}
for (const f of files) {
  const data = readJson(join(dir, f))
  for (const [id, copy] of Object.entries(data)) {
    // 字符串形态：整体替换；对象形态：按字段深合并——
    // 否则「只有 introduction 的批次」会把「带 summary 的批次」整个覆盖掉（0.4.2 实踩）
    if (typeof copy === 'string') {
      all[id] = copy
    } else {
      all[id] = { ...all[id], ...copy }
    }
  }
}

let ok = 0
const missing = []
for (const [id, copy] of Object.entries(all)) {
  const path = join(ITEMS_DIR, `${id}.json`)
  let item
  try {
    item = readJson(path)
  } catch {
    missing.push(id)
    continue
  }
  const s = typeof copy === 'string' ? copy : copy.summary
  const i = typeof copy === 'string' ? undefined : copy.introduction
  if (s) item.summary = s
  if (i) item.introduction = i
  writeJson(path, item)
  ok++
}

prettierWrite(['data-repo/data/anime/items'])

console.log(`[文案] 合并 ${ok} 条${missing.length ? `，未找到 items：${missing.join('、')}` : ''}`)
