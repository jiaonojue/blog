/**
 * 节奏地牢 —— 无尽模式楼层生成。
 *
 * 【为什么不靠反复随机碰运气】
 *   先构造一条从相对角出生点到楼梯的主路，再挖房间、放墙柱。
 *   后续步骤不会破坏主路，所以每一层都必然连通，且最短路程至少 16 格。
 *   敌人也不占主路和楼梯口；万一数据校验没通过，就使用固定回退布局。
 *
 * 【确定性】
 *   随机数只由楼层号播种，不读时间、不碰 Math.random，也没有全局状态。
 *   同一层重复生成会得到完全相同的地图、敌人和行为参数。
 */

import type { Enemy, EnemyBehavior, FloorDef } from './types'

const WIDTH = 13
const HEIGHT = 9
const MIN_PATH_LENGTH = 16
const MIN_ENEMIES = 6
const MAX_ENEMIES = 10

/** 击破后仍跳到已有板块，不给无尽模式另造页面地址 */
const ENDLESS_PATHS: readonly string[] = [
  '/anime',
  '/tools',
  '/posts',
  '/favorites',
  '/gallery',
  '/changelog',
  '/about',
]

type ActiveBehavior = Exclude<EnemyBehavior, 'idle'>
type Rng = () => number

interface Point {
  x: number
  y: number
}

interface Room {
  x: number
  y: number
  w: number
  h: number
}

const DIRECTIONS: readonly Point[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
]

/** 三个基础房间保证主路之外有足够空间放敌人，随机房间负责变化 */
const BASE_ROOMS: readonly Room[] = [
  { x: 1, y: 5, w: 4, h: 3 },
  { x: 4, y: 3, w: 5, h: 4 },
  { x: 8, y: 1, w: 4, h: 3 },
]

function pointKey(x: number, y: number): string {
  return `${x},${y}`
}

function manhattan(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
}

/** 小数种子不够区分很大的楼层号，因此高位也参与混合 */
function seedForFloor(floorNumber: number): number {
  const low = floorNumber >>> 0
  const high = Math.floor(floorNumber / 0x1_0000_0000) >>> 0
  return (Math.imul(low, 0x9e37_79b1) ^ Math.imul(high, 0x85eb_ca6b) ^ 0xa53c_9e17) >>> 0
}

/** Mulberry32：状态只存在本次生成的闭包里 */
function createRng(seed: number): Rng {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b_79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 0x1_0000_0000
  }
}

function randomInt(rng: Rng, maxExclusive: number): number {
  return Math.floor(rng() * maxExclusive)
}

function shuffled<T>(values: readonly T[], rng: Rng): T[] {
  const result = [...values]
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = randomInt(rng, i + 1)
    const value = result[i]!
    result[i] = result[j]!
    result[j] = value
  }
  return result
}

function hasGridShape(floor: FloorDef): boolean {
  return (
    Number.isInteger(floor.w) &&
    Number.isInteger(floor.h) &&
    floor.w > 0 &&
    floor.h > 0 &&
    Array.isArray(floor.tiles) &&
    floor.tiles.length === floor.h &&
    floor.tiles.every((row) => typeof row === 'string' && row.length === floor.w)
  )
}

function tileAt(floor: FloorDef, x: number, y: number): string {
  if (x < 0 || y < 0 || x >= floor.w || y >= floor.h) return '#'
  return floor.tiles[y]?.[x] ?? '#'
}

/** P、S 必须各有且只有一个，避免校验时默默选错端点 */
function findMarkers(floor: FloorDef): { spawn: Point; stairs: Point } | null {
  if (!hasGridShape(floor)) return null
  let spawn: Point | null = null
  let stairs: Point | null = null

  for (let y = 0; y < floor.h; y += 1) {
    for (let x = 0; x < floor.w; x += 1) {
      const tile = tileAt(floor, x, y)
      if (tile === 'P') {
        if (spawn) return null
        spawn = { x, y }
      } else if (tile === 'S') {
        if (stairs) return null
        stairs = { x, y }
      }
    }
  }
  return spawn && stairs ? { spawn, stairs } : null
}

