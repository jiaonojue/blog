/**
 * 节奏地牢 —— 音频。
 *
 * 【为什么完全用 Web Audio 合成，不加载音频文件】
 *   1. 站点红线：不放音视频文件。
 *   2. 一首 30 秒的循环 mp3 就 500KB 起，而合成节拍只需要几十行代码。
 *   3. 合成的节拍可以跟着 BPM 滑动，换速时不用换资源。
 *
 * 【为什么首次点「开始游戏」才初始化】
 *   浏览器策略：没有用户手势之前 AudioContext 处于 suspended 状态，
 *   强行 resume() 会报 warning 或者干脆没声音。
 *   所以 AudioContext 在 start() 里创建，且必须在点击事件里调用。
 *
 * 【为什么用 lookahead 调度而不是 setTimeout 直接响】
 *   setTimeout 精度在 15ms 上下，连续播 20 分钟会累积到几十毫秒，
 *   鼓点就开始"抖"。标准做法是每 25ms 醒一次，把未来 100ms 内
 *   该响的音符用 AudioContext 的精确时钟排进去。
 */

/** 一次合成的音符参数 */
interface ToneOptions {
  /** 频率（Hz） */
  freq: number
  /** 时长（秒） */
  dur: number
  /** 音量 0~1 */
  gain?: number
  /** 波形 */
  type?: OscillatorType
  /** 滑到另一个频率（做鼓的"咚"） */
  slideTo?: number
}

/** 节奏地牢音频引擎 */
export interface RhythmAudio {
  /**
   * 用户手势里调用，创建/恢复 AudioContext 并开始节拍循环。
   * @param delaySec 第一拍距离现在多少秒。传视觉时钟的 toNext，
   *                 鼓点就会和画面呼吸落在同一格上。
   */
  start(delaySec?: number): void
  /** 停止节拍循环（不销毁 AudioContext，恢复快） */
  stop(): void
  /** 暂停：立刻静音，时钟保持 */
  pause(): void
  /**
   * 恢复。
   * @param delaySec 同上：离下一拍还有多久（秒）
   */
  resume(delaySec?: number): void
  /** 改 BPM */
  setBpm(bpm: number): void
  /** 设置总音量 0~1 */
  setVolume(v: number): void
  /** 静音开关 */
  setMuted(m: boolean): void
  /** 走一步的脚步声 */
  step(): void
  /** 踩中节拍的确认音 */
  hit(): void
  /** 错拍的闷响 */
  miss(): void
  /** 击破敌人的碎裂音 */
  breakEnemy(): void
  /** 楼层切换的上升音 */
  stair(): void
  /** 是否已经初始化 */
  ready(): boolean
  /** 销毁 */
  destroy(): void
}

/** 一击底鼓：频率从 140 掉到 45，短促 */
function kick(ctx: AudioContext, dest: AudioNode, at: number, vol: number): void {
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(150, at)
  osc.frequency.exponentialRampToValueAtTime(46, at + 0.14)
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(vol, at + 0.005)
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.18)
  osc.connect(g).connect(dest)
  osc.start(at)
  osc.stop(at + 0.2)
}

/** 军鼓：一段短噪声 */
function snare(ctx: AudioContext, dest: AudioNode, at: number, vol: number): void {
  const len = Math.floor(ctx.sampleRate * 0.12)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i += 1) {
    // 越往后越弱，形成"啪"的衰减
    data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2
  }
  const src = ctx.createBufferSource()
  src.buffer = buf
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 1800
  bp.Q.value = 0.8
  const g = ctx.createGain()
  g.gain.value = vol
  src.connect(bp).connect(g).connect(dest)
  src.start(at)
}

/** 踩镲：极短的高频噪声 */
function hat(ctx: AudioContext, dest: AudioNode, at: number, vol: number): void {
  const len = Math.floor(ctx.sampleRate * 0.04)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i += 1) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3
  }
  const src = ctx.createBufferSource()
  src.buffer = buf
  const hp = ctx.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = 7000
  const g = ctx.createGain()
  g.gain.value = vol
  src.connect(hp).connect(g).connect(dest)
  src.start(at)
}

