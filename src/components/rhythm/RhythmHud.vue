<script setup lang="ts">
/**
 * 地牢 HUD —— 楼层、进度、连击、节拍条，以及几个开关。
 *
 * 【为什么节拍条用 ref 直接改 CSS 变量，而不绑一个响应式 phase】
 *   节拍进度每帧都在变。如果做成 ref，Vue 每秒要重渲染 60 次这个组件，
 *   连带里面的数字、按钮都跟着 diff 一遍——纯属浪费。
 *   直接 setProperty('--p', ...) 只让浏览器重算一个变量，代价小得多。
 */
import { ref } from 'vue'
import { BPM_OPTIONS } from '@/lib/rhythm/clock'
import { COMBO_LABEL, comboLevel } from '@/lib/rhythm/combo'
import type { RhythmForm } from '@/lib/rhythm/art'

const props = defineProps<{
  floorName: string
  floorNo: number
  lastFloor: number
  cleared: number
  total: number
  combo: number
  best: number
  form: RhythmForm
  bpm: number
  muted: boolean
  pureGame: boolean
}>()

const emit = defineEmits<{
  (e: 'toggle-form'): void
  (e: 'toggle-mute'): void
  (e: 'toggle-pure'): void
  (e: 'set-bpm', bpm: number): void
  (e: 'pause'): void
  (e: 'exit'): void
}>()

/**
 * 节拍条的根元素，外面拿它设 --p。
 * 【为什么用 active index 而不是纯 CSS 算】
 *   CSS 里 calc 出不支持自定义属性的逐块比较（没有 clamp 里的三参用法），
 *   与其猜浏览器支持，不如这边算一次 setAttribute。四块而已，成本极低。
 */
const barEl = ref<HTMLElement | null>(null)

/** 给外层的节拍驱动用：把 0~1 的进度写进 CSS 变量 + 点亮对应垫子 */
function setPhase(p: number): void {
  const el = barEl.value
  if (!el) return
  el.style.setProperty('--p', p.toFixed(4))
  // 四块垫子，当前落在哪一块就点亮它
  const idx = Math.min(3, Math.floor(p * 4))
  const pads = el.querySelectorAll<HTMLElement>('.beat-pad')
  pads.forEach((pad, i) => {
    pad.classList.toggle('is-on', i === idx)
  })
}

defineExpose({ setPhase })

const level = () => comboLevel(props.combo)
</script>

<template>
  <div class="hud">
    <!-- 左：楼层 -->
    <div class="hud-side hud-side--left">
      <p class="hud-kicker">
        {{ floorNo > lastFloor ? `floor ${floorNo} · ∞` : `floor ${floorNo} / ${lastFloor}` }}
      </p>
      <p class="hud-floor">{{ floorName }}</p>
      <p class="hud-count">
        已击破
        <b>{{ cleared }}</b>
        <span class="hud-slash">/</span>
        {{ total }}
      </p>
    </div>

    <!-- 中：节拍条 + 连击 -->
    <div class="hud-center">
      <div ref="barEl" class="beat-bar" aria-hidden="true">
        <span class="beat-fill" />
        <span class="beat-pad" />
        <span class="beat-pad" />
        <span class="beat-pad" />
        <span class="beat-pad" />
      </div>

      <div class="hud-stats">
        <span class="combo" :class="`combo--${level()}`">
          <template v-if="combo > 0">
            <b>{{ combo }}</b>
            <span class="combo-label">{{ COMBO_LABEL[level()] }}</span>
          </template>
          <template v-else>踩在拍上</template>
        </span>
        <span class="hud-best">最高 {{ best }}</span>
        <span class="hud-bpm">{{ bpm }} BPM</span>
      </div>
    </div>

    <!-- 右：开关 -->
    <div class="hud-side hud-side--right">
      <div class="hud-buttons">
        <button
          type="button"
          class="hud-btn hud-btn--wide"
          :title="form === 'illust' ? '切换到像素立绘' : '切换到插画立绘'"
          @click="emit('toggle-form')"
        >
          {{ form === 'illust' ? '插画' : '像素' }}
        </button>

        <button
          type="button"
          class="hud-btn hud-btn--wide"
          :class="{ 'is-on': pureGame }"
          :title="pureGame ? '纯游戏已开启：击破后留在地牢' : '开启纯游戏：击破后不跳转'"
          :aria-pressed="pureGame"
          @click="emit('toggle-pure')"
        >
          纯玩
        </button>

        <button
          type="button"
          class="hud-btn"
          :title="muted ? '取消静音（M）' : '静音（M）'"
          :aria-pressed="muted"
          @click="emit('toggle-mute')"
        >
          {{ muted ? '静' : '响' }}
        </button>

        <button type="button" class="hud-btn" title="暂停（Esc）" @click="emit('pause')">停</button>

        <button type="button" class="hud-btn hud-btn--exit" title="离开地牢" @click="emit('exit')">
          离
        </button>
      </div>

      <!-- BPM：三档直接摆在 HUD 上，比塞进设置面板少两次点击 -->
      <div class="hud-bpm-row" role="group" aria-label="节拍速度">
        <button
          v-for="b in BPM_OPTIONS"
          :key="b"
          type="button"
          class="bpm-chip"
          :class="{ 'is-on': b === bpm }"
          @click="emit('set-bpm', b)"
        >
          {{ b }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.hud {
  display: grid;
  grid-template-columns: minmax(150px, 1fr) minmax(220px, 1.6fr) minmax(150px, 1fr);
  gap: 18px;
  align-items: start;
  padding: 12px 16px 14px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 82%, transparent);
  backdrop-filter: blur(6px);
}

