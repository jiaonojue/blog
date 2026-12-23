<script setup lang="ts">
/**
 * 蔚蓝档案 PixiJS v7 + Spine 4.2 2D 动态剧场舞台（按需懒加载 chunk，首页 0 字节开销）。
 *
 * 完整还原游戏内推剧情舞台演出：
 *   · 5 槽位（1~5）真实 Spine 4.2 骨骼动画（Idle_01 待机呼吸/眨眼 + 独立表情轨道 01~99）
 *   · 说话人焦点高亮 / 听话人压暗 / 黑影剪影（flags=1）/ 全息通讯滤镜（flags=2）
 *   · 角色动作（jump / hop / shake / close / stiff）平滑弹性位移
 *   · 头顶情绪气泡（冒汗、爱心、感叹号、问号、生气、音符、省略号、灯泡等）
 *   · 兼容静态场景背景（WebP）与 Spine 动态背景（如记忆大厅 L2D），支持镜头缩放/震屏/回忆滤镜
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import * as PIXI from 'pixi.js'
import { Spine } from '@esotericsoftware/spine-pixi-v7'
import {
  kivotosShardUrl,
  kivotosSpineAtlasUrl,
  kivotosSpineSkelUrl,
  type KivotosActorTuple,
  type KivotosBgEntry,
  type KivotosCharEntry,
} from '@/composables/useKivotosLibrary'

export interface KivotosStageActor {
  slot: number
  charHash: string
  spineFolder: string
  avatarPath: string
  name: string
  expr: string
  speaking: boolean
  flags: number
  action: string
  emotion: string
}

const props = defineProps<{
  bg: KivotosBgEntry | null
  popupUrl: string
  actors: KivotosActorTuple[]
  charsTable: Record<string, KivotosCharEntry>
  fx: string
  memoryFilter: boolean
  showSprites: boolean
  isMobile: boolean
  isFullscreen: boolean
}>()

const hostEl = ref<HTMLElement | null>(null)
const bgBroken = ref(false)
const canvasReady = ref(false)

/** 将原始 5 槽位元组解析为富角色对象 */
const resolvedActors = computed<KivotosStageActor[]>(() => {
  if (!props.showSprites) return []
  const out: KivotosStageActor[] = []
  for (const tup of props.actors) {
    const [slot, charHash, expr, focus, flags, action, emotion] = tup
    const meta = props.charsTable[charHash]
    out.push({
      slot: Math.max(1, Math.min(5, slot || 3)),
      charHash,
      spineFolder: (meta?.sp || '').trim().toLowerCase(),
      avatarPath: meta?.av || '',
      name: meta?.zh || meta?.ja || charHash,
      expr: expr || '01',
      speaking: focus === 1,
      flags: flags || 0,
      action: action || '',
      emotion: emotion || '',
    })
  }
  return out
})

const staticBgUrl = computed(() => {
  if (!props.bg || props.bg.t === 3 || bgBroken.value) return ''
  return kivotosShardUrl(props.bg.f)
})

