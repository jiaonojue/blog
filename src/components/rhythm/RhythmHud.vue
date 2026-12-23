<script setup lang="ts">
/**
 * 节奏地牢 HUD —— 融入「回声记录」同人志磨砂胶囊体系的顶栏。
 *
 * 节拍条沿用 ref 直接写 CSS 变量 --p，每帧零 Vue 重渲染。
 */
import { ref } from 'vue'
import { Gamepad2, Grid2x2, LogOut, Moon, Palette, Pause, Sun, Volume2, VolumeX } from '@lucide/vue'
import { BPM_OPTIONS } from '@/lib/rhythm/clock'
import { COMBO_LABEL, comboLevel } from '@/lib/rhythm/combo'
import type { RhythmForm } from '@/lib/rhythm/art'
import { resolvedTheme, settings } from '@/composables/useSettings'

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
  judgment?: { text: string; kind: 'perfect' | 'good' | 'miss'; seq: number } | null
}>()

const emit = defineEmits<{
  (e: 'toggle-form'): void
  (e: 'toggle-mute'): void
  (e: 'toggle-pure'): void
  (e: 'set-bpm', bpm: number): void
  (e: 'pause'): void
  (e: 'exit'): void
}>()

const barEl = ref<HTMLElement | null>(null)

function setPhase(p: number): void {
  const el = barEl.value
  if (!el) return
  el.style.setProperty('--p', p.toFixed(4))
  const idx = Math.min(3, Math.floor(p * 4))
  const pads = el.querySelectorAll<HTMLElement>('.beat-pad')
  pads.forEach((pad, i) => {
    pad.classList.toggle('is-on', i === idx)
  })
}

function toggleSiteTheme(): void {
  settings.value.theme = resolvedTheme.value === 'neon' ? 'daylight' : 'neon'
}

defineExpose({ setPhase })

const level = () => comboLevel(props.combo)
</script>

<template>
  <header class="hud">
    <!-- 左：楼层章节号（与站内同人志章节排版同源） -->
    <div class="hud-side hud-side--left">
      <p class="hud-kicker">
        {{ floorNo > lastFloor ? `chapter ${floorNo} · ∞` : `chapter ${floorNo} / ${lastFloor}` }}
      </p>
      <div class="hud-title-row">
        <p class="hud-floor">{{ floorName }}</p>
        <span class="hud-count">
          <b>{{ cleared }}</b>
          <span class="hud-slash">/</span>
          {{ total }}
        </span>
      </div>
    </div>

    <!-- 中：樱粉节拍条 + 连击 -->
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
          <template v-else>严判 · 踩准拍点</template>
        </span>
        <span
          v-if="judgment"
          :key="judgment.seq"
          class="hud-judge"
          :class="`is-${judgment.kind}`"
          role="status"
          aria-live="polite"
        >
          {{ judgment.text }}
        </span>
        <span class="hud-best">最高 {{ best }}</span>
        <span class="hud-bpm">{{ bpm }} BPM</span>
      </div>
    </div>

    <!-- 右：与主站一致的胶囊控件组 -->
    <div class="hud-side hud-side--right">
      <div class="hud-buttons">
        <button
          type="button"
          class="hud-pill"
          :title="form === 'illust' ? '切换到像素立牌' : '切换到插画立牌'"
          @click="emit('toggle-form')"
        >
          <Palette v-if="form === 'illust'" :size="13" />
          <Grid2x2 v-else :size="13" />
          <span>{{ form === 'illust' ? '插画' : '像素' }}</span>
        </button>

        <button
          type="button"
          class="hud-pill"
          :class="{ 'is-on': pureGame }"
          :title="pureGame ? '纯玩已开：击破不跳转' : '开启纯玩：击破后留在地牢'"
          :aria-pressed="pureGame"
          @click="emit('toggle-pure')"
        >
          <Gamepad2 :size="13" />
          <span>纯玩</span>
        </button>

        <button
          type="button"
          class="hud-ico"
          :title="muted ? '取消静音（M）' : '静音（M）'"
          :aria-pressed="muted"
          @click="emit('toggle-mute')"
        >
          <VolumeX v-if="muted" :size="14" />
          <Volume2 v-else :size="14" />
        </button>

        <button
          type="button"
          class="hud-ico"
          :title="resolvedTheme === 'neon' ? '切换到日间暖纸主题' : '切换到夜间霓虹主题'"
          @click="toggleSiteTheme"
        >
          <Sun v-if="resolvedTheme === 'neon'" :size="14" />
          <Moon v-else :size="14" />
        </button>

        <button type="button" class="hud-ico" title="暂停（Esc）" @click="emit('pause')">
          <Pause :size="14" />
        </button>

        <button
          type="button"
          class="hud-ico hud-ico--exit"
          title="离开返回主站"
          @click="emit('exit')"
        >
          <LogOut :size="14" />
        </button>
      </div>

      <!-- BPM 胶囊分段切换（与摸鱼页签同款样式） -->
      <div class="hud-bpm-seg" role="group" aria-label="节拍速度">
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
  </header>
