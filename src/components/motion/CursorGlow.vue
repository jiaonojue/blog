<script setup lang="ts">
/**
 * 桌面鼠标光斑 —— 跟随鼠标的柔和径向渐变。
 * 只在有真实指针的设备上启用（触屏设备不加载）。
 *
 * 【性能】用全站共享的一条 rAF，静止后自动停帧，
 * 不再和光标、临近感应各开一条循环互相抢帧。
 */
import { ref, onMounted, onUnmounted } from 'vue'
import { CURSOR_BASE, damp, hasFinePointer, subscribeFrame } from '@/composables/useMotion'

const el = ref<HTMLDivElement | null>(null)
let x = -999
let y = -999
let targetX = -999
let targetY = -999
let frame: ReturnType<typeof subscribeFrame> | null = null

function onMove(e: PointerEvent) {
  targetX = e.clientX
  targetY = e.clientY
  frame?.wake()
}

/** 每帧只做一次 transform 写入；追上目标就返回 false 让调度器停帧 */
function tick(_now: number, dt: number): boolean {
  x = damp(x, targetX, dt, CURSOR_BASE)
  y = damp(y, targetY, dt, CURSOR_BASE)
  if (el.value) {
    el.value.style.transform = `translate3d(${x - 160}px, ${y - 160}px, 0)`
  }
  return !(Math.abs(x - targetX) < 0.3 && Math.abs(y - targetY) < 0.3)
}

onMounted(() => {
  if (!hasFinePointer()) return
  window.addEventListener('pointermove', onMove, { passive: true })
  frame = subscribeFrame(tick)
})

onUnmounted(() => {
  window.removeEventListener('pointermove', onMove)
  frame?.stop()
})
</script>

<template>
  <div ref="el" class="cursor-glow no-print" aria-hidden="true" />
</template>

<style scoped>
.cursor-glow {
  position: fixed;
  top: 0;
  left: 0;
  width: 320px;
  height: 320px;
  z-index: var(--z-content);
  pointer-events: none;
  border-radius: 50%;
  background: radial-gradient(circle, var(--glow-color) 0%, transparent 68%);
  mix-blend-mode: var(--glow-blend);
  will-change: transform;
}
</style>