const l2dBgFolder = computed(() => {
  if (!props.bg || props.bg.t !== 3) return ''
  const raw = props.bg.f.replace(/^spine\//i, '').split('/')[0] || ''
  return raw.trim().toLowerCase()
})

/** 情绪气泡符号与配色映射（严格使用 CSS 令牌） */
const EMOTION_GLYPHS: Record<string, { text: string; tone: string }> = {
  Exclaim: { text: '!', tone: 'accent' },
  Exclamation: { text: '!', tone: 'accent' },
  Question: { text: '?', tone: 'sky' },
  Surprise: { text: '!?', tone: 'accent' },
  ExclamationQuestion: { text: '!?', tone: 'accent' },
  Sweat: { text: '💧', tone: 'sky' },
  Heart: { text: '♥', tone: 'accent' },
  Angry: { text: '💢', tone: 'accent' },
  Music: { text: '♪', tone: 'gold' },
  Sad: { text: '…', tone: 'sky' },
  Twinkle: { text: '✦', tone: 'gold' },
  Upset: { text: '⚡', tone: 'accent' },
  Bulb: { text: '💡', tone: 'gold' },
  Dot: { text: '···', tone: 'ink' },
  Dots: { text: '···', tone: 'ink' },
  Chat: { text: '💬', tone: 'ink' },
  Sigh: { text: '〰', tone: 'sky' },
  Respond: { text: '!!', tone: 'accent' },
  Shock: { text: '!!', tone: 'accent' },
  Tear: { text: '💧', tone: 'sky' },
  Shy: { text: '///', tone: 'accent' },
  Anxiety: { text: '|||', tone: 'sky' },
  Steam: { text: '♨', tone: 'accent' },
}

const activeEmotions = computed(() =>
  resolvedActors.value
    .filter((a) => Boolean(a.emotion))
    .map((a) => {
      const slotPct = slotRatioX(a.slot, props.isMobile) * 100
      const info = EMOTION_GLYPHS[a.emotion] ?? { text: '!', tone: 'accent' }
      return {
        key: `${a.slot}-${a.emotion}-${a.charHash}`,
        leftPct: Math.min(90, Math.max(10, slotPct + 6)),
        text: info.text,
        tone: info.tone,
      }
    }),
)

/** 无 Spine 模型或 Spine 加载失败时的静态头像兜底（避免次要 NPC 空气对话） */
const failedSet = ref<Set<string>>(new Set())

const fallbackPortraits = computed(() =>
  resolvedActors.value
    .filter((a) => (!a.spineFolder || failedSet.value.has(a.spineFolder)) && Boolean(a.avatarPath))
    .map((a) => ({
      key: `av-${a.slot}-${a.charHash}`,
      leftPct: slotRatioX(a.slot, props.isMobile) * 100,
      src: kivotosShardUrl(a.avatarPath),
      name: a.name,
      speaking: a.speaking,
    })),
)

function slotRatioX(slot: number, mobile: boolean): number {
  const desktop = [0.16, 0.31, 0.5, 0.69, 0.84]
  const narrow = [0.2, 0.33, 0.5, 0.67, 0.8]
  const arr = mobile ? narrow : desktop
  return arr[Math.max(0, Math.min(4, slot - 1))] ?? 0.5
}

/* ── PixiJS v7 + Spine 4.2 渲染引擎 ────────────────────────── */

let app: PIXI.Application | null = null
let bgLayer: PIXI.Container | null = null
let charLayer: PIXI.Container | null = null
let resizeObserver: ResizeObserver | null = null
let syncToken = 0

interface ActiveSlotRuntime {
  folder: string
  spine: Spine
  baseScale: number
  expr: string
  action: string
  actionPhase: number
  targetX: number
  targetY: number
  targetScale: number
  targetAlpha: number
  targetTint: number
}

const slotMap = new Map<number, ActiveSlotRuntime>()
let activeL2dBg: { folder: string; spine: Spine } | null = null
const loadedAssets = new Map<string, Promise<boolean>>()
const failedAssets = new Set<string>()

function markAssetFailed(folder: string): void {
  if (failedAssets.has(folder)) return
  failedAssets.add(folder)
  const next = new Set(failedSet.value)
  next.add(folder)
  failedSet.value = next
}

function hasAnim(spine: Spine, name: string): boolean {
  return Boolean(spine.skeleton?.data?.animations?.some((a) => a.name === name))
}

function pickIdleAnim(spine: Spine): string {
  const anims = spine.skeleton?.data?.animations ?? []
  for (const cand of ['Idle_01', 'idle_01', 'Idle', 'idle']) {
    if (anims.some((a) => a.name === cand)) return cand
  }
  return anims[0]?.name || ''
}

function pickExprAnim(spine: Spine, expr: string): string {
  const anims = spine.skeleton?.data?.animations ?? []
  const clean = expr.trim()
  if (!clean) return ''
  const pad2 = /^\d+$/.test(clean) ? clean.padStart(2, '0') : clean
  for (const cand of [clean, pad2, `M${pad2}`, `m${pad2}`, `Face_${pad2}`, `Expr_${pad2}`]) {
    if (anims.some((a) => a.name === cand)) return cand
  }
  return ''
}

async function ensureSpineLoaded(folder: string): Promise<boolean> {
  if (!folder || failedAssets.has(folder)) return false
  const existing = loadedAssets.get(folder)
  if (existing) return existing

  const skelAlias = `kivo_s_${folder}`
  const atlasAlias = `kivo_a_${folder}`
  const skelUrl = kivotosSpineSkelUrl(folder)
  const atlasUrl = kivotosSpineAtlasUrl(folder)

  const p = (async () => {
    try {
      PIXI.Assets.add({ alias: skelAlias, src: skelUrl })
      PIXI.Assets.add({ alias: atlasAlias, src: atlasUrl })
      await PIXI.Assets.load([skelAlias, atlasAlias])
      return true
    } catch (err) {
      console.warn(`[kivotos-spine] load failed: ${folder}`, err)
      markAssetFailed(folder)
      loadedAssets.delete(folder)
      return false
    }
  })()

  loadedAssets.set(folder, p)
  return p
}

function computeBaseScale(spine: Spine, stageH: number, isMobile: boolean): number {
  const rawH = Math.max(900, spine.skeleton?.data?.height || 2400)
  const desiredH = stageH * (isMobile ? 1.06 : props.isFullscreen ? 1.36 : 1.26)
  const scale = desiredH / rawH
  return Math.max(0.12, Math.min(0.85, scale))
}

function computeActorY(spine: Spine, scale: number, stageH: number, isMobile: boolean): number {
  const data = spine.skeleton?.data
  const rawY = data?.y ?? -1000
  const rawH = data?.height ?? 2400
  // Spine Y 轴向上：光环/头顶在骨骼空间中的 Y 坐标约为 rawY + rawH（约 +1400~1550）
  const topY = rawY + rawH > 200 ? rawY + rawH : rawH * 0.62
  const topMargin = stageH * (isMobile ? 0.16 : props.isFullscreen ? 0.08 : 0.1)
  return topMargin + topY * scale
}

function layoutL2dBg(): void {
  if (!app || !activeL2dBg) return
  const w = app.screen.width
  const h = app.screen.height
  const sp = activeL2dBg.spine
  const bw = Math.max(800, sp.skeleton?.data?.width || 1920)
  const bh = Math.max(450, sp.skeleton?.data?.height || 1080)
  const s = Math.max(w / bw, h / bh) * 1.04
  sp.scale.set(s)
  sp.x = w / 2
  sp.y = h * 0.96
}

async function syncL2dBg(): Promise<void> {
  if (!app || !bgLayer) return
  const folder = l2dBgFolder.value
  if (!folder) {
    if (activeL2dBg) {
      bgLayer.removeChild(activeL2dBg.spine)
      activeL2dBg.spine.destroy()
      activeL2dBg = null
    }
    return
  }
  if (activeL2dBg?.folder === folder) {
    layoutL2dBg()
    return
  }
  const ok = await ensureSpineLoaded(folder)
  if (!ok || !app || !bgLayer || l2dBgFolder.value !== folder) return
  if (activeL2dBg) {
    bgLayer.removeChild(activeL2dBg.spine)
    activeL2dBg.spine.destroy()
    activeL2dBg = null
  }
  try {
    const spine = Spine.from({
      skeleton: `kivo_s_${folder}`,
      atlas: `kivo_a_${folder}`,
    })
    const anim =
      props.bg?.anim && hasAnim(spine, props.bg.anim) ? props.bg.anim : pickIdleAnim(spine)
    if (anim) spine.state.setAnimation(0, anim, true)
    bgLayer.addChild(spine)
    activeL2dBg = { folder, spine }
    layoutL2dBg()
  } catch (err) {
    console.warn(`[kivotos-spine] L2D BG init failed: ${folder}`, err)
    markAssetFailed(folder)
  }
}

async function syncActors(): Promise<void> {
  if (!app || !charLayer) return
  const token = ++syncToken
  const list = resolvedActors.value
  const w = app.screen.width
  const h = app.screen.height

  const desiredSlots = new Set(list.filter((a) => a.spineFolder).map((a) => a.slot))

  // 移除退场槽位
  for (const [slot, rt] of Array.from(slotMap.entries())) {
    if (!desiredSlots.has(slot)) {
      charLayer.removeChild(rt.spine)
      rt.spine.destroy()
      slotMap.delete(slot)
    }
  }

  // 并行预加载所需 Spine 模型
  const spineActors = list.filter((a) => Boolean(a.spineFolder))
  await Promise.all(spineActors.map((a) => ensureSpineLoaded(a.spineFolder)))
  if (token !== syncToken || !app || !charLayer) return

  for (const actor of spineActors) {
    let rt = slotMap.get(actor.slot)
    if (rt && rt.folder !== actor.spineFolder) {
      charLayer.removeChild(rt.spine)
      rt.spine.destroy()
      slotMap.delete(actor.slot)
      rt = undefined
    }

    if (!rt) {
      if (failedAssets.has(actor.spineFolder)) continue
      try {
        const spine = Spine.from({
          skeleton: `kivo_s_${actor.spineFolder}`,
          atlas: `kivo_a_${actor.spineFolder}`,
        })
        const idle = pickIdleAnim(spine)
        if (idle) spine.state.setAnimation(0, idle, true)
        const baseScale = computeBaseScale(spine, h, props.isMobile)
        const tx = w * slotRatioX(actor.slot, props.isMobile)
        const ty = computeActorY(spine, baseScale, h, props.isMobile)
        spine.x = tx
        spine.y = ty
        spine.alpha = 0
        spine.scale.set(baseScale * 0.94)
        charLayer.addChild(spine)
        rt = {
          folder: actor.spineFolder,
          spine,
          baseScale,
          expr: '',
          action: '',
          actionPhase: 0,
          targetX: tx,
          targetY: ty,
          targetScale: baseScale,
          targetAlpha: 1,
          targetTint: 0xffffff,
        }
        slotMap.set(actor.slot, rt)
      } catch (err) {
        console.warn(`[kivotos-spine] actor init failed: ${actor.spineFolder}`, err)
        markAssetFailed(actor.spineFolder)
        continue
      }
    }

    // 更新目标位置、说话焦点与滤镜
    rt.baseScale = computeBaseScale(rt.spine, h, props.isMobile)
    rt.targetX = w * slotRatioX(actor.slot, props.isMobile)
    const closeBoost = actor.action === 'close' ? 1.14 : 1
    const speakBoost = actor.speaking ? 1.04 : 0.95
    rt.targetScale = rt.baseScale * speakBoost * closeBoost
    rt.targetY =
      computeActorY(rt.spine, rt.targetScale, h, props.isMobile) + (actor.speaking ? 0 : 10)
    rt.spine.zIndex = actor.speaking ? 10 : actor.slot

    if (actor.flags === 1) {
      // 黑影剪影
      rt.targetTint = 0x1a1a26
      rt.targetAlpha = 0.96
    } else if (actor.flags === 2) {
      // 通讯全息滤镜
      rt.targetTint = actor.speaking ? 0x9ce2ff : 0x5c9ab8
      rt.targetAlpha = actor.speaking ? 0.86 : 0.64
    } else {
      rt.targetTint = actor.speaking ? 0xffffff : 0x8f92a6
      rt.targetAlpha = 1
    }

    // 独立表情轨道（Track 1），切表情平滑过渡不打断待机呼吸
    if (actor.expr !== rt.expr) {
      rt.expr = actor.expr
      const exprAnim = pickExprAnim(rt.spine, actor.expr)
      if (exprAnim) {
        try {
          rt.spine.state.setAnimation(1, exprAnim, false)
        } catch {
          /* ignore */
        }
      }
    }

    // 动作触发（jump / hop / shake）
    if (actor.action && actor.action !== rt.action) {
      rt.action = actor.action
      rt.actionPhase = 1
    } else if (!actor.action) {
      rt.action = ''
    }
  }
  charLayer.sortChildren()
}

function tickStage(delta: number): void {
  const dt = Math.min(2.5, delta) * 0.16
  for (const rt of slotMap.values()) {
    let ox = 0
    let oy = 0
    if (rt.actionPhase > 0) {
      rt.actionPhase = Math.max(0, rt.actionPhase - 0.045 * delta)
      const p = 1 - rt.actionPhase
      if (rt.action === 'jump' || rt.action === 'hop') {
        oy = -Math.sin(p * Math.PI) * (rt.action === 'jump' ? 32 : 18)
      } else if (rt.action === 'shake' || rt.action === 'stiff') {
        ox = Math.sin(p * Math.PI * 5) * 12 * rt.actionPhase
      }
    }
    rt.spine.x += (rt.targetX + ox - rt.spine.x) * Math.min(1, dt * 1.4)
    rt.spine.y += (rt.targetY + oy - rt.spine.y) * Math.min(1, dt * 1.4)
    const curS = rt.spine.scale.x
    const nextS = curS + (rt.targetScale - curS) * Math.min(1, dt * 1.3)
    rt.spine.scale.set(nextS)
    rt.spine.alpha += (rt.targetAlpha - rt.spine.alpha) * Math.min(1, dt * 1.5)
    rt.spine.tint = rt.targetTint
  }
}

function handleResize(): void {
  if (!app || !hostEl.value) return
  const rect = hostEl.value.getBoundingClientRect()
  const w = Math.max(240, Math.round(rect.width))
  const h = Math.max(240, Math.round(rect.height))
  if (app.screen.width !== w || app.screen.height !== h) {
    app.renderer.resize(w, h)
    layoutL2dBg()
    void syncActors()
  }
}

onMounted(() => {
  const el = hostEl.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const w = Math.max(320, Math.round(rect.width || 960))
  const h = Math.max(320, Math.round(rect.height || 540))

  app = new PIXI.Application({
    width: w,
    height: h,
    backgroundAlpha: 0,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
  })
  const view = app.view as HTMLCanvasElement
  view.style.width = '100%'
  view.style.height = '100%'
  view.style.display = 'block'
  el.appendChild(view)

  bgLayer = new PIXI.Container()
  charLayer = new PIXI.Container()
  charLayer.sortableChildren = true
  app.stage.addChild(bgLayer)
  app.stage.addChild(charLayer)
  app.ticker.add(tickStage)
  canvasReady.value = true

  resizeObserver = new ResizeObserver(() => handleResize())
  resizeObserver.observe(el)

  void syncL2dBg()
  void syncActors()
})

watch(
  () => props.bg,
  () => {
    bgBroken.value = false
    void syncL2dBg()
  },
)

watch(
  () => [props.actors, props.showSprites, props.isMobile, props.isFullscreen],
  () => {
    void syncActors()
  },
  { deep: true },
)

onUnmounted(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  for (const rt of slotMap.values()) {
    try {
      rt.spine.destroy()
    } catch {
      /* ignore */
    }
  }
  slotMap.clear()
  if (activeL2dBg) {
    try {
      activeL2dBg.spine.destroy()
    } catch {
      /* ignore */
    }
    activeL2dBg = null
  }
  if (app) {
    app.ticker.remove(tickStage)
    app.destroy(true, { children: true })
    app = null
  }
  bgLayer = null
  charLayer = null
})
</script>

