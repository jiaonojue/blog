<script setup lang="ts">
/**
 * FAB 径向菜单 —— 右下角常驻的小萝莉圆钮。
 *
 * 【交互设计】
 *   · 单击头像：换一张头像 + 展开常规扇叶（设置 / 主题 / 动效 / 首页）。
 *   · 菜单开着时继续点头像：只换头像并累计连点 —— 1.8 秒内点满 5 次
 *     解锁「里模式」（摸鱼分区跳转扇叶），解锁一次永久生效。
 *   · 移动端长按 0.45s 直接展开（不用先单手狂点）。
 *   · Esc / 点击空白处收起。
 *
 * 【为什么头像不用抠图】
 *   素材统一做成了圆形徽章（脸部居中裁圆，圆外透明），
 *   圆框本身和页面的圆角语言一致，彩底图也不显得"贴上去"。
 *
 * 【为什么展开动画不交给 <Transition>】
 *   扇叶是"同一批元素在两个状态间位移"，不是"元素进出"。
 *   用 is-open class + CSS 自定义属性（--tx/--ty/--stagger）过渡，
 *   动效关闭（[data-motion='off']）时一条规则就能全灭。
 *
 * 【为什么不写死颜色】
 *   全部走 tokens.css 的变量 —— 换主题（日间/霓虹）时圆框、扇叶、提示一起换装。
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Settings,
  Sun,
  Moon,
  Sparkles,
  Home,
  BookOpen,
  Dices,
  Gamepad2,
  BookImage,
  CalendarDays,
  StickyNote,
  ScrollText,
  Compass,
  Pencil,
  Star,
  Image as ImageIcon,
  LayoutList,
  BarChart3,
  Info,
  GraduationCap,
  Award,
  Clock,
  Grid3x3,
  Languages,
  Music2,
  Scissors,
  Swords,
  X,
} from '@lucide/vue'
import { settings, resolvedTheme, motionEnabled } from '@/composables/useSettings'
import { openStampBook, unlockStamp } from '@/composables/useStampBook'
import { MOYU_TABS, setMoyuTab } from '@/composables/useMoyuZone'
import { site, siteSections, type SiteSection } from '@/data/site.config'

const emit = defineEmits<{ 'open-settings': [] }>()

const route = useRoute()
const router = useRouter()

/* ── 头像池：进站随机一个、每次点击随机换一个（不与当前重复） ──
 * 名单只存素材编号，不出现任何角色名 —— 这些是无名字无人设的看板形象。
 */
const GIRLS = [
  'p4',
  'p5',
  'l6',
  'k1',
  'c01',
  'c06',
  'c07',
  'd05',
  'd07',
  'k04',
  'k06',
  'k09',
  'l02',
  'o02',
  'o04',
] as const

const girlIdx = ref(0)
const currentGirl = computed(() => GIRLS[girlIdx.value] ?? GIRLS[0]!)

function avatarUrl(id: string, scale: '' | '@2x' = '') {
  return `${site.base}art/girls/girl-${id}${scale}.webp`
}

function nextGirl(): void {
  if (GIRLS.length < 2) return
  let n = girlIdx.value
  while (n === girlIdx.value) n = Math.floor(Math.random() * GIRLS.length)
  girlIdx.value = n
}

/* ── 菜单开合 ── */
const open = ref(false)

function openMenu(): void {
  open.value = true
}

function closeMenu(): void {
  open.value = false
}

/* ── 里模式（Secret 扇叶）解锁：连点 5 次，持久化 ── */
const SECRET_KEY = 'fab:secret:v1'
const secretUnlocked = ref(false)
const secretJustUnlocked = ref(false)
let tapCount = 0
let tapTimer: number | undefined
let toastTimer: number | undefined

function loadSecret(): boolean {
  try {
    return localStorage.getItem(SECRET_KEY) === '1'
  } catch {
    return false
  }
}

/** 设置页「重新上锁」时广播过来，跟着把解锁状态收掉 */
function onSecretLock(): void {
  secretUnlocked.value = loadSecret()
}

