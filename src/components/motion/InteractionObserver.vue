<script setup lang="ts">
/**
 * 交互观测 —— 页面角落的一个极小开关。
 *
 * 打开后：
 *   1. 鼠标移动会在身后留下一串很快衰减的点（不是拖尾装饰，是轨迹）；
 *   2. 每一次被识别到的交互会浮出一行小字术语：
 *      Pointer Proximity｜Row-Highlight｜Stagger-enter｜Ink-stroke……
 *
 * 【为什么默认关、并且放在最角落】
 *   它是"讲解用"的，不是"使用用"的。日常访客不该被术语打扰，
 *   但想讲这个页面的时候，打开就能看到每个交互的名字。
 *
 * 【为什么不持久化】
 *   刷新就回到关闭。它不是设置，是一次临时观察。
 *
 * 【和彩蛋页的关系】
 *   这是工具，不是彩蛋：不改路由、不加叙事、不写 local storage。
 */
import { computed, ref, onUnmounted } from 'vue'
import { motionEnabled } from '@/composables/useSettings'

const open = ref(false)
/** 术语小字：每条活 1.6 秒，最多同时 4 条 */
interface Note {
  id: number
  text: string
  x: number
  y: number
}
const notes = ref<Note[]>([])
let noteId = 0

/** 轨迹点：直接操作 DOM，不进响应式系统——每秒几十个点，走 ref 太重 */
let trailHost: HTMLDivElement | null = null
let lastTrail = 0

/** 动效总开关关掉时，连开关按钮都不显示——观测的是动效，不是静音的页面 */
const visible = computed(() => motionEnabled.value)

const TERMS: Record<string, string> = {
  near: 'Pointer Proximity',
  row: 'Row-Highlight',
  dim: 'Column-Reference',
  ink: 'Score-Ink',
  filter: 'Stagger-enter',
  vt: 'Source-View-Transition',
  magnetic: 'Magnetic',
  ripple: 'Coordinate-Ripple',
}

function emitNote(text: string, x: number, y: number): void {
  if (!open.value) return
  const id = ++noteId
  notes.value = [...notes.value.slice(-3), { id, text, x, y }]
  window.setTimeout(() => {
    notes.value = notes.value.filter((n) => n.id !== id)
  }, 1600)
}

/**
 * 全局监听"带 data-fx"的元素上的交互。
 *
 * 组件只在关键位置写 data-fx="row" 这样的标记，
 * 这里统一负责把它翻译成术语小字——组件不需要知道观测开关的存在。
 */
function onPointerOver(e: PointerEvent): void {
  if (!open.value) return
  const hit = (e.target as Element | null)?.closest<HTMLElement>('[data-fx]')
  const key = hit?.dataset.fx
  if (!key) return
  const label = TERMS[key]
  if (label) emitNote(label, e.clientX, e.clientY)
}

function onPointerMove(e: PointerEvent): void {
  if (!open.value || !trailHost) return
  const now = performance.now()
  // 16ms 一个点：60fps 下每帧一个，不会糊成一条实线
  if (now - lastTrail < 16) return
  lastTrail = now

  const dot = document.createElement('span')
  dot.className = 'obs-trail'
  dot.style.left = `${e.clientX}px`
  dot.style.top = `${e.clientY}px`
  trailHost.appendChild(dot)
  // 380ms 后自己消失；同时限制总数，防止快速划动堆积上千个节点
  window.setTimeout(() => dot.remove(), 380)
  if (trailHost.childElementCount > 90) {
    trailHost.firstElementChild?.remove()
  }
}

function start(): void {
  if (typeof document === 'undefined') return
  trailHost = document.createElement('div')
  trailHost.className = 'obs-trail-host'
  trailHost.setAttribute('aria-hidden', 'true')
  document.body.appendChild(trailHost)
  window.addEventListener('pointerover', onPointerOver, { passive: true })
  window.addEventListener('pointermove', onPointerMove, { passive: true })
}

function stop(): void {
  window.removeEventListener('pointerover', onPointerOver)
  window.removeEventListener('pointermove', onPointerMove)
  trailHost?.remove()
  trailHost = null
  notes.value = []
}

function toggle(): void {
  if (!motionEnabled.value) return
  open.value = !open.value
  if (open.value) start()
  else stop()
}

onUnmounted(stop)
</script>

<template>
  <div v-if="visible" class="obs no-print">
    <button
      type="button"
      class="obs-toggle"
      :class="{ 'is-on': open }"
      :aria-pressed="open"
      title="观测交互：显示指针轨迹与交互术语"
      @click="toggle"
    >
      <span class="obs-dot" aria-hidden="true" />
      <span class="obs-label">观测</span>
    </button>

    <!-- 术语小字：绝对定位在触发点上方，飘一下就走 -->
    <TransitionGroup name="obs-note" tag="div" class="obs-notes" aria-hidden="true">
      <span
        v-for="n in notes"
        :key="n.id"
        class="obs-note"
        :style="{ left: `${n.x}px`, top: `${n.y}px` }"
      >
        {{ n.text }}
      </span>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.obs {
  position: fixed;
  left: 14px;
  bottom: 14px;
  z-index: var(--z-nav);
}

/* 窄屏收成一个小点，别挡着底部 Dock；右下角留给小萝莉 FAB */
@media (max-width: 767px) {
  .obs {
    left: 10px;
    bottom: calc(96px + env(safe-area-inset-bottom));
  }

  .obs-label {
    display: none;
  }
}

.obs-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 9px 5px 7px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 86%, transparent);
  backdrop-filter: blur(6px);
  color: var(--ink-soft);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.08em;
  opacity: 0.42;
  transition:
    opacity var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out);
}

.obs-toggle:hover,
.obs-toggle.is-on {
  opacity: 1;
  color: var(--accent);
  border-color: var(--accent);
}

.obs-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.obs-toggle.is-on .obs-dot {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 28%, transparent);
}

.obs-notes {
  position: fixed;
  inset: 0;
  pointer-events: none;
}

.obs-note {
  position: fixed;
  transform: translate(-50%, -140%);
  padding: 2px 7px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--ink) 88%, transparent);
  color: var(--bg);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.04em;
  white-space: nowrap;
  pointer-events: none;
}

.obs-note-enter-active,
.obs-note-leave-active {
  transition:
    opacity 220ms var(--ease-out),
    transform 220ms var(--ease-out);
}

.obs-note-enter-from,
.obs-note-leave-to {
  opacity: 0;
  transform: translate(-50%, -100%);
}

@media (prefers-reduced-motion: reduce) {
  .obs-note-enter-active,
  .obs-note-leave-active {
    transition: none;
  }
}
</style>

<style>
/*
 * 轨迹点与宿主：挂在 body 上，必须用非 scoped 样式。
 * 每 16ms 生成一个，380ms 后自己摘掉——衰减靠 CSS 动画，
 * 不占 JS 每帧预算。
 */
.obs-trail-host {
  position: fixed;
  inset: 0;
  z-index: calc(var(--z-nav) - 1);
  pointer-events: none;
}

.obs-trail {
  position: fixed;
  width: 5px;
  height: 5px;
  margin: -2.5px 0 0 -2.5px;
  border-radius: 50%;
  background: var(--accent);
  pointer-events: none;
  animation: obs-trail-fade 380ms linear forwards;
}

@keyframes obs-trail-fade {
  from {
    opacity: 0.55;
    transform: scale(1);
  }
  to {
    opacity: 0;
    transform: scale(0.2);
  }
}

@media (prefers-reduced-motion: reduce) {
  .obs-trail {
    display: none;
  }
}
</style>
