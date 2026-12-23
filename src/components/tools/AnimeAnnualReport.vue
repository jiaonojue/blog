<script setup lang="ts">
/**
 * F4 · Bangumi 本季追番进度看板 & 年度观影总结。
 *
 * 联动 B4 追番清单（含 Bangumi 双向同步）与站内 9,312 部动漫年表：
 *   1. 上半部分：本季「在看」进度看板，直接点 +1 话并回推 Bangumi；
 *   2. 下半部分：可按「我的追番清单 / 站主评分档案」统计总话数、估算时长、
 *      最爱制作社与年代分布，并纯 Canvas 2D 导出同人志封底风年度总结卡 PNG。
 */
import { computed, onMounted, ref } from 'vue'
import {
  Bookmark,
  CalendarDays,
  Clock,
  Download,
  ExternalLink,
  Minus,
  Plus,
  Sparkles,
} from '@lucide/vue'
import { loadBrowse } from '@/composables/useAnimeChronicle'
import { loadAnimeList, normalizeTitle, type AnimeEntry } from '@/composables/useAnimeList'
import { WATCH_TYPES, useBangumiSync } from '@/composables/useBangumiSync'
import { unlockStamp } from '@/composables/useStampBook'
import { withBase } from '@/composables/useContent'
import WatchlistDrawer from '@/components/content/WatchlistDrawer.vue'
import type { AnimeCard } from '@/types/anime'

const { entries, isConnected, config, stepEpisode } = useBangumiSync()

const browseMapById = ref<Map<string, AnimeCard>>(new Map())
const browseMapByTitle = ref<Map<string, AnimeCard>>(new Map())
const ratedList = ref<AnimeEntry[]>([])
const loading = ref(true)
const sourceMode = ref<'watchlist' | 'rated'>('watchlist')
const drawerOpen = ref(false)
const exporting = ref(false)
const exportMsg = ref('')

const watchingNow = computed(() => entries.value.filter((x) => x.type === 3))

function resolveCover(cover?: string): string {
  if (!cover) return ''
  return /^https?:\/\//i.test(cover) ? cover : withBase(cover)
}

interface UnifiedStatItem {
  title: string
  year: number
  studio: string
  eps: number
  type: number
  score?: number
}

const statItems = computed<UnifiedStatItem[]>(() => {
  if (sourceMode.value === 'watchlist' && entries.value.length > 0) {
    return entries.value.map((e) => {
      const card =
        (e.id ? browseMapById.value.get(e.id) : undefined) ??
        browseMapByTitle.value.get(normalizeTitle(e.title))
      const eps = e.epStatus > 0 ? e.epStatus : e.type === 2 ? e.totalEps || 12 : 0
      return {
        title: e.title,
        year: e.year || card?.year || 0,
        studio: card?.studio || '',
        eps,
        type: e.type,
        score: e.rate,
      }
    })
  }

  return ratedList.value.map((r) => {
    const card = browseMapByTitle.value.get(normalizeTitle(r.name))
    return {
      title: r.name,
      year: r.year,
      studio: card?.studio || '',
      eps: 12,
      type: 2,
      score: Math.round((r.score / 1800) * 10) / 10,
    }
  })
})

const totalShows = computed(() => statItems.value.length)
const totalEps = computed(() => statItems.value.reduce((s, x) => s + x.eps, 0))
const totalHours = computed(() => Math.round((totalEps.value * 24) / 60))

const statusBreakdown = computed(() => {
  const total = Math.max(1, statItems.value.length)
  return WATCH_TYPES.map((t) => {
    const count = statItems.value.filter((x) => x.type === t.type).length
    return {
      ...t,
      count,
      pct: Math.round((count / total) * 100),
    }
  })
})

const topStudios = computed(() => {
  const map = new Map<string, number>()
  for (const x of statItems.value) {
    if (!x.studio) continue
    map.set(x.studio, (map.get(x.studio) ?? 0) + 1)
  }
  const rows = [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)
  const max = Math.max(1, rows[0]?.[1] ?? 1)
  return rows.map(([name, count]) => ({
    name,
    count,
    pct: Math.round((count / max) * 100),
  }))
})

