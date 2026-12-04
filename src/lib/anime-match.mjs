/**
 * 番剧标题匹配 —— 纯函数，不碰 DOM、不碰网络。
 *
 * 【为什么单独放在 .mjs】
 *   这段逻辑同时被三处使用：
 *     1. 工具箱「加一部」的即时匹配（浏览器）
 *     2. Studio 新建条目的自动填充（Node 端，直接 import 这个文件）
 *     3. scripts/test-anime-match.mjs 的边界测试（Node 直接跑）
 *   写成 .mjs + .d.mts 声明，Node 和 Vite 都能直接读，不用转译。
 *
 * 【匹配顺序】
 *   1. 归一化后完全相同（title / originalTitle / aliases 任一）
 *   2. 包含关系（长标题里含短标题，且长度比够接近）
 *   3. 二元组 Dice 相似度（应付多一个「第2季」「剧场版」这种）
 *   阈值以下一律不认，宁可让用户手动选，也不乱填别人的封面。
 */

/** 括号里的内容：中文全角、英文半角、方头括号、书引号 */
const BRACKET_RE = /[（(【[［{｛][^）)】\]］}｝]*[）)】\]］}｝]/g

/**
 * 季 / 章 / 媒介后缀。匹配时先剥掉再比，
 * 这样「进击的巨人 最终季」能找到「进击的巨人」。
 */
const SEASON_RES = [
  /第[一二三四五六七八九十百零〇0-9]+[季期部章篇]/g,
  /\b(?:season|part|cour)\s*\d+\b/gi,
  /\b\d+(?:st|nd|rd|th)\s+season\b/gi,
  /\b(?:tv|ova|oad|sp|special|movie)\b/gi,
  /剧场版|劇場版|总集篇|總集篇|最终季|最終季|完结篇|完結篇|外传|外傳|新篇|续篇|續篇/g,
]

/**
 * 标题归一化：全半角、大小写、空白、标点全部抹平。
 *
 * NFKC 会把「ＦＲＩＥＲＥＮ」变成「FRIEREN」、半角片假名变成全角，
 * 这一步是用户输入法和复制来源差异的主要来源。
 */
export function normalizeTitle(input) {
  return String(input ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
}

/** 去掉季/章后缀（保留括号里的内容，由 variants 单独处理） */
export function stripSeasonMarks(input) {
  let s = String(input ?? '')
  for (const re of SEASON_RES) s = s.replace(re, '')
  return s
}

/**
 * 一条标题的所有比对变体。
 * 例：「葬送的芙莉莲（第二季）」→
 *  葬送的芙莉莲第二季 / 葬送的芙莉莲 / 葬送的芙莉莲第二季（剥后缀后同形）
 */
export function titleVariants(input) {
  const raw = String(input ?? '')
  const noBracket = raw.replace(BRACKET_RE, '')
  const noSeason = stripSeasonMarks(raw)
  const both = stripSeasonMarks(noBracket)
  const out = new Set()
  for (const s of [raw, noBracket, noSeason, both]) {
    const v = normalizeTitle(s)
    if (v) out.add(v)
  }
  return [...out]
}

/** 二元组集合。单字标题没有二元组，返回空集合。 */
function bigrams(s) {
  const out = new Set()
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2))
  return out
}

/** Dice 系数：2|A∩B| / (|A|+|B|)。对「多一个字」比编辑距离宽容。 */
export function diceSimilarity(a, b) {
  if (a === b) return 1
  if (a.length < 2 || b.length < 2) return 0
  const A = bigrams(a)
  const B = bigrams(b)
  if (!A.size || !B.size) return 0
  let hit = 0
  for (const g of A) if (B.has(g)) hit += 1
  return (2 * hit) / (A.size + B.size)
}

/** 字符集合的 Jaccard：补 Dice 对短标题不敏感的问题 */
function charJaccard(a, b) {
  const A = new Set(a)
  const B = new Set(b)
  if (!A.size || !B.size) return 0
  let hit = 0
  for (const c of A) if (B.has(c)) hit += 1
  return hit / (A.size + B.size - hit)
}

/**
 * 比较两个标题，返回 0~1 的匹配度。
 * via 只用于界面文案（精确 / 包含 / 相似），不参与排序。
 */
