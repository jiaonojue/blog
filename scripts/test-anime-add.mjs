#!/usr/bin/env node
/**
 * 评分表「加一部」的边界测试 —— 纯 Node，不需要浏览器。
 *
 * 覆盖：
 *   1. 标题归一化（大小写 / 全半角 / 标点 / 括号季数）
 *   2. 精确、包含、模糊匹配；短标题不误报
 *   3. 连续快速添加 200 条：id 唯一、不丢、顺序稳定
 *   4. 归一化去重（全角、季数、别名）
 *   5. 跨标签页合并：晚到的旧快照不会抹掉新条目
 *   6. 按 localId 精确替换/删除；坏 localStorage 数据不炸整表
 *
 * 用法：npm run test:anime
 */
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MATCH_THRESHOLD,
  compareTitles,
  createAnimeMatcher,
  normalizeTitle,
  titleVariants,
} from '../src/lib/anime-match.mjs'
import {
  appendLocalRow,
  findDuplicate,
  makeLocalId,
  mergeExtras,
  parseExtra,
  patchLocalRow,
  removeLocalRow,
  rowKey,
  serializeExtra,
} from '../src/lib/anime-local.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
let passed = 0
let failed = 0

function test(name, fn) {
  try {
    fn()
    passed += 1
    console.log(`  ✓ ${name}`)
  } catch (err) {
    failed += 1
    console.error(`  ✗ ${name}`)
    console.error(`    ${err.message}`)
  }
}

console.log('\n[1] 标题归一化')
test('大小写与全半角归一', () => {
  assert.equal(normalizeTitle('ＦＲＩＥＲＥＮ'), 'frieren')
  assert.equal(normalizeTitle('Frieren'), 'frieren')
  assert.equal(normalizeTitle('  葬送的 芙莉莲！ '), '葬送的芙莉莲')
})
test('括号里的季数不参与比对', () => {
  assert.ok(titleVariants('葬送的芙莉莲（第二季）').includes('葬送的芙莉莲'))
  assert.ok(titleVariants('进击的巨人 最终季').includes('进击的巨人'))
  assert.ok(titleVariants('SPY×FAMILY Season 2').includes('spyfamily'))
})
test('单字标题保留', () => {
  assert.equal(normalizeTitle('猫'), '猫')
})

console.log('\n[2] 匹配打分')
const entries = [
  {
    id: 'sousou-no-frieren',
    title: '葬送的芙莉莲',
    originalTitle: '葬送のフリーレン',
    aliases: ['Frieren', "Frieren: Beyond Journey's End"],
    year: 2023,
    cover: '/images/anime/sousou-no-frieren.webp',
  },
  {
    id: 'shingeki-no-kyojin',
    title: '进击的巨人',
    originalTitle: '進撃の巨人',
    aliases: ['Attack on Titan'],
    year: 2013,
    cover: '/images/anime/shingeki-no-kyojin.webp',
  },
  {
    id: 'cat-and-mouse',
    title: '猫和老鼠',
    originalTitle: 'Tom and Jerry',
    aliases: [],
    year: 1940,
    cover: '/images/anime/cat-and-mouse.webp',
  },
]
const match = createAnimeMatcher(entries)
test('精确匹配中文标题', () => {
  const hit = match('葬送的芙莉莲')
  assert.equal(hit[0]?.entry.id, 'sousou-no-frieren')
  assert.equal(hit[0]?.via, 'exact')
})
test('别名精确匹配', () => {
  const hit = match('Frieren')
  assert.equal(hit[0]?.entry.id, 'sousou-no-frieren')
})
test('带季数后缀仍能找到本体', () => {
  const hit = match('葬送的芙莉莲 第二季')
  assert.equal(hit[0]?.entry.id, 'sousou-no-frieren')
  assert.ok(hit[0].score >= MATCH_THRESHOLD)
})
test('片假名原名匹配', () => {
  const hit = match('葬送のフリーレン')
  assert.equal(hit[0]?.entry.id, 'sousou-no-frieren')
})
test('短查询不误配长标题', () => {
  assert.equal(match('猫').length, 0)
})
test('完全不相关不返回', () => {
  assert.equal(match('孤独摇滚').length, 0)
})
test('compareTitles 对近似标题给高分', () => {
  assert.ok(compareTitles('进击的巨人最终季', '进击的巨人').score > 0.8)
  assert.ok(compareTitles('进击的巨人', '进击的巨人 最终季').score > 0.8)
})

