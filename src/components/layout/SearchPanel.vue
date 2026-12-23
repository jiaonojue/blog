<script setup lang="ts">
/**
 * 全能命令与跨库检索面板（D1）—— 按 / 或 Ctrl/Cmd + K 打开。
 *
 * 【四路能力合一，零首屏开销】
 *   1. 快捷命令（空输入或输入 > 前缀）：切日夜主题、进皇城 PK、口味报告、
 *      追番同步、4K 查谱台、随机文章、摸鱼抽签；
 *   2. 文章全文检索：Pagefind 静态索引（开发期自动回退匹配 posts 元数据）；
 *   3. 9,312 部番剧检索：懒加载 browse.json，回车直达 /anime/:id；
 *   4. 1,470 首 4K 谱面检索：懒加载 bms/index.json，回车自动跳转摸鱼查谱台并打开该谱。
 *   同时保留隐藏入口：输入 lingjueding 回车进节奏地牢。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  BookOpen,
  CalendarDays,
  Command,
  Dices,
  Film,
  Music2,
  Search,
  Sparkles,
  Sun,
  Swords,
  Tv,
  X,
} from '@lucide/vue'
import { posts, categoryLabel } from '@/composables/useContent'
import { loadBrowse } from '@/composables/useAnimeChronicle'
import { loadBmsIndex, requestOpenBmsChart } from '@/composables/useBmsLibrary'
import { setMoyuTab } from '@/composables/useMoyuZone'
import { openStampBook, totalStamps, unlockStamp, unlockedCount } from '@/composables/useStampBook'
import { resolvedTheme, settings } from '@/composables/useSettings'
import { site } from '@/data/site.config'
import { useRhythmEntry } from '@/lib/rhythm/entry'

type Scope = 'all' | 'post' | 'anime' | 'bms'

interface PaletteItem {
  id: string
  kind: 'cmd' | 'post' | 'anime' | 'bms'
  title: string
  sub?: string
  badge: string
  run: () => void | Promise<void>
}

interface PagefindResult {
  data: () => Promise<{ url: string; excerpt: string; meta: { title?: string } }>
}

interface PagefindModule {
  init?: () => Promise<void>
  search: (q: string) => Promise<{ results: PagefindResult[] }>
}

const router = useRouter()
const tryEnterRhythm = useRhythmEntry()

const open = ref(false)
const query = ref('')
const scope = ref<Scope>('all')
const activeIdx = ref(0)
const searching = ref(false)
const searched = ref(false)
const inputEl = ref<HTMLInputElement | null>(null)

const postHits = ref<PaletteItem[]>([])
const animeHits = ref<PaletteItem[]>([])
const bmsHits = ref<PaletteItem[]>([])

let pagefind: PagefindModule | null = null
let pagefindBroken = false
let seq = 0
let timer: ReturnType<typeof setTimeout> | null = null

async function ensurePagefind(): Promise<PagefindModule | null> {
  if (pagefind || pagefindBroken) return pagefind
  const base = site.base.endsWith('/') ? site.base : `${site.base}/`
  try {
    const mod = (await import(/* @vite-ignore */ `${base}pagefind/pagefind.js`)) as PagefindModule
    await mod.init?.()
    pagefind = mod
    return mod
  } catch {
    pagefindBroken = true
    return null
  }
}

async function gotoMoyuTab(tabIdx: number) {
  setMoyuTab(tabIdx)
  if (router.currentRoute.value.path === '/') {
    document.getElementById('moyu')?.scrollIntoView({ behavior: 'smooth' })
  } else {
    await router.push({ path: '/', hash: '#moyu' })
    window.setTimeout(() => {
      document.getElementById('moyu')?.scrollIntoView({ behavior: 'smooth' })
    }, 180)
  }
}

/* ── 快捷命令列表 ───────────────────────────────────────── */