/* ── 左 ────────────────────────────────────────────────── */
.hud-kicker {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ink-soft);
}

.hud-floor {
  margin-top: 2px;
  font-family: var(--font-display);
  font-size: 16px;
  color: var(--ink);
}

.hud-count {
  margin-top: 4px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
}

.hud-count b {
  color: var(--rhythm-torch);
  font-size: 13px;
}

.hud-slash {
  margin: 0 2px;
  opacity: 0.5;
}

/* ── 中 ────────────────────────────────────────────────── */
.hud-center {
  display: grid;
  gap: 8px;
}

.beat-bar {
  position: relative;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 5px;
  height: 12px;
  --p: 0;
}

/* 一条随拍填充的底线：让"离下一拍还有多久"看得见 */
.beat-fill {
  position: absolute;
  left: 0;
  bottom: 0;
  height: 2px;
  width: calc(var(--p) * 100%);
  background: var(--rhythm-torch);
  opacity: 0.55;
  border-radius: 1px;
}

.beat-pad {
  border-radius: 3px;
  background: var(--rhythm-grid);
  box-shadow: inset 0 0 0 1px var(--line);
  transition: background-color 90ms linear;
}

/*
 * 当前拍所在的那一块垫子点亮，其余压暗。
 * 切换由 setPhase() 直接切 class，硬切不做渐变——
 * 打拍子要的是"顿"感，渐变会拖成一根加载条。
 */
.beat-pad.is-on {
  background: var(--rhythm-torch);
  box-shadow: inset 0 0 0 1px var(--rhythm-torch);
}

.hud-stats {
  display: flex;
  align-items: baseline;
  gap: 12px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
}

.combo {
  letter-spacing: 0.08em;
}

.combo b {
  margin-right: 4px;
  font-size: 18px;
  color: var(--ink);
}

/* 连击等级越高，颜色越"烫" */
.combo--1 b {
  color: var(--rhythm-moss);
}
.combo--2 b {
  color: var(--rhythm-torch);
}
.combo--3 b {
  color: var(--accent);
}

.combo--3 b {
  text-shadow: 0 0 12px var(--rhythm-torch);
}

.combo-label {
  margin-left: 2px;
  font-size: 10px;
  letter-spacing: 0.14em;
}

.hud-best {
  margin-left: auto;
}

/* ── 右 ────────────────────────────────────────────────── */
.hud-side--right {
  display: grid;
  justify-items: end;
  gap: 6px;
}

.hud-buttons {
  display: flex;
  gap: 5px;
}

.hud-btn {
  display: grid;
  place-items: center;
  min-width: 30px;
  height: 26px;
  padding: 0 6px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.hud-btn:hover {
  border-color: var(--rhythm-moss);
  color: var(--ink);
}

.hud-btn.is-on {
  border-color: var(--rhythm-moss);
  color: var(--rhythm-moss);
}

.hud-btn--wide {
  min-width: 46px;
}

.hud-btn--exit:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.hud-bpm-row {
  display: flex;
  gap: 4px;
}

.bpm-chip {
  padding: 1px 7px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink-soft);
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.bpm-chip.is-on {
  border-color: var(--rhythm-torch);
  color: var(--rhythm-torch);
}

@media (max-width: 1000px) {
  .hud {
    grid-template-columns: 1fr 1fr;
  }

  .hud-center {
    grid-column: 1 / -1;
    order: -1;
  }
}
</style>
