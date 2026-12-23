<script setup lang="ts">
/**
 * 格子地图 —— 地牢的地面、墙、楼梯，以及坐在上面的所有立绘。
 *
 * 【为什么用 DOM 不用 canvas】
 *   1. 立绘是 <img>，"像素形态"只要一条 image-rendering: pixelated，
 *      画到 canvas 上要自己处理缩放采样，反而麻烦。
 *   2. 受击、击破、名字牌这些用 CSS 写，改样式不用重新编译绘制代码。
 *   3. 每层只有 117 格，DOM 数量完全撑得住。
 *
 * 【为什么格子用绝对定位而不是 CSS Grid】
 *   立绘要"跨格"站立：脚在格子里，头可以伸到上面一格。
 *   Grid 会把子元素限制在格子里，绝对定位 + 百分比坐标才能让头露出去。
 */
import { computed } from 'vue'
import { cellPercent, onStair } from '@/lib/rhythm'
import type { Enemy, FloorDef, PlayerState } from '@/lib/rhythm/types'
import type { RhythmForm } from '@/lib/rhythm/art'
import RhythmStandee from './RhythmStandee.vue'

const props = defineProps<{
  floor: FloorDef
  player: PlayerState
  enemies: readonly Enemy[]
  cleared: readonly string[]
  form: RhythmForm
  /** 正在击破的敌人 id（null 表示没有） */
  breakingId: string | null
  /** 玩家面前的敌人 id（可攻击高亮） */
  targetId: string | null
  /** 节拍瞬间：地板微微呼应鼓点 */
  beatPulse?: boolean
}>()

const emit = defineEmits<{
  /** 点了某格：由页面决定这是移动还是攻击 */
  (e: 'cell', x: number, y: number): void
}>()

/** 把地图摊平成格子列表，省掉模板里的嵌套循环 */
interface Cell {
  x: number
  y: number
  wall: boolean
  stair: boolean
  alt: boolean
}

const cells = computed<Cell[]>(() => {
  const out: Cell[] = []
  for (let y = 0; y < props.floor.h; y += 1) {
    const row = props.floor.tiles[y] ?? ''
    for (let x = 0; x < props.floor.w; x += 1) {
      const ch = row[x] ?? '#'
      out.push({
        x,
        y,
        wall: ch === '#',
        stair: ch === 'S',
        // 棋盘格：相邻格明暗交错，才有"一块块石头铺地"的感觉
        alt: (x + y) % 2 === 0,
      })
    }
  }
  return out
})

/** 未被击破的敌人 */
const liveEnemies = computed(() => props.enemies.filter((e) => !props.cleared.includes(e.id)))

/** 玩家是否在楼梯上 */
const onStairNow = computed(() => onStair(props.player, props.floor))

/** 静态格子定位（地面/墙/楼梯永不移动） */
function place(x: number, y: number): Record<string, string> {
  return cellPercent(x, y, props.floor.w, props.floor.h)
}

/** 移动单位定位：全部走 GPU transform，平滑踩拍过渡且零布局重排 */
function placeMove(x: number, y: number, zIndex?: number): Record<string, string | number> {
  const style: Record<string, string | number> = {
    transform: `translate3d(${x * 100}%, ${y * 100}%, 0)`,
  }
  if (zIndex !== undefined) style.zIndex = zIndex
  return style
}

/**
 * 立绘的层级：越靠下越靠前。
 *
 * 【为什么按行排】
 *   立绘本身严格待在格子内（图片与格子等大），日常不会互相遮挡。
 *   但击破碎屑会飞出格子、受击脉冲会略微放大，越界时应该由下排压住上排，
 *   才符合"越靠下越靠前"的前后关系。
 *   按行号递增（每行 +2）同时保证同排之间顺序固定，不会因为重排闪烁。
 *   玩家的层由 .occupant--player 的行号再叠一层，永远在最上面。
 */
function rowZ(y: number): number {
  return 4 + y * 2
}

/** 点格子。墙不响应（点了也没意义） */
function clickCell(c: Cell): void {
  if (c.wall) return
  emit('cell', c.x, c.y)
}

