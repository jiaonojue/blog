<script setup lang="ts">
/**
 * 沉浸式日语交互台词行组件。
 *
 * 特性：
 *   · 智能 4 档振假名（全标 / 仅 N3+ / 仅生词 / 隐藏），任意模式下悬停/长按汉字即时浮现读音
 *   · 世界观专有名词（flags & 1）极淡点线区分，不打扰视线
 *   · 口语缩略/角色口癖（flags & 2）保留原汁原味日文，仅轻触或悬停时提示还原
 *   · 快遗忘生词（weakVocabIds）柔和微光底线提醒
 *   · 点击任意词块阻止事件冒泡（防止误翻 Galgame 下一句），精准触发查词胶囊
 */
import type {
  JpAtmosphere,
  JpFuriganaMode,
  JpLineAnnotation,
  JpSelectedTokenContext,
  JpTokenTuple,
} from '@/types/jp'

const props = withDefaults(
  defineProps<{
    text: string
    zh?: string
    lineKey: string
    speaker?: string
    vo?: string
    annotation?: JpLineAnnotation | null
    furiganaMode?: JpFuriganaMode
    weakVocabIds?: Set<number>
    savedVocabIds?: Set<number>
    atmosphere?: JpAtmosphere
    activeDictId?: number
  }>(),
  {
    zh: '',
    speaker: '',
    vo: '',
    annotation: null,
    furiganaMode: 'all',
    weakVocabIds: () => new Set<number>(),
    savedVocabIds: () => new Set<number>(),
    atmosphere: 'terra',
    activeDictId: 0,
  },
)

const emit = defineEmits<{
  'select-token': [payload: JpSelectedTokenContext]
}>()

/** N5~N4 最常见基础汉字集：用于「仅 N3+」模式零延迟判断是否隐藏基础词振假名 */
const BASIC_KANJI = new Set(
  '一二三四五六七八九十百千万上下左右中大小長高安新古多少早近遠強弱明暗広重軽悪良正白黒赤青人男女子供私君彼自分誰何今明日昨毎日朝昼夜時間年週月分半前後外内間方事物体心気目耳口手足頭顔声話言聞見知思分出入行来帰待持取使作食飲寝起歩走止始終続変働休遊読書く呼笑泣会買売借貸立座開閉学校先生徒友達家族名前言葉意味問題理由仕事場所世界都市街町道部屋家店車電車駅空風雨雪花木火水海山お金本紙手紙勉強試験制服鍵時計服料理茶肉魚猫犬全部同別一番一緒'.split(
    '',
  ),
)

function hasHardKanji(surface: string): boolean {
  for (const ch of surface) {
    const code = ch.charCodeAt(0)
    if (code >= 0x4e00 && code <= 0x9fff && !BASIC_KANJI.has(ch)) {
      return true
    }
  }
  return false
}

function showFurigana(tok: JpTokenTuple): boolean {
  const furi = tok[1]
  if (!furi) return false
  const mode = props.furiganaMode
  if (mode === 'all') return true
  if (mode === 'off') return false
  const did = tok[5]
  if (mode === 'vocab') return props.savedVocabIds.has(did) || props.weakVocabIds.has(did)
  // n3plus：仅对含较难汉字、专名或生词显示常驻振假名
  return hasHardKanji(tok[0]) || props.weakVocabIds.has(did)
}

function isClickable(tok: JpTokenTuple): boolean {
  return tok[3] !== 'sym' && tok[5] > 0
}

function isProper(tok: JpTokenTuple): boolean {
  return (tok[6] & 1) !== 0
}

function isColloquial(tok: JpTokenTuple): boolean {
  return (tok[6] & 2) !== 0 && Boolean(tok[7])
}

function isWeakVocab(tok: JpTokenTuple): boolean {
  return tok[5] > 0 && props.weakVocabIds.has(tok[5])
}

function isSavedVocab(tok: JpTokenTuple): boolean {
  return tok[5] > 0 && props.savedVocabIds.has(tok[5])
}

function onTokenClick(e: MouseEvent, tok: JpTokenTuple, idx: number): void {
  if (!isClickable(tok)) return
  e.stopPropagation()
  const el = e.currentTarget as HTMLElement | null
  const rect = el?.getBoundingClientRect() ?? {
    left: e.clientX,
    top: e.clientY,
    right: e.clientX,
    bottom: e.clientY,
    width: 0,
    height: 0,
  }
  emit('select-token', {
    token: tok,
    tokenIndex: idx,
    lineKey: props.lineKey,
    ja: props.text,
    zh: props.zh,
    speaker: props.speaker,
    vo: props.vo,
    annotation: props.annotation ?? null,
    anchorRect: {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    },
  })
}
</script>