function onTapAvatar(): void {
  // 「每点一次换一个姿势」是主玩法，解锁判断只在其上叠加
  nextGirl()
  if (secretUnlocked.value) return

  tapCount += 1
  window.clearTimeout(tapTimer)
  tapTimer = window.setTimeout(() => {
    tapCount = 0
  }, 1800)
  if (tapCount >= 5) {
    tapCount = 0
    secretUnlocked.value = true
    try {
      localStorage.setItem(SECRET_KEY, '1')
    } catch {
      /* 写不进去就只对本次会话生效 */
    }
    secretJustUnlocked.value = true
    unlockStamp('ura-mode')
    window.clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => {
      secretJustUnlocked.value = false
    }, 2600)
  }
}

/* ── 移动端长按展开 ── */
let pressTimer: number | undefined
let suppressClick = false

function onPointerDown(): void {
  window.clearTimeout(pressTimer)
  pressTimer = window.setTimeout(() => {
    suppressClick = true
    nextGirl()
    openMenu()
  }, 450)
}

function onPointerUp(): void {
  window.clearTimeout(pressTimer)
}

function onContextMenu(): void {
  // 长按呼出的系统菜单会抢戏，直接拦掉
  suppressClick = true
}

function onAvatarClick(): void {
  if (suppressClick) {
    suppressClick = false
    return
  }
  // 板块面板开着时，点头像先收面板，不换头像也不展开扇叶
  if (navOpen.value) {
    navOpen.value = false
    return
  }
  onTapAvatar()
  open.value = !open.value
}

/* ── 常规扇叶动作 ── */
function toggleTheme(): void {
  settings.value.theme = resolvedTheme.value === 'neon' ? 'daylight' : 'neon'
}

function toggleMotion(): void {
  settings.value.motion = settings.value.motion === 'on' ? 'off' : 'on'
}

function goHome(): void {
  closeMenu()
  if (route.path === '/') {
    window.scrollTo({ top: 0, behavior: motionEnabled.value ? 'smooth' : 'auto' })
  } else {
    void router.push('/')
  }
}

async function goChangelog(): Promise<void> {
  closeMenu()
  if (route.path === '/changelog') {
    window.scrollTo({ top: 0, behavior: motionEnabled.value ? 'smooth' : 'auto' })
    return
  }
  const target = '/changelog'
  try {
    await router.push(target)
  } catch {
    /* 导航失败时走兜底 */
  }
  // 有时在转场/并发状态下 push 会被吞，做一次轻量兜底
  window.setTimeout(() => {
    if (route.path !== '/changelog') {
      window.location.assign(`${site.base}changelog`)
    }
  }, 220)
}

function openSettings(): void {
  closeMenu()
  emit('open-settings')
}

/* ── 里模式扇叶：摸鱼分区跳转 ── */
const moyuIcons = {
  novel: BookOpen,
  gacha: Dices,
  quiz: Gamepad2,
  chronicle: CalendarDays,
  notes: StickyNote,
  manga: BookImage,
  bms: Music2,
  arknights: Languages,
  kivotos: Sparkles,
} as const

function scrollToMoyu(): void {
  document.getElementById('moyu')?.scrollIntoView({
    behavior: motionEnabled.value ? 'smooth' : 'auto',
  })
}

async function gotoMoyu(i: number): Promise<void> {
  setMoyuTab(i)
  closeMenu()
  if (route.path === '/') {
    scrollToMoyu()
  } else {
    await router.push('/')
    // 等首页把摸鱼分区挂出来再滚，太快会扑空
    window.setTimeout(scrollToMoyu, 160)
  }
}

/* ── 板块导航面板 ────────────────────────────────────────
 *
 * 【为什么并入这个 FAB，而不是再放一个圆钮】
 *   右下角已经有一个常驻钮。再加一个，两个圆形控件会互相抢视线，
 *   手机窄屏上还会压住正文。这里把「板块」做成常规扇叶里的一片：
 *   点开后从钮的左上方展开一张纸卡，列出全站所有能去的地方。
 *
 * 【以后新增页面 / 首页新板块】
 *   改 src/data/site.config.ts 的 siteSections 即可，这个组件不用动。
 *
 * 【返回后不丢状态】
 *   跳首页锚点时不重新挂载页面，只滚动 + replaceState 改 hash；
 *   跳其它页走 router，浏览器后退时路由的 savedPosition 会把滚动位置放回去。
 */
