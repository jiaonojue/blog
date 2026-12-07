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