const commands = computed<PaletteItem[]>(() => [
  {
    id: 'cmd-theme',
    kind: 'cmd',
    title: resolvedTheme.value === 'neon' ? '切换到日间暖纸主题' : '切换到夜间霓虹主题',
    sub: '即时切换全站与节奏地牢配色',
    badge: '指令',
    run: () => {
      settings.value.theme = resolvedTheme.value === 'neon' ? 'daylight' : 'neon'
    },
  },
  {
    id: 'cmd-bms',
    kind: 'cmd',
    title: '打开 4K BMS 查谱与游玩台',
    sub: '1,470 张 DJMAX 谱面 · 慢速练谱与区间循环',
    badge: '摸鱼',
    run: () => gotoMoyuTab(6),
  },
  {
    id: 'cmd-arknights',
    kind: 'cmd',
    title: '打开明日方舟中日双语剧情文库',
    sub: '89 卷 1,567 节中上日下 / 左右并排 / 隐藏译文点句展开',
    badge: '摸鱼',
    run: () => gotoMoyuTab(7),
  },
  {
    id: 'cmd-watchlist',
    kind: 'cmd',
    title: '我的追番单 & Bangumi 同步',
    sub: '在看集数 +1 · 同步 Bangumi 收藏与进度',
    badge: '番剧',
    run: () => void router.push({ path: '/anime', query: { watchlist: '1' } }),
  },
  {
    id: 'cmd-pk',
    kind: 'cmd',
    title: '番剧二选一皇城 PK 台',
    sub: '用 Elo 天梯测出潜意识里的最爱神作',
    badge: '工具',
    run: () => void router.push({ path: '/tools', query: { tab: 'pk' } }),
  },
  {
    id: 'cmd-taste',
    kind: 'cmd',
    title: '番剧口味基因报告 & 生涯九宫格',
    sub: '七维偏好画像 + 一键导出同人志风九宫格海报',
    badge: '工具',
    run: () => void router.push({ path: '/tools', query: { tab: 'taste' } }),
  },
  {
    id: 'cmd-galaxy',
    kind: 'cmd',
    title: '二次元制作社星图（9,312 部宇宙）',
    sub: '缩放漫游 24 大制作社星系 · 自动点亮已看番剧',
    badge: '星图',
    run: () => void router.push({ path: '/tools', query: { tab: 'galaxy' } }),
  },
  {
    id: 'cmd-bingo',
    kind: 'cmd',
    title: '二次元浓度 5×5 番剧 Bingo',
    sub: '自动勾选追番与评分表 · 连线盖章并导出战绩图',
    badge: '玩法',
    run: () => void router.push({ path: '/tools', query: { tab: 'bingo' } }),
  },
  {
    id: 'cmd-timemachine',
    kind: 'cmd',
    title: '新番时空机 · 那年的电视指南',
    sub: '拨动 1995–2026 年份特刊 · 挑选穿越必追三部',
    badge: '时空',
    run: () => void router.push({ path: '/tools', query: { tab: 'timemachine' } }),
  },
  {
    id: 'cmd-annual',
    kind: 'cmd',
    title: 'Bangumi 在看周历 & 年度观影总结',
    sub: '实时 +1 话同步 · 导出同人志封底年鉴 PNG',
    badge: '年鉴',
    run: () => void router.push({ path: '/tools', query: { tab: 'annual' } }),
  },
  {
    id: 'cmd-scrapbook',
    kind: 'cmd',
    title: '同人志手账剪贴簿（自由拼贴）',
    sub: '番剧拍立得 / 文章便签 / 胶带印章 / 4K 曲票自由排版',
    badge: '手账',
    run: () => void router.push({ path: '/tools', query: { tab: 'scrapbook' } }),
  },
  {
    id: 'cmd-stamps',
    kind: 'cmd',
    title: `打开同人志集章护照（${unlockedCount.value} / ${totalStamps}）`,
    sub: '查看全站 14 枚隐藏印章与收集线索 · 导出纪念页',
    badge: '印章',
    run: () => openStampBook(),
  },
  {
    id: 'cmd-scores',
    kind: 'cmd',
    title: '打开我的番剧评分表',
    sub: '七维打分与 FLIP 排序',
    badge: '工具',
    run: () => void router.push({ path: '/tools', query: { tab: 'anime' } }),
  },
  {
    id: 'cmd-gacha',
    kind: 'cmd',
    title: '来一发番剧抽签',
    sub: '不知道补哪部？交给摸鱼抽签机',
    badge: '摸鱼',
    run: () => gotoMoyuTab(1),
  },
  {
    id: 'cmd-random-post',
    kind: 'cmd',
    title: '随机翻开一篇文章',
    sub: `从全站 ${posts.length} 篇文章里随手抽一話`,
    badge: '文章',
    run: () => {
      if (!posts.length) return
      const pick = posts[Math.floor(Math.random() * posts.length)]!
      void router.push(pick.path)
    },
  },
])