const navOpen = ref(false)

/** 分组顺序固定，和 siteSections 里的 group 对应 */
const NAV_GROUPS = ['首页', '附录', '页面'] as const

const navGroups = computed(() =>
  NAV_GROUPS.map((group) => ({
    group,
    items: siteSections.filter((s) => s.group === group),
  })).filter((g) => g.items.length > 0),
)

const NAV_ICONS = {
  home: Home,
  pen: Pencil,
  star: Star,
  image: ImageIcon,
  sparkles: Sparkles,
  list: LayoutList,
  chart: BarChart3,
  book: BookOpen,
  game: Gamepad2,
  dice: Dices,
  calendar: CalendarDays,
  note: StickyNote,
  manga: BookImage,
  music: Music2,
  languages: Languages,
  swords: Swords,
  compass: Compass,
  grid: Grid3x3,
  clock: Clock,
  scissors: Scissors,
  award: Award,
  scroll: ScrollText,
  info: Info,
  graduation: GraduationCap,
} as const

function iconOf(s: SiteSection) {
  return NAV_ICONS[s.icon as keyof typeof NAV_ICONS] ?? Compass
}

function toggleNav(): void {
  navOpen.value = !navOpen.value
  // 面板和扇叶不同时出现：两套浮层叠在一起，点哪个都容易误触
  if (navOpen.value) open.value = false
}

function closeAll(): void {
  navOpen.value = false
  open.value = false
}

/** 平滑滚动到首页某个锚点；不重新挂载页面，筛选/输入状态都还在 */
function scrollToHash(hash: string): boolean {
  if (!hash) return false
  if (hash === 'top') {
    window.scrollTo({ top: 0, behavior: motionEnabled.value ? 'smooth' : 'auto' })
    history.replaceState(null, '', `${route.path}${window.location.search}`)
    return true
  }
  const el = document.getElementById(hash)
  if (!el) return false
  el.scrollIntoView({ behavior: motionEnabled.value ? 'smooth' : 'auto', block: 'start' })
  history.replaceState(null, '', `${route.path}${window.location.search}#${hash}`)
  return true
}

async function goSection(s: SiteSection): Promise<void> {
  closeAll()
  if (s.key === 'stamps') {
    openStampBook()
    return
  }
  if (s.moyuTab !== undefined) setMoyuTab(s.moyuTab)

  // 首页内部：直接滚，最省事也不会丢状态
  if (s.path === '/' && route.path === '/') {
    if (scrollToHash(s.hash ?? '')) {
      if (s.moyuTab !== undefined) window.setTimeout(scrollToMoyu, 80)
      return
    }
  }

  if (s.key === 'scores') {
    await router.push({ path: '/tools', query: { tab: 'anime' } })
    return
  }

  if (s.path === '/') {
    await router.push({ path: '/', hash: s.hash ? `#${s.hash}` : undefined })
    if (s.moyuTab !== undefined) window.setTimeout(scrollToMoyu, 180)
    return
  }

  await router.push(s.path)
}

/* ── 扇叶几何：扇形分布在头像的左上方 ──
 * 数学角（0°=右，逆时针）：常规层 5 片，里模式层 5 片更外一圈。
 * 屏幕坐标 y 向下，所以 y = -sin。x/y 用椭圆半径：
 * 屏幕右边缘和底边都近，横向收一点，扇叶就不会探出视口。
 */
function leafPos(angleDeg: number, rx: number, ry: number): { tx: string; ty: string } {
  const a = (angleDeg * Math.PI) / 180
  return {
    tx: `${Math.round(Math.cos(a) * rx)}px`,
    ty: `${Math.round(-Math.sin(a) * ry)}px`,
  }
}

