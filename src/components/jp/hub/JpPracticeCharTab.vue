<script setup lang="ts">
/**
 * 工作台页签：词块语序重组小练 + 本命角色定制词包与轻量立绘伴学。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { Check, CornerUpRight, Heart, Plus, RefreshCw, Shuffle, Volume2 } from '@lucide/vue'
import { loadJpCharacters, loadJpDictBatch, loadJpQuizPool } from '@/composables/jp/useJpData'
import { jpSettings, useJpDb } from '@/composables/jp/useJpDb'
import { useJpSpeech } from '@/composables/jp/useJpSpeech'
import { kivotosShardUrl } from '@/composables/useKivotosLibrary'
import { terraAssetUrl } from '@/composables/useTerraLibrary'
import type { JpCharacterPack, JpDictEntry, JpJumpRequest, JpQuizTuple, JpWork } from '@/types/jp'

const emit = defineEmits<{
  jump: [req: JpJumpRequest]
}>()

const jpDb = useJpDb()
const speech = useJpSpeech()

const sub = ref<'reorder' | 'character'>('reorder')

/* ── A. 词块语序重组小练 ── */
const quizPool = ref<JpQuizTuple[]>([])
const quizWorkFilter = ref<'all' | JpWork | 'corpus'>('all')
const curQuiz = ref<JpQuizTuple | null>(null)
const bank = ref<Array<{ id: number; text: string }>>([])
const picked = ref<Array<{ id: number; text: string }>>([])
const checked = ref<'idle' | 'ok' | 'err'>('idle')
const solvedCount = ref(0)

function buildPool(): JpQuizTuple[] {
  if (quizWorkFilter.value === 'corpus') {
    return jpDb.corpusList.value
      .filter((c) => c.ja.length >= 6)
      .map((c) => {
        const chunks = c.ja
          .replace(/[。！？?!]+$/g, '')
          .split(/(?<=は|が|を|に|で|て|と|も|の|、)/)
          .map((s) => s.trim())
          .filter(Boolean)
        return [
          c.work,
          c.target,
          c.lineKey,
          c.speaker || '',
          c.ja,
          c.zh,
          c.vo || '',
          chunks,
          '收藏',
        ] as JpQuizTuple
      })
      .filter((q) => q[7].length >= 3 && q[7].length <= 8)
  }
  return quizPool.value.filter(
    (q) => quizWorkFilter.value === 'all' || q[0] === quizWorkFilter.value,
  )
}

function loadNextReorder(): void {
  const list = buildPool()
  if (!list.length) {
    curQuiz.value = null
    return
  }
  const q = list[Math.floor(Math.random() * list.length)]!
  curQuiz.value = q
  const items = q[7].map((text, idx) => ({ id: idx, text }))
  // 打乱顺序，确保不与原序完全重合
  const shuffled = [...items].sort(() => Math.random() - 0.5)
  if (
    shuffled.map((x) => x.text).join('') === items.map((x) => x.text).join('') &&
    shuffled.length > 1
  ) {
    const tmp = shuffled[0]!
    shuffled[0] = shuffled[1]!
    shuffled[1] = tmp
  }
  bank.value = shuffled
  picked.value = []
  checked.value = 'idle'
}

function pickChip(chip: { id: number; text: string }): void {
  if (checked.value === 'ok') return
  bank.value = bank.value.filter((c) => c.id !== chip.id)
  picked.value = [...picked.value, chip]
  checked.value = 'idle'
}

function unpickChip(chip: { id: number; text: string }): void {
  if (checked.value === 'ok') return
  picked.value = picked.value.filter((c) => c.id !== chip.id)
  bank.value = [...bank.value, chip]
  checked.value = 'idle'
}