const topYears = computed(() => {
  const map = new Map<number, number>()
  for (const x of statItems.value) {
    if (x.year >= 1995) map.set(x.year, (map.get(x.year) ?? 0) + 1)
  }
  const rows = [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)
  const max = Math.max(1, rows[0]?.[1] ?? 1)
  return rows.map(([year, count]) => ({
    year,
    count,
    pct: Math.round((count / max) * 100),
  }))
})

function rrect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

async function exportAnnualCard(): Promise<void> {
  exporting.value = true
  exportMsg.value = '正在印制同人志封底年鉴卡…'
  try {
    const W = 1080
    const H = 1440
    const cv = document.createElement('canvas')
    cv.width = W
    cv.height = H
    const ctx = cv.getContext('2d')
    if (!ctx) throw new Error('Canvas 不可用')

    const cs = getComputedStyle(document.documentElement)
    const get = (k: string, fb: string) => cs.getPropertyValue(k).trim() || fb
    const bg = get('--bg', '#fff8f4')
    const bgSoft = get('--bg-soft', '#fdefe9')
    const surface = get('--surface', '#ffffff')
    const ink = get('--ink', '#211c22')
    const inkSoft = get('--ink-soft', '#6b6270')
    const line = get('--line', '#eadfd8')
    const accent = get('--accent', '#ff5c8a')
    const localInk = get('--local-ink', '#2f8a68')
    const stampInk = get('--stamp-ink', '#c93c56')
    const fontDisplay = get('--font-display', 'sans-serif')
    const fontBody = get('--font-body', 'sans-serif')
    const fontMono = get('--font-mono', 'monospace')

    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)

    rrect(ctx, 36, 36, W - 72, H - 72, 28)
    ctx.fillStyle = surface
    ctx.fill()
    ctx.strokeStyle = line
    ctx.lineWidth = 2
    ctx.stroke()

    // 刊头胶带
    ctx.fillStyle = accent
    rrect(ctx, 84, 86, 232, 34, 17)
    ctx.fill()
    ctx.fillStyle = surface
    ctx.font = `700 15px ${fontMono}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('ANNUAL ANIME ALMANAC', 84 + 116, 103)

    const ownerName =
      sourceMode.value === 'watchlist' && config.value.user
        ? `${config.value.user.nickname} 的观影年鉴`
        : sourceMode.value === 'watchlist'
          ? '我的追番观影年鉴'
          : '回声记录 · 番剧档案年鉴'

    ctx.textAlign = 'left'
    ctx.fillStyle = ink
    ctx.font = `700 50px ${fontDisplay}`
    ctx.fillText(ownerName, 84, 178)

    ctx.fillStyle = inkSoft
    ctx.font = `400 21px ${fontBody}`
    ctx.fillText(
      `统计样本：${totalShows.value} 部作品 · 生成于 ${new Date().toISOString().slice(0, 10)}`,
      84,
      228,
    )

    // 3 大核心数字卡片
    const kpis = [
      { label: '记录番剧', val: `${totalShows.value} 部`, col: accent },
      { label: '累计话数', val: `${totalEps.value} 话`, col: localInk },
      { label: '折合时长', val: `${totalHours.value} 小时`, col: stampInk },
    ]
    const kw = 288
    kpis.forEach((k, i) => {
      const kx = 84 + i * (kw + 24)
      rrect(ctx, kx, 286, kw, 146, 20)
      ctx.fillStyle = bgSoft
      ctx.fill()
      ctx.strokeStyle = line
      ctx.lineWidth = 1.5
      ctx.stroke()

      ctx.fillStyle = inkSoft
      ctx.font = `400 18px ${fontBody}`
      ctx.fillText(k.label, kx + 24, 326)

      ctx.fillStyle = k.col
      ctx.font = `700 44px ${fontDisplay}`
      ctx.fillText(k.val, kx + 24, 384)
    })

    // 偏爱制作社柱状图
    ctx.fillStyle = ink
    ctx.font = `700 26px ${fontDisplay}`
    ctx.fillText('最常相遇的动画制作社 Top 6', 84, 500)

    topStudios.value.forEach((st, i) => {
      const y = 548 + i * 56
      ctx.fillStyle = ink
      ctx.font = `600 18px ${fontBody}`
      ctx.textAlign = 'left'
      ctx.fillText(st.name, 84, y + 18)

      rrect(ctx, 320, y + 6, 560, 22, 11)
      ctx.fillStyle = bgSoft
      ctx.fill()
      rrect(ctx, 320, y + 6, Math.max(24, (560 * st.pct) / 100), 22, 11)
      ctx.fillStyle = i === 0 ? accent : localInk
      ctx.fill()

      ctx.fillStyle = inkSoft
      ctx.font = `700 18px ${fontMono}`
      ctx.textAlign = 'right'
      ctx.fillText(`${st.count} 部`, W - 84, y + 18)
    })

    // 年代高峰
    ctx.textAlign = 'left'
    ctx.fillStyle = ink
    ctx.font = `700 26px ${fontDisplay}`
    ctx.fillText('最偏爱的新番年份', 84, 944)

    topYears.value.forEach((yr, i) => {
      const col = i % 3
      const row = Math.floor(i / 3)
      const x = 84 + col * 312
      const y = 988 + row * 110
      rrect(ctx, x, y, 288, 90, 18)
      ctx.fillStyle = bgSoft
      ctx.fill()
      ctx.strokeStyle = line
      ctx.lineWidth = 1.2
      ctx.stroke()

      ctx.fillStyle = accent
      ctx.font = `700 30px ${fontMono}`
      ctx.fillText(`${yr.year}`, x + 22, y + 40)
      ctx.fillStyle = inkSoft
      ctx.font = `400 18px ${fontBody}`
      ctx.fillText(`共 ${yr.count} 部作品`, x + 22, y + 68)
    })

    // 封底朱红印章
    ctx.save()
    ctx.translate(W - 150, H - 150)
    ctx.rotate(-0.14)
    rrect(ctx, -48, -48, 96, 96, 16)
    ctx.strokeStyle = stampInk
    ctx.lineWidth = 4
    ctx.stroke()
    ctx.fillStyle = stampInk
    ctx.font = `700 30px ${fontDisplay}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('年鉴', 0, 2)
    ctx.restore()

    ctx.textAlign = 'left'
    ctx.fillStyle = inkSoft
    ctx.font = `400 16px ${fontBody}`
    ctx.fillText('回声记录 · 同人志封底年鉴（纯浏览器本地绘制）', 84, H - 92)

    const blob = await new Promise<Blob | null>((resolve) => cv.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('生成 PNG 失败')
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `anime-annual-report-${new Date().toISOString().slice(0, 10)}.png`
    a.click()
    URL.revokeObjectURL(url)
    exportMsg.value = '年度观影年鉴卡已下载！'
    unlockStamp('annual-report')
  } catch (err) {
    exportMsg.value = err instanceof Error ? err.message : '导出失败'
  } finally {
    exporting.value = false
  }
}