/*
 * 三圈蜂窝星盘布局（全部角度严格 ≤174°，绝不向下探出视口底边）：
 *   · 第一圈（R1=136px，82°..174°）：6 片常规功能，间距宽松不触底
 *   · 第二圈（R2=192px，86°..173°）：里模式前 4 片，大间隔展开
 *   · 第三圈（R3=244px，96°..168°）：里模式其余 4 片，蜂窝错位排布
 */
const R1 = 136
const R2 = 192
const R3 = 244

const COMMON_LEAVES = [
  { key: 'nav', label: '板块', angle: 174, icon: Compass, run: toggleNav },
  { key: 'settings', label: '设置', angle: 155.6, icon: Settings, run: openSettings },
  { key: 'theme', label: '主题', angle: 137.2, icon: Sun, run: toggleTheme },
  { key: 'motion', label: '动效', angle: 118.8, icon: Sparkles, run: toggleMotion },
  { key: 'changelog', label: '更新', angle: 100.4, icon: ScrollText, run: goChangelog },
  { key: 'home', label: '首页', angle: 82, icon: Home, run: goHome },
] as const

const secretLeaves = computed(() => {
  if (!secretUnlocked.value) return []
  const total = MOYU_TABS.length
  const ring2Count = Math.ceil(total / 2)
  const ring3Count = total - ring2Count
  return MOYU_TABS.map((tab, i) => {
    const shortLabel = tab.key === 'arknights' ? '方舟' : tab.key === 'kivotos' ? '档案' : tab.label
    if (i < ring2Count) {
      const span = 87
      const angle = ring2Count > 1 ? 86 + (i * span) / (ring2Count - 1) : 132
      return {
        key: tab.key,
        label: shortLabel,
        ring: 2 as const,
        tabIndex: i,
        pos: leafPos(angle, R2, R2),
      }
    }
    const j = i - ring2Count
    const span = 72
    const angle = ring3Count > 1 ? 96 + (j * span) / (ring3Count - 1) : 132
    return {
      key: tab.key,
      label: shortLabel,
      ring: 3 as const,
      tabIndex: i,
      pos: leafPos(angle, R3, R3),
    }
  })
})

const commonLeaves = COMMON_LEAVES.map((leaf, i) => ({
  ...leaf,
  pos: leafPos(leaf.angle, R1, R1),
  stagger: i * 24,
}))

/* 主题扇叶图标跟着当前主题换 */
const themeIcon = computed(() => (resolvedTheme.value === 'neon' ? Moon : Sun))

/* ── 全局监听：Esc 关闭、点空白关闭 ── */
function onDocPointerDown(e: PointerEvent): void {
  if (!open.value && !navOpen.value) return
  const root = (e.target as Element | null)?.closest('.fab-root')
  if (!root) closeAll()
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return
  if (navOpen.value) {
    navOpen.value = false
    return
  }
  if (open.value) closeMenu()
}

onMounted(() => {
  // 进站随机一位；预渲染 HTML 固定第一张，水合之后再换，避免不一致
  girlIdx.value = Math.floor(Math.random() * GIRLS.length)
  secretUnlocked.value = loadSecret()
  document.addEventListener('pointerdown', onDocPointerDown)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('fab:secret-lock', onSecretLock)
})

onUnmounted(() => {
  document.removeEventListener('pointerdown', onDocPointerDown)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('fab:secret-lock', onSecretLock)
  window.clearTimeout(tapTimer)
  window.clearTimeout(toastTimer)
  window.clearTimeout(pressTimer)
})
</script>

