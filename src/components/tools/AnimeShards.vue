<script setup lang="ts">
/**
 * 碎片模式 —— 彩蛋，不是默认 UI。
 *
 * 番剧条目变成一屏浮动的封面碎片，鼠标靠近会被推开，按住拖拽能整个散开。
 * 它只做"看我的收藏"这件事的唯一目的：好看。所有粒子都从同一份 rows 来，
 * 不带筛选、不带排序，关掉就回到正常视图。
 *
 * 【性能】
 *   粒子用命令式 style 写入，不走响应式；每帧只更新有速度的那几个。
 *   静止的粒子完全不碰 DOM。
 */
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { motionEnabled } from '@/composables/useSettings'
import { mediaOf, mediumColor, withBase, type AnimeRow } from '@/composables/useAnimeLibrary'

const props = defineProps<{ rows: AnimeRow[] }>()
const emit = defineEmits<{ open: [row: AnimeRow] }>()

interface Particle {
  el: HTMLElement
  row: AnimeRow
  x: number
  y: number
  vx: number
  vy: number
  homeX: number
  homeY: number
  size: number
  phase: number
}

const host = ref<HTMLElement | null>(null)
let particles: Particle[] = []
let tickTimer = 0
let pointer = { x: -9999, y: -9999, down: false, dragged: false }
let w = 0
let h = 0

const REPEL_RADIUS = 110
const DRAG_RADIUS = 220
const FRICTION = 0.94
const HOME_PULL = 0.012
const DRAG_PUSH = 1.4

function measure(): void {
  if (!host.value) return
  const r = host.value.getBoundingClientRect()
  w = r.width
  h = r.height
}

function build(): void {
  if (!host.value) return
  measure()
  host.value.innerHTML = ''
  particles = []

  const list = props.rows.filter((r) => r.cover).slice(0, 90)
  list.forEach((row, i) => {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'shard'
    el.title = row.name
    el.setAttribute('aria-label', `查看 ${row.name} 的详情`)

    const img = document.createElement('img')
    img.src = withBase(row.cover ?? '')
    img.alt = ''
    img.loading = 'lazy'
    img.decoding = 'async'
    img.referrerPolicy = 'no-referrer'
    el.appendChild(img)

    const m = mediaOf(row.status)[0]
    if (m) {
      const edge = document.createElement('span')
      edge.className = 'shard-edge'
      edge.style.background = mediumColor(m)
      el.appendChild(edge)
    }

    // 初始位置：用确定性的伪随机散开，避免每次挂载整屏重排
    const px = ((i * 73) % 100) / 100
    const py = ((i * 137) % 100) / 100
    const size = 34 + ((i * 29) % 22)
    el.style.setProperty('--shard-size', `${size}px`)
    const x = px * Math.max(1, w - size)
    const y = py * Math.max(1, h - size)

    el.addEventListener('click', () => {
      // 拖拽之后的那一下 click 不应该打开详情
      if (pointer.dragged) return
      emit('open', row)
    })

    host.value!.appendChild(el)
    particles.push({ el, row, x, y, vx: 0, vy: 0, homeX: x, homeY: y, size, phase: i * 0.7 })
  })

  render()
}

function render(): void {
  for (const p of particles) {
    p.el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`
  }
}

function tick(): void {
  const radius = pointer.down ? DRAG_RADIUS : REPEL_RADIUS
  const push = pointer.down ? DRAG_PUSH : 0.7

  for (const p of particles) {
    // 靠近指针：被推开
    const dx = p.x + p.size / 2 - pointer.x
    const dy = p.y + p.size / 2 - pointer.y
    const dist = Math.hypot(dx, dy)
    if (dist < radius && dist > 0.1) {
      const force = (1 - dist / radius) * push
      p.vx += (dx / dist) * force
      p.vy += (dy / dist) * force
    }

    // 往原位回弹
    p.vx += (p.homeX - p.x) * HOME_PULL
    p.vy += (p.homeY - p.y) * HOME_PULL

    // 静止时加一点极慢的漂浮，让整屏像水中悬着
    if (motionEnabled.value && Math.abs(p.vx) < 0.02 && Math.abs(p.vy) < 0.02) {
      p.phase += 0.01
      p.vy += Math.sin(p.phase) * 0.006
    }

    p.vx *= FRICTION
    p.vy *= FRICTION
    p.x += p.vx
    p.y += p.vy

    // 边界：撞到边就软弹回来
    if (p.x < 0) {
      p.x = 0
      p.vx *= -0.5
    } else if (p.x > w - p.size) {
      p.x = w - p.size
      p.vx *= -0.5
    }
    if (p.y < 0) {
      p.y = 0
      p.vy *= -0.5
    } else if (p.y > h - p.size) {
      p.y = h - p.size
      p.vy *= -0.5
    }

    p.el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`
  }

  // 一直跑：有慢漂浮在，粒子不完全静止
  tickTimer = window.setTimeout(tick, 16)
}

function onMove(e: PointerEvent): void {
  if (!host.value) return
  const r = host.value.getBoundingClientRect()
  pointer.x = e.clientX - r.left
  pointer.y = e.clientY - r.top
  if (pointer.down) pointer.dragged = true
}

function onDown(): void {
  pointer.down = true
  pointer.dragged = false
}

function onUp(): void {
  pointer.down = false
  // 让 click 事件先读到 dragged，再清掉
  window.setTimeout(() => {
    pointer.dragged = false
  }, 0)
}

function stop(): void {
  window.clearTimeout(tickTimer)
  tickTimer = 0
}

function start(): void {
  stop()
  build()
  tickTimer = window.setTimeout(tick, 16)
}

watch(
  () => props.rows,
  () => start(),
)

onMounted(() => {
  start()
  window.addEventListener('resize', measure)
})

onUnmounted(() => {
  stop()
  window.removeEventListener('resize', measure)
})
</script>

<template>
  <div
    ref="host"
    class="shard-field"
    aria-label="碎片模式：拖动鼠标散开我的收藏"
    @pointermove="onMove"
    @pointerdown="onDown"
    @pointerup="onUp"
    @pointerleave="onUp"
    @pointercancel="onUp"
  />
</template>

<style scoped>
.shard-field {
  position: relative;
  height: 460px;
  border-radius: var(--r-card);
  border: 1px dashed var(--line);
  background:
    radial-gradient(circle at 30% 30%, var(--accent-soft), transparent 55%),
    radial-gradient(circle at 75% 70%, var(--bg-soft), transparent 50%);
  overflow: hidden;
  touch-action: none;
  cursor: grab;
}

.shard-field:active {
  cursor: grabbing;
}

/* 粒子由脚本创建，scoped 样式要用 :deep() 才命中 */
.shard-field :deep(.shard) {
  position: absolute;
  top: 0;
  left: 0;
  width: var(--shard-size, 46px);
  height: calc(var(--shard-size, 46px) * 1.35);
  padding: 0;
  border-radius: 6px;
  overflow: hidden;
  box-shadow: 0 3px 10px rgb(0 0 0 / 18%);
  will-change: transform;
}

.shard-field :deep(.shard img) {
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
}

.shard-field :deep(.shard-edge) {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
}

.shard-field :deep(.shard:hover) {
  z-index: 2;
  filter: brightness(1.12);
}
</style>
