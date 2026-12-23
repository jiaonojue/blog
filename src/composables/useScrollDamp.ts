/**
 * 滚动阻尼 —— 把"生硬的滚动"变成"拖一下再到位"。
 *
 * 【它不做什么】
 *   不改 scrollTop，不劫持滚轮。劫持滚动是最容易翻车的做法：
 *   触控板惯性、键盘 PgDn、锚点跳转、浏览器恢复滚动位置，全都会坏。
 *
 * 【它做什么】
 *   只在"滚动进度"这一个数字上加一点延迟，再交给 CSS 做视差和缩放。
 *   页面本身的滚动仍然是原生的、顺滑的、可访问的。
 *
 * 【为什么用阻尼而不是直接跟手】
 *   直接跟手时，视差层和内容层移动速度一模一样，看起来就是"一起滚"，
 *   没有纵深。加一点延迟之后，背景层会比内容层慢半拍，
 *   眼睛读到的是"近的东西动得快、远的东西动得慢"——这就是视差的本质。
 */
import { ref, onMounted, onUnmounted, type Ref } from 'vue'
import { damp } from '@/composables/useMotion'
import { motionEnabled } from '@/composables/useSettings'

/**
 * 全局滚动进度（0~1，带阻尼）。
 *
 * 背景层常驻在 App 外壳里，不跟页面一起挂载，所以它读的是这一份全局值，
 * 而不是某个页面里 useScrollDamp 写出的局部变量。
 */
export const scrollProgress = ref(0)

let progressInstalled = false
let progressTarget = 0
let progressValue = 0
let progressRaf = 0
let progressLast = 0
const progressListeners = new Set<(p: number) => void>()

/** 订阅阻尼后的全局滚动进度（0~1），只通知关心视差的节点，不再写 <html> 全局变量 */
export function subscribeScrollProgress(cb: (p: number) => void): () => void {
  progressListeners.add(cb)
  cb(progressValue)
  return () => {
    progressListeners.delete(cb)
  }
}

/** 一份进度只写 ref 和已注册回调，避免每帧改 <html> 变量引发全 DOM 树样式失效 */
function writeProgress(): void {
  scrollProgress.value = progressValue
  for (const cb of progressListeners) cb(progressValue)
}

function readProgress(): void {
  const doc = document.documentElement
  const max = doc.scrollHeight - doc.clientHeight
  progressTarget = max > 0 ? Math.min(1, Math.max(0, doc.scrollTop / max)) : 0
}

function tickProgress(now: number): void {
  const dt = progressLast ? now - progressLast : 16
  progressLast = now

  progressValue = damp(progressValue, progressTarget, dt)
  writeProgress()

  if (Math.abs(progressValue - progressTarget) > 0.0005) {
    progressRaf = requestAnimationFrame(tickProgress)
  } else {
    progressValue = progressTarget
    writeProgress()
    progressRaf = 0
  }
}

function onProgressScroll(): void {
  readProgress()
  if (!progressRaf) {
    progressLast = 0
    progressRaf = requestAnimationFrame(tickProgress)
  }
}

/** 在 App 里调一次；整站只挂一套滚动监听 */
export function installScrollProgress(): void {
  if (progressInstalled || typeof window === 'undefined') return
  progressInstalled = true
  readProgress()
  progressValue = progressTarget
  writeProgress()
  window.addEventListener('scroll', onProgressScroll, { passive: true })
  window.addEventListener('resize', onProgressScroll, { passive: true })
}

export interface ScrollDampOptions {
  /** 每帧向目标逼近的基准（越小越"黏"）。默认 0.0002，约等于 180ms 到位 */
  base?: number
  /** 进度写进哪个 CSS 变量，默认 --scroll-p */
  variable?: string
  /** 元素进入视口的进度也写一份：--enter-p（0=刚露头，1=完全进画面） */
  enterVariable?: string
}

/**
 * 给一个元素挂上"滚动进度"。
 *
 * 写两个变量：
 *   --scroll-p  整页滚动进度（0~1），用来做全局视差
 *   --enter-p   这个元素自身的入场进度（0~1），用来做局部缩放/立正
 */
export function useScrollDamp(target: Ref<HTMLElement | null>, opts: ScrollDampOptions = {}) {
  const base = opts.base ?? 0.0002
  const variable = opts.variable ?? '--scroll-p'
  const enterVariable = opts.enterVariable ?? '--enter-p'

  let targetP = 0
  let currentP = 0
  let enterP = 0
  let raf = 0
  let last = 0
  let running = false

  function read(): void {
    const doc = document.documentElement
    const max = doc.scrollHeight - doc.clientHeight
    targetP = max > 0 ? Math.min(1, Math.max(0, doc.scrollTop / max)) : 0

    const el = target.value
    if (el) {
      const r = el.getBoundingClientRect()
      const vh = window.innerHeight
      // 元素底部刚进视口 → 0；元素顶部走过视口 70% → 1
      enterP = Math.min(1, Math.max(0, (vh - r.top) / (vh * 0.7)))
    }
  }

  function tick(now: number): void {
    const dt = last ? now - last : 16
    last = now

    currentP = damp(currentP, targetP, dt, base)
    const el = target.value
    if (el) {
      el.style.setProperty(variable, currentP.toFixed(4))
      el.style.setProperty(enterVariable, enterP.toFixed(3))
    }

    const settled = Math.abs(currentP - targetP) < 0.0005
    if (!settled) {
      raf = requestAnimationFrame(tick)
    } else {
      // 停稳后补一次精确值，避免长期差一点点
      currentP = targetP
      el?.style.setProperty(variable, currentP.toFixed(4))
      running = false
      raf = 0
    }
  }

  function onScroll(): void {
    read()
    if (!running) {
      running = true
      last = 0
      raf = requestAnimationFrame(tick)
    }
  }

  function onResize(): void {
    read()
    onScroll()
  }

  onMounted(() => {
    if (!motionEnabled.value) return
    read()
    currentP = targetP
    const el = target.value
    el?.style.setProperty(variable, currentP.toFixed(4))
    el?.style.setProperty(enterVariable, enterP.toFixed(3))
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize, { passive: true })
  })

  onUnmounted(() => {
    window.removeEventListener('scroll', onScroll)
    window.removeEventListener('resize', onResize)
    if (raf) cancelAnimationFrame(raf)
  })

  return { read }
}