/** 广度优先搜索；blocked 可用来把敌人也视作障碍 */
function walkableDistances(
  floor: FloorDef,
  start: Point,
  blocked: ReadonlySet<string> = new Set<string>(),
): Map<string, number> {
  const distances = new Map<string, number>()
  const startKey = pointKey(start.x, start.y)
  if (blocked.has(startKey) || tileAt(floor, start.x, start.y) === '#') return distances

  const queue: Point[] = [start]
  distances.set(startKey, 0)
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head]!
    const distance = distances.get(pointKey(current.x, current.y))!
    for (const direction of DIRECTIONS) {
      const next = { x: current.x + direction.x, y: current.y + direction.y }
      const key = pointKey(next.x, next.y)
      if (distances.has(key) || blocked.has(key) || tileAt(floor, next.x, next.y) === '#') continue
      distances.set(key, distance + 1)
      queue.push(next)
    }
  }
  return distances
}

function shortestPathLength(
  floor: FloorDef,
  spawn: Point,
  stairs: Point,
  blocked: ReadonlySet<string> = new Set<string>(),
): number | null {
  return walkableDistances(floor, spawn, blocked).get(pointKey(stairs.x, stairs.y)) ?? null
}

/** P 到 S 是否连通；传入本层敌人时可额外检查它们没有把路堵死 */
export function hasPath(floor: FloorDef, enemies: readonly Enemy[] = []): boolean {
  const markers = findMarkers(floor)
  if (!markers) return false
  const blocked = new Set(enemies.map((enemy) => pointKey(enemy.cx, enemy.cy)))
  return shortestPathLength(floor, markers.spawn, markers.stairs, blocked) !== null
}

function createGrid(fill: '#' | '.' = '#'): string[][] {
  return Array.from({ length: HEIGHT }, (_, y) =>
    Array.from({ length: WIDTH }, (_, x) =>
      x === 0 || y === 0 || x === WIDTH - 1 || y === HEIGHT - 1 ? '#' : fill,
    ),
  )
}

function carve(grid: string[][], point: Point): void {
  if (point.x > 0 && point.x < WIDTH - 1 && point.y > 0 && point.y < HEIGHT - 1) {
    grid[point.y]![point.x] = '.'
  }
}

function carveRoom(grid: string[][], room: Room): void {
  for (let y = room.y; y < room.y + room.h; y += 1) {
    for (let x = room.x; x < room.x + room.w; x += 1) carve(grid, { x, y })
  }
}

/** 每个房间用一条 L 形走廊接上主路，避免生成看得见却走不到的孤岛 */
function connectRoom(grid: string[][], room: Room, path: readonly Point[], rng: Rng): void {
  const center = {
    x: room.x + Math.floor((room.w - 1) / 2),
    y: room.y + Math.floor((room.h - 1) / 2),
  }
  let target = path[0]!
  for (const point of path) {
    if (manhattan(center, point) < manhattan(center, target)) target = point
  }

  const horizontal = () => {
    while (center.x !== target.x) {
      center.x += Math.sign(target.x - center.x)
      carve(grid, center)
    }
  }
  const vertical = () => {
    while (center.y !== target.y) {
      center.y += Math.sign(target.y - center.y)
      carve(grid, center)
    }
  }

  if (randomInt(rng, 2) === 0) {
    horizontal()
    vertical()
  } else {
    vertical()
    horizontal()
  }
}

/** 随机排列十次向右、六次向上，得到一条不会自交的 16 格主路 */
function createSafePath(rng: Rng): Point[] {
  const spawn = { x: 1, y: HEIGHT - 2 }
  const moves = shuffled(
    [
      ...Array.from({ length: WIDTH - 3 }, () => ({ x: 1, y: 0 })),
      ...Array.from({ length: HEIGHT - 3 }, () => ({ x: 0, y: -1 })),
    ],
    rng,
  )
  const path: Point[] = [spawn]
  let current = spawn
  for (const move of moves) {
    current = { x: current.x + move.x, y: current.y + move.y }
    path.push(current)
  }
  return path
}