<template>
  <span class="jp-line" :data-jp-atmosphere="atmosphere">
    <template v-if="annotation && annotation.t.length">
      <span
        v-for="(tok, idx) in annotation.t"
        :key="`${lineKey}-${idx}`"
        class="jp-tok"
        :class="{
          'is-clickable': isClickable(tok),
          'is-proper': isProper(tok),
          'is-colloquial': isColloquial(tok),
          'is-weak': isWeakVocab(tok),
          'is-saved': isSavedVocab(tok) && !isWeakVocab(tok),
          'is-active': activeDictId > 0 && tok[5] === activeDictId,
          'has-furi-hidden': Boolean(tok[1]) && !showFurigana(tok),
        }"
        :title="isColloquial(tok) ? `口语还原：${tok[0]} ← ${tok[7]}` : undefined"
        @click="onTokenClick($event, tok, idx)"
      >
        <ruby v-if="tok[1]">
          {{ tok[0] }}
          <rt class="jp-rt" :class="{ 'is-hover-only': !showFurigana(tok) }">{{ tok[1] }}</rt>
        </ruby>
        <template v-else>{{ tok[0] }}</template>
      </span>
    </template>
    <template v-else>{{ text }}</template>
  </span>
</template>

<style scoped>
.jp-line {
  --jp-accent: var(--accent);
  --jp-weak: var(--bms-bpm, #f59e0b);
  --jp-col: var(--local-ink, #38bdf8);
  line-height: 2.05;
}

.jp-line[data-jp-atmosphere='kivotos'] {
  --jp-accent: var(--bms-lane-2, #38bdf8);
  --jp-weak: var(--bms-lane-2, #38bdf8);
  --jp-col: var(--local-ink, #6ee7b0);
}

.jp-line[data-jp-atmosphere='terra'] {
  --jp-accent: var(--bms-bpm, #f59e0b);
  --jp-weak: var(--bms-bpm, #f59e0b);
  --jp-col: var(--bms-lane-2, #6cd4ff);
}

.jp-tok {
  display: inline;
  border-radius: 4px;
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.jp-tok.is-clickable {
  cursor: pointer;
  padding: 0 1px;
}

.jp-tok.is-clickable:hover,
.jp-tok.is-active {
  background: color-mix(in srgb, var(--jp-accent) 22%, transparent);
}

/* 世界观专名：极淡点线，标识“免背专名”且绝不抢戏 */
.jp-tok.is-proper {
  text-decoration-line: underline;
  text-decoration-style: dotted;
  text-decoration-color: color-mix(in srgb, currentColor 34%, transparent);
  text-underline-offset: 4px;
}

/* 口语缩略/角色口癖：柔和虚线，悬停即知还原 */
.jp-tok.is-colloquial {
  text-decoration-line: underline;
  text-decoration-style: dashed;
  text-decoration-color: color-mix(in srgb, var(--jp-col) 62%, transparent);
  text-underline-offset: 4px;
}

/* 快遗忘生词：柔和微光底线，提醒而不刺眼 */
.jp-tok.is-weak {
  background: color-mix(in srgb, var(--jp-weak) 14%, transparent);
  box-shadow: inset 0 -2px 0 color-mix(in srgb, var(--jp-weak) 72%, transparent);
}

/* 已收词（记忆稳固）：极轻标记 */
.jp-tok.is-saved {
  box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--jp-accent) 40%, transparent);
}

.jp-line ruby {
  ruby-position: over;
  ruby-align: center;
}

.jp-rt {
  font-size: 0.56em;
  line-height: 1;
  letter-spacing: 0.02em;
  opacity: 0.84;
  font-weight: 400;
  user-select: none;
  transition: opacity var(--t-fast) var(--ease-out);
}

/* 隐藏/精简振假名模式下：平时透明度 0，鼠标悬停或点选瞬间浮现 */
.jp-rt.is-hover-only {
  opacity: 0;
}

.jp-tok:hover .jp-rt.is-hover-only,
.jp-tok.is-active .jp-rt.is-hover-only {
  opacity: 0.92;
}
</style>