<template>
  <div
    class="kivo-stage-visual"
    :class="{
      'fx-shake': fx === 'shake',
      'fx-zmc-in': fx === 'zmc_in',
      'fx-memory': memoryFilter,
    }"
  >
    <!-- 底层：静态场景背景 WebP -->
    <div class="kivo-bg-layer" aria-hidden="true">
      <Transition name="kivo-cg">
        <img
          v-if="staticBgUrl"
          :key="staticBgUrl"
          :src="staticBgUrl"
          alt=""
          class="kivo-bg-img"
          @error="bgBroken = true"
        />
      </Transition>
      <div class="kivo-bg-vignette" />
    </div>

    <!-- 中层：PixiJS v7 + Spine 4.2 动态立绘 & L2D 背景 Canvas -->
    <div ref="hostEl" class="kivo-pixi-host" aria-hidden="true" />

    <!-- 无 Spine 模型的次要 NPC 静态立绘/头像兜底 -->
    <div v-if="fallbackPortraits.length" class="kivo-fallback-layer" aria-hidden="true">
      <div
        v-for="fp in fallbackPortraits"
        :key="fp.key"
        class="kivo-portrait-badge"
        :class="{ 'is-speaking': fp.speaking }"
        :style="{ left: `${fp.leftPct}%` }"
      >
        <img :src="fp.src" :alt="fp.name" />
        <span>{{ fp.name }}</span>
      </div>
    </div>

    <!-- 头顶情绪气泡层（冒汗/爱心/感叹号/问号等） -->
    <div v-if="activeEmotions.length" class="kivo-emotion-layer" aria-hidden="true">
      <span
        v-for="em in activeEmotions"
        :key="em.key"
        class="kivo-emotion-bubble"
        :class="`tone-${em.tone}`"
        :style="{ left: `${em.leftPct}%` }"
      >
        {{ em.text }}
      </span>
    </div>

    <!-- 剧情居中弹窗插图（PopupFileName） -->
    <Transition name="kivo-pop">
      <div v-if="popupUrl" class="kivo-popup-layer" aria-hidden="true">
        <img :src="popupUrl" alt="" class="kivo-popup-img" />
      </div>
    </Transition>

    <!-- 闪白转场层 -->
    <Transition name="kivo-flash">
      <div v-if="fx === 'flash_white'" :key="fx" class="kivo-flash-layer" aria-hidden="true" />
    </Transition>
  </div>
