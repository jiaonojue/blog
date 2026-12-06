/**
 * 节奏地牢 —— 类型定义。
 *
 * 这里只放"是什么"，不放"怎么做"；行为逻辑都在同目录的纯函数文件里。
 * 之所以拆开：渲染层和逻辑层都要 import 这些类型，但渲染层不该知道
 * 节拍窗口怎么算，逻辑层也不该知道格子多大。
 */

/** 敌人行为脚本。每种对应一个纯函数，见 enemies.ts */
export type EnemyBehavior =
  | 'wander' // 每 N 拍随机走到相邻空格
  | 'patrol' // 直线巡逻，撞墙折返，偶尔随机换向
  | 'chase' // 每 N 拍朝玩家走一格，偶尔随机漫步
  | 'blink' // 每 N 拍瞬移到附近空格

/** 一张地图上的敌人实例 */
export interface Enemy {
  /** 稳定 id，等于 siteSections 的 key，用来存档和取立绘 */
  id: string
  /** 显示名；接入年表后是番剧中文名 */
  label: string
  /** 楼层，1 起 */
  floor: number
  /** 初始格坐标（x 向右，y 向下，从 0 起） */
  x: number
  y: number
  /** 当前格坐标，运行时会变 */
  cx: number
  cy: number
  behavior: EnemyBehavior
  /** 随机漫步/巡逻/追击/瞬移的节拍间隔 */
  period: number
  /** 巡逻方向：'h' 水平 / 'v' 垂直 */
  axis?: 'h' | 'v'
  /** 巡逻半径（格） */
  range?: number
  /** 巡逻/追击的朝向，+1 或 -1 */
  dir: 1 | -1
  /** 击破后跳转的路径 */
  path: string
  /** 击破后要设置的摸鱼页签（只有附录系有） */
  moyuTab?: number
  /** 击破后跳转的 hash */
  hash?: string
}

/** 楼层静态定义 */
export interface FloorDef {
  /** 楼层号，1 起 */
  floor: number
  /** 楼层名，显示在 HUD */
  name: string
  /** 地图宽度（格） */
  w: number
  /** 地图高度（格） */
  h: number
  /** '#' 墙 / '.' 地 / 'S' 楼梯 / 'P' 玩家出生点 */
  tiles: string[]
  /** 敌人定义（初始位置） */
  enemies: Enemy[]
}

/** 玩家状态 */
export interface PlayerState {
  x: number
  y: number
  /** 面朝方向，攻击判定用它 */
  facing: 'up' | 'down' | 'left' | 'right'
}

/** 方向键 → 位移 */
export interface Step {
  dx: number
  dy: number
  facing: 'up' | 'down' | 'left' | 'right'
}

/** 节拍时钟的只读快照，给渲染层用 */
export interface BeatSnapshot {
  /** 当前是第几拍（从 0 起） */
  beat: number
  /** 距离下一拍还有多少毫秒 */
  toNext: number
  /** 本拍内进度 0~1 */
  phase: number
  /** 是否正在播放 */
  running: boolean
}

/** 一次攻击的结果 */
export interface AttackResult {
  /** 打到了哪个敌人 */
  enemy: Enemy
  /** 要跳转的路径 */
  path: string
  /** 要设置的摸鱼页签 */
  moyuTab?: number
  /** 要跳转的 hash */
  hash?: string
}

/** 存档结构 */
export interface RhythmSave {
  /** 存档版本，将来改结构时用来丢弃旧档 */
  v: number
  /** 当前楼层 */
  floor: number
  /** 已击破的敌人 id 列表 */
  cleared: string[]
  /** 立绘形态 */
  form: 'illust' | 'pixel'
  /** BPM */
  bpm: number
  /** 是否静音 */
  muted: boolean
  /** 纯游戏：击破后留在地牢，不跳转到对应板块 */
  pureGame: boolean
  /** 是否看过首次规则提示 */
  seenIntro: boolean
}