const isCommandMode = computed(() => {
  const q = query.value.trim()
  return q === '' || q.startsWith('>')
})

const filteredCommands = computed(() => {
  const raw = query.value.trim()
  if (!raw) return commands.value
  const kw = raw.replace(/^>\s*/, '').toLowerCase()
  if (!kw) return commands.value
  return commands.value.filter((c) =>
    `${c.title} ${c.sub ?? ''} ${c.badge}`.toLowerCase().includes(kw),
  )
})

const visibleItems = computed<PaletteItem[]>(() => {
  if (isCommandMode.value) return filteredCommands.value
  const out: PaletteItem[] = []
  if (scope.value === 'all' || scope.value === 'post') out.push(...postHits.value)
  if (scope.value === 'all' || scope.value === 'anime') out.push(...animeHits.value)
  if (scope.value === 'all' || scope.value === 'bms') out.push(...bmsHits.value)
  return out
})

watch(visibleItems, () => {
  activeIdx.value = 0
})

/* ── 三路并行跨库检索 ───────────────────────────────────── */

function searchPostsFallback(q: string): PaletteItem[] {
  const low = q.toLowerCase()
  return posts
    .filter((p) => `${p.title} ${p.summary} ${p.tags.join(' ')}`.toLowerCase().includes(low))
    .slice(0, 6)
    .map((p) => ({
      id: `post:${p.path}`,
      kind: 'post',
      title: p.title,
      sub: p.summary,
      badge: categoryLabel(p.category),
      run: () => void router.push(p.path),
    }))
}

async function searchPosts(q: string): Promise<PaletteItem[]> {
  const pf = await ensurePagefind()
  if (!pf) return searchPostsFallback(q)
  try {
    const res = await pf.search(q)
    const top = await Promise.all(res.results.slice(0, 10).map((r) => r.data()))
    const seen = new Set<string>()
    const out: PaletteItem[] = []
    const base = site.base.endsWith('/') ? site.base.slice(0, -1) : site.base
    for (const d of top) {
      const cleanUrl = d.url.replace(/\.html$/, '').replace(/\/index$/, '/')
      if (seen.has(cleanUrl)) continue
      seen.add(cleanUrl)
      const routePath =
        base && cleanUrl.startsWith(base) ? cleanUrl.slice(base.length) || '/' : cleanUrl
      out.push({
        id: `post:${cleanUrl}`,
        kind: 'post',
        title: d.meta.title?.trim() || '无标题',
        sub: d.excerpt.replace(/<[^>]+>/g, ''),
        badge: '文章',
        run: () => void router.push(routePath),
      })
      if (out.length >= 6) break
    }
    return out.length ? out : searchPostsFallback(q)
  } catch {
    return searchPostsFallback(q)
  }
}

async function searchAnime(q: string): Promise<PaletteItem[]> {
  try {
    const list = await loadBrowse()
    const low = q.toLowerCase()
    const matches: PaletteItem[] = []
    for (const a of list) {
      const hay = `${a.title} ${a.originalTitle} ${(a.aliases ?? []).join(' ')}`.toLowerCase()
      if (!hay.includes(low)) continue
      matches.push({
        id: `anime:${a.id}`,
        kind: 'anime',
        title: a.title,
        sub: `${a.year || '—'} · ${a.studio || a.tags.slice(0, 2).join(' / ') || '动漫年表'}${a.score10 ? ` · 评分 ${a.score10}` : ''}`,
        badge: '番剧',
        run: () => void router.push(`/anime/${a.id}`),
      })
      if (matches.length >= 6) break
    }
    return matches
  } catch {
    return []
  }
}