/** 判断这格是不是玩家脚下（画脚下的光圈） */
function isPlayerCell(c: Cell): boolean {
  return c.x === props.player.x && c.y === props.player.y
}
/**
 * 判断这格离玩家只有一格，且能站——点这里是有意义的。
 * 墙/敌人会由点击后的逻辑拒绝，但视觉上还是要标出来"这里能点"。
 */
function isAdjacent(c: Cell): boolean {
  return Math.abs(c.x - props.player.x) + Math.abs(c.y - props.player.y) === 1
}

/** 楼梯的方向提示：只给一个大致方位，帮玩家找路 */
const stairDir = computed(() => {
  let sx = -1
  let sy = -1
  for (let y = 0; y < props.floor.h; y += 1) {
    const x = (props.floor.tiles[y] ?? '').indexOf('S')
    if (x >= 0) {
      sx = x
      sy = y
      break
    }
  }
  if (sx < 0) return ''
  const dx = sx - props.player.x
  const dy = sy - props.player.y
  const parts: string[] = []
  if (dy < 0) parts.push('上')
  else if (dy > 0) parts.push('下')
  if (dx < 0) parts.push('左')
  else if (dx > 0) parts.push('右')
  return parts.join('') || '脚下'
})
</script>

<template>
  <div
    class="board"
    :class="{ 'is-beat': beatPulse }"
    :style="{
      '--cols': floor.w,
      '--rows': floor.h,
      '--ratio': `${floor.w} / ${floor.h}`,
      '--ar': floor.w / floor.h,
    }"
    role="grid"
    :aria-label="`${floor.name} 地图`"
  >
    <!-- 地面与墙 -->
    <div
      v-for="c in cells"
      :key="`c${c.x}-${c.y}`"
      class="cell"
      :class="{
        'is-wall': c.wall,
        'is-stair': c.stair,
        'is-alt': c.alt && !c.wall,
        'is-adjacent': isAdjacent(c) && !c.wall,
        'is-under-player': isPlayerCell(c),
        'is-stair-here': c.stair && onStairNow,
      }"
      :style="place(c.x, c.y)"
      role="gridcell"
      @click="clickCell(c)"
    >
      <!-- 墙上的砖缝，两条细线就够了 -->
      <span v-if="c.wall" class="wall-brick" aria-hidden="true" />

      <!-- 楼梯：往下的台阶 + 光 -->
      <template v-if="c.stair">
        <span class="stair-glow" aria-hidden="true" />
        <span class="stair-steps" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </template>
    </div>

    <!-- 玩家脚下的一圈苔光 -->
    <span
      class="player-halo"
      :class="{ 'is-lit': onStairNow }"
      :style="placeMove(player.x, player.y)"
      aria-hidden="true"
    />

    <!-- 敌人 -->
    <div
      v-for="e in liveEnemies"
      :key="e.id"
      class="occupant"
      :style="placeMove(e.cx, e.cy, rowZ(e.cy))"
    >
      <RhythmStandee
        :slug="e.id"
        :label="e.label"
        :form="form"
        :breaking="breakingId === e.id"
        :marked="targetId === e.id"
        :attackable="targetId === e.id"
      />
    </div>

    <!-- 玩家（画在最上面） -->
    <div class="occupant occupant--player" :style="placeMove(player.x, player.y, 40 + player.y)">
      <RhythmStandee slug="player" label="你" :form="form" size="player" :marked="true" />
    </div>

    <!-- 玩家面朝方向的小箭头，站在名字牌上也看得见朝向 -->
    <span
      class="facing-mark"
      :class="`facing-mark--${player.facing}`"
      :style="placeMove(player.x, player.y)"
      aria-hidden="true"
    />

    <!-- 角落的行进提示 -->
    <p v-if="stairDir" class="board-hint">楼梯 {{ stairDir }}</p>
  </div>
</template>