function checkAnswer(): void {
  if (!curQuiz.value) return
  const expected = curQuiz.value[7].join('')
  const actual = picked.value.map((c) => c.text).join('')
  if (actual === expected) {
    checked.value = 'ok'
    solvedCount.value += 1
    const voUrl = curQuiz.value[6] ? kivotosShardUrl(curQuiz.value[6]) : undefined
    void speech.speakSentence(curQuiz.value[4], voUrl)
  } else {
    checked.value = 'err'
  }
}

watch(quizWorkFilter, () => loadNextReorder())

/* ── B. 本命角色定制 & 轻量伴学 ── */
const characters = ref<JpCharacterPack[]>([])
const charFilter = ref<'all' | JpWork>('all')
const charQuery = ref('')
const selectedChar = ref<JpCharacterPack | null>(null)
const charVocab = ref<JpDictEntry[]>([])

const filteredChars = computed(() => {
  const q = charQuery.value.trim().toLowerCase()
  return characters.value.filter((c) => {
    if (charFilter.value !== 'all' && c.work !== charFilter.value) return false
    if (!q) return true
    return `${c.nameZh} ${c.nameJa}`.toLowerCase().includes(q)
  })
})

function charAvatarUrl(c: JpCharacterPack): string {
  if (!c.avatar) return ''
  return c.work === 'terra' ? terraAssetUrl(`img/${c.avatar}`) : kivotosShardUrl(c.avatar)
}

async function selectCharacter(c: JpCharacterPack): Promise<void> {
  selectedChar.value = c
  charVocab.value = c.topWords.length ? await loadJpDictBatch(c.topWords) : []
}

function toggleFavoriteChar(c: JpCharacterPack): void {
  jpSettings.favoriteCharId = jpSettings.favoriteCharId === c.id ? '' : c.id
}

onMounted(async () => {
  const [pool, chars] = await Promise.all([loadJpQuizPool(), loadJpCharacters()])
  quizPool.value = pool?.items ?? []
  characters.value = chars?.items ?? []
  loadNextReorder()
  const fav =
    characters.value.find((c) => c.id === jpSettings.favoriteCharId) ?? characters.value[0] ?? null
  if (fav) void selectCharacter(fav)
})
</script>

