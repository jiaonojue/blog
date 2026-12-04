/**
 * 从 items/{id}.json 派生所有下游数据文件。
 *
 * 【为什么整个 data/anime 只有 items 是手维护的】
 *   同一部作品要被评分表、抽签、猜番、年表、文章卡片共用。
 *   如果各处各存一份，改一次译名要翻五个文件。
 *   现在唯一的手写源是 items/，本脚本把它们"投影"成各消费方要的形状：
 *
 *   data-repo/data/anime/index.json          年表首页的年份轴与版本信息
 *   data-repo/data/anime/latest.json         年表首屏 40 条（卡片摘要）
 *   data-repo/data/anime/years/{year}.json   每年卡片摘要（点年份时按需 fetch）
 *   data-repo/data/anime.json                评分表底表视图（AnimeRow 结构，带 ratings 的条目）
 *   data-repo/data/anime-hints.json          猜番提示（按底表 name 索引）
 *   data-repo/data/anime-aliases.json        简称/英文名（按底表 name 索引，值是单个字符串）
 *   data-repo/data/anime/match-index.json    标题匹配索引（本地新增时自动补封面/简介用）
 *
 *   另外：往主仓库写 src/data/anime-item-ids.json（全部 id 清单）。
 *   预渲染 9312 个详情页只需要 id 列表；Actions 上没有数据仓库，
 *   就靠这份小清单生成路由（vite.config.ts 读它）。
 *
 * 【什么时候跑】
 *   挂在 npm run content:index 里，build/dev 前都会自动跑一遍；
 *   也可以单独跑：node scripts/build-anime-data.mjs
 *
 * 【为什么派生文件要整文件重写而不是增量】
 *   文件总量小（几百 KB），整写能保证内容与 items 严格一致，
 *   不存在"上次跑到一半"的中间态；git diff 也能看清每次全量变化。
 */
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ROOT,
  ANIME_DATA,
  ITEMS_DIR,
  readJson,
  writeJson,
  ensureDir,
  prettierWrite,
} from './anime/lib.mjs'
import { existsSync } from 'node:fs'

/* ── 读全部 items ───────────────────────────────────────── */

/*
 * items/ 在数据仓库（data-repo/，本地嵌套仓库）里。Actions 上没有这个
 * 目录——远端构建不重新生成派生文件（网站运行时直接从数据仓库的
 * Pages 网址拿），所以这里安静跳过，而不是让整个构建挂掉。
 */
if (!existsSync(ITEMS_DIR)) {
  console.log('[anime] 没找到 data-repo/data/anime/items，跳过派生（远端构建正常现象）')
  process.exit(0)
}

const files = readdirSync(ITEMS_DIR).filter((f) => f.endsWith('.json'))
const items = files
  .map((f) => {
    try {
      return readJson(join(ITEMS_DIR, f))
    } catch (err) {
      console.warn(`[anime] 跳过坏文件 ${f}：${err.message}`)
      return null
    }
  })
  .filter(Boolean)
  .sort((a, b) => a.year - b.year || a.id.localeCompare(b.id))

/* ── 校验：id/标题/封面路径必须齐整，坏数据在这里拦 ──────── */

const seenIds = new Set()
const seenTitles = new Set()
for (const it of items) {
  const problems = []
  if (!it.id) problems.push('缺 id')
  if (!it.title) problems.push('缺 title')
  if (!it.year) problems.push('缺 year')
  if (!it.cover || !it.cover.startsWith('/images/anime/'))
    problems.push(`cover 不合规范：${it.cover}`)
  if (seenIds.has(it.id)) problems.push('id 重复')
  if (seenTitles.has(it.title))
    problems.push(`title 重复（同 IP 拆条？见 docs/anime-data-rules.md）`)
  seenIds.add(it.id)
  seenTitles.add(it.title)
  if (problems.length) {
    throw new Error(`[anime] items/${it.id || '(无id)'}.json 校验失败：${problems.join('；')}`)
  }
}

/** 卡片摘要：年表网格和文章引用用的最小字段集 */
function cardOf(it) {
  const card = {
    id: it.id,
    title: it.title,
    originalTitle: it.originalTitle ?? '',
    // 别名进卡片：搜索要能用日文名 / 英文名找到作品。
    // 全库 9300 条时大约多出 100KB，比逐条回详情页查便宜得多。
    aliases: it.aliases ?? [],
    year: it.year,
    status: it.status ?? 'finished',
    cover: it.cover,
    summary: clipCardSummary(it.summary ?? ''),
    tags: it.tags ?? [],
    studio: it.studio ?? '',
    hasRatings: Boolean(it.ratings),
  }
  if (it.ratings?.score) {
    // 十分制口径与评分表一致（score / 1800）
    card.score10 = Math.round((it.ratings.score / 1800) * 10) / 10
  }
  return card
}