/** 通用单音，给音效和低音线用 */
function tone(ctx: AudioContext, dest: AudioNode, at: number, opts: ToneOptions): void {
  const { freq, dur, gain = 0.2, type = 'triangle', slideTo } = opts
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, at)
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + dur)
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(gain, at + 0.008)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  osc.connect(g).connect(dest)
  osc.start(at)
  osc.stop(at + dur + 0.02)
}

export function createRhythmAudio(initialBpm = 120): RhythmAudio {
  let ctx: AudioContext | null = null
  /** 总音量节点，所有声音都从这里出去，静音就是把它拉到 0 */
  let master: GainNode | null = null
  let bpm = initialBpm
  let muted = false
  let volume = 0.55
  let timer: ReturnType<typeof setInterval> | null = null
  /** 下一个该排的音符的时刻（AudioContext 时钟） */
  let nextNoteTime = 0
  /** 已经排到第几拍 */
  let beatIndex = 0
  /** 每拍的第几步已排（这里只用 8 分音） */
  let running = false

  /** 提前排的时间窗（秒） */
  const LOOKAHEAD = 0.12
  /** 每隔多久醒一次（毫秒） */
  const TICK_MS = 25

  function ensure(): AudioContext | null {
    if (typeof window === 'undefined') return null
    if (!ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return null
      ctx = new Ctor()
      master = ctx.createGain()
      master.gain.value = muted ? 0 : volume
      master.connect(ctx.destination)
    }
    return ctx
  }

  /** 排一拍里的 8 分音（底鼓 1、3；军鼓 5；踩镲每半拍一记） */
  function scheduleBeat(beat: number, at: number): void {
    const c = ctx
    const out = master
    if (!c || !out) return

    // 底鼓：第 0 步和第 4 步
    kick(c, out, at, 0.85)
    kick(c, out, at + beatSec() * 0.5, 0.45)
    // 军鼓：第四步（后半拍）
    snare(c, out, at + beatSec() * 0.5, 0.24)
    // 踩镲：每半拍
    hat(c, out, at, 0.1)
    hat(c, out, at + beatSec() * 0.5, 0.14)

    // 低音线：四拍一循环，给"地牢"一点旋律感
    const bassNotes = [55, 55, 73.42, 65.41]
    const f = bassNotes[beat % 4] ?? 55
    tone(c, out, at, { freq: f, dur: beatSec() * 1.6, gain: 0.1, type: 'sine' })
  }

  function beatSec(): number {
    return 60 / bpm
  }

  function scheduler(): void {
    const c = ctx
    if (!c || !running) return
    while (nextNoteTime < c.currentTime + LOOKAHEAD) {
      scheduleBeat(beatIndex, nextNoteTime)
      beatIndex += 1
      nextNoteTime += beatSec()
    }
  }

  return {
    start(delaySec = 0.06) {
      const c = ensure()
      if (!c) return
      // 用户手势里 resume，否则一直是 suspended
      if (c.state === 'suspended') void c.resume()
      const out = master
      if (out) {
        // start 也可能跟在 pause 之后（换层、重开）；必须一并恢复主增益
        out.gain.cancelScheduledValues(c.currentTime)
        out.gain.setTargetAtTime(muted ? 0 : volume, c.currentTime, 0.02)
      }
      if (running) return
      running = true
      beatIndex = 0
      /*
       * 【为什么第一拍要等 delaySec】
       *   视觉节拍（clock）和音频节拍是两套时钟。让音频从"现在"开始，
       *   只要两个时钟的相位差不是 0，鼓点就会和画面呼吸差半拍——
       *   玩家会觉得"我明明踩准了却判我错拍"。
       *   调用方把视觉时钟的 toNext 传进来，两边就对齐了。
       */
      nextNoteTime = c.currentTime + Math.max(0.02, delaySec)
      scheduler()
      timer = setInterval(scheduler, TICK_MS)
    },

    stop() {
      running = false
      if (timer) {
        clearInterval(timer)
        timer = null
      }
    },

    pause() {
      const c = ctx
      const out = master
      if (!c || !out) return
      // 停掉循环并把已在队列里的音也迅速淡出：把 master 拉到 0
      running = false
      if (timer) {
        clearInterval(timer)
        timer = null
      }
      out.gain.cancelScheduledValues(c.currentTime)
      out.gain.setTargetAtTime(0, c.currentTime, 0.01)
    },

    resume(delaySec = 0.08) {
      const c = ensure()
      const out = master
      if (!c || !out) return
      if (c.state === 'suspended') void c.resume()
      out.gain.cancelScheduledValues(c.currentTime)
      out.gain.setTargetAtTime(muted ? 0 : volume, c.currentTime, 0.02)
      // 恢复节拍循环，从调用方给的相位重新对齐
      if (!running) {
        running = true
        beatIndex = 0
        nextNoteTime = c.currentTime + Math.max(0.02, delaySec)
        scheduler()
        timer = setInterval(scheduler, TICK_MS)
      }
    },

    setBpm(next: number) {
      if (next <= 0) return
      bpm = next
      // 不重置 beatIndex：换速只影响之后排的音，不打断循环
      const c = ctx
      if (c && running) nextNoteTime = Math.max(nextNoteTime, c.currentTime + 0.03)
    },

    setVolume(v: number) {
      volume = Math.max(0, Math.min(1, v))
      const c = ctx
      const out = master
      if (c && out && !muted) out.gain.setTargetAtTime(volume, c.currentTime, 0.02)
    },

    setMuted(m: boolean) {
      muted = m
      const c = ctx
      const out = master
      if (c && out) out.gain.setTargetAtTime(m ? 0 : volume, c.currentTime, 0.02)
    },

    step() {
      const c = ctx
      const out = master
      if (!c || !out) return
      // 很轻的一下木质地面声
      tone(c, out, c.currentTime, {
        freq: 220,
        dur: 0.05,
        gain: 0.06,
        type: 'square',
        slideTo: 150,
      })
    },

    hit() {
      const c = ctx
      const out = master
      if (!c || !out) return
      const t = c.currentTime
      tone(c, out, t, { freq: 880, dur: 0.08, gain: 0.16, type: 'triangle' })
      tone(c, out, t + 0.05, { freq: 1318.5, dur: 0.1, gain: 0.12, type: 'triangle' })
    },

    miss() {
      const c = ctx
      const out = master
      if (!c || !out) return
      tone(c, out, c.currentTime, {
        freq: 140,
        dur: 0.12,
        gain: 0.1,
        type: 'sawtooth',
        slideTo: 90,
      })
    },

    breakEnemy() {
      const c = ctx
      const out = master
      if (!c || !out) return
      const t = c.currentTime
      // 下坠 + 噪声，像玻璃碎
      tone(c, out, t, { freq: 1500, dur: 0.3, gain: 0.14, type: 'square', slideTo: 180 })
      snare(c, out, t + 0.02, 0.2)
      // 一个明亮的尾音，奖励感
      tone(c, out, t + 0.16, { freq: 1760, dur: 0.35, gain: 0.12, type: 'sine' })
    },

    stair() {
      const c = ctx
      const out = master
      if (!c || !out) return
      const t = c.currentTime
      tone(c, out, t, { freq: 330, dur: 0.18, gain: 0.12, type: 'triangle' })
      tone(c, out, t + 0.1, { freq: 440, dur: 0.2, gain: 0.12, type: 'triangle' })
      tone(c, out, t + 0.21, { freq: 587.33, dur: 0.3, gain: 0.12, type: 'triangle' })
    },

    ready() {
      return ctx !== null
    },

    destroy() {
      running = false
      if (timer) {
        clearInterval(timer)
        timer = null
      }
      const c = ctx
      if (c) void c.close()
      ctx = null
      master = null
    },
  }
}
