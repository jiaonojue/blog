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
  CalendarDays,
  StickyNote,
  ScrollText,
} from '@lucide/vue'
import { settings, resolvedTheme, motionEnabled } from '@/composables/useSettings'
import { MOYU_TABS, setMoyuTab } from '@/composables/useMoyuZone'
import { site } from '@/data/site.config'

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

const COMMON_LEAVES = [
  { key: 'settings', label: '设置', angle: 178, icon: Settings, run: openSettings },
  { key: 'theme', label: '主题', angle: 145, icon: Sun, run: toggleTheme },
  { key: 'motion', label: '动效', angle: 112, icon: Sparkles, run: toggleMotion },
  { key: 'changelog', label: '更新', angle: 79, icon: ScrollText, run: goChangelog },
  { key: 'home', label: '首页', angle: 46, icon: Home, run: goHome },
] as const

/* 里模式扇叶：角度插在内圈五片的缝隙里（内圈 178/145/112/79/46），
 * 92~160° + 椭圆半径（横向收窄防出右缘），几何上与内圈错开不重叠 */
const secretLeaves = computed(() =>
  secretUnlocked.value
    ? MOYU_TABS.map((tab, i) => ({
        key: tab.key,
        label: tab.label,
        pos: leafPos(94 + i * 16, 148, 173),
      }))
    : [],
)

const R1 = 104

const commonLeaves = COMMON_LEAVES.map((leaf, i) => ({
  ...leaf,
  pos: leafPos(leaf.angle, R1, R1),
  stagger: i * 28,
}))

/* 主题扇叶图标跟着当前主题换 */
const themeIcon = computed(() => (resolvedTheme.value === 'neon' ? Moon : Sun))

/* ── 全局监听：Esc 关闭、点空白关闭 ── */
function onDocPointerDown(e: PointerEvent): void {
  if (!open.value) return
  const root = (e.target as Element | null)?.closest('.fab-root')
  if (!root) closeMenu()
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && open.value) closeMenu()
}

onMounted(() => {
  // 进站随机一位；预渲染 HTML 固定第一张，水合之后再换，避免不一致
  girlIdx.value = Math.floor(Math.random() * GIRLS.length)
  secretUnlocked.value = loadSecret()
  document.addEventListener('pointerdown', onDocPointerDown)
  document.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  document.removeEventListener('pointerdown', onDocPointerDown)
  document.removeEventListener('keydown', onKeydown)
  window.clearTimeout(tapTimer)
  window.clearTimeout(toastTimer)
  window.clearTimeout(pressTimer)
})
</script>

<template>
  <div v-if="settings.fabMenu" class="fab-root no-print" :class="{ 'is-open': open }">
    <!-- 扇叶菜单（aria 用 role=menu 标注） -->
    <div class="fab-leaves" role="menu" aria-label="小萝莉快捷菜单">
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
        :style="{
          '--tx': leaf.pos.tx,
          '--ty': leaf.pos.ty,
          '--stagger': `${(i + commonLeaves.length) * 28}ms`,
        }"
        :data-tip="`摸鱼 · ${leaf.label}`"
        :tabindex="open ? 0 : -1"
        @click.stop="void gotoMoyu(i)"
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
      :aria-expanded="open"
      aria-haspopup="menu"
      :aria-label="open ? '收起快捷菜单' : '展开快捷菜单'"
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

/* 手机：避开底部 Dock，贴在 Dock 上方右侧；扇叶整体收拢 0.8 防探出窄屏 */
@media (max-width: 767px) {
  .fab-root {
    right: 10px;
    bottom: calc(96px + env(safe-area-inset-bottom));
    width: 62px;
    height: 62px;
  }

  .fab-leaves {
    transform: scale(0.8);
    transform-origin: 50% 50%;
  }
}

/* ── 扇叶层 ── */
.fab-leaves {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.fab-leaf {
  position: absolute;
  left: 50%;
  top: 50%;
  margin: -23px 0 0 -23px;
  width: 46px;
  height: 46px;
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
  /* 略小于常规扇叶：两层同屏时留出间隙 */
  width: 42px;
  height: 42px;
  margin: -21px 0 0 -21px;
}

.leaf-name {
  font-size: 9px;
  line-height: 1;
  letter-spacing: 0.05em;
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