</template>

<style scoped>
.hud {
  display: grid;
  grid-template-columns: minmax(170px, 1fr) minmax(220px, 1.45fr) minmax(240px, 1.15fr);
  gap: 16px;
  align-items: center;
  padding: 11px 16px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 84%, transparent);
  backdrop-filter: blur(12px) saturate(1.3);
  -webkit-backdrop-filter: blur(12px) saturate(1.3);
  box-shadow: var(--shadow);
}

/* ── 左 ────────────────────────────────────────────────── */
.hud-kicker {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--accent);
}

.hud-title-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-top: 2px;
}

.hud-floor {
  font-family: var(--font-display);
  font-size: 17px;
  line-height: 1.25;
  color: var(--ink);
}

.hud-count {
  padding: 1px 7px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg-soft) 85%, transparent);
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
}

.hud-count b {
  color: var(--accent);
  font-size: 11.5px;
}

.hud-slash {
  margin: 0 2px;
  opacity: 0.5;
}

/* ── 中 ────────────────────────────────────────────────── */
.hud-center {
  display: grid;
  gap: 7px;
}

.beat-bar {
  position: relative;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
  height: 10px;
  --p: 0;
}

.beat-fill {
  position: absolute;
  left: 0;
  bottom: -4px;
  height: 2px;
  width: calc(var(--p) * 100%);
  background: var(--accent);
  opacity: 0.55;
  border-radius: var(--r-pill);
}

.beat-pad {
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--bg-soft) 90%, var(--line));
  border: 1px solid var(--line);
  transition: background-color 80ms linear;
}

.beat-pad.is-on {
  background: var(--accent);
  border-color: var(--accent);
  box-shadow: 0 0 10px color-mix(in srgb, var(--accent) 45%, transparent);
}

.hud-stats {
  display: flex;
  align-items: baseline;
  gap: 12px;
  padding-top: 2px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
}

.combo {
  font-family: var(--font-quote);
  letter-spacing: 0.04em;
}

.combo b {
  margin-right: 4px;
  font-family: var(--font-mono);
  font-size: 17px;
  color: var(--ink);
}

.combo--1 b {
  color: var(--local-ink);
}
.combo--2 b {
  color: var(--accent);
}
.combo--3 b {
  color: var(--stamp-ink);
  text-shadow: 0 0 12px color-mix(in srgb, var(--accent) 45%, transparent);
}

.combo-label {
  margin-left: 2px;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.1em;
}

.hud-judge {
  padding: 1px 8px;
  border-radius: var(--r-pill);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  animation: judge-pop 0.22s var(--ease-out);
}

.hud-judge.is-perfect {
  background: color-mix(in srgb, var(--accent) 18%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 55%, transparent);
  color: var(--accent);
}

.hud-judge.is-good {
  background: color-mix(in srgb, var(--local-ink) 16%, transparent);
  border: 1px solid color-mix(in srgb, var(--local-ink) 45%, transparent);
  color: var(--local-ink);
}

.hud-judge.is-miss {
  background: color-mix(in srgb, var(--stamp-ink) 18%, transparent);
  border: 1px solid color-mix(in srgb, var(--stamp-ink) 55%, transparent);
  color: var(--stamp-ink);
}

@keyframes judge-pop {
  from {
    opacity: 0;
    transform: translateY(3px) scale(0.92);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.hud-best {
  margin-left: auto;
}

/* ── 右 ────────────────────────────────────────────────── */
.hud-side--right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}

.hud-buttons {
  display: flex;
  align-items: center;
  gap: 5px;
}

.hud-pill,
.hud-ico {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg-soft) 84%, transparent);
  color: var(--ink-soft);
  font-size: 11.5px;
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.hud-pill {
  padding: 0 10px;
}

.hud-ico {
  width: 28px;
}

.hud-pill:hover,
.hud-ico:hover {
  border-color: var(--accent);
  color: var(--ink);
}

.hud-pill.is-on {
  border-color: var(--local-ink);
  background: var(--local-soft);
  color: var(--local-ink);
}

.hud-ico--exit:hover {
  border-color: var(--stamp-ink);
  color: var(--stamp-ink);
}

.hud-bpm-seg {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg-soft) 85%, transparent);
}

.bpm-chip {
  padding: 2px 9px;
  border-radius: var(--r-pill);
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.bpm-chip:hover {
  color: var(--ink);
}

.bpm-chip.is-on {
  background: var(--accent);
  color: var(--accent-ink);
}

@media (max-width: 1040px) {
  .hud {
    grid-template-columns: 1fr auto;
  }

  .hud-center {
    grid-column: 1 / -1;
    order: 3;
  }
}
</style>
