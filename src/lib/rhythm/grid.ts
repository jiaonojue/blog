/**
 * 节奏地牢 —— 网格移动与碰撞。
 *
 * 【所有函数都是纯的】
 *   传入棋盘状态和意图，返回新状态，不改原对象。
 *   这样"暂停后恢复"、"回合重放"、"存档"都不需要额外处理，
 *   渲染层只要把返回值画出来就行。
 */

import { findSpawn, isStair, isWall } from './floors'
import type { AttackResult, Enemy, FloorDef, PlayerState, Step } from './types'

/** 方向键 → 位移与朝向 */
export const STEP: Record<'up' | 'down' | 'left' | 'right', Step> = {
  up: { dx: 0, dy: -1, facing: 'up' },
  down: { dx: 0, dy: 1, facing: 'down' },
  left: { dx: -1, dy: 0, facing: 'left' },
  right: { dx: 1, dy: 0, facing: 'right' },
}

/** 键盘码 → 方向 */
export function dirFromKey(key: string): keyof typeof STEP | null {
  switch (key) {
    case 'ArrowUp':
    case 'w':
    case 'W':
      return 'up'
    case 'ArrowDown':
    case 's':
    case 'S':
      return 'down'
    case 'ArrowLeft':
    case 'a':
    case 'A':
      return 'left'
    case 'ArrowRight':
    case 'd':
    case 'D':
      return 'right'
    default:
      return null
  }
}

/** 找某个格子上的敌人（不含已击破的） */
export function enemyAt(
  enemies: readonly Enemy[],
  cleared: readonly string[],
  x: number,
  y: number,
): Enemy | null {
  return enemies.find((e) => !cleared.includes(e.id) && e.cx === x && e.cy === y) ?? null
}

/** 判断某格能不能站人（墙 / 敌人都不行） */
export function canStand(
  floor: FloorDef,
  enemies: readonly Enemy[],
  cleared: readonly string[],
  x: number,
  y: number,
): boolean {
  if (isWall(floor, x, y)) return false
  return enemyAt(enemies, cleared, x, y) === null
}

/** 玩家初始状态 */
export function createPlayer(floor: FloorDef): PlayerState {
  const { x, y } = findSpawn(floor)
  return { x, y, facing: 'down' }
}

/**
 * 玩家想朝某个方向行动。
 *
 * 返回三种结果之一：
 *   { type: 'blocked' }            —— 撞墙，不动
 *   { type: 'attack', enemy }      —— 面前有敌人，这是攻击
 *   { type: 'move', x, y }         —— 正常走一格
 *
 * 【为什么"攻击"和"移动"在同一个函数里】
 *   地牢游戏的规则就是"撞上去 = 打它"，分开判断会让渲染层
 *   多写一遍朝向逻辑，容易两边不一致。
 */
export type MoveIntent =
  { type: 'blocked' } | { type: 'attack'; enemy: Enemy } | { type: 'move'; x: number; y: number }

export function intentToMove(
  player: PlayerState,
  dir: keyof typeof STEP,
  floor: FloorDef,
  enemies: readonly Enemy[],
  cleared: readonly string[],
): MoveIntent {
  const step = STEP[dir]
  const nx = player.x + step.dx
  const ny = player.y + step.dy
  if (isWall(floor, nx, ny)) return { type: 'blocked' }
  const foe = enemyAt(enemies, cleared, nx, ny)
  if (foe) return { type: 'attack', enemy: foe }
  return { type: 'move', x: nx, y: ny }
}

/** 走一步，返回新的玩家状态 */
export function moveTo(dir: keyof typeof STEP, x: number, y: number): PlayerState {
  return { x, y, facing: STEP[dir].facing }
}

/** 只转身不移动（撞墙时也更新朝向，符合直觉） */
export function turnOnly(player: PlayerState, dir: keyof typeof STEP): PlayerState {
  return { x: player.x, y: player.y, facing: STEP[dir].facing }
}

/**
 * 判定攻击是否命中。
 *
 * 这里只做"面朝 + 相邻 + 该格有敌人"的检查，
 * 节拍判定在调用方用 clock.isOnBeat() 完成——
 * 拆开是因为节拍是时间问题，命中是空间问题。
 */
export function resolveAttack(
  player: PlayerState,
  enemies: readonly Enemy[],
  cleared: readonly string[],
): AttackResult | null {
  const facingDir = STEP[player.facing]
  const tx = player.x + facingDir.dx
  const ty = player.y + facingDir.dy
  const foe = enemyAt(enemies, cleared, tx, ty)
  if (!foe) return null
  return { enemy: foe, path: foe.path, moyuTab: foe.moyuTab, hash: foe.hash }
}

/** 玩家是否站在楼梯上 */
export function onStair(player: PlayerState, floor: FloorDef): boolean {
  return isStair(floor, player.x, player.y)
}

/** 从格的坐标换算成 CSS 百分比（渲染层用，等比铺满） */
export function cellPercent(
  x: number,
  y: number,
  w: number,
  h: number,
): { left: string; top: string } {
  return {
    left: `${(x / w) * 100}%`,
    top: `${(y / h) * 100}%`,
  }
}
