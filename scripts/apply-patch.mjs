/**
 * 合并评分表导出的主数据补丁 → items/。
 *
 * 【怎么跑】
 *   1. 在评分表里点「导出主数据补丁」，得到 anime-patch.json
 *   2. 把它放到 raw/anime/anime-patch.json
 *   3. npm run anime:patch
 *
 * 【处理两类内容】
 *   - scoreOverrides：本地改过的分数，按 name 或 id 找到对应 item 直接写回 ratings，
 *     并用 SCORE_WEIGHTS 重算总分（口径与评分表一致）
 *   - newItems：本地新增条目 → 查 AniList 补 romaji/studio/tags（年份匹配校对），
 *     slug 化建 items/{id}.json，下载封面到 raw/covers/（转码用 optimize-covers.py）
 *
 * 【打分公式】七项权重在 src/composables/useAnimeLibrary.ts 的 SCORE_WEIGHTS，
 *   这里保持同一份权重（.24/.12/.11/.13/.45/.30/.45 × 1000）。
 */
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ITEMS_DIR,
  IMAGES_DIR,
  RAW,
  fetchMediaById,
  searchMatch,
  slugify,
  readJson,
  writeJson,
  ensureDir,
  prettierWrite,
} from './anime/lib.mjs'
import { GENRE_ZH, TAG_ZH } from './anime/genres-map.mjs'

const WEIGHTS = {
  art: 0.24,
  sound: 0.12,
  char: 0.11,
  logic: 0.13,
  theme: 0.45,
  taste: 0.3,
  plot: 0.45,
}

function computeScore(r) {
  return Math.round(
    (r.art * WEIGHTS.art +
      r.sound * WEIGHTS.sound +
      r.char * WEIGHTS.char +
      r.logic * WEIGHTS.logic +
      r.theme * WEIGHTS.theme +
      r.taste * WEIGHTS.taste +
      r.plot * WEIGHTS.plot) *
      1000,
  )
}

const patchPath = join(RAW, 'anime-patch.json')
if (!existsSync(patchPath)) {
  console.error(`找不到 ${patchPath}。先把评分表导出的 anime-patch.json 放到这里。`)
  process.exit(1)
}
const patch = readJson(patchPath)
ensureDir(ITEMS_DIR)
ensureDir(IMAGES_DIR)

/* ── 索引：name → item 文件 ─────────────────────────────── */
const { readdirSync } = await import('node:fs')
const allItems = readdirSync(ITEMS_DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => readJson(join(ITEMS_DIR, f)))

/* ── 1. scoreOverrides ──────────────────────────────────── */
let patched = 0
for (const ov of patch.scoreOverrides ?? []) {
  const item =
    (ov.id ? allItems.find((i) => i.id === ov.id) : undefined) ??
    allItems.find((i) => (i.legacy?.name ?? i.title) === ov.name)
  if (!item) {
    console.warn(`! 找不到条目：${ov.name}${ov.id ? `（id ${ov.id}）` : ''}`)
    continue
  }
  item.ratings = {
    ...item.ratings,
    art: ov.scores.art ?? item.ratings?.art ?? 0,
    sound: ov.scores.sound ?? item.ratings?.sound ?? 0,
    char: ov.scores.char ?? item.ratings?.char ?? 0,
    logic: ov.scores.logic ?? item.ratings?.logic ?? 0,
    plot: ov.scores.plot ?? item.ratings?.plot ?? 0,
    theme: ov.scores.theme ?? item.ratings?.theme ?? 0,
    taste: ov.scores.taste ?? item.ratings?.taste ?? 0,
    score: ov.score ?? computeScore({ ...item.ratings, ...ov.scores }),
  }
  writeJson(join(ITEMS_DIR, `${item.id}.json`), item)
  patched++
}
console.log(`分数覆盖：${patched} 条写回 items`)

/* ── 2. newItems ────────────────────────────────────────── */
let created = 0
for (const ni of patch.newItems ?? []) {
  if (allItems.some((i) => (i.legacy?.name ?? i.title) === ni.title)) {
    console.log(`= ${ni.title} 已在主数据里，跳过`)
    continue
  }

  let media = null
  if (ni.anilistId) {
    try {
      media = await fetchMediaById(ni.anilistId)
    } catch {
      media = null
    }
  }
  if (!media) {
    media = await searchMatch(ni.title, ni.year ?? undefined)
  }
  if (!media) {
    console.warn(`! ${ni.title}：AniList 匹配失败，先建占位条目（id 用拼音式 slug，以后可改）`)
    media = null
  }

  const year = ni.year ?? media?.startDate?.year
  let id = slugify(media?.title.romaji || media?.title.english || ni.title)
  if (!media) id = `local-${id}`
  if (allItems.some((i) => i.id === id)) id = `${id}-${year ?? 'x'}`

  const start = media?.startDate
  const now = new Date()
  let status = 'finished'
  if (start) {
    const sd = new Date(start.year, (start.month ?? 1) - 1, start.day ?? 1)
    if (sd > now) status = 'upcoming'
    else if ((now - sd) / 86_400_000 <= 100) status = 'ongoing'
    else status = (year ?? 0) <= 2010 ? 'classic' : 'finished'
  }

  const tags = []
  for (const g of media?.genres ?? []) {
    const zh = GENRE_ZH[g]
    if (zh && !tags.includes(zh)) tags.push(zh)
  }
  for (const t of media?.tags ?? []) {
    if (tags.length >= 6) break
    if (t.rank < 60) continue
    const zh = TAG_ZH[t.name]
    if (zh && !tags.includes(zh)) tags.push(zh)
  }

  const item = {
    id,
    title: ni.title,
    originalTitle: media?.title.native ?? '',
    aliases: [
      ...new Set([media?.title.romaji, media?.title.english].filter((t) => t && t !== ni.title)),
    ],
    year,
    status,
    cover: `/images/anime/${id}.webp`,
    summary: '',
    introduction: '',
    studio: media?.studios?.nodes?.[0]?.name ?? '',
    tags,
    note: '来自评分表本地新增，待补简介',
    media: ['动漫'],
    watch: '',
    ratings: ni.ratings,
    legacy: {
      name: ni.title,
      legacyCover: null,
      ...(ni.anilistId || media?.id ? { anilistId: ni.anilistId ?? media.id } : {}),
    },
  }

  writeJson(join(ITEMS_DIR, `${id}.json`), item)
  created++

  // 封面：优先用评分表已抓的 AniList CDN 图
  if (ni.cover && /^https?:\/\//.test(ni.cover)) {
    try {
      const res = await fetch(ni.cover, { signal: AbortSignal.timeout(30_000) })
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer())
        const ext = ni.cover.endsWith('.png') ? 'png' : 'jpg'
        writeFileSync(join(RAW, 'covers', `${id}.${ext}`), buf)
        console.log(`  封面已下载到 raw/covers/${id}.${ext}（记得跑 optimize-covers.py 转 webp）`)
      }
    } catch {
      console.warn(`  封面下载失败：${id}`)
    }
  } else if (ni.cover && ni.cover.startsWith('/images/anime/')) {
    // 本地新增时直接指向 images/anime 的（极少见）：不动
  }
  console.log(`+ 新增 ${ni.title} → ${id}`)
}

prettierWrite(['data-repo/data/anime/items'])

console.log(`\n合并完成：分数 ${patched} 条，新增 ${created} 条`)
console.log(
  '下一步：npm run anime:build 重新派生；新增条目记得补简介（docs/anime-data-rules.md §7）',
)