async function searchBms(q: string): Promise<PaletteItem[]> {
  try {
    const idx = await loadBmsIndex()
    const low = q.toLowerCase()
    const matches: PaletteItem[] = []
    for (const c of idx.charts) {
      const hay = `${c.title} ${c.artist} ${c.file} ${c.diff}`.toLowerCase()
      if (!hay.includes(low)) continue
      matches.push({
        id: `bms:${c.file}`,
        kind: 'bms',
        title: `${c.title} [${c.diff} ${c.level}★]`,
        sub: `${c.artist || '—'} · BPM ${c.bpm} · ${c.notes} 键`,
        badge: '4K谱',
        run: async () => {
          requestOpenBmsChart(c.file)
          await gotoMoyuTab(6)
        },
      })
      if (matches.length >= 6) break
    }
    return matches
  } catch {
    return []
  }
}

function onInput() {
  if (timer) clearTimeout(timer)
  const q = query.value.trim()
  if (!q || q.startsWith('>')) {
    postHits.value = []
    animeHits.value = []
    bmsHits.value = []
    searched.value = false
    searching.value = false
    return
  }
  searching.value = true
  timer = setTimeout(() => void runSearch(q), 180)
}

async function runSearch(q: string) {
  const mySeq = ++seq
  const [pRes, aRes, bRes] = await Promise.all([
    scope.value === 'all' || scope.value === 'post' ? searchPosts(q) : Promise.resolve([]),
    scope.value === 'all' || scope.value === 'anime' ? searchAnime(q) : Promise.resolve([]),
    scope.value === 'all' || scope.value === 'bms' ? searchBms(q) : Promise.resolve([]),
  ])
  if (mySeq !== seq) return
  postHits.value = pRes
  animeHits.value = aRes
  bmsHits.value = bRes
  searched.value = true
  searching.value = false
}

watch(scope, () => {
  const q = query.value.trim()
  if (q && !q.startsWith('>')) void runSearch(q)
})

function executeItem(item: PaletteItem | undefined) {
  if (!item) return
  hide()
  void item.run()
}

function onInputKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (visibleItems.value.length) {
      activeIdx.value = (activeIdx.value + 1) % visibleItems.value.length
    }
    return
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    if (visibleItems.value.length) {
      activeIdx.value =
        (activeIdx.value - 1 + visibleItems.value.length) % visibleItems.value.length
    }
    return
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    if (tryEnterRhythm(query.value)) {
      hide()
      return
    }
    executeItem(visibleItems.value[activeIdx.value])
  }
}

async function show() {
  open.value = true
  activeIdx.value = 0
  unlockStamp('omni-search')
  await nextTick()
  inputEl.value?.focus()
}

function hide() {
  open.value = false
  query.value = ''
  scope.value = 'all'
  postHits.value = []
  animeHits.value = []
  bmsHits.value = []
  searched.value = false
  searching.value = false
}

function onKeydown(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null
  const typing = target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)

  if (e.key === 'Escape' && open.value) {
    hide()
    return
  }

  if (typing && !open.value) return

  if ((e.key === '/' && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
    e.preventDefault()
    void show()
  }
}

watch(open, (v) => {
  if (typeof document === 'undefined') return
  document.body.style.overflow = v ? 'hidden' : ''
})

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  if (timer) clearTimeout(timer)
  if (typeof document !== 'undefined') document.body.style.overflow = ''
})

function iconOf(item: PaletteItem) {
  if (item.kind === 'post') return BookOpen
  if (item.kind === 'anime') return Film
  if (item.kind === 'bms') return Music2
  if (item.id === 'cmd-theme') return Sun
  if (item.id === 'cmd-pk') return Swords
  if (item.id === 'cmd-taste') return Sparkles
  if (item.id === 'cmd-watchlist') return Tv
  if (item.id === 'cmd-gacha') return Dices
  if (item.id === 'cmd-bms') return Music2
  if (item.id === 'cmd-scores') return CalendarDays
  return Command
}

