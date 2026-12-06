#!/usr/bin/env node
/** 敌人移动回归：随机性、楼梯禁入与实体不重叠。 */

import assert from 'node:assert/strict'
import { advanceEnemies } from '../src/lib/rhythm/enemies'
import { FLOORS, findSpawn, isStair } from '../src/lib/rhythm/floors'
import type { PlayerState } from '../src/lib/rhythm/types'

function createRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x1_0000_0000
  }
}

let moves = 0
let checks = 0
for (const floor of FLOORS) {
  const player: PlayerState = { ...findSpawn(floor), facing: 'down' }
  let enemies = floor.enemies.map((enemy) => ({ ...enemy }))
  const initial = new Map(enemies.map((enemy) => [enemy.id, `${enemy.cx},${enemy.cy}`]))
  const rng = createRng(floor.floor * 7919)

  for (let beat = 1; beat <= 240; beat += 1) {
    const before = new Map(enemies.map((enemy) => [enemy.id, `${enemy.cx},${enemy.cy}`]))
    enemies = advanceEnemies(enemies, player, floor, [], beat, rng)
    const occupied = new Set<string>()

    for (const enemy of enemies) {
      assert.equal(isStair(floor, enemy.cx, enemy.cy), false, `${enemy.id} 踩上了楼梯`)
      assert.equal(enemy.cx === player.x && enemy.cy === player.y, false, `${enemy.id} 与玩家重叠`)
      const key = `${enemy.cx},${enemy.cy}`
      assert.equal(occupied.has(key), false, `${enemy.id} 与其他敌人重叠`)
      occupied.add(key)
      if (before.get(enemy.id) !== key) moves += 1
      checks += 1
    }
  }

  assert.ok(
    enemies.some((enemy) => initial.get(enemy.id) !== `${enemy.cx},${enemy.cy}`),
    `第 ${floor.floor} 层所有敌人都不应永久停在出生点`,
  )
}

console.log(`通过：${checks} 次实体位置检查，记录 ${moves} 次移动；无楼梯占用或实体重叠。`)
