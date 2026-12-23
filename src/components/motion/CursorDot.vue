<script setup lang="ts">
/**
 * 自定义光标 —— 小圆点 + 延迟跟随的外环 + 语义图标。
 *
 * 【语义化】
 *   不再"可点就放大"。读 data-cursor 属性决定外环长什么样：
 *     复制按钮 → 双页图标，工具卡片 → 放大镜，外链 → 箭头出门，代码块 → I 型。
 *   没标属性的元素退回原来的通用判断（链接/按钮放大）。
 *
 * 【手感】
 *   外环的跟随系数从全站统一的 useMotion 里取（按帧长归一），
 *   和跟随提示、磁吸按钮是同一套动力学——掉帧也不会突然跳。
 *
 * 【降级】
 *   触屏 / 动效关闭时不挂载（由 App.vue 的 v-if 控制）。
 */
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { CURSOR_BASE, damp, subscribeFrame } from '@/composables/useMotion'
import { readCursorKind, CURSOR_GLYPH, type CursorKind } from '@/composables/useCursorSemantics'

const dot = ref<HTMLDivElement | null>(null)
const ring = ref<HTMLDivElement | null>(null)

let rx = -100
let ry = -100
let tx = -100
let ty = -100
let frame: ReturnType<typeof subscribeFrame> | null = null

const kind = ref<CursorKind>('default')
/** 有语义图标时外环收成一个徽章，不再"放大成一个圈" */
const glyph = computed(() => (kind.value === 'default' ? '' : (CURSOR_GLYPH[kind.value] ?? '')))
const isBadge = computed(() => glyph.value !== '')
const isHot = computed(() => kind.value === 'pointer')

function onMove(e: PointerEvent) {
  tx = e.clientX
  ty = e.clientY
  if (dot.value) {
    dot.value.style.transform = `translate3d(${tx - 4}px, ${ty - 4}px, 0)`
  }
  kind.value = readCursorKind(e.target as Element | null)
  frame?.wake()
}

/** 追上目标就停帧，鼠标静止时不再每帧空转 */
function tick(_now: number, dt: number): boolean {
  rx = damp(rx, tx, dt, CURSOR_BASE)
  ry = damp(ry, ty, dt, CURSOR_BASE)
  if (ring.value) {
    // 徽章固定大小居中；普通状态跟随并轻微放大（透明度由 CSS 类过渡接管，避免与内联 style 打架）
    const size = isBadge.value ? 26 : 24
    const s = isBadge.value ? 1 : isHot.value ? 1.55 : 1
    ring.value.style.transform = `translate3d(${rx - size / 2}px, ${ry - size / 2}px, 0) scale(${s})`
  }
  return !(Math.abs(rx - tx) < 0.25 && Math.abs(ry - ty) < 0.25)
}

function onClick(e: PointerEvent) {
  const pulse = document.createElement('span')
  pulse.className = 'cursor-pulse'
  pulse.style.left = `${e.clientX}px`
  pulse.style.top = `${e.clientY}px`
  document.body.appendChild(pulse)
  window.setTimeout(() => pulse.remove(), 520)
}

onMounted(() => {
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
  document.documentElement.classList.add('has-custom-cursor')
  window.addEventListener('pointermove', onMove, { passive: true })
  window.addEventListener('pointerdown', onClick, { passive: true })
  frame = subscribeFrame(tick)
})

onUnmounted(() => {
  document.documentElement.classList.remove('has-custom-cursor')
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerdown', onClick)
  frame?.stop()
})
</script>

<template>
  <div ref="dot" class="cursor-dot no-print" :class="{ 'is-hidden': isBadge }" aria-hidden="true" />
  <div
    ref="ring"
    class="cursor-ring no-print"
    :class="{ 'is-badge': isBadge, 'is-hot': isHot }"
    aria-hidden="true"
  >
    <svg v-if="isBadge" viewBox="0 0 24 24" class="cursor-glyph" v-html="glyph" />
  </div>
</template>

<style scoped>
.cursor-dot,
.cursor-ring {
  position: fixed;
  top: 0;
  left: 0;
  pointer-events: none;
  will-change: transform;
}

.cursor-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  z-index: calc(var(--z-cursor) + 1);
  background: var(--accent);
  transition: opacity var(--t-fast) var(--ease-out);
}

/* 换成语义徽章时小点让位，避免徽章中心多一颗粉点 */
.cursor-dot.is-hidden {
  opacity: 0;
}

.cursor-ring {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  z-index: var(--z-cursor);
  border: 1.5px solid var(--accent);
  opacity: 0.4;
  transition:
    opacity var(--t-fast) var(--ease-out),
    border-radius var(--t-fast) var(--ease-spring),
    background-color var(--t-fast) var(--ease-out);
}

.cursor-ring.is-hot {
  opacity: 0.78;
}

/* 语义徽章：实心小牌 + 图标，光标一进可复制/可放大的地方就换牌 */
.cursor-ring.is-badge {
  opacity: 0.96;
  border-radius: 8px;
  background: var(--accent);
  border-color: var(--accent);
}

.cursor-ring.is-badge ~ .cursor-dot {
  opacity: 0;
}

.cursor-glyph {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: var(--accent-ink);
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/*
 * 系统光标隐藏（但输入框保留，否则打字看不见插入点）
 *
 * 【整条选择器都要放进 :global()】
 *   Vue 的 scoped 编译只保留 :global() 括号里的那一段，括号外的部分会被丢掉。
 *   写成 `:global(.has-custom-cursor) a` 的话，产物会塌缩成裸的 `.has-custom-cursor`，
 *   `a` / `button` 这些后缀就没了——规则等于没写。
 */
:global(.has-custom-cursor),
:global(.has-custom-cursor a),
:global(.has-custom-cursor button) {
  cursor: none;
}

:global(.has-custom-cursor input),
:global(.has-custom-cursor textarea) {
  cursor: text;
}

/* 自定义光标开着时，语义元素也不显示系统光标 */
:global(.has-custom-cursor [data-cursor]) {
  cursor: none;
}

/*
 * 原生全屏（requestFullscreen）会把目标元素抬进浏览器 Top Layer，
 * 挂在 App 外壳里的 .cursor-dot / .cursor-ring 会被挡在全屏层底下；
 * 必须在全屏态下自动恢复系统原生光标，否则查谱/阅读全屏会“找不到鼠标”。
 */
:global(:fullscreen),
:global(:fullscreen *) {
  cursor: auto !important;
}

:global(:fullscreen a),
:global(:fullscreen button),
:global(:fullscreen [role='button']),
:global(:fullscreen select),
:global(:fullscreen label) {
  cursor: pointer !important;
}

:global(:fullscreen input),
:global(:fullscreen textarea) {
  cursor: text !important;
}
</style>

<style>
/* 点击扩散反馈：用普通 style 块因为要挂到 body 上 */
.cursor-pulse {
  position: fixed;
  z-index: var(--z-cursor);
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  border-radius: 50%;
  border: 1.5px solid var(--accent);
  pointer-events: none;
  animation: cursor-pulse 520ms var(--ease-out) forwards;
}

@keyframes cursor-pulse {
  from {
    transform: scale(0.6);
    opacity: 0.8;
  }
  to {
    transform: scale(3.4);
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cursor-pulse {
    display: none;
  }
}

/* 动效关闭时连点击扩散也不播 */
[data-motion='off'] .cursor-pulse {
  display: none;
}
</style>
