<script setup lang="ts">
/**
 * 番剧皇城 PK 台（B1）—— 纯前端 Elo 1v1 对决引擎。
 *
 * 思路：两部已评分作品盲抽对决，靠直觉二选一，用标准 Elo（K=32）跑出
 * 「潜意识天梯」，再与原七维理性总分做排名反差对照（Δ = 原排名 - Elo排名）。
 * 全部记录只存本机 localStorage（site:anime:elo:v1），支持撤回、导出与重置。
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Eye,
  EyeOff,
  RotateCcw,
  Shuffle,
  Swords,
  Trophy,
  Undo2,
} from '@lucide/vue'
import { coverUrl, loadAnimeList, type AnimeEntry } from '@/composables/useAnimeList'
import { unlockStamp } from '@/composables/useStampBook'

const STORAGE_KEY = 'site:anime:elo:v1'
const BASE_ELO = 1500
const K_FACTOR = 32

interface EloStat {
  elo: number
  wins: number
  losses: number
}

interface HistoryStep {
  winner: string
  loser: string
  prevW: EloStat
  prevL: EloStat
}

interface StoredArena {
  stats: Record<string, EloStat>
  rounds: number
  history: HistoryStep[]
}

const list = ref<AnimeEntry[]>([])
const loading = ref(true)
const error = ref('')

const stats = ref<Record<string, EloStat>>({})
const rounds = ref(0)
const history = ref<HistoryStep[]>([])
const blindMode = ref(true)
const filterMode = ref<'played' | 'all'>('played')
const pair = ref<[AnimeEntry, AnimeEntry] | null>(null)
const flashSide = ref<'left' | 'right' | null>(null)
const confirmReset = ref(false)
let resetTimer = 0
let flashTimer = 0

function getStat(name: string): EloStat {
  return stats.value[name] ?? { elo: BASE_ELO, wins: 0, losses: 0 }
}

function loadState(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as Partial<StoredArena>
    if (parsed.stats && typeof parsed.stats === 'object') stats.value = parsed.stats
    if (typeof parsed.rounds === 'number') rounds.value = parsed.rounds
    if (Array.isArray(parsed.history)) history.value = parsed.history.slice(-40)
  } catch {
    /* localStorage 损坏时忽略 */
  }
}