<style scoped>
.board {
  position: relative;
  /*
   * 【为什么宽不写 100%】
   *   地图是 13:9，按宽度铺满时高度会撑出视口，最下面一行永远看不见。
   *   这里改成"宽度 = min(容器宽, 容器高 × 宽高比)"：
   *   横屏宽裕时由高度决定，窄屏时由宽度决定，两种情况都完整落在一屏里。
   *   100cqh 读的是 .board-wrap 的高度（那边声明了 container-type: size）。
   */
  width: min(100%, calc(100cqh * var(--ar)));
  aspect-ratio: var(--ratio);
  /* 深色石底，格子以外的边也算石头 */
  background: var(--rhythm-wall);
  border-radius: var(--r-input);
  /* 地牢是往下沉的，用内阴影把边缘压暗，像从井口看下去 */
  box-shadow:
    inset 0 0 0 2px var(--rhythm-wall-hi),
    inset 0 0 60px rgba(0, 0, 0, 0.8),
    0 0 0 1px rgba(0, 0, 0, 0.6);
  overflow: hidden;
  /* 立绘的头会伸到上一格，允许溢出到棋盘边缘外一点点更自然 */
  isolation: isolate;
}

/* ── 格子 ──────────────────────────────────────────────── */
.cell {
  position: absolute;
  width: calc(100% / var(--cols));
  height: calc(100% / var(--rows));
  display: grid;
  place-items: center;
  /*
   * 【为什么地板要有 1px 的独立描边】
   *   纯靠明暗交错，格子看起来像一整块布而不是石头；
   *   一条极淡的分隔线能立刻把"铺装"感做出来。
   *   用 inset box-shadow 而不是 border，border 会占布局，格子会互相挤。
   */
  box-shadow: inset 0 0 0 1px var(--rhythm-grid);
  background: var(--rhythm-floor);
  transition: background-color var(--t-fast) var(--ease-out);
}

.cell.is-alt {
  background: var(--rhythm-floor-alt);
}

/* 节拍落点：棋盘交错格轻轻亮一拍，带来节奏地牢的鼓点律动 */
.board.is-beat .cell.is-alt {
  background: color-mix(in srgb, var(--rhythm-floor-alt) 84%, var(--rhythm-torch) 16%);
}

/* 邻近格：淡淡的苔光，提示"这里可以走" */
.cell.is-adjacent {
  background: color-mix(in srgb, var(--rhythm-floor) 82%, var(--rhythm-moss) 18%);
  cursor: pointer;
}

.cell.is-adjacent:hover {
  background: color-mix(in srgb, var(--rhythm-floor) 64%, var(--rhythm-moss) 36%);
}

/* ── 墙：更有立体感的斜切地牢石块 ──────────────────────── */
.cell.is-wall {
  background: linear-gradient(
    155deg,
    color-mix(in srgb, var(--rhythm-wall-hi) 46%, var(--rhythm-wall)),
    var(--rhythm-wall) 58%,
    color-mix(in srgb, var(--bg) 52%, var(--rhythm-wall))
  );
  box-shadow:
    inset 0 2px 0 color-mix(in srgb, var(--rhythm-wall-hi) 72%, transparent),
    inset 0 -3px 0 rgba(0, 0, 0, 0.55),
    inset 1px 0 0 rgba(255, 255, 255, 0.05);
  cursor: default;
}

.wall-brick {
  width: 68%;
  height: 52%;
  border-radius: 3px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  border-bottom: 1px solid rgba(0, 0, 0, 0.42);
  background: rgba(0, 0, 0, 0.14);
}

/* ── 楼梯 ──────────────────────────────────────────────── */
.cell.is-stair {
  background: color-mix(in srgb, var(--rhythm-floor) 70%, var(--rhythm-torch) 30%);
  cursor: pointer;
}

.stair-glow {
  position: absolute;
  inset: -40%;
  border-radius: 50%;
  background: radial-gradient(circle, var(--rhythm-torch-soft), transparent 68%);
  animation: stair-breathe 2.6s var(--ease-in-out) infinite;
  pointer-events: none;
}

