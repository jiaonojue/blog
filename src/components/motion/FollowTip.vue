<script setup lang="ts">
/**
 * 跟随提示 —— 贴在光标旁边的一张小纸片。
 *
 * 【和普通 tooltip 的区别】
 *   1. 不是固定在鼠标右下角：光标靠近屏幕右边，提示自动翻到左边；
 *      靠近下边翻到上面。任何一边都不会溢出。
 *   2. 不是 hover 就弹：光标在元素上停够 350ms 才出现，
 *      快速扫过时不会一路乱弹提示。
 *   3. 边框是一圈 SVG 路径，出现时沿路径描出来。
 *
 * 【为什么自己算翻转，不用 CSS anchor 定位】
 *   anchor positioning 现在只有新版 Chrome 支持。翻转的数学就是两次减法，
 *   自己算反而更稳，也能顺便做"贴着边缘时贴边而不是溢出"。
 *
 * 【内容从哪来】
 *   事件目标上最近的 [data-tip] 属性。这样文章正文、代码块这些
 *   构建期渲染的 HTML 也能用，不需要是 Vue 组件。
 */
import { ref, onMounted, onUnmounted } from 'vue'
import { motionEnabled } from '@/composables/useSettings'
import { damp, clamp } from '@/composables/useMotion'
import { readTip } from '@/composables/useCursorSemantics'

/** 停留多久才弹：350ms。快扫过 3 张卡片不会连着弹三次 */
const DWELL_MS = 350
/** 离视口边缘至少留这么多，避免贴到屏幕框上 */
const EDGE = 12
/** 跟随步长：和 60fps 对齐，dt 归一后手感与帧率无关 */
const STEP_MS = 16
/** 距离目标小于这个值就停下来，不再排下一次 */
const SNAP_PX = 0.4

const el = ref<HTMLElement | null>(null)
const text = ref('')
const shown = ref(false)

let hoverEl: Element | null = null
let dwellTimer = 0
let hideTimer = 0

/* 位置：目标点（光标）/ 当前点（缓动追） */
let tipX = 0
let tipY = 0
let curX = 0
let curY = 0
let lastStep = 0
let stepTimer = 0
/** 当前是否翻到了光标左侧 / 上方 */
const flipX = ref(false)
const flipY = ref(false)

/**
 * 取提示框的 DOM 节点。
 *
 * 位置直接写 el.style.transform，不走 Vue 的 :style 绑定：
 * 位置是每帧变化的命令式数据，走响应式会让组件重渲染，
 * 而重渲染又可能把刚写的 inline style 覆盖掉。
 */
function tipNode(): HTMLElement | null {
  return el.value ?? document.querySelector<HTMLElement>('.follow-tip')
}

