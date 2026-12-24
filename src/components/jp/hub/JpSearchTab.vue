<script setup lang="ts">
/**
 * 工作台页签：50 万句双语台词搜索引擎（按 256 倒排分片秒搜，支持作品/原声/说话人筛选与一键跳剧场）。
 */
import { ref } from 'vue'
import { CornerUpRight, Search, Volume2 } from '@lucide/vue'
import { searchJpLines } from '@/composables/jp/useJpData'
import { useJpDb } from '@/composables/jp/useJpDb'
import { useJpSpeech } from '@/composables/jp/useJpSpeech'
import { kivotosShardUrl } from '@/composables/useKivotosLibrary'
import type { JpJumpRequest, JpSearchHit, JpWork } from '@/types/jp'

const emit = defineEmits<{
  jump: [req: JpJumpRequest]
}>()

const jpDb = useJpDb()
const speech = useJpSpeech()

const query = ref('')
const workFilter = ref<'all' | JpWork>('all')
const voOnly = ref(false)
const speakerFilter = ref('')
const loading = ref(false)
const searched = ref(false)
const hits = ref<JpSearchHit[]>([])

const QUICK_TERMS = [
  '久しぶり',
  '大丈夫',
  '先生',
  'ドクター',
  '約束',
  'ちゃう',
  'ありがとう',
  '奇迹',
]

async function runSearch(override?: string): Promise<void> {
  if (typeof override === 'string') query.value = override
  const q = query.value.trim()
  if (!q) return
  loading.value = true
  searched.value = true
  try {
    hits.value = await searchJpLines(q, {
      work: workFilter.value,
      voOnly: voOnly.value,
      speaker: speakerFilter.value,
    })
    jpDb.unlockSearchStamp()
  } finally {
    loading.value = false
  }
}

function setWorkFilter(w: 'all' | JpWork): void {
  workFilter.value = w
  if (searched.value) void runSearch()
}

function toggleVoOnly(): void {
  voOnly.value = !voOnly.value
  if (searched.value) void runSearch()
}
</script>

<template>
  <div class="search-tab">
    <form class="search-bar" @submit.prevent="runSearch()">
      <label class="s-input">
        <Search :size="14" />
        <input
          v-model="query"
          type="search"
          placeholder="输入日语词 / 辞书形 / 假名 / 中文关键词，秒搜 50.9 万句…"
        />
      </label>
      <button type="submit" class="s-btn" :disabled="loading">
        {{ loading ? '搜索中…' : '搜索' }}
      </button>
    </form>

    <div class="s-filters">
      <button
        type="button"
        class="mini-pill"
        :class="{ active: workFilter === 'all' }"
        @click="setWorkFilter('all')"
      >
        全部双作
      </button>
      <button
        type="button"
        class="mini-pill"
        :class="{ active: workFilter === 'kivotos' }"
        @click="setWorkFilter('kivotos')"
      >
        蔚蓝档案
      </button>
      <button
        type="button"
        class="mini-pill"
        :class="{ active: workFilter === 'terra' }"
        @click="setWorkFilter('terra')"
      >
        明日方舟
      </button>
      <button type="button" class="mini-pill" :class="{ active: voOnly }" @click="toggleVoOnly()">
        仅看官配原声
      </button>
      <input
        v-model="speakerFilter"
        type="text"
        class="spk-input"
        placeholder="按角色名筛选…"
        @keyup.enter="runSearch()"
      />
    </div>

    <div class="quick-row">
      <span>热搜示例：</span>
      <button v-for="t in QUICK_TERMS" :key="t" type="button" class="q-chip" @click="runSearch(t)">
        {{ t }}
      </button>
    </div>

    <p v-if="loading" class="tip">正在拉取倒排分片……</p>
    <p v-else-if="searched && !hits.length" class="tip">
      未命中「{{ query }}」，可尝试输入核心词干（如 2 字中文词或日语辞书形）。
    </p>
    <div v-else-if="hits.length" class="hit-list">
      <p class="hit-cnt">共命中 {{ hits.length }} 条代表台词（官配原声优先展示）</p>
      <article v-for="(h, i) in hits" :key="i" class="hit-card">
        <div class="hc-top">
          <span class="work-tag" :class="`is-${h.work}`">
            {{ h.work === 'terra' ? '明日方舟' : '蔚蓝档案' }}
          </span>
          <span v-if="h.speaker" class="hc-spk">{{ h.speaker }}</span>
          <span v-if="h.vo" class="vo-badge">官配原声</span>
          <div class="hc-acts">
            <button
              type="button"
              class="mini-pill"
              @click="speech.speakSentence(h.ja, h.vo ? kivotosShardUrl(h.vo) : undefined)"
            >
              <Volume2 :size="11" />
              {{ h.vo ? '原声' : '读' }}
            </button>
            <button
              type="button"
              class="mini-pill"
              @click="emit('jump', { work: h.work, target: h.target, lineKey: h.lineKey })"
            >
              <CornerUpRight :size="11" />
              直达剧场
            </button>
          </div>
        </div>
        <p class="hc-ja">{{ h.ja }}</p>
        <p class="hc-zh">{{ h.zh }}</p>
      </article>
    </div>
  </div>
</template>

<style scoped>
.search-tab {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.search-bar {
  display: flex;
  gap: 8px;
}

.s-input {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
}

.s-input input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--ink);
  font-size: 13px;
  outline: none;
}

.s-btn {
  padding: 0 18px;
  border-radius: var(--r-pill);
  background: var(--jp-accent, var(--accent));
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 600;
}

.s-filters,
.quick-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.mini-pill,
.q-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
  font-size: 11px;
}

.mini-pill.active {
  background: var(--jp-accent, var(--accent));
  border-color: var(--jp-accent, var(--accent));
  color: var(--accent-ink);
  font-weight: 600;
}

.q-chip:hover {
  border-color: var(--jp-accent, var(--accent));
  color: var(--jp-accent, var(--accent));
}

.spk-input {
  padding: 3px 9px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink);
  font-size: 11.5px;
  width: 120px;
}

.tip,
.hit-cnt {
  font-size: 12px;
  color: var(--ink-soft);
}

.hit-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hit-card {
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.hc-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 5px;
}

.work-tag,
.vo-badge {
  font-size: 10px;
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

.vo-badge {
  background: color-mix(in srgb, var(--local-ink) 18%, transparent);
  color: var(--local-ink);
}

.hc-spk {
  font-size: 11.5px;
  font-weight: 600;
}

.hc-acts {
  margin-left: auto;
  display: flex;
  gap: 5px;
}

.hc-ja {
  font-size: 13.5px;
  line-height: 1.55;
}

.hc-zh {
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-soft);
}
</style>