defineExpose({ show })
</script>

<template>
  <button
    class="search-trigger"
    type="button"
    title="全能搜索与命令面板（按 / 或 Ctrl+K）"
    @click="show"
  >
    <span class="sr-only">打开搜索与命令面板</span>
    <Search :size="17" :stroke-width="1.75" aria-hidden="true" />
  </button>

  <Teleport to="body">
    <Transition name="finder">
      <div
        v-if="open"
        class="finder-root no-print"
        role="dialog"
        aria-modal="true"
        aria-label="全能搜索与命令面板"
      >
        <div class="finder-scrim" @click="hide" />

        <div class="finder-box">
          <!-- 输入行 -->
          <div class="finder-field">
            <Search class="finder-icon" :size="18" :stroke-width="1.75" aria-hidden="true" />
            <input
              ref="inputEl"
              v-model="query"
              class="finder-input"
              type="search"
              placeholder="搜文章、9312 番剧、1470 首 4K 谱，或输 > 跑快捷指令…"
              autocomplete="off"
              spellcheck="false"
              @input="onInput"
              @keydown="onInputKeydown"
            />
            <button class="finder-close" type="button" @click="hide">
              <span class="sr-only">关闭</span>
              <X :size="17" :stroke-width="1.75" aria-hidden="true" />
            </button>
          </div>

          <!-- 范围切换胶囊（搜索模式时出现） -->
          <div v-if="!isCommandMode" class="finder-scopes" role="tablist" aria-label="检索范围">
            <button
              v-for="s in [
                { key: 'all', label: '全部' },
                { key: 'post', label: '文章' },
                { key: 'anime', label: '番剧' },
                { key: 'bms', label: '4K谱' },
              ] as const"
              :key="s.key"
              type="button"
              class="scope-pill"
              :class="{ 'is-on': scope === s.key }"
              @click="scope = s.key"
            >
              {{ s.label }}
            </button>
          </div>

          <!-- 结果 / 命令列表 -->
          <div class="finder-body">
            <div v-if="searching" class="finder-hint">
              <p class="hint-lead">正在翻阅文章、年表与谱库……</p>
            </div>

            <div v-else-if="!isCommandMode && searched && !visibleItems.length" class="finder-hint">
              <p class="hint-lead">没找到「{{ query }}」。</p>
              <p class="hint-sub">
                换个关键词，或者输入
                <code>&gt;</code>
                看快捷指令。
              </p>
            </div>

            <template v-else>
              <p v-if="isCommandMode" class="group-kicker">快捷指令 · 输入关键词即可跨库检索</p>
              <ul class="finder-results">
                <li v-for="(item, i) in visibleItems" :key="item.id">
                  <button
                    type="button"
                    class="result-row"
                    :class="{ 'is-active': i === activeIdx }"
                    @mouseenter="activeIdx = i"
                    @click="executeItem(item)"
                  >
                    <span class="result-ico" :class="`kind-${item.kind}`">
                      <component :is="iconOf(item)" :size="15" :stroke-width="1.8" />
                    </span>
                    <span class="result-main">
                      <span class="result-title">{{ item.title }}</span>
                      <span v-if="item.sub" class="result-excerpt">{{ item.sub }}</span>
                    </span>
                    <span class="result-badge" :class="`kind-${item.kind}`">{{ item.badge }}</span>
                  </button>
                </li>
              </ul>
            </template>
          </div>

          <footer class="finder-foot">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd>
              选择 ·
              <kbd>Enter</kbd>
              直达 ·
              <kbd>&gt;</kbd>
              指令 ·
              <kbd>Esc</kbd>
              关闭
            </span>
            <span v-if="!isCommandMode && visibleItems.length">
              共 {{ visibleItems.length }} 条
            </span>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.search-trigger {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: var(--r-pill);
  color: var(--ink-soft);
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.search-trigger:hover {
  background: var(--bg-soft);
  color: var(--accent);
}

.finder-root {
  position: fixed;
  inset: 0;
  z-index: var(--z-drawer);
  display: grid;
  align-items: start;
  justify-items: center;
  padding: clamp(48px, 10vh, 108px) 16px 16px;
}

.finder-scrim {
  position: absolute;
  inset: 0;
  background: color-mix(in srgb, var(--ink) 42%, transparent);
  backdrop-filter: blur(4px);
}

.finder-box {
  position: relative;
  width: min(650px, 100%);
  max-height: min(74vh, 640px);
  display: flex;
  flex-direction: column;
  border-radius: var(--r-card);
  border: var(--w-stroke) solid var(--ink);
  background: var(--surface);
  box-shadow:
    var(--shadow-lift),
    6px 6px 0 -1px var(--ink);
  overflow: hidden;
}

.finder-field {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 14px 16px;
  border-bottom: 1px dashed var(--line);
  flex: 0 0 auto;
}

.finder-icon {
  color: var(--accent);
  flex: 0 0 auto;
}

.finder-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  font-size: 15.5px;
  color: var(--ink);
  outline: none;
}