console.log('\n[3] 连续快速添加')
test('200 条连续添加：数量、id 唯一、顺序稳定', () => {
  let list = []
  const ids = new Set()
  const base = 1_700_000_000_000
  for (let i = 0; i < 200; i++) {
    const res = appendLocalRow(list, { name: `测试番 ${i}`, status: '动漫', score: 8000 + i }, () =>
      makeLocalId(base),
    )
    assert.ok(res.row, `第 ${i} 条没加进去`)
    list = res.list
    ids.add(res.row.localId)
  }
  assert.equal(list.length, 200)
  assert.equal(ids.size, 200, '出现重复 localId')
  assert.equal(list[0].name, '测试番 0')
  assert.equal(list[199].name, '测试番 199')
})
test('同一毫秒内 1000 次 makeLocalId 不重复', () => {
  const ids = new Set()
  for (let i = 0; i < 1000; i++) ids.add(makeLocalId(1_700_000_000_000))
  assert.equal(ids.size, 1000)
})
test('重复追加同一标题被拦下', () => {
  const first = appendLocalRow([], { name: '孤独摇滚' })
  const second = appendLocalRow(first.list, { name: '孤独摇滚' })
  assert.equal(second.row, null)
  assert.equal(second.duplicate?.name, '孤独摇滚')
  assert.equal(second.list.length, 1)
})

console.log('\n[4] 归一化去重')
test('全角/半角、大小写、标点都算同一条', () => {
  const rows = [{ name: 'Frieren', localId: 'a' }]
  assert.ok(findDuplicate(rows, 'ＦＲＩＥＲＥＮ'))
  assert.ok(findDuplicate(rows, 'frieren!'))
})
test('季数后缀算同一条', () => {
  const rows = [{ name: '葬送的芙莉莲', localId: 'a' }]
  assert.ok(findDuplicate(rows, '葬送的芙莉莲（第二季）'))
  // 「最终季」「完结篇」也在剥离名单里——判重时就是同一部
  const rows2 = [{ name: '进击的巨人', localId: 'a' }]
  assert.ok(findDuplicate(rows2, '进击的巨人 最终季 完结篇'))
})
test('别名参与去重', () => {
  const rows = [{ name: '葬送的芙莉莲', aliases: ['Frieren'], localId: 'a' }]
  assert.ok(findDuplicate(rows, 'Frieren'))
})
test('不同作品不误判', () => {
  const rows = [{ name: '进击的巨人', localId: 'a' }]
  assert.equal(findDuplicate(rows, '孤独摇滚'), null)
  assert.equal(findDuplicate(rows, '葬送的芙莉莲'), null)
})

console.log('\n[5] 替换 / 删除 / 跨标签页合并')
test('按 localId 替换，不改其它条目', () => {
  const list = [
    { name: 'A', localId: 'l-a', year: null },
    { name: 'B', localId: 'l-b', year: null },
  ]
  const next = patchLocalRow(list, 'l-a', { year: 2024 })
  assert.equal(next[0].year, 2024)
  assert.equal(next[1].year, null)
  assert.equal(list[0].year, null, '纯函数不应原地修改')
})
test('按 localId 删除，只删一条', () => {
  const list = [
    { name: 'A', localId: 'l-a' },
    { name: 'B', localId: 'l-b' },
  ]
  const next = removeLocalRow(list, 'l-b')
  assert.deepEqual(
    next.map((r) => r.name),
    ['A'],
  )
})
test('跨标签页合并不丢条目', () => {
  const a = [
    { name: 'A', localId: 'l-a' },
    { name: 'B', localId: 'l-b' },
  ]
  const b = [
    { name: 'B', localId: 'l-b' },
    { name: 'C', localId: 'l-c' },
  ]
  const merged = mergeExtras(a, b)
  assert.deepEqual(merged.map((r) => r.name).sort(), ['A', 'B', 'C'])
})
test('合并时同 id 以后到的为准', () => {
  const merged = mergeExtras(
    [{ name: 'A', localId: 'l-a', year: null }],
    [{ name: 'A', localId: 'l-a', year: 2025 }],
  )
  assert.equal(merged[0].year, 2025)
})