onMounted(async () => {
  if (entries.value.length < 3) {
    sourceMode.value = 'rated'
  }
  try {
    const [browse, rated] = await Promise.all([loadBrowse(), loadAnimeList().catch(() => [])])
    const byId = new Map<string, AnimeCard>()
    const byTitle = new Map<string, AnimeCard>()
    for (const c of browse) {
      byId.set(c.id, c)
      byTitle.set(normalizeTitle(c.title), c)
    }
    browseMapById.value = byId
    browseMapByTitle.value = byTitle
    ratedList.value = rated
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="annual-wrap">
    <!-- 一、本季在看追番进度看板 -->
    <section class="watching-panel">
      <header class="panel-head">
        <div>
          <span class="kicker">
            <CalendarDays :size="12" aria-hidden="true" />
            SEASON WATCH BOARD · BANGUMI SYNC
          </span>
          <h3 class="panel-title">当前在看进度看板</h3>
        </div>
        <button type="button" class="act-btn" @click="drawerOpen = true">
          <Bookmark :size="13" aria-hidden="true" />
          {{ isConnected ? `已连 Bangumi (@${config.user?.username})` : '绑定 Bangumi / 管理追番' }}
        </button>
      </header>

      <div v-if="watchingNow.length" class="watching-grid">
        <article v-for="item in watchingNow" :key="item.key" class="watch-card">
          <img
            v-if="item.cover"
            :src="resolveCover(item.cover)"
            :alt="item.title"
            class="watch-cover"
            width="54"
            height="76"
          />
          <div class="watch-body">
            <RouterLink v-if="item.id" :to="`/anime/${item.id}`" class="watch-name">
              {{ item.title }}
            </RouterLink>
            <a
              v-else-if="item.bgmId"
              :href="`https://bgm.tv/subject/${item.bgmId}`"
              target="_blank"
              rel="noopener noreferrer"
              class="watch-name"
            >
              {{ item.title }}
              <ExternalLink :size="11" aria-hidden="true" />
            </a>
            <span v-else class="watch-name">{{ item.title }}</span>

            <div class="watch-progress-track">
              <div
                class="watch-progress-fill"
                :style="{
                  width: `${Math.min(100, Math.round((item.epStatus / Math.max(1, item.totalEps || 12)) * 100))}%`,
                }"
              />
            </div>

            <div class="watch-ctrl">
              <span class="watch-ep">
                第 {{ item.epStatus }}{{ item.totalEps ? ` / ${item.totalEps}` : '' }} 话
              </span>
              <div class="step-btns">
                <button
                  type="button"
                  class="step-btn"
                  :disabled="item.epStatus <= 0"
                  aria-label="减一话"
                  @click="stepEpisode(item.key, -1)"
                >
                  <Minus :size="11" />
                </button>
                <button
                  type="button"
                  class="step-btn is-plus"
                  aria-label="加一话"
                  @click="stepEpisode(item.key, 1)"
                >
                  <Plus :size="11" />
                  <span>+1 话</span>
                </button>
              </div>
            </div>
          </div>
        </article>
      </div>

      <p v-else class="empty-board">
        当前追番清单里还没有「在看」作品。点击右上角按钮即可绑定 Bangumi
        一键拉取你在看的动画，或去动漫年表标记在看作品。
      </p>
    </section>

    <!-- 二、年度观影总结 & 同人志封底卡 -->
    <section class="report-panel">
      <header class="panel-head">
        <div>
          <span class="kicker">
            <Sparkles :size="12" aria-hidden="true" />
            ANNUAL ANIME SUMMARY
          </span>
          <h3 class="panel-title">观影年鉴统计 & 封底总结卡</h3>
        </div>

        <div class="report-ctrls">
          <button
            type="button"
            class="act-btn"
            :class="{ active: sourceMode === 'watchlist' }"
            :disabled="entries.length === 0"
            @click="sourceMode = 'watchlist'"
          >
            我的追番清单 ({{ entries.length }})
          </button>
          <button
            type="button"
            class="act-btn"
            :class="{ active: sourceMode === 'rated' }"
            @click="sourceMode = 'rated'"
          >
            站主评分档案 ({{ ratedList.length }})
          </button>
          <button
            type="button"
            class="act-btn is-primary"
            :disabled="exporting || loading"
            @click="exportAnnualCard"
          >
            <Download :size="13" aria-hidden="true" />
            {{ exporting ? '印制中…' : '导出封底年鉴 PNG' }}
          </button>
        </div>
      </header>

      <p v-if="exportMsg" class="export-tip">{{ exportMsg }}</p>

      <div class="kpi-row">
        <div class="kpi-box">
          <span class="kpi-label">统计作品总数</span>
          <strong class="kpi-val">
            {{ totalShows }}
            <small>部</small>
          </strong>
        </div>
        <div class="kpi-box">
          <span class="kpi-label">累计观看话数</span>
          <strong class="kpi-val is-local">
            {{ totalEps }}
            <small>话</small>
          </strong>
        </div>
        <div class="kpi-box">
          <span class="kpi-label">
            <Clock :size="12" aria-hidden="true" />
            折合观影时长（按 24 分钟/话）
          </span>
          <strong class="kpi-val is-accent">
            {{ totalHours }}
            <small>小时</small>
          </strong>
        </div>
      </div>

      <div class="charts-row">
        <div class="chart-card">
          <h4>最常相遇的制作社 Top 6</h4>
          <div v-if="topStudios.length" class="bar-list">
            <div v-for="s in topStudios" :key="s.name" class="bar-item">
              <span class="bar-name">{{ s.name }}</span>
              <div class="bar-track">
                <div class="bar-fill is-local" :style="{ width: `${s.pct}%` }" />
              </div>
              <span class="bar-num">{{ s.count }} 部</span>
            </div>
          </div>
          <p v-else class="empty-board">暂无制作社统计数据</p>
        </div>

        <div class="chart-card">
          <h4>最偏爱的番剧年份 & 状态构成</h4>
          <div class="bar-list">
            <div v-for="y in topYears" :key="y.year" class="bar-item">
              <span class="bar-name">{{ y.year }} 年</span>
              <div class="bar-track">
                <div class="bar-fill" :style="{ width: `${y.pct}%` }" />
              </div>
              <span class="bar-num">{{ y.count }} 部</span>
            </div>
          </div>

          <div v-if="sourceMode === 'watchlist'" class="status-pills">
            <span v-for="st in statusBreakdown" :key="st.type" class="st-chip">
              {{ st.label }} {{ st.count }} ({{ st.pct }}%)
            </span>
          </div>
        </div>
      </div>
    </section>

    <WatchlistDrawer :open="drawerOpen" @close="drawerOpen = false" />
  </div>
</template>

<style scoped>
.annual-wrap {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.panel-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}

.kicker {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.06em;
  color: var(--local-ink);
}

.panel-title {
  margin: 4px 0 0;
  font-family: var(--font-display);
  font-size: 20px;
  color: var(--ink);
}

.report-ctrls {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.act-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12px;
  cursor: pointer;
}

.act-btn:hover:not(:disabled),
.act-btn.active {
  border-color: var(--accent);
  color: var(--accent);
}

.act-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.act-btn.is-primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
}

.act-btn.is-primary:hover:not(:disabled) {
  color: var(--accent-ink);
  filter: brightness(1.07);
}

.export-tip {
  margin: 0 0 12px;
  font-size: 12.5px;
  color: var(--local-ink);
}

.watching-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}