<template>
  <div v-if="settings.fabMenu" class="fab-root no-print" :class="{ 'is-open': open }">
    <!--
      板块导航面板：从钮的左上方展开的一张纸卡。
      只在点「板块」扇叶时出现；点空白、Esc、再点头像都会收起。
    -->
    <!-- :duration：动画收尾改用 JS 定时器，不依赖 transitionend。
         后台标签页/低性能机会丢 transitionend，enter 类就永远摘不掉，
         面板会一直停在 scale(0.96)，按钮热区从 44px 缩水到 42px。 -->
    <Transition name="nav-panel" :duration="280">
      <div v-if="navOpen" class="fab-nav" role="dialog" aria-label="站内板块">
        <header class="fab-nav-head">
          <span class="fab-nav-title">
            <Compass :size="14" :stroke-width="2" aria-hidden="true" />
            去哪一页
          </span>
          <button
            type="button"
            class="fab-nav-close"
            aria-label="收起板块面板"
            @click="navOpen = false"
          >
            <X :size="14" :stroke-width="2" />
          </button>
        </header>

        <div class="fab-nav-body">
          <section v-for="g in navGroups" :key="g.group" class="fab-nav-group">
            <p class="fab-nav-group-label">{{ g.group }}</p>
            <div class="fab-nav-grid">
              <button
                v-for="s in g.items"
                :key="s.key"
                type="button"
                class="fab-nav-item"
                @click="void goSection(s)"
              >
                <component :is="iconOf(s)" :size="14" :stroke-width="1.8" aria-hidden="true" />
                <span>{{ s.label }}</span>
              </button>
            </div>
          </section>
        </div>

        <p class="fab-nav-foot">首页锚点直接滚过去，不丢当前筛选和输入</p>
      </div>
    </Transition>

    <!-- 扇叶菜单（三圈星盘轨道线 + 错位蜂窝扇叶） -->
    <div class="fab-leaves" role="menu" aria-label="小萝莉快捷菜单">
      <span class="fab-orbit fab-orbit--r1" aria-hidden="true" />
      <span v-if="secretUnlocked" class="fab-orbit fab-orbit--r2" aria-hidden="true" />
      <span v-if="secretUnlocked" class="fab-orbit fab-orbit--r3" aria-hidden="true" />

      <button
        v-for="leaf in commonLeaves"
        :key="leaf.key"
        type="button"
        role="menuitem"
        class="fab-leaf"
        :class="`is-${leaf.key}`"
        :style="{ '--tx': leaf.pos.tx, '--ty': leaf.pos.ty, '--stagger': `${leaf.stagger}ms` }"
        :data-tip="leaf.label"
        :tabindex="open ? 0 : -1"
        @click.stop="void leaf.run()"
      >
        <component
          :is="leaf.key === 'theme' ? themeIcon : leaf.icon"
          :size="16"
          :stroke-width="1.75"
          aria-hidden="true"
        />
        <span class="leaf-name">{{ leaf.label }}</span>
      </button>

      <button
        v-for="(leaf, i) in secretLeaves"
        :key="`secret-${leaf.key}`"
        type="button"
        role="menuitem"
        class="fab-leaf is-secret"
        :class="`is-ring-${leaf.ring}`"
        :style="{
          '--tx': leaf.pos.tx,
          '--ty': leaf.pos.ty,
          '--stagger': `${(i + commonLeaves.length) * 22}ms`,
        }"
        :data-tip="`摸鱼 · ${leaf.label}`"
        :tabindex="open ? 0 : -1"
        @click.stop="void gotoMoyu(leaf.tabIndex)"
      >
        <component
          :is="moyuIcons[leaf.key as keyof typeof moyuIcons]"
          :size="15"
          :stroke-width="1.75"
          aria-hidden="true"
        />
        <span class="leaf-name">{{ leaf.label }}</span>
      </button>
    </div>

    <!-- 头像本钮 -->
    <button
      type="button"
      class="fab-avatar-btn"
      :aria-expanded="open || navOpen"
      aria-haspopup="menu"
      :aria-label="navOpen ? '收起板块面板' : open ? '收起快捷菜单' : '展开快捷菜单'"
      @click="onAvatarClick"
      @pointerdown="onPointerDown"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @contextmenu="onContextMenu"
    >
      <img
        class="fab-avatar"
        :src="avatarUrl(currentGirl)"
        :srcset="`${avatarUrl(currentGirl)} 1x, ${avatarUrl(currentGirl, '@2x')} 2x`"
        alt=""
        width="76"
        height="76"
        decoding="async"
      />
    </button>

    <!-- 解锁提示 -->
    <Transition name="secret-toast">
      <p v-if="secretJustUnlocked" class="secret-toast" role="status">
        里模式解锁 · 摸鱼分区加入菜单
      </p>
    </Transition>
  </div>