</template>

<style scoped>
.kivo-stage-visual {
  position: absolute;
  inset: 0;
  overflow: hidden;
  transition:
    transform 0.55s var(--ease-out),
    filter 0.45s var(--ease-out);
}

.kivo-stage-visual.fx-zmc-in {
  transform: scale(1.1);
}

.kivo-stage-visual.fx-memory {
  filter: sepia(0.32) contrast(0.95) brightness(0.92);
}

.kivo-stage-visual.fx-shake {
  animation: kivo-shake 0.36s ease-in-out;
}

@keyframes kivo-shake {
  0%,
  100% {
    transform: translate(0, 0);
  }
  20% {
    transform: translate(-8px, 4px);
  }
  40% {
    transform: translate(8px, -4px);
  }
  60% {
    transform: translate(-5px, 2px);
  }
  80% {
    transform: translate(5px, -2px);
  }
}

.kivo-bg-layer {
  position: absolute;
  inset: 0;
  background: var(--reader-night);
}

.kivo-bg-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 35%;
}

.kivo-bg-vignette {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    to bottom,
    color-mix(in srgb, var(--reader-night) 45%, transparent) 0%,
    transparent 32%,
    color-mix(in srgb, var(--reader-night) 28%, transparent) 68%,
    color-mix(in srgb, var(--reader-night) 82%, transparent) 100%
  );
  pointer-events: none;
}

