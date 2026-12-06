/**
 * 节奏地牢 —— 敌人行为脚本。
 *
 * 【设计原则：敌人只在拍子上动】
 *   玩家踩点走，敌人也必须踩点走，否则节奏感就散了——
 *   一个每帧平滑移动的敌人会让"踩拍子"变得毫无意义。
 *   所以这里所有函数都是「跨过一拍时调用一次」，返回新位置。
 *
 * 【四种行为】
 *   wander 每 N 拍随机走到相邻空格
 *   patrol 沿一条线来回走，撞墙或超范围折返，偶尔随机换向
 *   chase  每 N 拍朝玩家走一格，偶尔随机漫步
 *   blink  每 N 拍瞬移到附近某个空格
 */

import { isStair, isWall } from './floors'
import type { Enemy, FloorDef, PlayerState } from './types'

/** 在给定格上是否被别人占着 */
function occupied(
  enemies: readonly Enemy[],
  cleared: readonly string[],
  x: number,
  y: number,
  selfId: string,
): boolean {
  return enemies.some((e) => e.id !== selfId && !cleared.includes(e.id) && e.cx === x && e.cy === y)
}

/**
 * 能不能走到这格：不是墙、不是别人、也不是玩家脚下。
 *
 * 【为什么玩家那一格要单独挡掉】
 *   不挡的话追击和瞬移会走进玩家所在的格子，两张立绘叠在同一格上，
 *   玩家自己反而被盖住看不见了。地牢里的规矩是"敌人贴身但不重叠"，
 *   想打它得自己转身撞上去。
 */
function passable(
  floor: FloorDef,
  enemies: readonly Enemy[],
  cleared: readonly string[],
  player: PlayerState,
  x: number,
  y: number,
  selfId: string,
): boolean {
  if (isWall(floor, x, y)) return false
  // 楼梯永远留给玩家：随机漫步、追击和瞬移也都走这个统一出口
  if (isStair(floor, x, y)) return false
  if (x === player.x && y === player.y) return false
  return !occupied(enemies, cleared, x, y, selfId)
}

/** 随机漫步：只走相邻一格；没有路时才停在原地 */
function stepWander(
  e: Enemy,
  floor: FloorDef,
  enemies: readonly Enemy[],
  cleared: readonly string[],
  player: PlayerState,
  rng: () => number,
): Enemy {
  const directions: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]
  const spots = directions
    .map(([dx, dy]) => ({ x: e.cx + dx, y: e.cy + dy, dx, dy }))
    .filter(({ x, y }) => passable(floor, enemies, cleared, player, x, y, e.id))
  if (!spots.length) return e
  const pick = spots[Math.floor(rng() * spots.length)] ?? spots[0]!
  return {
    ...e,
    cx: pick.x,
    cy: pick.y,
    dir: (pick.dx > 0 || pick.dy > 0 ? 1 : -1) as 1 | -1,
  }
}

/** 巡逻：沿 axis 方向来回走，撞墙/超范围就折返 */
function stepPatrol(
  e: Enemy,
  floor: FloorDef,
  enemies: readonly Enemy[],
  cleared: readonly string[],
  player: PlayerState,
): Enemy {
  const axis = e.axis ?? 'h'
  const range = e.range ?? 2
  const dx = axis === 'h' ? e.dir : 0
  const dy = axis === 'v' ? e.dir : 0
  const nx = e.cx + dx
  const ny = e.cy + dy

  // 超出自定义巡逻半径，折返
  const outOfRange = axis === 'h' ? Math.abs(nx - e.x) > range : Math.abs(ny - e.y) > range

  if (outOfRange || !passable(floor, enemies, cleared, player, nx, ny, e.id)) {
    // 折返：往回走一格，如果也走不了就原地不动
    const bx = e.cx - dx
    const by = e.cy - dy
    const canBack = axis === 'h' ? Math.abs(bx - e.x) <= range : Math.abs(by - e.y) <= range
    if (canBack && passable(floor, enemies, cleared, player, bx, by, e.id)) {
      return { ...e, cx: bx, cy: by, dir: (e.dir === 1 ? -1 : 1) as 1 | -1 }
    }
    return { ...e, dir: (e.dir === 1 ? -1 : 1) as 1 | -1 }
  }
  return { ...e, cx: nx, cy: ny }
}

