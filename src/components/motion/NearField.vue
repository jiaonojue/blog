<script setup lang="ts">
/**
 * 指针临近感应 —— 光标还没碰到，卡片先"知道"它要来了。
 *
 * 【为什么不用 mouseenter】
 *   mouseenter 是二元的：要么在卡片里，要么不在。中间那段"快到了"
 *   的期待感全丢了。这里把"光标到卡片的距离"算成 0~1 的连续值，
 *   写进 CSS 变量 --near，让描边和底色跟着连续变化。
 *
 * 【为什么用事件委托 + 一个 rAF】
 *   工具页有十几张卡。给每张卡挂 pointermove，鼠标一动就是十几个回调。
 *   这里在容器上挂一个监听，每帧只算"光标附近的那些元素"，其余不碰。
 *
 * 【开销控制】
 *   矩形在 collect() 时量一次并缓存，滚动/尺寸变化才重量；
 *   每帧只写 CSS 变量——浏览器只重绘受影响的那一层，不重排。
 *   触屏设备直接不启动。
 */
import { onMounted, onUnmounted, watch } from 'vue'
import { motionEnabled } from '@/composables/useSettings'
import { damp, hasFinePointer } from '@/composables/useMotion'

const props = withDefaults(
  defineProps<{
    /** 感应容器的选择器，例如 '.tool-grid' */
    host: string
    /** 感应圈半径（px）：在这个距离内开始亮 */
    buffer?: number
  }>(),
  { buffer: 56 },
)

interface Probe {
  el: HTMLElement
  rect: DOMRect
  near: number
}

let probes: Probe[] = []
let hostEl: HTMLElement | null = null
let ro: ResizeObserver | null = null
let mo: MutationObserver | null = null

let px = -9999
let py = -9999
let moved = false
let raf = 0
let last = 0

/** 重新量所有带 data-near 的元素 */
function collect(): void {
  if (!hostEl) return
  probes = Array.from(hostEl.querySelectorAll<HTMLElement>('[data-near]')).map((el) => ({
    el,
    rect: el.getBoundingClientRect(),
    near: Number(el.dataset.nearValue ?? 0),
  }))
}

function tick(now: number) {
  const dt = last ? now - last : 16
  last = now

  let alive = false
  for (const p of probes) {
    // 到矩形的距离（在矩形内部时为 0）
    const dx = Math.max(p.rect.left - px, 0, px - p.rect.right)
    const dy = Math.max(p.rect.top - py, 0, py - p.rect.bottom)
    const dist = Math.hypot(dx, dy)
    const target = dist >= props.buffer ? 0 : 1 - dist / props.buffer

    // 平滑逼近：离开时是"回落"，不是"啪一下没了"
    const next = damp(p.near, target, dt, 0.0004)
    p.near = next
    p.el.dataset.nearValue = next.toFixed(3)
    p.el.style.setProperty('--near', next.toFixed(3))
    if (Math.abs(next - target) > 0.002) alive = true
  }

  // 全部静止且光标没动就停帧，不在鼠标不动时空转
  raf = alive || moved ? requestAnimationFrame(tick) : 0
  moved = false
}

function onMove(e: PointerEvent): void {
  if (!motionEnabled.value) return
  px = e.clientX
  py = e.clientY
  moved = true
  if (!raf) {
    last = 0
    raf = requestAnimationFrame(tick)
  }
}

function onLeave(): void {
  px = py = -9999
  moved = true
  if (!raf) {
    last = 0
    raf = requestAnimationFrame(tick)
  }
}

function onScroll(): void {
  collect()
}

function bind(): void {
  unbind()
  if (!motionEnabled.value || !hasFinePointer()) return
  hostEl = document.querySelector<HTMLElement>(props.host)
  if (!hostEl) return
  collect()

  hostEl.addEventListener('pointermove', onMove, { passive: true })
  hostEl.addEventListener('pointerleave', onLeave, { passive: true })
  window.addEventListener('scroll', onScroll, { passive: true })

  // 卡片增删（筛选、换标签页）或尺寸变化时重量
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => collect())
    ro.observe(hostEl)
  }
  if (typeof MutationObserver !== 'undefined') {
    mo = new MutationObserver(() => collect())
    mo.observe(hostEl, { childList: true, subtree: true })
  }
}

function unbind(): void {
  hostEl?.removeEventListener('pointermove', onMove)
  hostEl?.removeEventListener('pointerleave', onLeave)
  window.removeEventListener('scroll', onScroll)
  ro?.disconnect()
  ro = null
  mo?.disconnect()
  mo = null
  if (raf) cancelAnimationFrame(raf)
  raf = 0
  // 把所有元素复位，别留下一个"卡在亮着"的状态
  for (const p of probes) {
    p.el.style.setProperty('--near', '0')
    p.el.dataset.nearValue = '0'
  }
  probes = []
}

onMounted(bind)
onUnmounted(unbind)
// 动效开关切换时重新挂/摘
watch(motionEnabled, bind)
</script>

<template>
  <!-- 纯行为组件：把 --near 写到宿主内所有 [data-near] 元素上 -->
  <span hidden aria-hidden="true" />
</template>
