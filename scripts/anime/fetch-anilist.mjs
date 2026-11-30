/**
 * 按「年份 × 季度」抓取 AniList 动画列表，落盘 raw/anime/anilist/。
 *
 * 【怎么跑】
 *   node scripts/anime/fetch-anilist.mjs --from 1995 --to 1997
 *   （--from/--to 缺省 = 1995—2027 全量）
 *
 * 【为什么按季度而不是按年份】
 *   AniList 的 Page 分页有 5000 条硬上限，按全年抓会撞墙；
 *   按季抓每页都有余量，而且季度起点（WINTER 会把上一年 12 月的番
 *   算进下一年冬季）天然对齐"播出档期"的直觉。
 *
 * 【断点续传】
 *   每个季度抓完立刻写 raw/anime/anilist/{year}-{season}.json，
 *   重跑时已存在的文件直接跳过——删掉哪个文件就会重抓哪个。
 *
 * 【注意】这批原始数据是 AniList 的，仅供管道加工，不直接进 public/。
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { RAW, ensureDir, anilistQuery, writeJson, SEASON_LIST } from './lib.mjs'

const QUERY = `
query ($page: Int, $season: MediaSeason, $year: Int) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage currentPage }
    media(season: $season, seasonYear: $year, type: ANIME, sort: START_DATE) {
      id
      idMal
      format
      countryOfOrigin
      title { romaji english native }
      startDate { year month day }
      endDate { year }
      episodes
      duration
      studios(isMain: true) { nodes { name } }
      genres
      tags { name rank }
      averageScore
      isAdult
      description
      coverImage { extraLarge large color }
    }
  }
}`

function parseArgs() {
  const args = process.argv.slice(2)
  const get = (k) => {
    const i = args.indexOf(k)
    return i >= 0 ? Number(args[i + 1]) : undefined
  }
  return { from: get('--from') ?? 1995, to: get('--to') ?? 2027 }
}

async function fetchSeason(year, season, outDir) {
  const file = join(outDir, `${year}-${season.toLowerCase()}.json`)
  if (existsSync(file)) {
    console.log(`= ${year} ${season} 已有缓存，跳过`)
    return
  }
  const all = []
  let page = 1
  for (;;) {
    const data = await anilistQuery(QUERY, { page, season, year })
    const { media, pageInfo } = data.Page
    all.push(...media)
    if (!pageInfo.hasNextPage) break
    page += 1
    if (page > 100) throw new Error(`${year} ${season} 翻页超过 100 页，疑似异常`)
  }
  // 剥掉 adult 内容——这个站不需要
  const cleaned = all.filter((m) => !m.isAdult)
  ensureDir(outDir)
  writeJson(file, {
    year,
    season,
    count: cleaned.length,
    fetchedAt: new Date().toISOString(),
    items: cleaned,
  })
  console.log(`+ ${year} ${season}：${cleaned.length} 条（含成人内容剔除前 ${all.length}）`)
}

const { from, to } = parseArgs()
const outDir = join(RAW, 'anilist')
ensureDir(outDir)
console.log(`抓取 ${from}—${to} 的 AniList 季度列表 → ${outDir}`)

let seasons = 0
for (let year = from; year <= to; year++) {
  for (const season of SEASON_LIST) {
    await fetchSeason(year, season, outDir)
    seasons++
  }
}
console.log(
  `完成：${from}—${to} 共 ${seasons} 个季度。下一步：node scripts/anime/build-items.mjs --from ${from} --to ${to}`,
)