.kivo-pixi-host {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

.kivo-fallback-layer,
.kivo-emotion-layer {
  position: absolute;
  inset: 0;
  z-index: 3;
  pointer-events: none;
}

.kivo-portrait-badge {
  position: absolute;
  bottom: 185px;
  transform: translateX(-50%) scale(0.94);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  opacity: 0.72;
  transition:
    transform 0.25s var(--ease-out),
    opacity 0.25s var(--ease-out);
}

.kivo-portrait-badge.is-speaking {
  transform: translateX(-50%) scale(1.04);
  opacity: 1;
}

.kivo-portrait-badge img {
  width: 112px;
  height: 112px;
  object-fit: cover;
  border-radius: 50%;
  border: 2px solid var(--t-accent);
  box-shadow: var(--shadow-lift);
  background: var(--t-surface);
}

.kivo-portrait-badge span {
  padding: 2px 10px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--t-bg) 88%, transparent);
  color: var(--t-ink);
  font-size: 11.5px;
}

.kivo-emotion-bubble {
  position: absolute;
  top: 22%;
  transform: translateX(-50%);
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1.5px solid var(--t-accent);
  background: color-mix(in srgb, var(--t-bg) 92%, transparent);
  color: var(--t-accent);
  font-family: var(--font-display);
  font-size: 16px;
  font-weight: 800;
  box-shadow: var(--shadow-lift);
  animation: kivo-em-pop 0.42s var(--ease-out);
}