export function compareTitles(query, candidate) {
  const qs = titleVariants(query)
  const cs = titleVariants(candidate)
  let best = { score: 0, via: '', matched: '' }
  for (const q of qs) {
    for (const c of cs) {
      let score = 0
      let via = ''
      if (q === c) {
        score = 1
        via = 'exact'
      } else {
        const shorter = Math.min(q.length, c.length)
        const longer = Math.max(q.length, c.length)
        // 单字查询只认精确：搜「猫」不能把「猫和老鼠」当成同一部
        if (shorter >= 2 && longer > 0 && (q.includes(c) || c.includes(q))) {
          score = 0.72 + 0.18 * (shorter / longer)
          via = 'contains'
        } else if (shorter >= 2) {
          const dice = diceSimilarity(q, c)
          const jac = charJaccard(q, c)
          const mixed = dice * 0.72 + jac * 0.28
          if (dice >= 0.55 || mixed >= 0.62) {
            score = Math.max(dice * 0.82, mixed * 0.86)
            via = 'fuzzy'
          }
        }
      }
      if (score > best.score) best = { score, via, matched: c }
    }
  }
  return best
}

/** 低于这个分数不自动填：宁可空着让用户上传 */
export const MATCH_THRESHOLD = 0.62

/**
 * match-index.json 里是压缩元组 [id, 中文名, 原名, 别名[], 年份]，
 * 封面不存，按 /images/anime/{id}.webp 的约定拼。
 * 这里统一把元组还原成 entry，调用方（浏览器 / Studio / 测试）就不用各写一遍。
 */
function toEntry(raw) {
  if (Array.isArray(raw)) {
    const [id, title, originalTitle, aliases, year] = raw
    if (!id || !title) return null
    return {
      id,
      title,
      originalTitle,
      aliases: Array.isArray(aliases) ? aliases : [],
      year,
      cover: `/images/anime/${id}.webp`,
    }
  }
  return raw
}

/**
 * 建一个可复用的匹配器。entry 可以传完整对象，也可以直接传索引元组。
 *
 * 【为什么预先展开变体】
 *   9312 条作品 × 标题/原名/别名 × 4 种变体，每次按键都重算会卡。
 *   建索引时算一次，之后每次查询只做字符串比较。
 */
export function createAnimeMatcher(entries) {
  const prepared = []
  const exact = new Map()
  for (const raw of entries) {
    const entry = toEntry(raw)
    if (!entry || !entry.id || !entry.title) continue
    const variants = new Set()
    for (const text of [entry.title, entry.originalTitle, ...(entry.aliases ?? [])]) {
      for (const v of titleVariants(text)) variants.add(v)
    }
    const item = { entry, variants: [...variants] }
    prepared.push(item)
    for (const v of item.variants) {
      // 同一个键命中多条时保留第一条：items 里 title 唯一，别名撞车很少
      if (!exact.has(v)) exact.set(v, item)
    }
  }

  /**
   * @param {string} query
   * @param {{limit?: number, threshold?: number}} [options]
   */
  return function match(query, options = {}) {
    const limit = options.limit ?? 5
    const threshold = options.threshold ?? MATCH_THRESHOLD
    const qVariants = titleVariants(query)
    if (!qVariants.length) return []

    // 1) 精确：O(1) 查表
    for (const q of qVariants) {
      const hit = exact.get(q)
      if (hit) {
        return [{ entry: hit.entry, score: 1, via: 'exact', matched: q }]
      }
    }

    // 2) 包含 / 3) 相似：全表扫一遍，9312 条在浏览器里是毫秒级
    const scored = []
    for (const item of prepared) {
      let best = { score: 0, via: '', matched: '' }
      for (const q of qVariants) {
        for (const c of item.variants) {
          let score = 0
          let via = ''
          const shorter = Math.min(q.length, c.length)
          const longer = Math.max(q.length, c.length)
          if (shorter >= 2 && longer > 0 && (q.includes(c) || c.includes(q))) {
            score = 0.72 + 0.18 * (shorter / longer)
            via = 'contains'
          } else if (shorter >= 2) {
            const dice = diceSimilarity(q, c)
            const jac = charJaccard(q, c)
            const mixed = dice * 0.72 + jac * 0.28
            if (dice >= 0.55 || mixed >= 0.62) {
              score = Math.max(dice * 0.82, mixed * 0.86)
              via = 'fuzzy'
            }
          }
          if (score > best.score) best = { score, via, matched: c }
        }
      }
      if (best.score >= threshold) {
        scored.push({ entry: item.entry, score: best.score, via: best.via, matched: best.matched })
      }
    }
    scored.sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
    return scored.slice(0, limit)
  }
}