<template>
  <div class="prac-tab">
    <div class="sub-bar">
      <button
        type="button"
        class="pill"
        :class="{ active: sub === 'reorder' }"
        @click="sub = 'reorder'"
      >
        <Shuffle :size="12" />
        词块语序重组小练
      </button>
      <button
        type="button"
        class="pill"
        :class="{ active: sub === 'character' }"
        @click="sub = 'character'"
      >
        <Heart :size="12" />
        本命角色定制 & 伴学 ({{ characters.length }})
      </button>
    </div>

    <!-- A. 词块语序重组小练 -->
    <template v-if="sub === 'reorder'">
      <div class="sub-bar">
        <button
          v-for="opt in [
            { k: 'all', l: '全部题库' },
            { k: 'kivotos', l: '蔚蓝档案(日常口语)' },
            { k: 'terra', l: '明日方舟' },
            { k: 'corpus', l: '我的收藏语料' },
          ] as const"
          :key="opt.k"
          type="button"
          class="mini-pill"
          :class="{ active: quizWorkFilter === opt.k }"
          @click="quizWorkFilter = opt.k"
        >
          {{ opt.l }}
        </button>
        <span class="score-tip">本次已拼对 {{ solvedCount }} 句</span>
      </div>

      <div v-if="!curQuiz" class="empty-tip">
        暂无可用语序题（如选了“我的收藏语料”，请先在阅读器收藏几句稍长的台词）。
      </div>

      <div v-else class="reorder-card">
        <div class="rc-top">
          <span class="work-tag" :class="`is-${curQuiz[0]}`">
            {{ curQuiz[0] === 'terra' ? '明日方舟' : '蔚蓝档案' }}
          </span>
          <span class="lvl-tag">{{ curQuiz[8] }}</span>
          <span v-if="curQuiz[3]" class="spk-txt">{{ curQuiz[3] }}</span>
          <div class="rc-acts">
            <button
              type="button"
              class="mini-pill"
              @click="
                speech.speakSentence(
                  curQuiz[4],
                  curQuiz[6] ? kivotosShardUrl(curQuiz[6]) : undefined,
                )
              "
            >
              <Volume2 :size="11" />
              {{ curQuiz[6] ? '听原声提示' : '听朗读提示' }}
            </button>
            <button type="button" class="mini-pill" @click="loadNextReorder">
              <RefreshCw :size="11" />
              换一句
            </button>
          </div>
        </div>

        <p class="rc-zh">中文意思：{{ curQuiz[5] }}</p>

        <div class="answer-tray" :class="`is-${checked}`">
          <span v-if="!picked.length" class="tray-ph">依次点击下方词块，拼回地道日语句子…</span>
          <button
            v-for="c in picked"
            :key="c.id"
            type="button"
            class="chunk-btn is-picked"
            @click="unpickChip(c)"
          >
            {{ c.text }}
          </button>
        </div>

        <div class="bank-tray">
          <button
            v-for="c in bank"
            :key="c.id"
            type="button"
            class="chunk-btn"
            @click="pickChip(c)"
          >
            {{ c.text }}
          </button>
        </div>

        <div class="rc-foot">
          <button
            type="button"
            class="pill active"
            :disabled="bank.length > 0"
            @click="checkAnswer"
          >
            <Check :size="13" />
            核对语序
          </button>
          <span v-if="checked === 'ok'" class="ok-txt">完全正确！{{ curQuiz[4] }}</span>
          <span v-else-if="checked === 'err'" class="err-txt">
            顺序还有点偏差，再调一下（原句：{{ curQuiz[4] }}）
          </span>
          <button
            v-if="checked === 'ok'"
            type="button"
            class="mini-pill"
            @click="emit('jump', { work: curQuiz[0], target: curQuiz[1], lineKey: curQuiz[2] })"
          >
            <CornerUpRight :size="11" />
            去原剧场看这幕
          </button>
        </div>
      </div>
    </template>

    <!-- B. 本命角色定制 -->
    <template v-else>
      <div class="char-controls">
        <button
          type="button"
          class="mini-pill"
          :class="{ active: charFilter === 'all' }"
          @click="charFilter = 'all'"
        >
          全部角色
        </button>
        <button
          type="button"
          class="mini-pill"
          :class="{ active: charFilter === 'kivotos' }"
          @click="charFilter = 'kivotos'"
        >
          蔚蓝学生
        </button>
        <button
          type="button"
          class="mini-pill"
          :class="{ active: charFilter === 'terra' }"
          @click="charFilter = 'terra'"
        >
          方舟干员
        </button>
        <input
          v-model="charQuery"
          type="search"
          class="char-search"
          placeholder="搜角色名（如 阿米娅 / 星野 / 优香）…"
        />
        <label class="comp-toggle">
          <input v-model="jpSettings.showCompanion" type="checkbox" />
          <span>角落轻量立绘伴学</span>
        </label>
      </div>

      <div class="char-layout">
        <div class="char-grid">
          <button
            v-for="c in filteredChars"
            :key="c.id"
            type="button"
            class="char-pill"
            :class="{
              active: selectedChar?.id === c.id,
              'is-fav': jpSettings.favoriteCharId === c.id,
            }"
            @click="selectCharacter(c)"
          >
            <img
              v-if="charAvatarUrl(c)"
              :src="charAvatarUrl(c)"
              :alt="c.nameZh"
              class="char-av"
              loading="lazy"
            />
            <div class="char-meta">
              <strong>{{ c.nameZh }}</strong>
              <small>{{ c.lineCount }}句</small>
            </div>
            <Heart v-if="jpSettings.favoriteCharId === c.id" :size="12" class="fav-ic" />
          </button>
        </div>

        <div v-if="selectedChar" class="char-detail">
          <div class="cd-head">
            <img
              v-if="charAvatarUrl(selectedChar)"
              :src="charAvatarUrl(selectedChar)"
              :alt="selectedChar.nameZh"
              class="cd-av"
            />
            <div>
              <h4>
                {{ selectedChar.nameZh }}
                <small v-if="selectedChar.nameJa">{{ selectedChar.nameJa }}</small>
              </h4>
              <p>
                全库收录 {{ selectedChar.lineCount }} 句台词 · 专属高频词 {{ charVocab.length }} 个
              </p>
            </div>
            <button
              type="button"
              class="pill"
              :class="{ active: jpSettings.favoriteCharId === selectedChar.id }"
              @click="toggleFavoriteChar(selectedChar)"
            >
              <Heart :size="12" />
              {{ jpSettings.favoriteCharId === selectedChar.id ? '当前本命' : '设为本命伴学' }}
            </button>
          </div>

          <p class="cd-sec">TA 的高频词包（点击发音或收词）</p>
          <div class="cd-vocab">
            <div v-for="w in charVocab.slice(0, 12)" :key="w.id" class="cd-w">
              <button type="button" class="cd-w-txt" @click="speech.speakWord(w.r || w.w)">
                <strong>{{ w.w }}</strong>
                <small>{{ w.z.slice(0, 12) }}</small>
              </button>
              <button
                type="button"
                class="mini-icon"
                @click="jpDb.hasVocab(w.id) ? jpDb.removeVocab(w.id) : jpDb.addVocabFromDict(w)"
              >
                <Check v-if="jpDb.hasVocab(w.id)" :size="11" />
                <Plus v-else :size="11" />
              </button>
            </div>
          </div>

          <p class="cd-sec">精选台词（点击听读或直达该幕）</p>
          <div class="cd-lines">
            <div v-for="(ln, idx) in selectedChar.lines.slice(0, 12)" :key="idx" class="cd-line">
              <div class="cd-line-txt">
                <p>{{ ln[2] }}</p>
                <small>{{ ln[3] }}</small>
              </div>
              <button
                type="button"
                class="mini-icon"
                @click="speech.speakSentence(ln[2], ln[4] ? kivotosShardUrl(ln[4]) : undefined)"
              >
                <Volume2 :size="11" />
              </button>
              <button
                type="button"
                class="mini-icon"
                @click="emit('jump', { work: selectedChar.work, target: ln[0], lineKey: ln[1] })"
              >
                <CornerUpRight :size="11" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.prac-tab {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sub-bar,
.char-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.pill,
.mini-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
  font-size: 12px;
}