.kivo-emotion-bubble.tone-sky {
  border-color: var(--local-ink);
  color: var(--local-ink);
}

@keyframes kivo-em-pop {
  0% {
    opacity: 0;
    transform: translateX(-50%) translateY(12px) scale(0.6);
  }
  70% {
    opacity: 1;
    transform: translateX(-50%) translateY(-4px) scale(1.1);
  }
  100% {
    opacity: 1;
    transform: translateX(-50%) translateY(0) scale(1);
  }
}

.kivo-popup-layer {
  position: absolute;
  inset: 52px 16px 168px;
  z-index: 4;
  display: grid;
  place-items: center;
  pointer-events: none;
}

.kivo-popup-img {
  max-width: min(82%, 620px);
  max-height: 100%;
  border-radius: var(--r-input);
  border: 2px solid color-mix(in srgb, var(--t-line) 80%, transparent);
  box-shadow: var(--shadow-lift);
  object-fit: contain;
}

.kivo-flash-layer {
  position: absolute;
  inset: 0;
  z-index: 5;
  background: var(--accent-ink);
  opacity: 0;
  pointer-events: none;
  animation: kivo-flash 0.55s ease-out;
}

@keyframes kivo-flash {
  0% {
    opacity: 0.85;
  }
  100% {
    opacity: 0;
  }
}

.kivo-cg-enter-active,
.kivo-cg-leave-active,
.kivo-pop-enter-active,
.kivo-pop-leave-active {
  transition: opacity 0.35s var(--ease-out);
}

.kivo-cg-enter-from,
.kivo-cg-leave-to,
.kivo-pop-enter-from,
.kivo-pop-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .kivo-stage-visual,
  .kivo-emotion-bubble,
  .kivo-flash-layer {
    animation: none;
    transition: none;
  }
}
</style>