</template>

<style scoped>
.fab-root {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: var(--z-nav);
  width: 76px;
  height: 76px;
}

/* 手机：避开底部 Dock，贴在 Dock 上方右侧；三圈扇叶整体收拢 0.74 防探出 375px 窄屏 */
@media (max-width: 767px) {
  .fab-root {
    right: 10px;
    bottom: calc(96px + env(safe-area-inset-bottom));
    width: 62px;
    height: 62px;
  }

  .fab-leaves {
    transform: scale(0.74);
    transform-origin: 50% 50%;
  }
}

/* ── 扇叶层 & 星盘虚线轨 ── */
.fab-leaves {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.fab-orbit {
  position: absolute;
  left: 50%;
  top: 50%;
  border-radius: 50%;
  border: 1px dashed color-mix(in srgb, var(--accent) 26%, var(--line));
  transform: translate(-50%, -50%) scale(0.5);
  opacity: 0;
  pointer-events: none;
  /* 只露左上象限的扇弧，边缘渐隐不压画面 */
  mask-image: conic-gradient(from 255deg at 50% 50%, black 0deg 125deg, transparent 145deg 360deg);
  -webkit-mask-image: conic-gradient(
    from 255deg at 50% 50%,
    black 0deg 125deg,
    transparent 145deg 360deg
  );
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}

.fab-orbit--r1 {
  width: 276px;
  height: 276px;
}

.fab-orbit--r2 {
  width: 388px;
  height: 388px;
}

.fab-orbit--r3 {
  width: 492px;
  height: 492px;
}

.fab-root.is-open .fab-orbit {
  opacity: 0.72;
  transform: translate(-50%, -50%) scale(1);
}

.fab-leaf {
  position: absolute;
  left: 50%;
  top: 50%;
  margin: -22px 0 0 -22px;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  align-content: center;
  gap: 1px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  backdrop-filter: blur(6px);
  color: var(--ink-soft);
  box-shadow: var(--shadow-lift);
  cursor: pointer;
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  /* 收起状态：缩回头像中心 */
  transform: translate(0, 0) scale(0.4);
  transition:
    transform var(--t-base) var(--ease-out),
    opacity var(--t-fast) var(--ease-out),
    visibility 0s linear var(--t-fast),
    color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out);
}

.fab-root.is-open .fab-leaf {
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
  /* 展开状态：飞到各自的角度；--stagger 做逐片错峰 */
  transform: translate(var(--tx), var(--ty)) scale(1);
  transition:
    transform var(--t-base) var(--ease-spring) var(--stagger),
    opacity var(--t-fast) var(--ease-out) var(--stagger),
    visibility 0s linear var(--stagger),
    color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out);
}

.fab-leaf:hover {
  color: var(--accent);
  border-color: var(--accent);
}

.fab-leaf.is-secret {
  color: var(--accent);
  width: 44px;
  height: 44px;
  margin: -22px 0 0 -22px;
}

.fab-leaf.is-ring-3 {
  border-color: color-mix(in srgb, var(--accent) 36%, var(--line));
}

.leaf-name {
  font-size: 9px;
  line-height: 1;
  letter-spacing: 0.05em;
}

/* ── 板块面板 ────────────────────────────────────────────
 *
 * 从钮的左上方展开。宽度用 min(88vw, 380px)：
 * 手机上 330px 左右，左边缘离屏幕还有 30 多像素，不会贴边；
 * 高度封顶 64vh，剩下的靠内部滚动，矮屏也不会顶出视口。
 */
.fab-nav {
  position: absolute;
  right: 0;
  bottom: calc(100% + 14px);
  z-index: 2;
  display: flex;
  flex-direction: column;
  width: min(88vw, 380px);
  max-height: min(64vh, 560px);
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 96%, transparent);
  backdrop-filter: blur(14px) saturate(1.3);
  -webkit-backdrop-filter: blur(14px) saturate(1.3);
  box-shadow: var(--shadow-lift);
  transform-origin: 100% 100%;
}