.finder-input::placeholder {
  color: var(--ink-soft);
  opacity: 0.72;
}

.finder-input::-webkit-search-cancel-button {
  appearance: none;
}

.finder-close {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  border-radius: var(--r-pill);
  color: var(--ink-soft);
}

.finder-close:hover {
  background: var(--bg-soft);
  color: var(--ink);
}

.finder-scopes {
  display: flex;
  gap: 6px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg-soft) 65%, transparent);
}

.scope-pill {
  padding: 3px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  font-size: 11.5px;
  color: var(--ink-soft);
  transition:
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out);
}

.scope-pill.is-on {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}

.finder-body {
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.group-kicker {
  padding: 10px 16px 4px;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.12em;
  color: var(--ink-soft);
}

.finder-hint {
  padding: 26px 20px 30px;
}

.hint-lead {
  font-size: 14.5px;
  color: var(--ink);
}

.hint-sub {
  margin-top: 8px;
  font-size: 12.5px;
  color: var(--ink-soft);
}

.finder-results {
  list-style: none;
  margin: 0;
  padding: 6px;
}

.finder-results li + li {
  margin-top: 2px;
}

.result-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 11px;
  border-radius: var(--r-input);
  text-align: left;
  transition: background-color var(--t-fast) var(--ease-out);
}

.result-row.is-active,
.result-row:hover {
  background: var(--accent-soft);
}

.result-ico {
  width: 30px;
  height: 30px;
  flex: 0 0 30px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--bg-soft);
  color: var(--ink-soft);
}

.result-ico.kind-cmd {
  color: var(--accent);
}

.result-ico.kind-anime {
  color: var(--local-ink);
  background: var(--local-soft);
}

.result-ico.kind-bms {
  color: var(--accent);
  background: var(--accent-soft);
}

.result-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.result-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.result-excerpt {
  font-size: 11.5px;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.result-badge {
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--ink-soft);
}

.result-badge.kind-anime {
  color: var(--local-ink);
  border-color: color-mix(in srgb, var(--local-ink) 40%, transparent);
}

.result-badge.kind-bms {
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
}

.finder-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 14px;
  border-top: 1px dashed var(--line);
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--ink-soft);
}

kbd {
  display: inline-block;
  min-width: 18px;
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  font-family: var(--font-mono);
  font-size: 10px;
  text-align: center;
  color: var(--ink);
}

.finder-enter-active,
.finder-leave-active {
  transition: opacity var(--t-fast) var(--ease-out);
}

.finder-enter-active .finder-box,
.finder-leave-active .finder-box {
  transition:
    transform var(--t-base) var(--ease-out),
    opacity var(--t-base) var(--ease-out);
}

.finder-enter-from,
.finder-leave-to {
  opacity: 0;
}

.finder-enter-from .finder-box,
.finder-leave-to .finder-box {
  transform: translateY(-10px) scale(0.985);
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .finder-enter-from .finder-box,
  .finder-leave-to .finder-box {
    transform: none;
  }
}

[data-motion='off'] .finder-enter-from .finder-box,
[data-motion='off'] .finder-leave-to .finder-box {
  transform: none;
}
</style>
