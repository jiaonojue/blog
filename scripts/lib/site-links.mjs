/**
 * 站内链接的 base 拼接 + 外链新窗口，build-content-index 与 studio 共用。
 *
 * 【为什么需要它】
 *   md 里写 [课表](/tutorials)，渲染出来是 <a href="/tutorials">。
 *   本站部署在仓库子路径下（vite.config.ts 的 BASE = /blog/），裸 /tutorials
 *   在线上会解析到 github.io 域名根，直接落进 404。构建期在这里统一拼上
 *   base，文章里保持写短路径，换仓库名也只改 vite.config.ts 一处。
 */

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 读 vite.config.ts 里的 BASE 常量——它是 base 的唯一权威定义处 */
export function siteBase(root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')) {
  try {
    const src = readFileSync(join(root, 'vite.config.ts'), 'utf8')
    const m = src.match(/const BASE = '([^']*)'/)
    return m?.[1] ?? '/'
  } catch {
    return '/'
  }
}

/**
 * 给 md 渲染器装两条链接规则：
 *   1. 站内绝对路径（/xxx）拼上站点 base；
 *   2. 外链（http/https）加 target=_blank + rel，避免被搜索引擎当成推广链接。
 * 协议相对（//）、锚点（#）、相对路径一律不动。
 */
export function installLinkRules(md, base = siteBase()) {
  const trimmed = base.endsWith('/') ? base.slice(0, -1) : base
  const defaultLinkOpen =
    md.renderer.rules.link_open ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const href = tokens[idx]?.attrGet('href') ?? ''
    if (/^https?:\/\//.test(href)) {
      tokens[idx]?.attrSet('target', '_blank')
      tokens[idx]?.attrSet('rel', 'noopener noreferrer')
    } else if (trimmed && href.startsWith('/') && !href.startsWith('//')) {
      tokens[idx]?.attrSet('href', trimmed + href)
    }
    return defaultLinkOpen(tokens, idx, options, env, self)
  }
}

function escapeAttr(val) {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * 文章内嵌短代码（A3）：
 *   :::anime id="steins-gate"    或  :::anime steins-gate
 *   :::bms file="26_oblivion.bms" 或  :::bms 26_oblivion.bms
 * 支持单行写法，也兼容下一行带收尾 `:::` 的块写法。
 * 构建期只吐出干净的挂载占位 div（不引入外链、不污染字数统计与 Pagefind），
 * 浏览器端由 PostEmbeds.vue 用 Teleport 水合成交互卡片。
 */
export function installEmbedRules(md) {
  md.block.ruler.before('fence', 'post_embed', (state, startLine, endLine, silent) => {
    const start = state.bMarks[startLine] + state.tShift[startLine]
    const max = state.eMarks[startLine]
    const rawLine = state.src.slice(start, max).trim()
    const m = rawLine.match(/^:::(anime|bms)\s+(.+?)(?:\s*:::\s*)?$/i)
    if (!m) return false

    const kind = m[1].toLowerCase()
    const body = m[2].trim()
    const kv = body.match(/^(?:id|file)\s*=\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i)
    const val = kv
      ? (kv[1] ?? kv[2] ?? kv[3] ?? '').trim()
      : body.replace(/^["']|["']$/g, '').trim()
    if (!val) return false
    if (silent) return true

    let nextLine = startLine + 1
    if (nextLine < endLine) {
      const ns = state.bMarks[nextLine] + state.tShift[nextLine]
      const ne = state.eMarks[nextLine]
      if (state.src.slice(ns, ne).trim() === ':::') {
        nextLine += 1
      }
    }

    const token = state.push('post_embed', 'div', 0)
    token.block = true
    token.meta = { kind, val }
    token.map = [startLine, nextLine]
    state.line = nextLine
    return true
  })

  md.renderer.rules.post_embed = (tokens, idx) => {
    const { kind, val } = tokens[idx].meta
    const attr = kind === 'anime' ? 'data-embed-anime' : 'data-embed-bms'
    return `<div class="post-embed post-embed--${kind}" ${attr}="${escapeAttr(val)}" data-pagefind-ignore></div>\n`
  }
}