console.log('\n[6] 存储容错与命名空间')
test('坏 JSON / 非数组 / 空条目都被丢掉', () => {
  assert.deepEqual(parseExtra('{'), [])
  assert.deepEqual(parseExtra('{"a":1}'), [])
  assert.equal(parseExtra(JSON.stringify([null, {}, { name: '  ' }])).length, 0)
  assert.equal(parseExtra(JSON.stringify([{ name: 'ok' }])).length, 1)
})
test('旧数据没有 localId 时自动补一个', () => {
  const rows = parseExtra(JSON.stringify([{ name: '旧条目' }]))
  assert.equal(rows.length, 1)
  assert.ok(rows[0].localId.startsWith('l-'))
  assert.equal(rows[0].local, true)
})
test('rowKey 三层命名空间不会撞主数据 id', () => {
  assert.equal(rowKey({ localId: 'l-1' }), 'local:l-1')
  assert.equal(rowKey({ id: 'sousou-no-frieren' }), 'base:sousou-no-frieren')
  assert.equal(rowKey({ name: '只有名字' }), 'name:只有名字')
})
test('序列化再读回，条目数一致', () => {
  const list = [
    { name: 'A', localId: 'l-a', local: true },
    { name: 'B', localId: 'l-b', local: true },
  ]
  const raw = serializeExtra(list)
  const back = parseExtra(raw)
  assert.equal(back.length, 2)
  assert.equal(back[1].name, 'B')
})

console.log('\n[7] 真实资料库冒烟测试')
// 0.8.0 起索引住进数据仓库；迁移期主仓库 public/ 还有旧副本时也能兜底
const indexPath = existsSync(join(ROOT, 'data-repo', 'data', 'anime', 'match-index.json'))
  ? join(ROOT, 'data-repo', 'data', 'anime', 'match-index.json')
  : join(ROOT, 'public', 'data', 'anime', 'match-index.json')
try {
  const data = JSON.parse(readFileSync(indexPath, 'utf8'))
  // 直接喂元组格式——顺便验证匹配器的元组还原路径
  const real = createAnimeMatcher(data.items)
  test(`索引可读（${data.items.length} 条）`, () => {
    assert.ok(data.items.length > 9000)
  })
  test('「葬送的芙莉莲」命中主数据', () => {
    const hit = real('葬送的芙莉莲')
    assert.equal(hit[0]?.entry.id, 'sousou-no-frieren')
    // 元组不带封面路径，按约定拼出来
    assert.ok(hit[0].entry.cover.endsWith(`${hit[0].entry.id}.webp`))
  })
  test('「进击的巨人 最终季」命中本体', () => {
    const hit = real('进击的巨人 最终季')
    assert.equal(hit[0]?.entry.id, 'shingeki-no-kyojin')
  })
  test('「ｆｒｉｅｒｅｎ」全角输入命中', () => {
    const hit = real('ｆｒｉｅｒｅｎ')
    assert.equal(hit[0]?.entry.id, 'sousou-no-frieren')
  })
} catch (err) {
  failed += 1
  console.error(`  ✗ 读取 match-index.json 失败：${err.message}`)
  console.error('    先跑 npm run anime:build 生成索引')
}

console.log(`\n结果：${passed} 通过，${failed} 失败\n`)
if (failed) process.exit(1)