.fab-nav-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 10px 9px 14px;
  border-bottom: 1px dashed var(--line);
}

.fab-nav-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.1em;
  color: var(--accent);
  text-transform: uppercase;
}

.fab-nav-close {
  margin-left: auto;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  color: var(--ink-soft);
  position: relative;
}
/* 视觉保持 32px 圆，热区用伪元素扩到 44px（触控标准）；
   面板项本身已是 44px 高，关闭键不跟进就是全面板唯一扎手的点 */
.fab-nav-close::after {
  content: '';
  position: absolute;
  inset: -6px;
  border-radius: 50%;
}

.fab-nav-close:hover {
  color: var(--accent);
  background: var(--bg-soft);
}

.fab-nav-body {
  overflow: auto;
  padding: 4px 12px 12px;
  overscroll-behavior: contain;
}

.fab-nav-group + .fab-nav-group {
  margin-top: 10px;
}

.fab-nav-group-label {
  margin: 8px 2px 5px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.16em;
  color: var(--ink-soft);
  text-transform: uppercase;
}

.fab-nav-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}

.fab-nav-item {
  display: flex;
  align-items: center;
  gap: 7px;
  /* 触控热区 ≥44px：手机上一排两个，刚好够点 */
  min-height: 44px;
  padding: 0 10px;
  border-radius: 10px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-soft);
  font-size: 12.5px;
  text-align: left;
  transition:
    border-color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.fab-nav-item:hover,
.fab-nav-item:focus-visible {
  border-color: color-mix(in srgb, var(--accent) 40%, var(--line));
  background: var(--accent-soft);
  color: var(--accent);
}

.fab-nav-item span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fab-nav-foot {
  padding: 8px 14px 10px;
  border-top: 1px dashed var(--line);
  font-size: 10px;
  line-height: 1.6;
  color: var(--ink-soft);
  opacity: 0.72;
}

.nav-panel-enter-active,
.nav-panel-leave-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}

.nav-panel-enter-from,
.nav-panel-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.96);
}

[data-motion='off'] .nav-panel-enter-active,
[data-motion='off'] .nav-panel-leave-active {
  transition: none;
}

@media (max-width: 767px) {
  .fab-nav {
    max-height: 56vh;
  }
}

/* 动效关闭：瞬间显隐，不做位移飞行 */
[data-motion='off'] .fab-leaf {
  transition: none;
}

/* ── 头像本钮 ── */
.fab-avatar-btn {
  position: absolute;
  inset: 0;
  padding: 0;
  border-radius: 50%;
  border: 2px solid var(--line);
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  box-shadow: var(--shadow-lift);
  cursor: pointer;
  transition:
    transform var(--t-fast) var(--ease-spring),
    border-color var(--t-fast) var(--ease-out);
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
}

.fab-avatar-btn:hover,
.fab-root.is-open .fab-avatar-btn {
  border-color: var(--accent);
  transform: scale(1.06);
}

[data-motion='off'] .fab-avatar-btn {
  transition: none;
}

.fab-avatar {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: contain;
}

/* ── 解锁提示 ── */
.secret-toast {
  position: fixed;
  right: 16px;
  bottom: calc(100% + 12px);
  padding: 7px 14px;
  border-radius: var(--r-pill);
  border: 1px solid var(--accent);
  background: color-mix(in srgb, var(--surface) 92%, transparent);
  backdrop-filter: blur(6px);
  color: var(--accent);
  font-size: 12px;
  white-space: nowrap;
  box-shadow: var(--shadow-lift);
  pointer-events: none;
}

.secret-toast-enter-active,
.secret-toast-leave-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-out);
}

.secret-toast-enter-from,
.secret-toast-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

@media (prefers-reduced-motion: reduce) {
  .fab-leaf,
  .fab-avatar-btn,
  .secret-toast-enter-active,
  .secret-toast-leave-active {
    transition: none;
  }
}
</style>
