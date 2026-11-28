/**
 * 全站统一的动力学参数 —— 所有跟随、磁吸、阻尼都从这里取。
 *
 * 【为什么不是直接写 0.18 / 0.12】
 *   那种系数是"每帧走多少"，60fps 和 30fps 走完同样距离花的时间不一样，
 *   掉一帧就跳一下。这里沿用首页目次预览已经验证过的写法，把时间归一化：
 *     k = 1 - Math.pow(BASE, dt / 1000)
 *   于是"一秒后还剩多少"是个常数，和帧率无关。
 *
 * 【BASE 的含义】
 *   BASE = 1 秒后剩余的误差比例。0.0016 表示一秒后只剩 0.16%，
 *   换算到 60fps 大约是每帧走 4.4%（比旧的 0.18 慢一点，更稳）。
 */
export const SPRING_BASE = 0.0016

/** 帧间隔上限：切回后台标签页时 dt 可能非常大，截断避免一瞬间跳到终点 */
export const MAX_FRAME_MS = 48

/** 按帧长归一后的缓动系数 */
export function dampK(dt: number, base = SPRING_BASE): number {
  const ms = Math.min(MAX_FRAME_MS, Math.max(0, dt || 0))
  return 1 - Math.pow(base, ms / 1000)
}

/** 一阶阻尼：把 current 朝 target 推进一步 */
export function damp(current: number, target: number, dt: number, base = SPRING_BASE): number {
  return current + (target - current) * dampK(dt, base)
}

/** 钳制到区间 */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** 指针设备门槛：触屏不启用临近感应 / 跟随 tooltip / 自定义光标 */
export function hasFinePointer(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches
  )
}