/** 把提示放到光标旁：右边/下边放不下就翻转，结果始终钳在视口内 */
function place(x: number, y: number): void {
  const box = tipNode()
  if (!box) return
  const w = box.offsetWidth
  const h = box.offsetHeight
  const vw = window.innerWidth
  const vh = window.innerHeight

  const right = x + EDGE + w + EDGE < vw
  const below = y + EDGE + h + EDGE < vh
  flipX.value = !right
  flipY.value = !below

  const px = right ? x + EDGE : x - EDGE - w
  const py = below ? y + EDGE : y - EDGE - h

  const cx = clamp(px, EDGE, Math.max(EDGE, vw - w - EDGE))
  const cy = clamp(py, EDGE, Math.max(EDGE, vh - h - EDGE))
  box.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`
}

/**
 * 把提示往目标点推一步，并把结果钳进视口。
 *
 * 【为什么用 setTimeout 而不是 requestAnimationFrame】
 *   提示要"追着光标跑"，每帧手动写 transform 是唯一能做出
 *   "跟手但有阻尼"的方式。但 rAF 在后台标签页、省电模式和部分
 *   应用内 WebView 里会整段暂停——实测在 IAB 里回调一次都不触发，
 *   提示就永远停在左上角。setTimeout 在这些环境里照常执行，
 *   而阻尼系数本来就按 dt 归一，换驱动方式手感完全一致。
 */
function step(): void {
  const box = tipNode()
  if (!box) {
    stepTimer = 0
    return
  }

  const now = performance.now()
  const dt = lastStep ? now - lastStep : STEP_MS
  lastStep = now

  curX = damp(curX, tipX, dt)
  curY = damp(curY, tipY, dt)
  place(curX, curY)

  // 已经贴住目标就停下来，别空转；光标一动 onMove 会重新拉起来
  const settled = Math.abs(tipX - curX) < SNAP_PX && Math.abs(tipY - curY) < SNAP_PX
  if (settled) {
    stepTimer = 0
    return
  }
  stepTimer = window.setTimeout(step, STEP_MS)
}

function startLoop(): void {
  if (stepTimer) return
  lastStep = 0
  stepTimer = window.setTimeout(step, 0)
}

function stopLoop(): void {
  if (stepTimer) window.clearTimeout(stepTimer)
  stepTimer = 0
}

function onOver(e: PointerEvent) {
  const target = e.target as Element | null
  const next = target?.closest('[data-tip]') ?? null
  if (next === hoverEl) return

  // 换到另一个元素：先把旧的收掉
  hoverEl = next
  window.clearTimeout(dwellTimer)
  window.clearTimeout(hideTimer)

  if (!next) {
    hide()
    return
  }

  // 一进入目标就开始追位置（先不显示），等停留够了再淡入。
  // 这样 show() 时位置已经就位，不需要依赖任何微任务时序。
  tipX = curX = e.clientX
  tipY = curY = e.clientY
  startLoop()

  dwellTimer = window.setTimeout(() => show(next), DWELL_MS)
}

function onMove(e: PointerEvent) {
  // 光标移出了当前带提示的元素：立刻收起，不必等停留计时
  if (hoverEl && !(e.target as Element | null)?.closest('[data-tip]')) {
    hoverEl = null
    window.clearTimeout(dwellTimer)
    hide()
    return
  }
  tipX = e.clientX
  tipY = e.clientY
  // 还没显示时不追，直接把当前点对齐到光标——显示出来就是准的
  if (!shown.value) {
    curX = tipX
    curY = tipY
  }
  startLoop()
}

function show(node: Element) {
  if (!motionEnabled.value) return
  const label = readTip(node)
  if (!label) return
  text.value = label
  shown.value = true
  // 文字换了宽度就变了，等 Vue patch 完再定位一次
  window.setTimeout(() => {
    if (!shown.value) return
    place(tipX, tipY)
  }, 0)
}

function hide() {
  window.clearTimeout(hideTimer)
  if (!shown.value) return
  shown.value = false
  stopLoop()
  // 等淡出动画结束再把文字清掉，避免文字先消失、框还在
  hideTimer = window.setTimeout(() => (text.value = ''), 220)
}

/** 页面滚动时提示会"脱离"原来的元素，直接收起最稳 */
function onScroll() {
  hoverEl = null
  window.clearTimeout(dwellTimer)
  hide()
}

onMounted(() => {
  if (!motionEnabled.value) return
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
  window.addEventListener('pointerover', onOver, { passive: true })
  window.addEventListener('pointermove', onMove, { passive: true })
  window.addEventListener('scroll', onScroll, { passive: true })
})

onUnmounted(() => {
  window.removeEventListener('pointerover', onOver)
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('scroll', onScroll)
  window.clearTimeout(dwellTimer)
  window.clearTimeout(hideTimer)
  stopLoop()
})
</script>

<template>
  <div
    ref="el"
    class="follow-tip no-print"
    :class="{ 'is-shown': shown, 'flip-x': flipX, 'flip-y': flipY }"
    role="tooltip"
    aria-hidden="true"
  >
    <!-- 边框是一圈真路径：出现时沿路径描出来 -->
    <svg class="tip-frame" aria-hidden="true" preserveAspectRatio="none">
      <rect pathLength="100" />
    </svg>
    <span class="tip-text">{{ text }}</span>
  </div>
</template>

<style scoped>
.follow-tip {
  position: fixed;
  top: 0;
  left: 0;
  z-index: var(--z-tip);
  display: flex;
  align-items: center;
  gap: 7px;
  max-width: min(280px, 62vw);
  padding: 7px 12px;
  border-radius: var(--r-input);
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  backdrop-filter: blur(8px);
  box-shadow: var(--shadow);
  color: var(--ink);
  font-size: 12px;
  line-height: 1.5;
  pointer-events: none;
  opacity: 0;
  will-change: transform, opacity;
}

.follow-tip.is-shown {
  opacity: 1;
  transition: opacity 180ms var(--ease-out);
}

/*
 * 小箭头：指向光标的那一侧。
 * 用 border 三角，颜色取和纸片一样的 surface，看起来像纸片伸出的一个角。
 */
.follow-tip::after {
  content: '';
  position: absolute;
  width: 7px;
  height: 7px;
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  border: 1px solid var(--accent);
  transform: rotate(45deg);
  /* 默认在左边缘：提示在光标右侧 */
  left: -4px;
  top: 50%;
  margin-top: -3.5px;
  border-right: 0;
  border-top: 0;
}

.follow-tip.flip-x::after {
  left: auto;
  right: -4px;
  border: 1px solid var(--accent);
  border-left: 0;
  border-bottom: 0;
}

.follow-tip.flip-y::after {
  top: auto;
  bottom: 50%;
  margin-top: 0;
  margin-bottom: -3.5px;
}

.tip-frame {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

.tip-frame rect {
  x: 0.75px;
  y: 0.75px;
  width: calc(100% - 1.5px);
  height: calc(100% - 1.5px);
  rx: 11px;
  fill: none;
  stroke: var(--accent);
  stroke-width: 1.5;
  stroke-dasharray: 100;
  stroke-dashoffset: 100;
}

/* 出现时沿着边框把线描一圈：620ms，比淡入长，看得出"在画" */
.follow-tip.is-shown .tip-frame rect {
  transition: stroke-dashoffset 620ms var(--ease-out);
  stroke-dashoffset: 0;
}

.tip-text {
  position: relative;
  white-space: normal;
}

@media (prefers-reduced-motion: reduce) {
  .follow-tip.is-shown .tip-frame rect {
    transition: none;
    stroke-dashoffset: 0;
  }
}

[data-motion='off'] .follow-tip.is-shown .tip-frame rect {
  transition: none;
  stroke-dashoffset: 0;
}
</style>