/** 追击：朝玩家走一格，优先走差距大的那个轴 */
function stepChase(
  e: Enemy,
  player: PlayerState,
  floor: FloorDef,
  enemies: readonly Enemy[],
  cleared: readonly string[],
): Enemy {
  const gx = player.x - e.cx
  const gy = player.y - e.cy
  if (gx === 0 && gy === 0) return e

  // 差距大的轴优先，走不了就换另一个轴
  const preferH = Math.abs(gx) >= Math.abs(gy)
  const tries: Array<[number, number]> = preferH
    ? [
        [Math.sign(gx), 0],
        [0, Math.sign(gy)],
      ]
    : [
        [0, Math.sign(gy)],
        [Math.sign(gx), 0],
      ]

  for (const [dx, dy] of tries) {
    if (dx === 0 && dy === 0) continue
    const nx = e.cx + dx
    const ny = e.cy + dy
    if (passable(floor, enemies, cleared, player, nx, ny, e.id)) {
      return { ...e, cx: nx, cy: ny, dir: (dx > 0 || dy > 0 ? 1 : -1) as 1 | -1 }
    }
  }
  return e
}

/** 瞬移：在周围 2 格范围内找一个空格跳过去 */
function stepBlink(
  e: Enemy,
  floor: FloorDef,
  enemies: readonly Enemy[],
  cleared: readonly string[],
  player: PlayerState,
  rng: () => number,
): Enemy {
  const spots: Array<{ x: number; y: number }> = []
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      if (dx === 0 && dy === 0) continue
      const nx = e.cx + dx
      const ny = e.cy + dy
      if (passable(floor, enemies, cleared, player, nx, ny, e.id)) spots.push({ x: nx, y: ny })
    }
  }
  if (!spots.length) return e
  const pick = spots[Math.floor(rng() * spots.length)] ?? spots[0]!
  return { ...e, cx: pick.x, cy: pick.y }
}

/**
 * 跨过一拍：算出所有敌人的新位置。
 *
 * 【为什么返回整个数组而不是原地改】
 *   纯函数好测、好回滚；而且"敌人互相挡路"的判断需要看别人的位置，
 *   必须基于同一份旧状态算，不能边算边改。
 *
 * 【为什么按顺序推进】
 *   同时移动会出现"两个敌人互相穿过去"的怪事。
 *   按数组顺序逐个推进，后来的看到的是前一个的新位置，
 *   效果等价于"回合制依次行动"，符合地牢游戏惯例。
 */
export function advanceEnemies(
  enemies: readonly Enemy[],
  player: PlayerState,
  floor: FloorDef,
  cleared: readonly string[],
  beat: number,
  rng: () => number = Math.random,
): Enemy[] {
  const next: Enemy[] = []
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i]!
    if (cleared.includes(e.id)) {
      next.push(e)
      continue
    }
    // 已推进的 + 尚未推进的，合起来就是"当前真实占位"
    const board = next.concat(enemies.slice(i + 1))
    let moved = e
    switch (e.behavior) {
      case 'wander':
        if (beat % e.period === 0) moved = stepWander(e, floor, board, cleared, player, rng)
        break
      case 'patrol':
        // 保留巡逻手感，但加入随机侧步，不会再沿固定轨道永远来回
        moved =
          rng() < 0.35
            ? stepWander(e, floor, board, cleared, player, rng)
            : stepPatrol(e, floor, board, cleared, player)
        break
      case 'chase':
        // 追击也保留随机出口，狭窄走廊里不会被固定路线卡死
        if (beat % e.period === 0) {
          moved =
            rng() < 0.35
              ? stepWander(e, floor, board, cleared, player, rng)
              : stepChase(e, player, floor, board, cleared)
        }
        break
      case 'blink':
        if (beat % e.period === 0) moved = stepBlink(e, floor, board, cleared, player, rng)
        break
    }
    next.push(moved)
  }
  return next
}

/** 敌人是否站在玩家同一格（用来做"贴着"的视觉提示，不扣血） */
export function touchingPlayer(e: Enemy, player: PlayerState): boolean {
  return Math.abs(e.cx - player.x) + Math.abs(e.cy - player.y) === 1
}

/** 敌人是否在玩家面前（渲染层画"可攻击"高亮用） */
export function inFrontOf(e: Enemy, player: PlayerState): boolean {
  const dx = e.cx - player.x
  const dy = e.cy - player.y
  switch (player.facing) {
    case 'up':
      return dx === 0 && dy === -1
    case 'down':
      return dx === 0 && dy === 1
    case 'left':
      return dx === -1 && dy === 0
    case 'right':
      return dx === 1 && dy === 0
  }
}

/** 给 HUD 用：本层还剩几个 */
export function remainingCount(enemies: readonly Enemy[], cleared: readonly string[]): number {
  return enemies.filter((e) => !cleared.includes(e.id)).length
}