/**
 * 卡片摘要截断：列表卡片只显示单行省略号（0.4.9 定的样式），
 * 详情页读的是 items/{id}.json 全文，所以派生卡片里放全文纯属浪费——
 * 全库摘要 browse.json 会随条目数线性膨胀（9300 条时已到 5.6MB），
 * 只在"显示全部/搜索"时才拉，太重了。这里按字数截断，详情不受影响。
 */
const CARD_SUMMARY_MAX = 160

function clipCardSummary(text) {
  if (text.length <= CARD_SUMMARY_MAX) return text
  return text.slice(0, CARD_SUMMARY_MAX)
}

/* ── 年份轴 / latest / years ─────────────────────────────── */

const YEAR_MIN = 1995
const YEAR_MAX = 2027

const byYear = new Map()
for (const it of items) {
  const y = it.year
  if (y < YEAR_MIN || y > YEAR_MAX) {
    console.warn(`[anime] ${it.id} 年份 ${y} 超出 ${YEAR_MIN}—${YEAR_MAX}，进 index 的 other 分组`)
  }
  if (!byYear.has(y)) byYear.set(y, [])
  byYear.get(y).push(it)
}

const years = []
for (let y = YEAR_MIN; y <= YEAR_MAX; y++) {
  years.push({ year: y, count: byYear.get(y)?.length ?? 0 })
}

/** 全量类型计数：类型下拉的首屏选项，不再依赖 browse.json */
const tagCounts = new Map()
for (const it of items) {
  for (const t of it.tags ?? []) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1)
}

/** LATEST_COUNT：年表首屏条数，30—50 之间。调大了先想想首屏图片请求量 */
const LATEST_COUNT = 40

// 默认首屏：最新的年份优先，同年里站主评过的、分高的在前——
// 进页第一眼看到的应该是"这个库最有分量的一角"。
// 未开播（upcoming）整体垫底（跨年份比较）：2027 预告有上百条、大多没中文名
// 没简介，按年份排会全顶在首屏，年表第一眼就变成"一排英文名"。
const latest = [...items]
  .sort((a, b) => {
    const au = a.status === 'upcoming' ? 1 : 0
    const bu = b.status === 'upcoming' ? 1 : 0
    if (au !== bu) return au - bu
    if (b.year !== a.year) return b.year - a.year
    const sa = a.ratings?.score ?? 0
    const sb = b.ratings?.score ?? 0
    return sb - sa
  })
  .slice(0, LATEST_COUNT)
  .map(cardOf)

writeJson(join(ANIME_DATA, 'index.json'), {
  version: 2,
  generatedAt: new Date().toISOString(),
  total: items.length,
  rated: items.filter((i) => i.ratings).length,
  years,
  // 类型下拉的全量计数：以前只在 browse.json 加载后才有完整列表，
  // 首屏看到的其实只有 latest 那 40 条的标签。计数放 index 里，
  // 首屏就能给出完整选项，不用为了一次筛选拉 6MB 总目。
  tags: [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag, count]) => ({ tag, count })),
})

writeJson(join(ANIME_DATA, 'latest.json'), latest)

/** browse.json：全库卡片摘要（不含 introduction / ratings 明细）。
 *  "显示全部"、搜索、类型筛选用；首屏永远不加载它。 */
const browse = items.map(cardOf)
writeJson(join(ANIME_DATA, 'browse.json'), browse)

const yearsDir = join(ANIME_DATA, 'years')
ensureDir(yearsDir)
for (const [y, list] of byYear) {
  if (y < YEAR_MIN || y > YEAR_MAX) continue
  // 年内按首播时间没法精确（items 只有年），按"评过分优先 + id 字典序"给稳定排序
  writeJson(
    join(yearsDir, `${y}.json`),
    [...list]
      .sort((a, b) => (b.ratings?.score ?? 0) - (a.ratings?.score ?? 0) || a.id.localeCompare(b.id))
      .map(cardOf),
  )
}

/* ── 评分表底表视图（AnimeRow）───────────────────────────── */

const MEDIA_WORDS = ['动漫', '小说', '游戏', '漫画']
const WATCH_WORDS = ['未看', '未完', '忘了', '云']

