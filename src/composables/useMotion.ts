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

/** 指针外环与光斑的更紧致阻尼：跟手不发飘（~120ms 收敛） */
export const CURSOR_BASE = 0.00018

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

/* ── 共享动画帧调度器 ────────────────────────────────────────
 *
 * 【为什么需要它】
 *   光标光斑、自定义光标、临近感应各自开一条 requestAnimationFrame，
 *   就算鼠标完全不动，三条循环也在每帧醒来、算阻尼、写 style。
 *   掉帧时这些写操作会挤在同一帧，表现为"整站动画一顿"。
 *
 * 【怎么解决】
 *   全站共用一条 rAF，每个订阅者返回"是否还需要下一帧"：
 *   都返回 false 就立刻停帧，下一次指针事件再唤醒。
 *   动画表现不变（同一条曲线、同一套阻尼），只是不再空转。
 */
type FrameTask = (now: number, dt: number) => boolean

interface FrameSlot {
  task: FrameTask
  wantsFrame: boolean
}

const slots = new Set<FrameSlot>()
let frameId = 0
let lastFrame = 0

function frame(now: number): void {
  const dt = lastFrame ? Math.min(MAX_FRAME_MS, now - lastFrame) : 16
  lastFrame = now
  let alive = false
  for (const slot of slots) {
    // 本帧没人叫醒，且上一帧已经收敛的订阅者直接跳过
    if (!slot.wantsFrame) continue
    slot.wantsFrame = false
    if (slot.task(now, dt)) {
      slot.wantsFrame = true
      alive = true
    }
  }
  frameId = alive ? requestAnimationFrame(frame) : 0
  if (!alive) lastFrame = 0
}

/** 唤醒某个订阅者（指针事件到来时调用），下一帧会执行它的 task */
export function wakeFrame(wake: () => void): void {
  wake()
  if (!frameId) {
    lastFrame = 0
    frameId = requestAnimationFrame(frame)
  }
}

/** 订阅共享帧；task 返回 true 表示还需要下一帧。返回值里的 wake() 用来唤醒 */
export function subscribeFrame(task: FrameTask): { wake: () => void; stop: () => void } {
  const slot: FrameSlot = { task, wantsFrame: false }
  slots.add(slot)
  return {
    wake: () => {
      slot.wantsFrame = true
      if (!frameId) {
        lastFrame = 0
        frameId = requestAnimationFrame(frame)
      }
    },
    stop: () => {
      slots.delete(slot)
      if (!slots.size && frameId) {
        cancelAnimationFrame(frameId)
        frameId = 0
        lastFrame = 0
      }
    },
  }
}
