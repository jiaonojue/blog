#!/usr/bin/env node
/**
 * 无尽楼层纯函数测试。
 *
 * Node 22+ 可直接剥离类型运行，不需要 tsx 或额外依赖：
 *   node --experimental-strip-types scripts/test-rhythm-endless.mjs
 */

import assert from 'node:assert/strict'
import { generateEndlessFloor, hasPath, isValidEndlessFloor } from '../src/lib/rhythm/endless.ts'

const VALID_PATHS = new Set([
  '/anime',
  '/tools',
  '/posts',
  '/favorites',
  '/gallery',
  '/changelog',
  '/about',
])
const VALID_BEHAVIORS = new Set(['patrol', 'chase', 'blink'])

function markers(floor) {
  const joined = floor.tiles.join('')
  assert.equal([...joined].filter((tile) => tile === 'P').length, 1, 'P 必须唯一')
  assert.equal([...joined].filter((tile) => tile === 'S').length, 1, 'S 必须唯一')
  const p = joined.indexOf('P')
  const s = joined.indexOf('S')
  return {
    spawn: { x: p % floor.w, y: Math.floor(p / floor.w) },
    stairs: { x: s % floor.w, y: Math.floor(s / floor.w) },
  }
}

/** 测试中独立写一份 BFS，避免只拿被测函数自证 */
function independentPathLength(floor, blockEnemies = false) {
  const { spawn, stairs } = markers(floor)
  const blocked = new Set(
    blockEnemies ? floor.enemies.map((enemy) => `${enemy.cx},${enemy.cy}`) : [],
  )
  const queue = [{ ...spawn, distance: 0 }]
  const visited = new Set([`${spawn.x},${spawn.y}`])

  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head]
    if (current.x === stairs.x && current.y === stairs.y) return current.distance
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const x = current.x + dx
      const y = current.y + dy
      const key = `${x},${y}`
      if (x < 0 || y < 0 || x >= floor.w || y >= floor.h) continue
      if (visited.has(key) || blocked.has(key) || floor.tiles[y][x] === '#') continue
      visited.add(key)
      queue.push({ x, y, distance: current.distance + 1 })
    }
  }
  return null
}

