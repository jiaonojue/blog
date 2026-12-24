<script setup lang="ts">
/**
 * 工作台页签：自由文本精读区（粘贴歌词 / 推文 / 番剧字幕，即时前端切分、点词朗读与 50 万句语境反查）。
 */
import { computed, ref } from 'vue'
import { Bookmark, CornerUpRight, Sparkles, Volume2 } from '@lucide/vue'
import { searchJpLines, tokenizeFreeTextLine } from '@/composables/jp/useJpData'
import { useJpDb } from '@/composables/jp/useJpDb'
import { useJpSpeech } from '@/composables/jp/useJpSpeech'
import { kivotosShardUrl } from '@/composables/useKivotosLibrary'
import type { JpJumpRequest, JpSearchHit } from '@/types/jp'

const emit = defineEmits<{
  jump: [req: JpJumpRequest]
}>()

const jpDb = useJpDb()
const speech = useJpSpeech()

const rawText = ref(
  '明日のことはまだ分からないけれど、今ここにある小さな約束だけは忘れたくない。\nちょっと休憩してから、また一緒に歩こう。',
)
const activeWord = ref('')
const lookupHits = ref<JpSearchHit[]>([])
const loadingLookup = ref(false)
const savedMsg = ref('')

const parsedLines = computed(() =>
  rawText.value
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line, idx) => ({
      idx,
      line,
      ann: tokenizeFreeTextLine(line),
    })),
)

async function onWordClick(word: string): Promise<void> {
  activeWord.value = word
  void speech.speakWord(word)
  loadingLookup.value = true
  try {
    lookupHits.value = await searchJpLines(word)
  } finally {
    loadingLookup.value = false
  }
}

async function saveLineToCorpus(line: string, idx: number): Promise<void> {
  const key = `terra:freetext/paste:${Date.now()}-${idx}`
  await jpDb.toggleCorpusItem({
    key,
    work: 'terra',
    target: 'm00/c0',
    workTitle: '自由文本精读',
    chapterTitle: '手动粘贴摘录',
    lineKey: `free-${idx}`,
    ja: line,
    zh: '',
  })
  savedMsg.value = '已收藏到双作语料本'
  window.setTimeout(() => {
    savedMsg.value = ''
  }, 1800)
}
</script>

<template>
  <div class="free-tab">
    <div class="free-top">
      <p class="free-tip">
        <Sparkles :size="13" />
        随手粘贴日语歌词、推特短句或番剧字幕，即时切分并联动全库 50.9 万句例句反查与点读。
      </p>
      <span v-if="savedMsg" class="ok-msg">{{ savedMsg }}</span>
    </div>

    <textarea
      v-model="rawText"
      rows="3"
      class="free-input"
      placeholder="在此粘贴任意日语文本（每行一句）…"
    />

    <div class="free-lines">
      <div v-for="item in parsedLines" :key="item.idx" class="free-line">
        <div class="fl-tokens">
          <button
            v-for="(tok, ti) in item.ann.t"
            :key="ti"
            type="button"
            class="fl-tok"
            :class="{
              'is-sym': tok[3] === 'sym',
              'is-prt': tok[3] === 'prt',
              active: activeWord === tok[0],
            }"
            :disabled="tok[3] === 'sym'"
            @click="onWordClick(tok[0])"
          >
            {{ tok[0] }}
          </button>
        </div>

        <div class="fl-acts">
          <span class="fl-style">{{ item.ann.s }}</span>
          <button type="button" class="mini-pill" @click="speech.speakSentence(item.line)">
            <Volume2 :size="11" />
            读句
          </button>
          <button type="button" class="mini-pill" @click="saveLineToCorpus(item.line, item.idx)">
            <Bookmark :size="11" />
            摘录
          </button>
        </div>
      </div>
    </div>

    <div v-if="activeWord" class="lookup-box">
      <div class="lb-head">
        <strong>「{{ activeWord }}」在方舟 / 蔚蓝中的真实语境例句</strong>
        <button type="button" class="mini-pill" @click="speech.speakWord(activeWord)">
          <Volume2 :size="11" />
          再听一遍
        </button>
      </div>
      <p v-if="loadingLookup" class="dim-tip">正在 50.9 万句索引中反查……</p>
      <p v-else-if="!lookupHits.length" class="dim-tip">
        未精确命中该片段，可尝试在「台词搜索」页签用核心词干检索。
      </p>
      <div v-else class="lb-list">
        <div v-for="(h, i) in lookupHits.slice(0, 6)" :key="i" class="lb-item">
          <div class="lb-txt">
            <p>{{ h.ja }}</p>
            <small>{{ h.zh }}</small>
          </div>
          <button
            type="button"
            class="mini-pill"
            @click="speech.speakSentence(h.ja, h.vo ? kivotosShardUrl(h.vo) : undefined)"
          >
            <Volume2 :size="11" />
          </button>
          <button
            type="button"
            class="mini-pill"
            @click="emit('jump', { work: h.work, target: h.target, lineKey: h.lineKey })"
          >
            <CornerUpRight :size="11" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.free-tab {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.free-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.free-tip {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-soft);
}

.ok-msg {
  font-size: 12px;
  color: var(--local-ink);
  font-weight: 600;
}

.free-input {
  width: 100%;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink);
  font-size: 13.5px;
  line-height: 1.6;
  resize: vertical;
}

.free-lines {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.free-line {
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.fl-tokens {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  line-height: 1.7;
}

.fl-tok {
  padding: 1px 4px;
  border-radius: 5px;
  font-size: 15px;
  color: var(--ink);
}

.fl-tok:not(:disabled):hover,
.fl-tok.active {
  background: color-mix(in srgb, var(--jp-accent, var(--accent)) 22%, transparent);
  color: var(--jp-accent, var(--accent));
}

.fl-tok.is-prt {
  color: var(--ink-soft);
}

.fl-tok.is-sym {
  padding: 1px 0;
  cursor: default;
}

.fl-acts {
  display: flex;
  align-items: center;
  gap: 6px;
}

.fl-style {
  font-size: 11px;
  color: var(--ink-soft);
  margin-right: auto;
}

.mini-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 11px;
}

.mini-pill:hover {
  border-color: var(--jp-accent, var(--accent));
  color: var(--jp-accent, var(--accent));
}

.lookup-box {
  padding: 11px 13px;
  border-radius: 12px;
  border: 1px solid color-mix(in srgb, var(--jp-accent, var(--accent)) 35%, var(--line));
  background: var(--bg-soft);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.lb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
}

.dim-tip {
  font-size: 12px;
  color: var(--ink-soft);
}

.lb-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lb-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 9px;
  background: var(--surface);
  border: 1px solid var(--line);
}

.lb-txt {
  flex: 1;
  min-width: 0;
}

.lb-txt p {
  font-size: 12.5px;
}

.lb-txt small {
  font-size: 11px;
  color: var(--ink-soft);
}
</style>
