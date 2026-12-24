<script setup lang="ts">
/**
 * 轻量内嵌日语朗读与跟读控制条（严格等待用户点击/按键触发，永不自动播音）。
 *
 * 支持：
 *   · 原声优先（蔚蓝档案 vo）→ 本机 VOICEVOX → 浏览器日语 TTS
 *   · 4 档变速循环（0.6x / 0.8x / 1.0x / 1.25x）
 *   · 单句循环跟读（含静默间隔）
 *   · 一键展开整句文节/语法拆解
 */
import { computed } from 'vue'
import { Layers, Repeat, Square, Volume2 } from '@lucide/vue'
import { jpSettings } from '@/composables/jp/useJpDb'
import { useJpSpeech } from '@/composables/jp/useJpSpeech'
import type { JpAtmosphere } from '@/types/jp'

const props = withDefaults(
  defineProps<{
    text: string
    voUrl?: string
    hasAnnotation?: boolean
    atmosphere?: JpAtmosphere
    compact?: boolean
  }>(),
  {
    voUrl: '',
    hasAnnotation: false,
    atmosphere: 'terra',
    compact: false,
  },
)

const emit = defineEmits<{
  'open-syntax': []
}>()

const speech = useJpSpeech()

const rateLabel = computed(() => `${jpSettings.speechRate}x`)

function onSpeakClick(): void {
  if (speech.isSpeaking.value && speech.activeMode.value === 'sentence') {
    speech.stop()
  } else {
    void speech.speakSentence(props.text, props.voUrl || undefined, false)
  }
}

function onLoopClick(): void {
  speech.toggleLoop(props.text, props.voUrl || undefined)
}
</script>

<template>
  <div
    class="jp-speech-bar"
    :class="{ 'is-compact': compact }"
    :data-jp-atmosphere="atmosphere"
    @click.stop
  >
    <button
      type="button"
      class="sp-btn"
      :class="{ active: speech.isSpeaking.value && speech.activeMode.value === 'sentence' }"
      :title="voUrl ? '播放官方日配原声（快捷键 R）' : '朗读整句日文（快捷键 R）'"
      @click="onSpeakClick"
    >
      <Square v-if="speech.isSpeaking.value && speech.activeMode.value === 'sentence'" :size="11" />
      <Volume2 v-else :size="12" />
      <span>{{ voUrl ? '原声' : '读句' }}</span>
    </button>

    <button
      type="button"
      class="sp-btn is-mono"
      title="切换朗读语速（0.6x / 0.8x / 1.0x / 1.25x）"
      @click="speech.cycleSpeechRate()"
    >
      {{ rateLabel }}
    </button>

    <button
      type="button"
      class="sp-btn"
      :class="{ active: speech.looping.value }"
      title="单句循环跟读（每遍停顿 2 秒）"
      @click="onLoopClick"
    >
      <Repeat :size="11" />
      <span v-if="!compact">复读</span>
    </button>

    <button
      v-if="hasAnnotation"
      type="button"
      class="sp-btn"
      title="展开整句文节与语法拆解"
      @click="emit('open-syntax')"
    >
      <Layers :size="11" />
      <span v-if="!compact">句法</span>
    </button>
  </div>
</template>

<style scoped>
.jp-speech-bar {
  --jp-accent: var(--accent);
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.jp-speech-bar[data-jp-atmosphere='kivotos'] {
  --jp-accent: var(--bms-lane-2, #38bdf8);
}

.jp-speech-bar[data-jp-atmosphere='terra'] {
  --jp-accent: var(--bms-bpm, #f59e0b);
}

.sp-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 24px;
  padding: 0 7px;
  border-radius: var(--r-pill);
  border: 1px solid color-mix(in srgb, var(--line) 80%, transparent);
  background: color-mix(in srgb, var(--surface) 78%, transparent);
  color: var(--ink-soft);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out);
}

.sp-btn.is-mono {
  font-family: var(--font-mono);
  font-size: 10.5px;
}

.sp-btn:hover {
  border-color: var(--jp-accent);
  color: var(--jp-accent);
}

.sp-btn.active {
  border-color: var(--jp-accent);
  background: color-mix(in srgb, var(--jp-accent) 20%, var(--surface));
  color: var(--jp-accent);
  font-weight: 600;
}

.is-compact .sp-btn {
  height: 22px;
  padding: 0 6px;
  font-size: 10.5px;
}
</style>
