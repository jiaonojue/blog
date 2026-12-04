/**
 * 动漫年表数据管道 · 共享库。
 *
 * 【这个目录是干什么的】
 *   scripts/anime/ 下所有脚本服务于 data-repo/data/anime/ 这套"IP 资料库"：
 *   items/{id}.json 是唯一手维护源，其余文件全部派生。
 *   收录规则见 docs/anime-data-rules.md，操作教程见 docs/anime-pipeline.md。
 *
 * 【0.8.0 起数据住在隔壁仓库】
 *   data-repo/ 是数据仓库 jiaonojue/blog-data 的本地工作副本（嵌套 git
 *   仓库，主仓库把它整个忽略）。封面、数据、小说都往这里写，
 *   「发布」时先推它、再推主仓库。网站运行时从它的 Pages 网址远程加载。
 *   所以本目录在 Actions 上不存在——build 前的派生脚本遇到目录缺失
 *   要跳过而不是报错（派生文件只在本地/Studio 里重新生成）。
 *
 * 【网络行为】
 *   AniList GraphQL 和萌娘百科 MediaWiki API 都是公开接口：
 *   - AniList 限 90 请求/分钟，这里串行 + 700ms 间隔，余量留够
 *   - 萌娘百科 web 反爬重，但 api.php 正常用没问题；限速同上，礼貌一点
 *   - 都带规范 UA（含站点地址），这是公开数据接口的基本礼仪
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const PUBLIC = join(ROOT, 'public')
/** 数据仓库的本地工作副本（嵌套 git 仓库，见根 .gitignore） */
export const DATA_REPO = join(ROOT, 'data-repo')
export const RAW = join(ROOT, 'raw', 'anime')
export const ANIME_DATA = join(DATA_REPO, 'data', 'anime')
export const ITEMS_DIR = join(ANIME_DATA, 'items')
export const IMAGES_DIR = join(DATA_REPO, 'images', 'anime')
/** 小说也住在数据仓库（build-novel.mjs 的输出目录） */
export const NOVELS_DIR = join(DATA_REPO, 'novels')

/** 公开数据接口的规范 UA：说明用途，留 issues 通道 */
export const UA =
  'jiaonojue-blog-anime-pipeline/0.4 (github.com/jiaonojue/blog; issues for takedown)'

/* ── 限速器：全局串行 + 最小间隔 ──────────────────────────── */

export class RateLimiter {
  /** @param {number} minIntervalMs 两次请求之间的最小间隔 */
  constructor(minIntervalMs) {
    this.minIntervalMs = minIntervalMs
    this.last = 0
    this.chain = Promise.resolve()
  }

  /** 把一次异步任务挂进限速队列，返回它的结果 */
  run(fn) {
    const next = this.chain.then(async () => {
      const wait = this.last + this.minIntervalMs - Date.now()
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      this.last = Date.now()
      return fn()
    })
    // 队列不能因为单个失败而断：吞掉错误，只把它传给调用者
    this.chain = next.catch(() => {})
    return next
  }
}

export const anilistLimiter = new RateLimiter(700)
export const moegirlLimiter = new RateLimiter(700)

/* ── AniList GraphQL ────────────────────────────────────── */

const ANILIST_ENDPOINT = 'https://graphql.anilist.co'

/**
 * 执行一次 AniList 查询。429 / 网络抖动自动退避重试，最多 4 次。
 * AniList 的 rate limit 是分钟级的，撞上了就老实等（优先尊重 Retry-After）。
 *
 * 【为什么重试循环放在队列槽位内部】
 *   如果在 fn 里递归调 anilistQuery 重排进队列，会死锁：
 *   下一个槽位在等当前任务 settle，而当前任务又在等重试的结果。
 *   所以重试只重复 fetch 本身，占着同一个槽位直到成功或放弃。
 *   所有网络调用带 30s 超时——挂死的请求会拖住整个限速队列。
 */