function checkFloor(floorNumber) {
  const floor = generateEndlessFloor(floorNumber)
  assert.deepEqual(generateEndlessFloor(floorNumber), floor, `第 ${floorNumber} 层必须确定性生成`)
  assert.equal(isValidEndlessFloor(floor), true, `第 ${floorNumber} 层未通过综合校验`)
  assert.equal(floor.floor, floorNumber)
  assert.equal(floor.name, `无尽 · 第 ${floorNumber} 层`)
  assert.equal(floor.w, 13)
  assert.equal(floor.h, 9)
  assert.equal(floor.tiles.length, 9)
  assert.equal(hasPath(floor), true)
  assert.equal(hasPath(floor, floor.enemies), true)

  const { spawn, stairs } = markers(floor)
  const clearLength = independentPathLength(floor)
  const occupiedLength = independentPathLength(floor, true)
  assert.ok(clearLength !== null && clearLength >= 16, '主路必须连通且至少 16 格')
  assert.ok(occupiedLength !== null && occupiedLength >= 16, '敌人不能堵死楼梯')
  assert.ok(Math.abs(spawn.x - stairs.x) + Math.abs(spawn.y - stairs.y) >= 16)

  const positions = new Set()
  for (let y = 0; y < floor.h; y += 1) {
    assert.equal(floor.tiles[y].length, 13)
    for (let x = 0; x < floor.w; x += 1) {
      const tile = floor.tiles[y][x]
      assert.match(tile, /^[#.PS]$/)
      if (x === 0 || y === 0 || x === floor.w - 1 || y === floor.h - 1) {
        assert.equal(tile, '#', '外墙必须封闭')
      }
    }
  }
  assert.ok(
    floor.tiles.slice(1, -1).some((row) => row.slice(1, -1).includes('#')),
    '内部必须有墙',
  )

  assert.ok(floor.enemies.length >= 6 && floor.enemies.length <= 10)
  for (const enemy of floor.enemies) {
    assert.ok(enemy.id.startsWith(`endless-${floorNumber}-`))
    assert.ok(enemy.id.includes('endless'))
    assert.ok(enemy.id.includes(String(floorNumber)))
    assert.equal(enemy.floor, floorNumber)
    assert.ok(VALID_BEHAVIORS.has(enemy.behavior), '不能使用 idle 或未知行为')
    assert.ok(VALID_PATHS.has(enemy.path), '必须复用现有板块路径')
    assert.equal(enemy.x, enemy.cx)
    assert.equal(enemy.y, enemy.cy)
    assert.equal(floor.tiles[enemy.y][enemy.x], '.', '敌人必须出生在普通空地')
    assert.ok(!positions.has(`${enemy.x},${enemy.y}`), '敌人初始位置不能重叠')
    assert.ok(Math.abs(enemy.x - spawn.x) + Math.abs(enemy.y - spawn.y) > 1)
    assert.ok(Math.abs(enemy.x - stairs.x) + Math.abs(enemy.y - stairs.y) > 1, '不能贴住楼梯')
    assert.ok(Number.isInteger(enemy.period) && enemy.period > 0)
    positions.add(`${enemy.x},${enemy.y}`)
  }

  // 校验函数自身也不能顺手修改传入楼层
  const snapshot = structuredClone(floor)
  isValidEndlessFloor(floor)
  hasPath(floor, floor.enemies)
  assert.deepEqual(floor, snapshot)
  return floor
}

const allIds = new Set()
const layouts = new Set()
const enemyCounts = new Set()
const behaviors = new Set()
for (let floorNumber = 4; floorNumber <= 503; floorNumber += 1) {
  const floor = checkFloor(floorNumber)
  layouts.add(JSON.stringify(floor.tiles))
  enemyCounts.add(floor.enemies.length)
  for (const enemy of floor.enemies) {
    assert.ok(!allIds.has(enemy.id), `跨层 id 重复：${enemy.id}`)
    allIds.add(enemy.id)
    behaviors.add(enemy.behavior)
  }
}

// 超过 32 位整数范围后仍要按完整楼层号稳定播种、生成 id
for (const floorNumber of [0x1_0000_0004, Number.MAX_SAFE_INTEGER]) checkFloor(floorNumber)

assert.ok(layouts.size > 50, `随机布局过少：${layouts.size}`)
assert.deepEqual(
  [...enemyCounts].sort((a, b) => a - b),
  [6, 7, 8, 9, 10],
)
assert.deepEqual([...behaviors].sort(), ['blink', 'chase', 'patrol'])

// 修改上一次返回值，不能污染下一次生成
const changed = generateEndlessFloor(4)
const pristine = structuredClone(changed)
changed.tiles[1] = '#############'
changed.enemies[0].cx = -1
assert.deepEqual(generateEndlessFloor(4), pristine)

const disconnected = generateEndlessFloor(4)
disconnected.tiles[6] = '#############'
assert.equal(hasPath(disconnected), false)
assert.equal(isValidEndlessFloor(disconnected), false)

const idle = generateEndlessFloor(4)
idle.enemies[0].behavior = 'idle'
assert.equal(isValidEndlessFloor(idle), false)

const duplicateId = generateEndlessFloor(4)
duplicateId.enemies[1].id = duplicateId.enemies[0].id
assert.equal(isValidEndlessFloor(duplicateId), false)

const blockedStairs = generateEndlessFloor(4)
const { stairs } = markers(blockedStairs)
blockedStairs.enemies[0].x = stairs.x
blockedStairs.enemies[0].y = stairs.y
blockedStairs.enemies[0].cx = stairs.x
blockedStairs.enemies[0].cy = stairs.y
assert.equal(isValidEndlessFloor(blockedStairs), false)

for (const invalid of [3, 0, -1, 4.5, Number.NaN, Number.POSITIVE_INFINITY]) {
  assert.throws(() => generateEndlessFloor(invalid), RangeError)
}

console.log(
  `通过：502 个楼层，${allIds.size} 个跨层唯一敌人 id，${layouts.size} 种布局；连通、回退约束与非法输入检查均通过。`,
)