.watch-card {
  display: grid;
  grid-template-columns: 54px minmax(0, 1fr);
  gap: 11px;
  padding: 10px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.watch-cover {
  border-radius: 6px;
  object-fit: cover;
  border: 1px solid var(--line);
}

.watch-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
}

.watch-name {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
  text-decoration: none;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.watch-name:hover {
  color: var(--accent);
}

.watch-progress-track {
  height: 6px;
  border-radius: var(--r-pill);
  background: var(--surface);
  overflow: hidden;
}

.watch-progress-fill {
  height: 100%;
  border-radius: var(--r-pill);
  background: var(--local-ink);
}

.watch-ctrl {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.watch-ep {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--ink-soft);
}

.step-btns {
  display: flex;
  gap: 5px;
}

.step-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 11.5px;
  cursor: pointer;
}

.step-btn.is-plus {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
  color: var(--accent);
  font-weight: 600;
}

.empty-board {
  padding: 20px 16px;
  border-radius: var(--r-input);
  border: 1px dashed var(--line);
  background: var(--bg-soft);
  font-size: 13px;
  color: var(--ink-soft);
  margin: 0;
}

.report-panel {
  border-top: 1px dashed var(--line);
  padding-top: 20px;
}

.kpi-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}

.kpi-box {
  padding: 14px 16px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.kpi-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.kpi-val {
  display: block;
  margin-top: 6px;
  font-family: var(--font-display);
  font-size: 26px;
  color: var(--ink);
}

.kpi-val small {
  font-family: var(--font-body);
  font-size: 13px;
  color: var(--ink-soft);
}

.kpi-val.is-local {
  color: var(--local-ink);
}

.kpi-val.is-accent {
  color: var(--accent);
}

.charts-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 14px;
}

.chart-card {
  padding: 15px 16px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.chart-card h4 {
  margin: 0 0 12px;
  font-size: 13.5px;
  color: var(--ink);
}

.bar-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.bar-item {
  display: grid;
  grid-template-columns: 116px minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  font-size: 12px;
}

.bar-name {
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bar-track {
  height: 9px;
  border-radius: var(--r-pill);
  background: var(--surface);
  border: 1px solid var(--line);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: var(--r-pill);
  background: var(--accent);
}

.bar-fill.is-local {
  background: var(--local-ink);
}

.bar-num {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--ink-soft);
}

.status-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
}

.st-chip {
  padding: 2px 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  font-size: 11px;
  color: var(--ink-soft);
}
</style>