/** media[] + watch → 评分表认识的复合 status 串（"动漫+小说"/"未完小说"） */
function composeLegacyStatus(media, watch) {
  const mediaPart = (media?.length ? media : ['动漫'])
    .filter((m) => MEDIA_WORDS.includes(m))
    .join('+')
  const w = WATCH_WORDS.find((x) => x === watch) ?? ''
  return w && mediaPart ? `${w}${mediaPart}` : w || mediaPart
}

const ratedRows = items
  .filter((it) => it.ratings)
  .map((it) => ({
    id: it.id,
    name: it.legacy?.name ?? it.title,
    status: composeLegacyStatus(it.media, it.watch),
    art: it.ratings.art,
    sound: it.ratings.sound,
    char: it.ratings.char,
    logic: it.ratings.logic,
    plot: it.ratings.plot,
    theme: it.ratings.theme,
    taste: it.ratings.taste,
    score: it.ratings.score,
    year: it.year,
    cover: it.cover,
    ...(it.legacy?.anilistId ? { anilistId: it.legacy.anilistId } : {}),
  }))
  // 底表保持原来的"分数最高在前"习惯，人工 diff 时好看
  .sort((a, b) => b.score - a.score)

writeJson(join(ANIME_DATA, '..', 'anime.json'), ratedRows)

/* ── 猜番提示 / 别名（按底表 name 索引）──────────────────── */

const hintsOut = {}
const aliasesOut = {}
for (const it of items) {
  const name = it.legacy?.name ?? it.title
  if (it.hint) hintsOut[name] = { hint: it.hint, aliases: (it.aliases ?? []).slice(0, 4) }
  // 别名文件原来是单字符串：取第一个英文名/罗马字；没有英文名的条目不进这个文件
  const alias = (it.aliases ?? []).find((a) => /^[\x20-\x7e]+$/.test(a))
  if (alias) aliasesOut[name] = alias
}

writeJson(join(ANIME_DATA, '..', 'anime-hints.json'), hintsOut)
writeJson(join(ANIME_DATA, '..', 'anime-aliases.json'), aliasesOut)

/* ── 标题匹配索引 ─────────────────────────────────────────
 *
 * 评分表「加一部」打开表单时才会拉这份文件。
 * 用元组而不是对象：9312 条 × 五个键名，压缩前就多出近 1MB。
 *   [id, 中文名, 原名, 别名数组, 年份]
 * 封面不进索引 —— 主数据校验保证封面恒为 /images/anime/<id>.webp，
 * 客户端按 id 直接拼，少存 9312 条重复路径。
 * 简介也不进：匹配到之后再去 items/{id}.json 取全文。
 *
 * 这份文件故意不经过 Prettier：minified 才是它的体积优势，
 * 已加进 .prettierignore。
 */
const matchIndex = items.map((it) => [
  it.id,
  it.title,
  it.originalTitle ?? '',
  it.aliases ?? [],
  it.year,
])
writeFileSync(
  join(ANIME_DATA, 'match-index.json'),
  `${JSON.stringify({ version: 2, generatedAt: new Date().toISOString(), items: matchIndex })}\n`,
  'utf8',
)

// 产出即合规：派生文件每次整写，出口统一熨平，format:check 才能稳定通过
prettierWrite([
  'data-repo/data/anime',
  'data-repo/data/anime.json',
  'data-repo/data/anime-hints.json',
  'data-repo/data/anime-aliases.json',
])

// 轻量 meta 清单给主仓库的构建用（Actions 上没有数据仓库）：
// 预渲染路由要 id，postbuild 给 9312 个详情页写静态 meta 要 title+summary。
// summary 预截到 160 字（meta description 本来就只取 160），
// 整份约 5MB，是主仓库为"不搬数据仓库"付的最小代价。
const metaManifest = join(ROOT, 'src', 'data', 'anime-item-meta.json')
writeFileSync(
  metaManifest,
  `${JSON.stringify(
    items.map((it) => ({
      id: it.id,
      title: it.title,
      summary: (it.summary || '').trim().slice(0, 160),
    })),
  )}\n`,
  'utf8',
)

console.log(
  `[anime] 派生完成：items ${items.length} 条（含评分 ${ratedRows.length}）→ index / latest(${latest.length}) / years / anime.json / hints(${Object.keys(hintsOut).length}) / aliases(${Object.keys(aliasesOut).length}）；meta 清单 → src/data/anime-item-meta.json`,
)