export async function anilistQuery(query, variables = {}) {
  return anilistLimiter.run(async () => {
    let lastError = new Error('未发起请求')
    for (let attempt = 0; attempt <= 4; attempt++) {
      try {
        const res = await fetch(ANILIST_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(30_000),
        })
        if (res.status === 429 || res.status >= 500) {
          if (attempt === 4) throw new Error(`AniList 连续失败：HTTP ${res.status}`)
          const retryAfter = Number(res.headers.get('retry-after'))
          const backoff =
            Number.isFinite(retryAfter) && retryAfter > 0
              ? retryAfter * 1000
              : 20_000 * (attempt + 1)
          console.warn(`  [anilist] HTTP ${res.status}，${Math.round(backoff / 1000)}s 后重试`)
          await new Promise((r) => setTimeout(r, backoff))
          continue
        }
        if (!res.ok) throw new Error(`AniList HTTP ${res.status}`)
        const json = await res.json()
        if (json.errors?.length) {
          throw new Error(`AniList GraphQL 错误：${json.errors[0]?.message}`)
        }
        return json.data
      } catch (err) {
        lastError = err
        // 网络抖动（超时/断连）也退避重试；AniList 的明确报错直接抛
        const msg = String(err?.message ?? err)
        if (!/timeout|fetch failed|network|ECONN|ETIMEDOUT/i.test(msg) || attempt === 4) throw err
        await new Promise((r) => setTimeout(r, 5_000 * (attempt + 1)))
      }
    }
    throw lastError
  })
}

/* ── 萌娘百科 MediaWiki API ──────────────────────────────── */

const MOEGIRL_API = 'https://zh.moegirl.org.cn/api.php'

/** 萌娘搜索：返回 [{title, pageid}]，最多 limit 条 */
export async function moegirlSearch(term, limit = 3) {
  return moegirlLimiter.run(async () => {
    const url = `${MOEGIRL_API}?action=query&format=json&list=search&srsearch=${encodeURIComponent(term)}&srlimit=${limit}`
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) throw new Error(`萌娘 HTTP ${res.status}`)
    const json = await res.json()
    return (json.query?.search ?? []).map((s) => ({ title: s.title, pageid: s.pageid }))
  })
}

/** 萌娘条目首段纯文本（exintro + explaintext），拿不到返回空串 */
export async function moegirlExtract(pageid) {
  return moegirlLimiter.run(async () => {
    const url = `${MOEGIRL_API}?action=query&format=json&prop=extracts&exintro=1&explaintext=1&pageids=${pageid}`
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) throw new Error(`萌娘 HTTP ${res.status}`)
    const json = await res.json()
    const page = json.query?.pages?.[pageid]
    return (page?.extract ?? '').trim()
  })
}

/* ── AniList 搜索匹配（migrate / apply-patch 共用）───────── */

const SEARCH_QUERY = `
query ($search: String) {
  Page(page: 1, perPage: 6) {
    media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
      id format startDate { year month day }
      title { romaji english native }
      studios(isMain: true) { nodes { name } }
      genres tags { name rank }
      averageScore siteUrl
    }
  }
}`

const MEDIA_QUERY = `
query ($id: Int) {
  Media(id: $id, type: ANIME) {
    id format startDate { year month day } endDate { year month day }
    title { romaji english native }
    studios(isMain: true) { nodes { name } }
    genres tags { name rank }
    averageScore siteUrl
  }
}`

const KNOWN_FORMATS = ['TV', 'TV_SHORT', 'MOVIE', 'OVA', 'ONA', 'SPECIAL', 'MUSIC', 'OTHER']

/** 按词条 + 大致年份搜索 AniList，返回最匹配的一条（或 null） */
export async function searchMatch(term, year) {
  if (!term) return null
  const data = await anilistQuery(SEARCH_QUERY, { search: term })
  const candidates = (data.Page?.media ?? []).filter((m) => KNOWN_FORMATS.includes(m.format))
  if (!candidates.length) return null
  // 计分：年份贴近 +2，标题互含 +1；零依据的候选不要——宁缺毋滥
  let best = null
  let bestScore = 0
  for (const m of candidates) {
    const y = m.startDate?.year ?? 0
    let score = 0
    if (year && Math.abs(y - year) <= 1) score += 2
    else if (year && Math.abs(y - year) <= 3) score += 1
    const titles = [m.title.romaji, m.title.english, m.title.native].filter(Boolean)
    if (titles.some((t) => t.includes(term) || term.includes(t))) score += 1
    if (score > bestScore) {
      bestScore = score
      best = m
    }
  }
  return bestScore > 0 ? best : null
}