.mini-pill {
  padding: 3px 9px;
  font-size: 11px;
}

.pill.active,
.mini-pill.active {
  background: var(--jp-accent, var(--accent));
  border-color: var(--jp-accent, var(--accent));
  color: var(--accent-ink);
  font-weight: 600;
}

.score-tip {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.empty-tip {
  padding: 28px;
  text-align: center;
  color: var(--ink-soft);
  font-size: 12.5px;
}

.reorder-card {
  padding: 16px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.rc-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.rc-acts {
  margin-left: auto;
  display: flex;
  gap: 6px;
}

.work-tag,
.lvl-tag {
  font-size: 10.5px;
  padding: 1px 7px;
  border-radius: var(--r-pill);
  font-weight: 600;
}

.work-tag.is-terra {
  background: color-mix(in srgb, var(--bms-bpm, #f59e0b) 20%, transparent);
  color: var(--bms-bpm, #f59e0b);
}

.work-tag.is-kivotos {
  background: color-mix(in srgb, var(--bms-lane-2, #38bdf8) 20%, transparent);
  color: var(--bms-lane-2, #38bdf8);
}

.lvl-tag {
  background: var(--surface);
  border: 1px solid var(--line);
  color: var(--ink-soft);
}

.spk-txt {
  font-size: 12px;
  color: var(--ink-soft);
}

.rc-zh {
  font-size: 14px;
  font-weight: 600;
}

.answer-tray,
.bank-tray {
  min-height: 52px;
  padding: 10px;
  border-radius: 12px;
  border: 1px dashed var(--line);
  background: var(--surface);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.answer-tray.is-ok {
  border-color: var(--local-ink);
}

.answer-tray.is-err {
  border-color: var(--stamp-ink);
}

.tray-ph {
  font-size: 12px;
  color: var(--ink-soft);
}

.chunk-btn {
  padding: 6px 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink);
  font-size: 13.5px;
  font-weight: 500;
}

.chunk-btn:hover {
  border-color: var(--jp-accent, var(--accent));
}

.chunk-btn.is-picked {
  border-color: var(--jp-accent, var(--accent));
  background: color-mix(in srgb, var(--jp-accent, var(--accent)) 16%, var(--surface));
}

.rc-foot {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.ok-txt {
  color: var(--local-ink);
  font-size: 12.5px;
  font-weight: 600;
}

.err-txt {
  color: var(--stamp-ink);
  font-size: 12.5px;
}

/* 角色定制 */
.char-search {
  flex: 1;
  min-width: 150px;
  padding: 4px 10px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink);
  font-size: 12px;
}

.comp-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--ink-soft);
  cursor: pointer;
}

.char-layout {
  display: grid;
  grid-template-columns: 210px minmax(0, 1fr);
  gap: 12px;
}

.char-grid {
  max-height: 430px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-right: 4px;
}

.char-pill {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 11px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  text-align: left;
}

.char-pill.active {
  border-color: var(--jp-accent, var(--accent));
  background: color-mix(in srgb, var(--jp-accent, var(--accent)) 14%, var(--bg-soft));
}

.char-av {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  object-fit: cover;
  object-position: top;
  flex-shrink: 0;
}

.char-meta {
  min-width: 0;
  flex: 1;
}

.char-meta strong {
  display: block;
  font-size: 12.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.char-meta small {
  font-size: 10.5px;
  color: var(--ink-soft);
}

.fav-ic {
  color: var(--accent);
  flex-shrink: 0;
}

.char-detail {
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cd-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.cd-av {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  object-fit: cover;
  object-position: top;
}

.cd-head h4 {
  font-size: 15px;
  font-weight: 700;
}

.cd-head h4 small {
  margin-left: 6px;
  font-weight: 400;
  color: var(--ink-soft);
  font-size: 12px;
}

.cd-head p {
  font-size: 11.5px;
  color: var(--ink-soft);
}

.cd-head .pill {
  margin-left: auto;
}

.cd-sec {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-soft);
}

.cd-vocab {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(145px, 1fr));
  gap: 6px;
}

.cd-w {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 5px 7px;
  border-radius: 9px;
  background: var(--surface);
  border: 1px solid var(--line);
}

.cd-w-txt {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
  min-width: 0;
  overflow: hidden;
}

.cd-w-txt strong,
.cd-w-txt small {
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cd-w-txt strong {
  font-size: 12.5px;
}

.cd-w-txt small {
  font-size: 10.5px;
  color: var(--ink-soft);
}

.cd-lines {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cd-line {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 9px;
  border-radius: 9px;
  background: var(--surface);
  border: 1px solid var(--line);
}

.cd-line-txt {
  flex: 1;
  min-width: 0;
}

.cd-line-txt p {
  font-size: 12.5px;
}

.cd-line-txt small {
  font-size: 11px;
  color: var(--ink-soft);
}

.mini-icon {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
  flex-shrink: 0;
}

.mini-icon:hover {
  border-color: var(--jp-accent, var(--accent));
  color: var(--jp-accent, var(--accent));
}

@media (max-width: 680px) {
  .char-layout {
    grid-template-columns: 1fr;
  }

  .char-grid {
    flex-direction: row;
    overflow-x: auto;
    max-height: none;
  }

  .char-pill {
    flex-shrink: 0;
  }
}
</style>