@keyframes stair-breathe {
  0%,
  100% {
    opacity: 0.55;
    transform: scale(0.94);
  }
  50% {
    opacity: 1;
    transform: scale(1.06);
  }
}

/* 三级台阶：越往下越窄，暗示"向下走" */
.stair-steps {
  position: relative;
  display: grid;
  gap: 2px;
  justify-items: center;
  width: 62%;
}

.stair-steps i {
  display: block;
  height: 3px;
  border-radius: 1px;
  background: var(--rhythm-torch);
  opacity: 0.85;
}

.stair-steps i:nth-child(1) {
  width: 100%;
}
.stair-steps i:nth-child(2) {
  width: 74%;
}
.stair-steps i:nth-child(3) {
  width: 48%;
}

/* ── 玩家脚下的光圈 ────────────────────────────────────── */
.player-halo {
  position: absolute;
  left: 0;
  top: 0;
  width: calc(100% / var(--cols));
  height: calc(100% / var(--rows));
  pointer-events: none;
  z-index: 2;
  will-change: transform;
  transition: transform 110ms cubic-bezier(0.22, 1, 0.36, 1);
}

.player-halo::after {
  content: '';
  position: absolute;
  inset: 8%;
  border-radius: 50%;
  background: radial-gradient(circle, var(--rhythm-moss-soft) 0%, transparent 72%);
  opacity: 0.95;
}

.player-halo.is-lit::after {
  background: radial-gradient(circle, var(--rhythm-torch-soft) 0%, transparent 72%);
  opacity: 1;
}

/* ── 占位容器：纯 GPU transform 走格过渡，踩拍顺滑不瞬移 ──── */
.occupant {
  position: absolute;
  left: 0;
  top: 0;
  width: calc(100% / var(--cols));
  height: calc(100% / var(--rows));
  z-index: 4;
  pointer-events: none;
  will-change: transform;
  transition: transform 110ms cubic-bezier(0.22, 1, 0.36, 1);
}

.occupant--player {
  z-index: 8;
}

/* ── 朝向小箭头 ────────────────────────────────────────── */
.facing-mark {
  position: absolute;
  left: 0;
  top: 0;
  width: calc(100% / var(--cols));
  height: calc(100% / var(--rows));
  z-index: 60;
  pointer-events: none;
  will-change: transform;
  transition: transform 110ms cubic-bezier(0.22, 1, 0.36, 1);
}

.facing-mark::after {
  content: '';
  position: absolute;
  width: 0;
  height: 0;
  border: 5px solid transparent;
  opacity: 0.9;
  filter: drop-shadow(0 0 4px var(--rhythm-moss));
}

.facing-mark--up::after {
  left: 50%;
  top: 2px;
  transform: translateX(-50%);
  border-bottom-color: var(--rhythm-moss);
  border-top-width: 0;
}

.facing-mark--down::after {
  left: 50%;
  bottom: 2px;
  transform: translateX(-50%);
  border-top-color: var(--rhythm-moss);
  border-bottom-width: 0;
}

.facing-mark--left::after {
  left: 2px;
  top: 50%;
  transform: translateY(-50%);
  border-right-color: var(--rhythm-moss);
  border-left-width: 0;
}

.facing-mark--right::after {
  right: 2px;
  top: 50%;
  transform: translateY(-50%);
  border-left-color: var(--rhythm-moss);
  border-right-width: 0;
}

/* ── 楼梯方向提示 ──────────────────────────────────────── */
.board-hint {
  position: absolute;
  right: 10px;
  bottom: 8px;
  padding: 2px 9px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--bg) 72%, transparent);
  border: 1px solid var(--rhythm-grid);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.05em;
  color: var(--rhythm-torch);
  pointer-events: none;
}

[data-motion='off'] .stair-glow {
  animation: none;
}

[data-motion='off'] .occupant,
[data-motion='off'] .player-halo,
[data-motion='off'] .facing-mark {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .stair-glow {
    animation: none;
  }

  .occupant,
  .player-halo,
  .facing-mark {
    transition: none;
  }
}
</style>
