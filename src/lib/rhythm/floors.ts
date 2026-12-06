/**
 * 节奏地牢 —— 楼层地图。
 *
 * 【为什么地图是手写的字符串数组】
 *   每层只有 13×9 格，手写能精确控制"哪个敌人跟哪个板块对应、
 *   站在哪、周围留几个空格够它巡逻"。用程序生成反而要写一堆
 *   约束去避免敌人和墙重叠，还不好调平衡。
 *
 * 【字符含义】
 *   #  墙（不能走）
 *   .  地
 *   S  楼梯（走上去进下一层）
 *   P  玩家出生点
 *
 * 【为什么每层是 13×9】
 *   13 列 × 9 行在 1280 宽下，每格约 80px，立绘看得清；
 *   再大就要缩放，脸会糊。9 行刚好一屏放下不用滚动。
 */

import type { Enemy, EnemyBehavior, FloorDef } from './types'

/** 生成一个敌人定义，省掉重复字段 */
function enemy(
  id: string,
  label: string,
  floor: number,
  x: number,
  y: number,
  behavior: EnemyBehavior,
  path: string,
  opts: {
    period?: number
    axis?: 'h' | 'v'
    range?: number
    dir?: 1 | -1
    moyuTab?: number
    hash?: string
  } = {},
): Enemy {
  return {
    id,
    label,
    floor,
    x,
    y,
    cx: x,
    cy: y,
    behavior,
    period: opts.period ?? 2,
    axis: opts.axis,
    range: opts.range ?? 2,
    dir: opts.dir ?? 1,
    path,
    moyuTab: opts.moyuTab,
    hash: opts.hash,
  }
}

/**
 * 第 1 层 · 首页。
 *
 * 布局思路：玩家从底部中间出生，外圈一条大环道，中间一块开阔地，
 * 环道和中间用两条缺口连通。9 个敌人散在环道和中央，
 * 第一层不设难度——让人先熟悉节拍移动。楼梯在底部右侧。
 */
const FLOOR_1: FloorDef = {
  floor: 1,
  name: '第一层 · 首页',
  w: 13,
  h: 9,
  tiles: [
    '#############',
    '#...........#',
    '#.#.......#.#',
    '#.#.......#.#',
    '#...#...#...#',
    '#.#.......#.#',
    '#.#.......#.#',
    '#...........#',
    '###P####S####',
  ],
  enemies: [
    enemy('top', '首页顶部', 1, 1, 1, 'wander', '/', { hash: 'top' }),
    enemy('latest', '最近在写', 1, 6, 1, 'patrol', '/', { hash: 'latest', axis: 'h', range: 2 }),
    enemy('recent-watch', '最近在看', 1, 11, 1, 'patrol', '/', {
      hash: 'recent-watch',
      axis: 'h',
      range: 2,
    }),
    enemy('gallery-strip', '相册条带', 1, 3, 3, 'patrol', '/', {
      hash: 'gallery-strip',
      axis: 'h',
      range: 3,
      period: 2,
    }),
    enemy('inserts', '插画页', 1, 9, 3, 'wander', '/', { hash: 'inserts' }),
    enemy('contents', '目次', 1, 3, 5, 'patrol', '/', { hash: 'contents', axis: 'v', range: 2 }),
    enemy('stats', '一册数据', 1, 9, 5, 'wander', '/', { hash: 'stats' }),
    enemy('epilogue', '卷末四格', 1, 6, 4, 'blink', '/', { hash: 'epilogue', period: 4 }),
    enemy('moyu', '摸鱼附录', 1, 11, 7, 'patrol', '/', {
      hash: 'moyu',
      axis: 'h',
      range: 2,
    }),
  ],
}

/**
 * 第 2 层 · 附录。
 *
 * 这层比第一层窄长，中间一条纵向走廊，六个敌人分列两侧，
 * 走过去要经过它们附近——但楼梯在左上，绕边也能到。
 * 猜番和漫画会追人，是这层唯一有压迫感的两个。
 */
