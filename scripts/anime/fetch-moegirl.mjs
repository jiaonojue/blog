/**
 * 给 raw/anilist/ 里的条目补中文资料：按原名搜萌娘百科，缓存中文名与首段摘要。
 *
 * 【怎么跑】node scripts/anime/fetch-moegirl.mjs --from 1995 --to 1997
 *   在 anime:fetch 之后、anime:items 之前跑。
 *
 * 【为什么单独一步、单独缓存】
 *   - 萌娘 api.php 虽然可用，但礼貌限速下几千条要跑半个多小时，拆成独立一步，
 *     断了随时续跑（有缓存的条目直接跳过）
 *   - raw/anime/moegirl/{anilistId}.json 存的是"搜索结果前三 + 选中的摘要"，
 *     匹配错了人工能直接看到候选名单，不用重新抓
 *
 * 【匹配可信度】搜索第一个结果不保证是对的作品（重名/消歧义页），
 *   所以缓存里保留候选列表；build-items 生成 items 时会给出置信标记，
 *   站主复核时改 items 的 title/summary 即可，不必重跑本脚本。
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { RAW, moegirlSearch, moegirlExtract, readJson, writeJson, ensureDir } from './lib.mjs'

function parseArgs() {
  const args = process.argv.slice(2)
  const get = (k) => {
    const i = args.indexOf(k)
    return i >= 0 ? Number(args[i + 1]) : undefined
  }
  return { from: get('--from') ?? 1995, to: get('--to') ?? 2027 }
}

const { from, to } = parseArgs()
const anilistDir = join(RAW, 'anilist')
const moegirlDir = join(RAW, 'moegirl')
ensureDir(moegirlDir)

/** 收集年份范围内的全部 AniList 条目 */
const entries = []
for (const f of readdirSync(anilistDir).filter((f) => f.endsWith('.json'))) {
  const [y] = f.split('-')
  const year = Number(y)
  if (year < from || year > to) continue
  const { items } = readJson(join(anilistDir, f))
  entries.push(...items)
}
console.log(`待补中文资料：${entries.length} 条（${from}—${to}）`)

let ok = 0
let miss = 0
let cached = 0
let idx = 0
for (const m of entries) {
  idx++
  const cacheFile = join(moegirlDir, `${m.id}.json`)
  if (existsSync(cacheFile)) {
    cached++
    continue
  }

  // 搜索词：日文原名最准；没有原名的用 romaji
  const term = m.title.native || m.title.romaji
  if (!term) {
    miss++
    continue
  }

  try {
    const results = await moegirlSearch(term, 3)
    if (!results.length) {
      writeJson(cacheFile, { anilistId: m.id, term, results: [], chosen: null })
      miss++
      continue
    }
    // 默认选第一个结果；摘录首段纯文本（可能为空，条目没写完很常见）
    const chosen = results[0]
    const extract = await moegirlExtract(chosen.pageid)
    writeJson(cacheFile, {
      anilistId: m.id,
      term,
      results,
      chosen: { title: chosen.title, pageid: chosen.pageid, extract },
    })
    ok++
  } catch (err) {
    console.warn(`! ${idx}/${entries.length} ${term}：${err.message}（下次重跑会补）`)
  }

  if (idx % 100 === 0) {
    console.log(`进度 ${idx}/${entries.length}：命中 ${ok}，空 ${miss}，缓存跳过 ${cached}`)
  }
}

console.log(`完成：新抓 ${ok}，未命中 ${miss}，已有缓存 ${cached}`)
console.log('下一步：node scripts/anime/build-items.mjs --from ' + from + ' --to ' + to)