function mirrorPoint(point: Point): Point {
  return { x: WIDTH - 1 - point.x, y: point.y }
}

function toTiles(
  grid: string[][],
  safePath: readonly Point[],
  spawn: Point,
  stairs: Point,
): string[] {
  // 墙柱步骤之后重新描一遍主路，保证任何生成顺序都不会破坏连通性
  for (const point of safePath) carve(grid, point)
  grid[spawn.y]![spawn.x] = 'P'
  grid[stairs.y]![stairs.x] = 'S'
  return grid.map((row) => row.join(''))
}

function openNeighborCount(floor: FloorDef, point: Point): number {
  return DIRECTIONS.filter(
    (direction) => tileAt(floor, point.x + direction.x, point.y + direction.y) !== '#',
  ).length
}

/** 巡逻初始方向必须真的是空地，不能第一拍就面壁或踩楼梯 */
function patrolMovesAt(floor: FloorDef, point: Point): Array<{ axis: 'h' | 'v'; dir: 1 | -1 }> {
  const moves: Array<{ axis: 'h' | 'v'; dir: 1 | -1 }> = []
  for (const direction of DIRECTIONS) {
    if (tileAt(floor, point.x + direction.x, point.y + direction.y) !== '.') continue
    moves.push({
      axis: direction.x === 0 ? 'v' : 'h',
      dir: direction.x + direction.y > 0 ? 1 : -1,
    })
  }
  return moves
}

function isActiveBehavior(behavior: EnemyBehavior): behavior is ActiveBehavior {
  return behavior === 'patrol' || behavior === 'chase' || behavior === 'blink'
}

function createEnemies(floor: FloorDef, safePath: readonly Point[], rng: Rng): Enemy[] {
  const markers = findMarkers(floor)
  if (!markers) return []
  const { spawn, stairs } = markers
  const reachable = walkableDistances(floor, spawn)
  const reserved = new Set(safePath.map((point) => pointKey(point.x, point.y)))
  const candidates: Point[] = []

  for (let y = 1; y < HEIGHT - 1; y += 1) {
    for (let x = 1; x < WIDTH - 1; x += 1) {
      const point = { x, y }
      const key = pointKey(x, y)
      if (
        tileAt(floor, x, y) === '.' &&
        reachable.has(key) &&
        !reserved.has(key) &&
        manhattan(point, spawn) > 1 &&
        manhattan(point, stairs) > 2 &&
        openNeighborCount(floor, point) >= 2
      ) {
        candidates.push(point)
      }
    }
  }

  // 候选不足时留给总入口走固定回退，不降低敌人数量，也不临时堵主路
  if (candidates.length < MIN_ENEMIES) return []
  const wanted = MIN_ENEMIES + randomInt(rng, MAX_ENEMIES - MIN_ENEMIES + 1)
  const chosen = shuffled(candidates, rng).slice(0, Math.min(wanted, candidates.length))

  return chosen.map((point, index) => {
    const behavior = (['patrol', 'patrol', 'chase', 'blink'] as const)[randomInt(rng, 4)]!
    const patrolMoves = behavior === 'patrol' ? patrolMovesAt(floor, point) : []
    const actualBehavior: ActiveBehavior =
      behavior === 'patrol' && patrolMoves.length === 0 ? 'chase' : behavior
    const patrolMove = patrolMoves.length ? patrolMoves[randomInt(rng, patrolMoves.length)]! : null
    const period = actualBehavior === 'blink' ? 3 + randomInt(rng, 3) : 2 + randomInt(rng, 3)
    const label =
      actualBehavior === 'patrol' ? '巡卫' : actualBehavior === 'chase' ? '追迹者' : '闪影'

    return {
      id: `endless-${floor.floor}-${String(index + 1).padStart(2, '0')}`,
      label: `无尽${label} ${index + 1}`,
      floor: floor.floor,
      x: point.x,
      y: point.y,
      cx: point.x,
      cy: point.y,
      behavior: actualBehavior,
      period,
      axis: patrolMove?.axis,
      range: actualBehavior === 'patrol' ? 1 + randomInt(rng, 2) : undefined,
      dir: patrolMove?.dir ?? (randomInt(rng, 2) === 0 ? -1 : 1),
      path: ENDLESS_PATHS[randomInt(rng, ENDLESS_PATHS.length)]!,
    }
  })
}