const FLOOR_2: FloorDef = {
  floor: 2,
  name: '第二层 · 附录',
  w: 13,
  h: 9,
  tiles: [
    '#####S#######',
    '#...........#',
    '#.###.###.#.#',
    '#.#.....#.#.#',
    '#.#.###.#.#.#',
    '#.#.....#.#.#',
    '#.###.###.#.#',
    '#...........#',
    '######P######',
  ],
  enemies: [
    enemy('novel', '读本', 2, 2, 1, 'patrol', '/', {
      hash: 'moyu',
      moyuTab: 0,
      axis: 'h',
      range: 3,
    }),
    enemy('gacha', '抽签', 2, 10, 1, 'patrol', '/', {
      hash: 'moyu',
      moyuTab: 1,
      axis: 'h',
      range: 2,
      period: 2,
    }),
    enemy('quiz', '猜番', 2, 5, 3, 'chase', '/', { hash: 'moyu', moyuTab: 2, period: 2 }),
    enemy('chronicle-tab', '年表', 2, 9, 5, 'wander', '/', { hash: 'moyu', moyuTab: 3 }),
    enemy('notes', '便条', 2, 3, 5, 'patrol', '/', {
      hash: 'moyu',
      moyuTab: 4,
      axis: 'v',
      range: 2,
    }),
    enemy('manga', '漫画', 2, 7, 7, 'chase', '/', { hash: 'moyu', moyuTab: 5, period: 3 }),
  ],
}

/**
 * 第 3 层 · 页面。
 *
 * 回字形：外圈一条环道，里面再套一圈小环，楼梯在最内圈正中间。
 * 七个敌人沿外圈和中间环分布，从底部出生，绕两圈才能摸到楼梯。
 * 巡逻的四个会把走位卡得比较紧，是三层里最需要踩准节拍的一层。
 */
const FLOOR_3: FloorDef = {
  floor: 3,
  name: '第三层 · 页面',
  w: 13,
  h: 9,
  tiles: [
    '#############',
    '#...........#',
    '#.#######.#.#',
    '#.#.....#.#.#',
    '#.#.#.#.#.#.#',
    '#.#.#S#.#.#.#',
    '#.#.###.#.#.#',
    '#...........#',
    '######P######',
  ],
  enemies: [
    enemy('anime', '动漫年表', 3, 1, 1, 'patrol', '/anime', { axis: 'h', range: 2 }),
    enemy('scores', '我的评分表', 3, 6, 1, 'wander', '/tools'),
    enemy('posts', '全部文章', 3, 11, 1, 'patrol', '/posts', { axis: 'h', range: 4 }),
    enemy('favorites', '收藏', 3, 1, 4, 'blink', '/favorites', { period: 4 }),
    enemy('gallery', '相册', 3, 11, 4, 'patrol', '/gallery', { axis: 'v', range: 3 }),
    enemy('changelog', '更新日志', 3, 2, 7, 'wander', '/changelog'),
    enemy('about', '关于', 3, 11, 7, 'patrol', '/about', { axis: 'h', range: 2 }),
  ],
}

/** 全部楼层，按顺序 */
export const FLOORS: readonly FloorDef[] = [FLOOR_1, FLOOR_2, FLOOR_3]

/** 最后一层 */
export const LAST_FLOOR = FLOORS.length

/** 取某一层，越界返回 null */
export function getFloor(n: number): FloorDef | null {
  return FLOORS.find((f) => f.floor === n) ?? null
}

/** 该格是不是墙（越界也算墙） */
export function isWall(floor: FloorDef, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= floor.w || y >= floor.h) return true
  const row = floor.tiles[y]
  if (!row) return true
  return row[x] === '#'
}

/** 该格是不是楼梯 */
export function isStair(floor: FloorDef, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= floor.w || y >= floor.h) return false
  const row = floor.tiles[y]
  if (!row) return false
  return row[x] === 'S'
}

/** 找玩家出生点 */
export function findSpawn(floor: FloorDef): { x: number; y: number } {
  for (let y = 0; y < floor.h; y += 1) {
    const row = floor.tiles[y] ?? ''
    const x = row.indexOf('P')
    if (x >= 0) return { x, y }
  }
  return { x: 1, y: 1 }
}

/** 统计一层有多少敌人，给 HUD 用 */
export function floorEnemyCount(floor: FloorDef): number {
  return floor.enemies.length
}
