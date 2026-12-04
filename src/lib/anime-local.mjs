/**
 * 本地评分表条目的纯函数层 —— 新增 / 合并 / 去重 / 序列化。
 *
 * 【为什么单独一层】
 *   "连续快速添加"最容易出问题的地方不是 Vue，而是这一串状态操作：
 *   追加、按 key 替换、跨标签页合并、从 localStorage 读回。
 *   把它们写成不依赖 DOM 的纯函数，scripts/test-anime-local.mjs 才能在
 *   Node 里直接模拟 100 次连续添加，而不是靠手点。
 */
import { normalizeTitle, titleVariants } from './anime-match.mjs'

/** 会话内自增，保证同一毫秒内连续添加也不会撞 id */
let seq = 0

/**
 * 本地条目 id。
 * 前缀 l- 与主数据的 slug id 分开命名空间：导出补丁时不会和 items 撞车。
 */
export function makeLocalId(now = Date.now()) {
  seq = (seq + 1) % 1_000_000
  const rand = Math.floor(Math.random() * 1_000_000).toString(36)
  return `l-${now.toString(36)}-${seq.toString(36)}-${rand}`
}

/**
 * Vue 列表 key / 操作句柄。
 * 本地条目用 localId，底表条目用 id，最后才退回名字 —— 三层命名空间，
 * 保证"本地新增的 l-xxx"永远不会和主数据的 slug 或某个重名条目冲突。
 */
export function rowKey(row) {
  if (!row) return ''
  if (row.localId) return `local:${row.localId}`
  if (row.id) return `base:${row.id}`
  return `name:${row.name ?? ''}`
}

/** 把 localStorage 里的任意 JSON 收成合法条目；坏数据丢掉而不是让整表崩掉 */
export function parseExtra(raw, makeId = makeLocalId) {
  if (typeof raw !== 'string' || !raw) return []
  let list
  try {
    list = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  const out = []
  const seen = new Set()
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    if (!name) continue
    const localId = typeof item.localId === 'string' && item.localId ? item.localId : makeId()
    if (seen.has(localId)) continue
    seen.add(localId)
    out.push({
      ...item,
      name,
      localId,
      local: true,
    })
  }
  return out
}

/**
 * 判断一个标题是否已经在表里。
 *
 * 比对用的是 anime-match 的归一化 + 变体：
 *   「葬送的芙莉莲（第二季）」和「葬送的芙莉莲」算同一条；
 *   全角/半角、大小写、空格、标点的差异也抹平。
 * aliases 来自主数据（如果本地条目匹配过资料库），同样参与比对。
 */
export function findDuplicate(rows, name) {
  const query = new Set(titleVariants(name))
  if (!query.size) return null
  for (const row of rows) {
    if (!row || !row.name) continue
    const candidates = [row.name, ...(Array.isArray(row.aliases) ? row.aliases : [])]
    for (const candidate of candidates) {
      for (const v of titleVariants(candidate)) {
        if (query.has(v)) return row
      }
    }
  }
  return null
}

/**
 * 追加一条。返回 { list, row, duplicate }：
 *   · duplicate 有值：不追加，调用方提示"已经在表里"
 *   · 否则 list 是新数组（不原地改，Vue 的 computed 才能稳定触发）
 */
export function appendLocalRow(list, input, makeId = makeLocalId) {
  const name = typeof input?.name === 'string' ? input.name.trim() : ''
  if (!name) return { list, row: null, duplicate: null }
  const duplicate = findDuplicate(list, name)
  if (duplicate) return { list, row: null, duplicate }
  const row = {
    ...input,
    name,
    localId: input.localId || makeId(),
    local: true,
  }
  if (list.some((r) => r.localId === row.localId)) {
    // 调用方自己生成了重复 id：换一个，绝不覆盖已有条目
    row.localId = makeId()
  }
  return { list: [...list, row], row, duplicate: null }
}

/** 按 localId（兼容旧的 name）替换字段；找不到就原样返回 */
export function patchLocalRow(list, key, patch) {
  let hit = false
  const next = list.map((row) => {
    if (row.localId !== key && row.name !== key) return row
    hit = true
    return { ...row, ...patch }
  })
  return hit ? next : list
}

/** 按 localId（兼容旧的 name）删除 */
export function removeLocalRow(list, key) {
  const next = list.filter((row) => row.localId !== key && row.name !== key)
  return next.length === list.length ? list : next
}

/**
 * 跨标签页合并：按 localId 去重，b 里同 id 的条目覆盖 a。
 *
 * 【为什么不是直接覆盖整个数组】
 *   A 标签页加了 1、2，B 标签页加了 3；B 的 storage 事件晚到，
 *   直接 set(extra=B) 会把 1、2 从内存里抹掉，下一次保存就真丢了。
 *   合并只增不减，删除仍由 removeLocalRow 显式完成。
 */
export function mergeExtras(a, b) {
  const map = new Map()
  for (const row of a) if (row?.localId) map.set(row.localId, row)
  for (const row of b) if (row?.localId) map.set(row.localId, row)
  return [...map.values()]
}

/** 导出/落盘前只保留可序列化、有名字的条目 */
export function serializeExtra(list) {
  return JSON.stringify(
    list.filter((row) => row && typeof row.name === 'string' && row.name.trim()),
  )
}

/** 名字是否只由空白/标点组成（这种标题没有意义） */
export function isBlankName(name) {
  return !normalizeTitle(name)
}