function createProceduralFloor(floorNumber: number): FloorDef {
  const rng = createRng(seedForFloor(floorNumber))
  let grid = createGrid()
  let spawn = { x: 1, y: HEIGHT - 2 }
  let stairs = { x: WIDTH - 2, y: 1 }
  let safePath = createSafePath(rng)
  for (const point of safePath) carve(grid, point)

  for (const room of BASE_ROOMS) {
    carveRoom(grid, room)
    connectRoom(grid, room, safePath, rng)
  }

  const extraRoomCount = 2 + randomInt(rng, 3)
  for (let i = 0; i < extraRoomCount; i += 1) {
    const w = 2 + randomInt(rng, 3)
    const h = 2 + randomInt(rng, 2)
    const room = {
      x: 1 + randomInt(rng, WIDTH - 1 - w),
      y: 1 + randomInt(rng, HEIGHT - 1 - h),
      w,
      h,
    }
    carveRoom(grid, room)
    connectRoom(grid, room, safePath, rng)
  }

  // 少量墙柱让房间不完全雷同；主路与两个端点周围始终留白
  const pillarCount = 4 + randomInt(rng, 5)
  const reserved = new Set(safePath.map((point) => pointKey(point.x, point.y)))
  for (let i = 0; i < pillarCount; i += 1) {
    const point = { x: 1 + randomInt(rng, WIDTH - 2), y: 1 + randomInt(rng, HEIGHT - 2) }
    if (
      !reserved.has(pointKey(point.x, point.y)) &&
      manhattan(point, spawn) > 1 &&
      manhattan(point, stairs) > 1
    ) {
      grid[point.y]![point.x] = '#'
    }
  }

  // 整层镜像只多消耗一个随机数，却不改变主路的长度与连通保证
  if (randomInt(rng, 2) === 1) {
    grid = grid.map((row) => row.reverse())
    safePath = safePath.map(mirrorPoint)
    spawn = mirrorPoint(spawn)
    stairs = mirrorPoint(stairs)
  }

  const floor: FloorDef = {
    floor: floorNumber,
    name: `无尽 · 第 ${floorNumber} 层`,
    w: WIDTH,
    h: HEIGHT,
    tiles: toTiles(grid, safePath, spawn, stairs),
    enemies: [],
  }
  floor.enemies = createEnemies(floor, safePath, rng)
  return floor
}

/** 固定 L 形主路 + 稀疏墙柱：不依赖随机尝试的确定性回退 */
function createFallbackFloor(floorNumber: number): FloorDef {
  let grid = createGrid('.')
  let spawn = { x: 1, y: HEIGHT - 2 }
  let stairs = { x: WIDTH - 2, y: 1 }
  let safePath: Point[] = []
  for (let y = HEIGHT - 2; y >= 1; y -= 1) safePath.push({ x: 1, y })
  for (let x = 2; x <= WIDTH - 2; x += 1) safePath.push({ x, y: 1 })

  for (let y = 2; y < HEIGHT - 1; y += 1) {
    for (let x = 2; x < WIDTH - 2; x += 1) {
      if ((x * 5 + y * 7) % 11 < 2) grid[y]![x] = '#'
    }
  }

  if (floorNumber % 2 === 0) {
    grid = grid.map((row) => row.reverse())
    safePath = safePath.map(mirrorPoint)
    spawn = mirrorPoint(spawn)
    stairs = mirrorPoint(stairs)
  }

  const floor: FloorDef = {
    floor: floorNumber,
    name: `无尽 · 第 ${floorNumber} 层`,
    w: WIDTH,
    h: HEIGHT,
    tiles: toTiles(grid, safePath, spawn, stairs),
    enemies: [],
  }
  const rng = createRng(seedForFloor(floorNumber) ^ 0x51f7_3a9d)
  floor.enemies = createEnemies(floor, safePath, rng)
  return floor
}