function saveState(): void {
  try {
    const payload: StoredArena = {
      stats: stats.value,
      rounds: rounds.value,
      history: history.value.slice(-40),
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  } catch {
    /* 隐私模式忽略 */
  }
}

function score10(score: number): string {
  return (Math.round((score / 1800) * 10) / 10).toFixed(1)
}

/** 匹配下一组：优先给参战少的作品出场机会，其次匹配相近 Elo 加快收敛 */
function pickNextPair(): void {
  const pool = list.value
  if (pool.length < 2) {
    pair.value = null
    return
  }
  const prevNames = pair.value
    ? new Set([pair.value[0].name, pair.value[1].name])
    : new Set<string>()

  // 70% 概率优先从场次偏低的前 40% 中选 A，30% 完全随机
  const byGames = [...pool].sort((a, b) => {
    const sa = getStat(a.name)
    const sb = getStat(b.name)
    return sa.wins + sa.losses - (sb.wins + sb.losses)
  })
  const firstPool =
    Math.random() < 0.7 ? byGames.slice(0, Math.max(8, Math.floor(pool.length * 0.4))) : pool
  let a = firstPool[Math.floor(Math.random() * firstPool.length)]!
  if (prevNames.has(a.name) && firstPool.length > 2) {
    a = firstPool[Math.floor(Math.random() * firstPool.length)]!
  }

  const eloA = getStat(a.name).elo
  const candidates = pool.filter((x) => x.name !== a.name)
  // 65% 概率在 Elo 接近 ±140 的区间挑对手，使天梯快速拉开层次
  const close = candidates.filter((x) => Math.abs(getStat(x.name).elo - eloA) <= 140)
  const secondPool = close.length >= 3 && Math.random() < 0.65 ? close : candidates
  const b = secondPool[Math.floor(Math.random() * secondPool.length)]!

  pair.value = Math.random() < 0.5 ? [a, b] : [b, a]
}

function choose(side: 'left' | 'right'): void {
  if (!pair.value) return
  const winner = side === 'left' ? pair.value[0] : pair.value[1]
  const loser = side === 'left' ? pair.value[1] : pair.value[0]

  const prevW = { ...getStat(winner.name) }
  const prevL = { ...getStat(loser.name) }

  const expW = 1 / (1 + Math.pow(10, (prevL.elo - prevW.elo) / 400))
  const delta = Math.max(4, Math.round(K_FACTOR * (1 - expW)))

  stats.value = {
    ...stats.value,
    [winner.name]: { elo: prevW.elo + delta, wins: prevW.wins + 1, losses: prevW.losses },
    [loser.name]: { elo: prevL.elo - delta, wins: prevL.wins, losses: prevL.losses + 1 },
  }
  rounds.value += 1
  if (rounds.value >= 5) unlockStamp('pk-judge')
  history.value = [
    ...history.value.slice(-39),
    { winner: winner.name, loser: loser.name, prevW, prevL },
  ]
  saveState()

  flashSide.value = side
  window.clearTimeout(flashTimer)
  flashTimer = window.setTimeout(() => {
    flashSide.value = null
    pickNextPair()
  }, 190)
}

function undoLast(): void {
  const last = history.value[history.value.length - 1]
  if (!last) return
  const nextStats = { ...stats.value }
  if (last.prevW.wins === 0 && last.prevW.losses === 0) {
    delete nextStats[last.winner]
  } else {
    nextStats[last.winner] = last.prevW
  }
  if (last.prevL.wins === 0 && last.prevL.losses === 0) {
    delete nextStats[last.loser]
  } else {
    nextStats[last.loser] = last.prevL
  }
  stats.value = nextStats
  rounds.value = Math.max(0, rounds.value - 1)
  history.value = history.value.slice(0, -1)
  saveState()
}

function resetAll(): void {
  if (!confirmReset.value) {
    confirmReset.value = true
    window.clearTimeout(resetTimer)
    resetTimer = window.setTimeout(() => {
      confirmReset.value = false
    }, 3200)
    return
  }
  confirmReset.value = false
  stats.value = {}
  rounds.value = 0
  history.value = []
  saveState()
  pickNextPair()
}

/** 原七维评分排名表（1-indexed） */
const scoreRankMap = computed(() => {
  const sorted = [...list.value].sort((a, b) => b.score - a.score)
  const map = new Map<string, number>()
  sorted.forEach((item, idx) => map.set(item.name, idx + 1))
  return map
})

const rankedRows = computed(() => {
  const rows = list.value.map((entry) => {
    const st = getStat(entry.name)
    return {
      entry,
      elo: st.elo,
      wins: st.wins,
      losses: st.losses,
      games: st.wins + st.losses,
      scoreRank: scoreRankMap.value.get(entry.name) ?? list.value.length,
    }
  })

  rows.sort((a, b) => {
    if (b.elo !== a.elo) return b.elo - a.elo
    if (b.wins !== a.wins) return b.wins - a.wins
    return b.entry.score - a.entry.score
  })

  return rows.map((row, idx) => ({
    ...row,
    eloRank: idx + 1,
    // 正值 = 潜意识排得比理性总分更高（被总分低估的真爱）
    delta: row.scoreRank - (idx + 1),
  }))
})

const visibleRows = computed(() => {
  const base =
    filterMode.value === 'played' ? rankedRows.value.filter((r) => r.games > 0) : rankedRows.value
  return base.slice(0, 60)
})

const playedCount = computed(() => rankedRows.value.filter((r) => r.games > 0).length)

const biggestSurprise = computed(() => {
  const played = rankedRows.value.filter((r) => r.games >= 2)
  if (!played.length) return null
  return [...played].sort((a, b) => b.delta - a.delta)[0] ?? null
})

function exportJson(): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    rounds: rounds.value,
    ranking: rankedRows.value
      .filter((r) => r.games > 0)
      .map((r) => ({
        eloRank: r.eloRank,
        name: r.entry.name,
        elo: r.elo,
        wins: r.wins,
        losses: r.losses,
        score10: Number(score10(r.entry.score)),
        scoreRank: r.scoreRank,
        delta: r.delta,
      })),
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `anime-elo-ranking-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
}

function onKeydown(e: KeyboardEvent): void {
  const tag = (e.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
    e.preventDefault()
    choose('left')
  } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
    e.preventDefault()
    choose('right')
  } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
    e.preventDefault()
    pickNextPair()
  } else if (e.key === 'z' || e.key === 'Z') {
    if (history.value.length) {
      e.preventDefault()
      undoLast()
    }
  }
}

onMounted(async () => {
  loadState()
  window.addEventListener('keydown', onKeydown)
  try {
    list.value = await loadAnimeList()
    pickNextPair()
  } catch {
    error.value = '番剧评分数据加载失败，请稍后刷新重试。'
  } finally {
    loading.value = false
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  window.clearTimeout(resetTimer)
  window.clearTimeout(flashTimer)
})
</script>

<template>
  <div class="arena-wrap">
    <p v-if="loading" class="arena-state">正在点将入场……</p>
    <p v-else-if="error" class="arena-state is-error">{{ error }}</p>

    <template v-else>
      <!-- 顶部战况与控制栏 -->
      <div class="arena-bar">
        <div class="arena-stats">
          <span class="stat-pill">
            <Swords :size="13" :stroke-width="2" aria-hidden="true" />
            已对决
            <strong>{{ rounds }}</strong>
            轮
          </span>
          <span class="stat-pill">
            已参战
            <strong>{{ playedCount }}</strong>
            / {{ list.length }} 部
          </span>
          <span v-if="biggestSurprise && biggestSurprise.delta > 0" class="stat-pill is-accent">
            <Trophy :size="13" :stroke-width="2" aria-hidden="true" />
            黑马：{{ biggestSurprise.entry.name }}（+{{ biggestSurprise.delta }} 位）
          </span>
        </div>

        <div class="arena-ctrls">
          <button
            type="button"
            class="ctrl-btn"
            :class="{ active: blindMode }"
            @click="blindMode = !blindMode"
          >
            <EyeOff v-if="blindMode" :size="13" :stroke-width="2" aria-hidden="true" />
            <Eye v-else :size="13" :stroke-width="2" aria-hidden="true" />
            {{ blindMode ? '盲评中' : '显示原分' }}
          </button>
          <button type="button" class="ctrl-btn" :disabled="!history.length" @click="undoLast">
            <Undo2 :size="13" :stroke-width="2" aria-hidden="true" />
            撤回 (Z)
          </button>
          <button type="button" class="ctrl-btn" @click="pickNextPair">
            <Shuffle :size="13" :stroke-width="2" aria-hidden="true" />
            换一组 (↓)
          </button>
          <button type="button" class="ctrl-btn" :disabled="playedCount === 0" @click="exportJson">
            <Download :size="13" :stroke-width="2" aria-hidden="true" />
            导出 JSON
          </button>
          <button
            type="button"
            class="ctrl-btn"
            :class="{ danger: confirmReset }"
            :disabled="rounds === 0"
            @click="resetAll"
          >
            <RotateCcw :size="13" :stroke-width="2" aria-hidden="true" />
            {{ confirmReset ? '再点确认清空' : '重置天梯' }}
          </button>
        </div>
      </div>

      <!-- 1v1 擂台区 -->
      <section v-if="pair" class="duel-stage" aria-label="番剧 1v1 擂台">
        <button
          type="button"
          class="duel-card"
          :class="{ 'is-picked': flashSide === 'left' }"
          @click="choose('left')"
        >
          <span class="duel-key">
            <ArrowLeft :size="12" aria-hidden="true" />
            左 / A
          </span>
          <div class="duel-cover">
            <img :src="coverUrl(pair[0])" :alt="pair[0].name" loading="eager" decoding="async" />
          </div>
          <div class="duel-info">
            <h3 class="duel-name">{{ pair[0].name }}</h3>
            <p class="duel-meta">
              <span>{{ pair[0].year }} 年</span>
              <span>· Elo {{ getStat(pair[0].name).elo }}</span>
              <span v-if="!blindMode">· 原分 {{ score10(pair[0].score) }}</span>
            </p>
          </div>
        </button>

        <div class="duel-vs" aria-hidden="true">
          <span class="vs-badge">VS</span>
          <small>凭直觉选更喜欢的一部</small>
        </div>

        <button
          type="button"
          class="duel-card"
          :class="{ 'is-picked': flashSide === 'right' }"
          @click="choose('right')"
        >
          <span class="duel-key">
            右 / D
            <ArrowRight :size="12" aria-hidden="true" />
          </span>
          <div class="duel-cover">
            <img :src="coverUrl(pair[1])" :alt="pair[1].name" loading="eager" decoding="async" />
          </div>
          <div class="duel-info">
            <h3 class="duel-name">{{ pair[1].name }}</h3>
            <p class="duel-meta">
              <span>{{ pair[1].year }} 年</span>
              <span>· Elo {{ getStat(pair[1].name).elo }}</span>
              <span v-if="!blindMode">· 原分 {{ score10(pair[1].score) }}</span>
            </p>
          </div>
        </button>
      </section>

      <!-- 潜意识天梯 vs 原七维总分反差榜 -->
      <section class="ladder-box" aria-label="Elo 潜意识天梯">
        <header class="ladder-head">
          <div>
            <h3 class="ladder-title">潜意识天梯 × 理性总分反差榜</h3>
            <p class="ladder-sub">
              「反差 Δ = 原总分排名 − Elo 排名」：正值越大，说明你潜意识里比打分表更偏爱它。
            </p>
          </div>
          <div class="ladder-tabs">
            <button
              type="button"
              class="ctrl-btn"
              :class="{ active: filterMode === 'played' }"
              @click="filterMode = 'played'"
            >
              已参战（{{ playedCount }}）
            </button>
            <button
              type="button"
              class="ctrl-btn"
              :class="{ active: filterMode === 'all' }"
              @click="filterMode = 'all'"
            >
              全部（{{ list.length }}）
            </button>
          </div>
        </header>

        <p v-if="visibleRows.length === 0" class="arena-empty">
          点上方任意一张封面打响第一轮，潜意识天梯就会实时刷新。
        </p>

        <div v-else class="ladder-table-wrap">
          <table class="ladder-table">
            <thead>
              <tr>
                <th>#</th>
                <th>作品</th>
                <th>Elo</th>
                <th>胜 / 负</th>
                <th>原总分</th>
                <th>反差 Δ</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in visibleRows" :key="row.entry.name">
                <td class="col-num">{{ row.eloRank }}</td>
                <td class="col-name">
                  <img
                    :src="coverUrl(row.entry)"
                    :alt="row.entry.name"
                    class="mini-cover"
                    width="28"
                    height="40"
                    loading="lazy"
                  />
                  <div>
                    <span class="row-title">{{ row.entry.name }}</span>
                    <small class="row-year">{{ row.entry.year }}</small>
                  </div>
                </td>
                <td class="col-mono">
                  <strong>{{ row.elo }}</strong>
                </td>
                <td class="col-mono">{{ row.wins }}W - {{ row.losses }}L</td>
                <td class="col-mono">
                  {{ score10(row.entry.score) }}
                  <small class="muted">(#{{ row.scoreRank }})</small>
                </td>
                <td class="col-mono">
                  <span
                    class="delta-chip"
                    :class="{
                      'is-up': row.delta > 0,
                      'is-down': row.delta < 0,
                    }"
                  >
                    {{ row.delta > 0 ? `+${row.delta}` : row.delta }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.arena-wrap {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.arena-state,
.arena-empty {
  padding: 36px 16px;
  text-align: center;
  font-size: 13.5px;
  color: var(--ink-soft);
}

.arena-state.is-error {
  color: var(--accent);
}

.arena-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.arena-stats,
.arena-ctrls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.stat-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  font-size: 12px;
  color: var(--ink-soft);
}

.stat-pill strong {
  color: var(--ink);
  font-family: var(--font-mono);
}

.stat-pill.is-accent {
  border-color: color-mix(in srgb, var(--accent) 40%, var(--line));
  color: var(--accent);
}

.ctrl-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12px;
  cursor: pointer;
  transition:
    border-color 0.16s var(--ease-out),
    background 0.16s var(--ease-out),
    color 0.16s var(--ease-out);
}

.ctrl-btn:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent);
}

.ctrl-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.ctrl-btn.active {
  background: color-mix(in srgb, var(--accent) 14%, var(--surface));
  border-color: var(--accent);
  color: var(--accent);
}

.ctrl-btn.danger {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
}

/* ── 擂台 ── */
.duel-stage {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 18px;
}

.duel-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 16px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: inherit;
  text-align: center;
  cursor: pointer;
  transition:
    transform 0.2s var(--ease-out),
    border-color 0.2s var(--ease-out),
    box-shadow 0.2s var(--ease-out);
}

.duel-card:hover {
  transform: translateY(-3px);
  border-color: var(--accent);
  box-shadow: var(--shadow-lift);
}

.duel-card.is-picked {
  border-color: var(--accent);
  transform: scale(1.02);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 26%, transparent);
}

.duel-key {
  position: absolute;
  top: 10px;
  right: 10px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
}

.duel-cover {
  width: min(210px, 100%);
  aspect-ratio: 7 / 10;
  border-radius: calc(var(--r-card) - 4px);
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--surface);
}

.duel-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.duel-name {
  margin: 0;
  font-family: var(--font-display);
  font-size: 18px;
  line-height: 1.3;
  color: var(--ink);
}

.duel-meta {
  margin: 4px 0 0;
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--ink-soft);
}

.duel-vs {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  color: var(--ink-soft);
}

.vs-badge {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-family: var(--font-display);
  font-size: 16px;
  color: var(--bg);
  background: var(--accent);
  box-shadow: var(--shadow);
}

.duel-vs small {
  font-size: 11px;
  white-space: nowrap;
}

/* ── 天梯表 ── */
.ladder-box {
  border-top: 1px dashed var(--line);
  padding-top: 20px;
}

.ladder-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}

.ladder-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 18px;
  color: var(--ink);
}

.ladder-sub {
  margin: 4px 0 0;
  font-size: 12.5px;
  color: var(--ink-soft);
}

.ladder-tabs {
  display: flex;
  gap: 6px;
}

.ladder-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: var(--r-card);
}

.ladder-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.ladder-table th,
.ladder-table td {
  padding: 9px 12px;
  border-bottom: 1px solid var(--line);
  text-align: left;
}

.ladder-table th {
  background: var(--bg-soft);
  font-size: 11.5px;
  color: var(--ink-soft);
  font-weight: 600;
}

.ladder-table tbody tr:last-child td {
  border-bottom: none;
}

.col-num {
  width: 42px;
  font-family: var(--font-mono);
  color: var(--ink-soft);
}

.col-name {
  display: flex;
  align-items: center;
  gap: 10px;
}

.mini-cover {
  border-radius: 4px;
  object-fit: cover;
  border: 1px solid var(--line);
  flex-shrink: 0;
}

.row-title {
  display: block;
  font-weight: 600;
  color: var(--ink);
}

.row-year,
.muted {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
}

.col-mono {
  font-family: var(--font-mono);
  white-space: nowrap;
}

.delta-chip {
  display: inline-block;
  padding: 2px 7px;
  border-radius: var(--r-pill);
  font-size: 11.5px;
  background: var(--bg-soft);
  color: var(--ink-soft);
}

.delta-chip.is-up {
  background: color-mix(in srgb, var(--local-ink) 18%, transparent);
  color: var(--local-ink);
  font-weight: 700;
}

.delta-chip.is-down {
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--accent);
}

@media (max-width: 720px) {
  .duel-stage {
    grid-template-columns: 1fr;
  }

  .duel-vs {
    flex-direction: row;
    justify-content: center;
  }

  .duel-cover {
    width: 150px;
  }
}
</style>
