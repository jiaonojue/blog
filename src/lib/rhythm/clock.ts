/**
 * 节奏地牢 —— 节拍时钟。
 *
 * 【为什么不用 setInterval】
 *   setInterval 会漂移，跑十几分钟就能差出好几拍，玩家会莫名其妙"错拍"。
 *   这里用「锚点 + 累计时间」算：记下开始时刻和已经过的毫秒，
 *   任何时刻都能反推出现在是第几拍、离下一拍还有多久。
 *   暂停就是把累计时间冻结，恢复时把锚点往后推同样的时长。
 *
 * 【为什么窗口是 ±120ms】
 *   BPM 120 时一拍 500ms。±120ms 意味着有 240ms 的容错，
 *   大约是半拍的 48%。再宽就没有"踩点"的手感了，
 *   再窄初学会一直打空。
 */

import type { BeatSnapshot } from './types'

/** 节拍窗口：判定"踩上了"的容错毫秒数 */
export const BEAT_WINDOW_MS = 120

/** 可选的 BPM 档位 */
export const BPM_OPTIONS = [90, 120, 150] as const

/** 默认 BPM */
export const DEFAULT_BPM = 120

/** 一拍多少毫秒 */
export function beatMs(bpm: number): number {
  return 60000 / bpm
}

/** 严格节拍判定结果 */
export interface BeatJudgment {
  /** 是否踩在有效拍点窗口内 */
  hit: boolean
  /** 距离最近的拍号（用于「每拍限动一次」防连按锁） */
  nearestBeat: number
  /** 相对最近拍点的偏差毫秒（负数偏早，正数偏晚） */
  offsetMs: number
  /** 判定等级 */
  quality: 'perfect' | 'good' | 'miss'
}

/**
 * 节拍时钟。
 *
 * 用法：
 *   const clock = createBeatClock(120)
 *   clock.start()
 *   clock.now()        // 当前拍与进度
 *   clock.isOnBeat()   // 这次输入踩点了吗
 *   clock.judgeInput() // 严格卡拍判定（含拍号与偏差）
 *   clock.pause()      // Esc 冻结
 *   clock.resume()
 */
export interface BeatClock {
  /** 开始走（从第 0 拍起） */
  start(): void
  /** 暂停：冻结累计时间 */
  pause(): void
  /** 恢复：把锚点往后推，接着刚才的拍子走 */
  resume(): void
  /** 是否在走 */
  running(): boolean
  /** 当前快照 */
  snapshot(): BeatSnapshot
  /** 这次输入是否落在节拍窗口内 */
  isOnBeat(): boolean
  /** 严格判定当前输入：返回是否命中、最近拍号、毫秒偏差与评级 */
  judgeInput(): BeatJudgment
  /** 距离下一拍还有多少毫秒（用来给 UI 做倒计时条） */
  toNext(): number
  /** 改 BPM：保持当前拍号，从下一拍起用新速度 */
  setBpm(bpm: number): void
  /** 当前 BPM */
  bpm(): number
  /** 销毁：清掉计时 */
  destroy(): void
}

export function createBeatClock(bpm: number = DEFAULT_BPM): BeatClock {
  let currentBpm = bpm
  /** 起点时刻（performance.now 基准） */
  let anchor = 0
  /** 暂停时累积的已走毫秒 */
  let elapsed = 0
  let paused = false
  let started = false

  function now(): number {
    return performance.now()
  }

  /** 从开始到现在实际走了多少毫秒 */
  function walked(): number {
    if (!started) return 0
    return paused ? elapsed : elapsed + (now() - anchor)
  }

  function snapshot(): BeatSnapshot {
    const ms = beatMs(currentBpm)
    const total = walked()
    const beat = Math.floor(total / ms)
    const inBeat = total - beat * ms
    return {
      beat,
      toNext: ms - inBeat,
      phase: inBeat / ms,
      running: started && !paused,
    }
  }

  return {
    start() {
      started = true
      paused = false
      elapsed = 0
      anchor = now()
    },

    pause() {
      if (!started || paused) return
      elapsed += now() - anchor
      paused = true
    },

    resume() {
      if (!started || !paused) return
      anchor = now()
      paused = false
    },

    running() {
      return started && !paused
    },

    snapshot,

    isOnBeat() {
      if (!started || paused) return false
      const ms = beatMs(currentBpm)
      const total = walked()
      const inBeat = total - Math.floor(total / ms) * ms
      const strictWin = Math.min(BEAT_WINDOW_MS, Math.round(ms * 0.24))
      return inBeat <= strictWin || ms - inBeat <= strictWin
    },

    judgeInput(): BeatJudgment {
      if (!started || paused) {
        return { hit: false, nearestBeat: -1, offsetMs: 0, quality: 'miss' }
      }
      const ms = beatMs(currentBpm)
      const total = walked()
      const beatFloat = total / ms
      const nearestBeat = Math.round(beatFloat)
      const offsetMs = Math.round((beatFloat - nearestBeat) * ms)
      const absErr = Math.abs(offsetMs)
      // 严判窗口：不超过 ±120ms 且不超过单拍时长的 24%（150 BPM 时约 ±96ms），杜绝相邻拍窗口重叠
      const strictWin = Math.min(BEAT_WINDOW_MS, Math.round(ms * 0.24))
      const perfectWin = Math.min(55, Math.round(strictWin * 0.48))
      if (absErr <= perfectWin) {
        return { hit: true, nearestBeat, offsetMs, quality: 'perfect' }
      }
      if (absErr <= strictWin) {
        return { hit: true, nearestBeat, offsetMs, quality: 'good' }
      }
      return { hit: false, nearestBeat, offsetMs, quality: 'miss' }
    },

    toNext() {
      return snapshot().toNext
    },

    setBpm(next: number) {
      if (next <= 0) return
      // 换算成"已走多少拍"，换速后保持拍号连续，不跳拍
      const oldMs = beatMs(currentBpm)
      const beats = walked() / oldMs
      currentBpm = next
      const newMs = beatMs(currentBpm)
      elapsed = beats * newMs
      anchor = now()
    },

    bpm() {
      return currentBpm
    },

    destroy() {
      started = false
      paused = true
      elapsed = 0
      anchor = 0
    },
  }
}

/**
 * 检测"刚刚跨过一拍"。
 *
 * 【为什么不在时钟里做回调】
 *   时钟是纯计算的，不该持有渲染层的副作用。渲染层每帧调一次
 *   detectBeatTick，返回 true 就播一次呼吸光。这样时钟可以被
 *   单测直接验证，也能被暂停逻辑统一冻结。
 */
export function detectBeatTick(snap: BeatSnapshot, lastBeat: number): boolean {
  return snap.beat !== lastBeat
}
