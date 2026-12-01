/**
 * 从百度百科批量补 anime items 的中文简介（summary）。
 *
 * 【怎么跑】
 *   node scripts/anime/fetch-baike.mjs --from 2027 --to 2027
 *   跑完再执行：npm run anime:copy && npm run anime:build
 *
 *   不带参数时按年份从新到旧跑全部（5583 条，限速 1.2 秒/条，约两小时）。
 *   --limit 20  只跑前 20 条，先试水。
 *
 * 【为什么是脚本而不是在 Agent 这边跑】
 *   百度百科对 Agent 的执行环境返回 403，但普通浏览器/家庭网络能正常打开。
 *   这个脚本在你本机跑，用浏览器一样的请求头，命中率高得多。
 *
 * 【断点续跑】
 *   每条结果都缓存到 raw/anime/baike/{id}.json，已缓存的直接跳过。
 *   中断后重跑同一条命令即可，不会重复请求。
 *
 * 【匹配错了怎么办】
 *   缓存里有 term / 页面标题 / 摘要原文，直接改缓存文件再跑一次 anime:copy，
 *   不用重新抓。宁可留空也不要塞错作品的简介。
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { RAW, ITEMS_DIR, readJson, writeJson, ensureDir } from './lib.mjs'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
const BASE = 'https://baike.baidu.com/item/'
const CACHE = join(RAW, 'baike')
const COPY = join(RAW, 'copywriting')
const DELAY = 1200

function parseArgs() {
  const argv = process.argv.slice(2)
  const get = (k) => {
    const i = argv.indexOf(k)
    return i >= 0 ? Number(argv[i + 1]) : undefined
  }
  return { from: get('--from') ?? 1995, to: get('--to') ?? 2027, limit: get('--limit') }
}

const { from, to, limit } = parseArgs()
ensureDir(CACHE)
ensureDir(COPY)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/* ── 从百度百科 HTML 里抠出「百科简介」 ─────────────────────── */

function stripTags(html) {
  return html
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#91;/g, '[')
    .replace(/&#93;/g, ']')
    .replace(/&#39;/g, "'")
    .replace(/\[\d+\]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 取第一个匹配的 div 块，按嵌套层数找闭合标签 */
function blockAfter(html, start) {
  const open = /<div\b[^>]*>/gi
  open.lastIndex = start
  const first = open.exec(html)
  if (!first) return ''
  let depth = 1
  let pos = open.lastIndex
  const re = /<div\b[^>]*>|<\/div>/gi
  re.lastIndex = pos
  while (depth > 0) {
    const m = re.exec(html)
    if (!m) return ''
    depth += m[0].toLowerCase().startsWith('</') ? -1 : 1
    pos = re.lastIndex
  }
  return html.slice(first.index, pos)
}

function extractIntro(html) {
  // 百度百科改版过几次，这几种容器都试一遍
  const keys = ['lemma-summary', 'lemmaSummary', 'summary']
  for (const key of keys) {
    const i = html.indexOf(key)
    if (i < 0) continue
    const text = stripTags(blockAfter(html, i))
    if (text.length >= 20 && !text.includes('百科 ign="') && !text.startsWith('百度百科')) {
      return text
    }
  }
  return ''
}

function extractPageTitle(html) {
  const m = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
  return m ? stripTags(m[1]).replace(/\s+/g, ' ') : ''
}

/**
 * 消歧义页里挑「动画」义项。
 * 百度百科直接按中文名打开，十有八九落到多义词页
 * （比如「29岁单身冒险家的日常」同时有漫画和动画两个词条），
 * 所以简介为空时必须跟着带"动画"字样的链接再跳一次。
 */
function animeDisambiguation(html) {
  const out = []
  const re = /<a\b[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
  let m
  while ((m = re.exec(html))) {
    const text = stripTags(m[2]).replace(/\s+/g, ' ')
    if (/动画|剧场版|TV版/.test(text) && text.length < 60) {
      const href = m[1].startsWith('http') ? m[1] : 'https://baike.baidu.com' + m[1]
      out.push({ href, text })
    }
  }
  return out
}

async function getPage(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'zh-CN,zh;q=0.9',
    },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

/* ── 主流程 ────────────────────────────────────────────────── */

const items = []
for (const f of readdirSync(ITEMS_DIR).filter((f) => f.endsWith('.json'))) {
  const it = readJson(join(ITEMS_DIR, f))
  if (it.summary && it.summary.trim()) continue
  if (it.year < from || it.year > to) continue
  items.push(it)
}
items.sort((a, b) => b.year - a.year)
const targets = typeof limit === 'number' ? items.slice(0, limit) : items
console.log(`待补简介：${targets.length} 条（${from}—${to}）`)

let hit = 0
let miss = 0
let cached = 0

for (const [i, item] of targets.entries()) {
  const cacheFile = join(CACHE, `${item.id}.json`)
  if (existsSync(cacheFile)) {
    const old = readJson(cacheFile)
    // 上次因为网络/403 失败的条目要重试，不能因为写了缓存就永远跳过
    if (!old.error) {
      cached++
      continue
    }
  }

  // 优先用中文名；中文名本身就是罗马音时再试原名
  const terms = [item.title, item.originalTitle].filter(
    (t) => t && !/^[a-z0-9\s\-.!:]+$/i.test(t),
  )
  let result = { id: item.id, year: item.year, term: '', pageTitle: '', summary: '' }

  for (const term of terms) {
    try {
      let html = await getPage(BASE + encodeURIComponent(term))
      let summary = extractIntro(html)
      let pageTitle = extractPageTitle(html)

      // 消歧义页：跟着「动画」义项再跳一次
      if (!summary) {
        const links = animeDisambiguation(html)
        for (const link of links.slice(0, 2)) {
          await sleep(DELAY)
          const sub = await getPage(link.href)
          summary = extractIntro(sub)
          if (summary) {
            pageTitle = extractPageTitle(sub) || link.text
            break
          }
        }
      }

      if (summary) {
        result = { ...result, term, pageTitle, summary }
        break
      }
    } catch (err) {
      result.error = String(err)
    }
    await sleep(DELAY)
  }

  writeJson(cacheFile, result)
  if (result.summary) hit++
  else miss++

  if (i % 20 === 0 || i === targets.length - 1) {
    console.log(`  ${i + 1}/${targets.length}  命中 ${hit} · 未命中 ${miss} · 缓存跳过 ${cached}`)
  }
  await sleep(DELAY)
}

/* 把命中的写成 anime:copy 能直接吃的文案批次 */
const batch = {}
for (const f of readdirSync(CACHE).filter((f) => f.endsWith('.json'))) {
  const r = readJson(join(CACHE, f))
  if (!r.summary || r.applied) continue
  if (!items.some((it) => it.id === r.id)) continue
  batch[r.id] = { summary: r.summary }
}
if (Object.keys(batch).length) {
  const dest = join(COPY, `baike-${from}-${to}.json`)
  writeJson(dest, batch)
  console.log(`写出 ${Object.keys(batch).length} 条到 ${dest}`)
  console.log('接着执行：npm run anime:copy && npm run anime:build')
}
console.log(`完成：命中 ${hit} · 未命中 ${miss} · 缓存跳过 ${cached}`)