/** 校验生成结果，也单独导出给存档兼容检查和测试使用 */
export function isValidEndlessFloor(floor: FloorDef): boolean {
  if (
    !Number.isSafeInteger(floor.floor) ||
    floor.floor <= 3 ||
    floor.name !== `无尽 · 第 ${floor.floor} 层` ||
    floor.w !== WIDTH ||
    floor.h !== HEIGHT ||
    !hasGridShape(floor)
  ) {
    return false
  }

  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const tile = tileAt(floor, x, y)
      if (!'#.PS'.includes(tile)) return false
      if ((x === 0 || y === 0 || x === WIDTH - 1 || y === HEIGHT - 1) && tile !== '#') {
        return false
      }
    }
  }

  const markers = findMarkers(floor)
  if (!markers) return false
  const { spawn, stairs } = markers
  const pathLength = shortestPathLength(floor, spawn, stairs)
  if (pathLength === null || pathLength < MIN_PATH_LENGTH) return false
  if (floor.enemies.length < MIN_ENEMIES || floor.enemies.length > MAX_ENEMIES) return false

  const reachable = walkableDistances(floor, spawn)
  const ids = new Set<string>()
  const positions = new Set<string>()
  for (const enemy of floor.enemies) {
    const key = pointKey(enemy.x, enemy.y)
    if (
      !enemy.id.startsWith(`endless-${floor.floor}-`) ||
      ids.has(enemy.id) ||
      positions.has(key) ||
      enemy.floor !== floor.floor ||
      !isActiveBehavior(enemy.behavior) ||
      !ENDLESS_PATHS.includes(enemy.path) ||
      !Number.isInteger(enemy.x) ||
      !Number.isInteger(enemy.y) ||
      enemy.x !== enemy.cx ||
      enemy.y !== enemy.cy ||
      tileAt(floor, enemy.x, enemy.y) !== '.' ||
      !reachable.has(key) ||
      manhattan(enemy, spawn) <= 1 ||
      manhattan(enemy, stairs) <= 1 ||
      openNeighborCount(floor, enemy) === 0 ||
      !Number.isInteger(enemy.period) ||
      enemy.period <= 0 ||
      (enemy.dir !== 1 && enemy.dir !== -1)
    ) {
      return false
    }
    if (enemy.behavior === 'patrol') {
      if (
        !Number.isInteger(enemy.range) ||
        (enemy.range ?? 0) < 1 ||
        !patrolMovesAt(floor, enemy).some(
          (move) => move.axis === enemy.axis && move.dir === enemy.dir,
        )
      ) {
        return false
      }
    }
    ids.add(enemy.id)
    positions.add(key)
  }

  // 把敌人当成不可穿过的格子再查一次，楼梯不会被初始阵型封死
  return hasPath(floor, floor.enemies)
}

/** 生成无尽楼层；前三层仍由 floors.ts 的手写地图负责 */
export function generateEndlessFloor(floorNumber: number): FloorDef {
  if (!Number.isSafeInteger(floorNumber) || floorNumber <= 3) {
    throw new RangeError('无尽模式楼层必须是大于 3 的安全整数')
  }

  const generated = createProceduralFloor(floorNumber)
  if (isValidEndlessFloor(generated)) return generated
  return createFallbackFloor(floorNumber)
}