/** 按 anilistId 直查；查不到返回 null */
export async function fetchMediaById(anilistId) {
  const data = await anilistQuery(MEDIA_QUERY, { id: anilistId })
  return data?.Media ?? null
}

/* ── 季度 ───────────────────────────────────────────────── */

/** 播出季度枚举，AniList 官方值。WINTER 会把上一年 12 月的番算进下一年冬季 */
export const SEASON_LIST = ['WINTER', 'SPRING', 'SUMMER', 'FALL']

/* ── 字符串处理：slug 与归并键 ───────────────────────────── */

/**
 * romaji / english title → 稳定英文 slug。
 * 例：'Cowboy Bebop' → 'cowboy-bebop'；'Re:Zero kara Hajimeru Isekai Seikatsu'
 *   → 're-zero-kara-hajimeru-isekai-seikatsu'。
 * 全小写、非字母数字一律转连字符、压缩重复、掐头去尾。
 */
export function slugify(title) {
  const s = String(title ?? '')
    .toLowerCase()
    .replace(/[’'`´]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '')
  return s || 'untitled'
}

/**
 * 归并键：把一部作品洗成"IP 身份"用来比对。
 * 剥离续作标记（第X期/季、罗马数字、劇場版/映画、OVA、新、～篇）后
 * 去掉空白与全部标点、转小写。规则见 docs/anime-data-rules.md §2。
 */
const SEQUEL_PATTERNS = [
  /(第[一二三四五六七八九十\d]+\s*[期季部幕])/,
  /((second|third|fourth|fifth|new|final)\s+(season|stage|series))/i,
  /(season\s*[2-9])/i,
  /(s[2-9])\b/i,
  /(Ⅱ|Ⅲ|Ⅳ|Ⅴ|²|³)/,
  /\b(II|III|IV|V|VI|VII)\b/,
  /(剧场版|劇場版|映画|the\s*movie|movie)/gi,
  /(ova|oad|特別編|特别篇|総集編|总集篇|外典)/,
  /(终章|最終章|最终章|完结篇|完結編|新章|續篇|续篇|续章|後篇|后篇|前篇)/,
  /(〜|~|～)\s*[^\s]{1,12}\s*(篇|編|章)(〜|~|～|)$/u,
]

export function stripSequelMarks(title) {
  let s = String(title ?? '')
  for (const re of SEQUEL_PATTERNS) s = s.replace(re, '')
  return s
}

/** 归并用比对键：剥离续作标记 + 去空白标点 + 小写（日文汉字保留） */
export function ipKey(title) {
  return stripSequelMarks(String(title ?? ''))
    .toLowerCase()
    .replace(/[\s\u3000]/g, '')
    .replace(/[\p{P}\p{S}]/gu, '')
}

/* ── JSON 文件 IO：稳定格式化，diff 友好 ─────────────────── */

export function readJson(path, fallback = undefined) {
  if (!existsSync(path)) {
    if (fallback !== undefined) return fallback
    throw new Error(`文件不存在：${path}`)
  }
  return JSON.parse(readFileSync(path, 'utf8'))
}

/** 两空格缩进 + 结尾换行；数组/对象键序即写入时的序 */
export function writeJson(path, data) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
}

/**
 * 让产出文件过一遍 Prettier。
 *
 * 【为什么需要】
 *   JSON.stringify 会展开所有数组，而项目的 Prettier 配置把短标量数组折成单行
 *   （"aliases": ["Air"]）。items 与派生文件每次被脚本重写后如果格式漂了，
 *   npm run format:check 就会挂掉一长串。管道的每个出口在这里统一熨平，
 *   仓库文件从此和「脚本输出 + prettier」保持一致。
 *
 * 【成本】每次 spawn 一次 npx（约 1s），按目录批量处理，摊到脚本出口可接受。
 *   失败不阻塞数据产出——check 阶段还会再拦一次。
 */
export function prettierWrite(paths) {
  try {
    execFileSync('npx', ['prettier', '--write', '--log-level', 'warn', ...paths], {
      cwd: ROOT,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    })
  } catch (err) {
    console.warn(`[prettier] 格式化失败（不阻塞）：${String(err.message).split('\n')[0]}`)
  }
}

/** 确保目录存在 */
export function ensureDir(path) {
  mkdirSync(path, { recursive: true })
}
