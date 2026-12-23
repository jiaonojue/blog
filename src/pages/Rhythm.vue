<script setup lang="ts">
/**
 * 节奏地牢 —— 隐藏页 /rhythm。
 *
 * 【这一页是什么】
 *   整个站的导航做成一个节奏地牢游戏：
 *   踩在拍子上走格，撞上敌人就是攻击，击破后跳到对应板块。
 *
 * 【进场路径】
 *   搜索栏输入 lingjueding（任意一处搜索框）→ 回车。
 *   或者直接访问 /blog/rhythm。
 *   不进导航、不进 siteSections、不进 sitemap。
 *
 * 【为什么整页都包在 client-only 里】
 *   节拍靠 performance.now、音频靠 AudioContext、存档靠 localStorage，
 *   这些在预渲染的 Node 里都不存在。与其到处写 if (typeof window)，
 *   不如让这一页在构建时只输出一个空壳，浏览器里再整体挂载。
 *   noindex 也保证搜索引擎不会把它当正常页面收录。
 */
import { ref, reactive, computed, shallowRef, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useSeo } from '@/composables/useSeo'
import { setMoyuTab } from '@/composables/useMoyuZone'
import { loadBrowse } from '@/composables/useAnimeChronicle'
import type { AnimeCard } from '@/types/anime'
import {
  BEAT_WINDOW_MS,
  FLOORS,
  LAST_FLOOR,
  advanceEnemies,
  createBeatClock,
  createCombo,
  createPlayer,
  getFloor,
  intentToMove,
  loadSave,
  moveTo,
  onStair,
  resolveAttack,
  turnOnly,
  writeSave,
  comboHit,
  comboMiss,
  detectBeatTick,
  dirFromKey,
  generateEndlessFloor,
  inFrontOf,
  withAnimeNames,
  type BeatClock,
  type ComboState,
  type Enemy,
  type FloorDef,
  type PlayerState,
  type RhythmSave,
} from '@/lib/rhythm'
import { createRhythmAudio, type RhythmAudio } from '@/lib/rhythm/audio'
import type { RhythmForm } from '@/lib/rhythm/art'
import TapeLabel from '@/components/ui/TapeLabel.vue'
import { resolvedTheme, settings } from '@/composables/useSettings'
import { unlockStamp } from '@/composables/useStampBook'
import { ArrowLeft, Moon, Sun, Volume2, VolumeX } from '@lucide/vue'
import RhythmBoard from '@/components/rhythm/RhythmBoard.vue'
import RhythmHud from '@/components/rhythm/RhythmHud.vue'

useSeo({ title: '节奏地牢', noindex: true })

const router = useRouter()

/* ────────────────────────────────────────────────────────────
 * 平台判断
 * ──────────────────────────────────────────────────────────── */

/**
 * 是否桌面。
 * 【为什么限制在桌面】
 *   键盘方向键是主要操作，手机上要画虚拟方向键、返回手势还会和滑动打架，
 *   而这是给站主自己玩的彩蛋，不值得为移动端再写一套输入。
 *   屏幕小于 900px 直接给一句提示，不初始化任何游戏资源。
 */
const isDesktop = ref(false)

function checkDesktop(): void {
  isDesktop.value = window.innerWidth >= 900
}

/* ────────────────────────────────────────────────────────────
 * 存档 & 设置
 * ──────────────────────────────────────────────────────────── */

/** 存档在内存里的副本，所有改动都即时写回 localStorage */
const save = reactive<RhythmSave>(loadSave())

/** 年表只提供名字；封面和立绘渲染由角色图片模块独立处理 */
const animeRoster = shallowRef<AnimeCard[]>([])

const form = computed<RhythmForm>(() => save.form)

function setForm(next: RhythmForm): void {
  save.form = next
  persist()
}

function persist(): void {
  writeSave({ ...save })
}

/* ────────────────────────────────────────────────────────────
 * 游戏状态
 * ──────────────────────────────────────────────────────────── */

type Scene = 'title' | 'intro' | 'play' | 'paused' | 'clear'

const scene = ref<Scene>('title')

/** 当前楼层，null 表示超出最后一层 */
const floor = shallowRef<FloorDef>(getFloor(1) ?? FLOORS[0]!)

const player = ref<PlayerState>(createPlayer(floor.value))

/** 敌人位置：每层进场时从定义里克隆一份 */
const enemies = ref<Enemy[]>(cloneFloorEnemies(floor.value))

function cloneFloorEnemies(f: FloorDef): Enemy[] {
  return withAnimeNames(f, animeRoster.value).enemies.map((e) => ({ ...e }))
}

const combo = ref<ComboState>(createCombo())

/** 正在播击破动画的敌人 id */
const breakingId = ref<string | null>(null)
/** 楼层切换中的遮罩提示 */
const floorBanner = ref('')

const clock: BeatClock = createBeatClock(save.bpm)

/* ────────────────────────────────────────────────────────────
 * 音频
 * ──────────────────────────────────────────────────────────── */

const audio: RhythmAudio = createRhythmAudio(save.bpm)

function toggleMute(): void {
  save.muted = !save.muted
  audio.setMuted(save.muted)
  persist()
}

function togglePureGame(): void {
  save.pureGame = !save.pureGame
  persist()
}

function setBpm(b: number): void {
  save.bpm = b
  clock.setBpm(b)
  audio.setBpm(b)
  persist()
}

/* ────────────────────────────────────────────────────────────
 * 动画帧循环：唯一推进"时间"的地方
 * ──────────────────────────────────────────────────────────── */

let rafId = 0
let lastBeatSeen = 0
/** HUD 的节拍条句柄 */
const hudRef = ref<InstanceType<typeof RhythmHud> | null>(null)
/** 呼吸光：节拍边缘的一圈暖色 */
const beatPulse = ref(false)

function loop(): void {
  rafId = requestAnimationFrame(loop)
  if (!clock.running()) return

  const snap = clock.snapshot()

  // 节拍条：每帧写一次 CSS 变量，不触发 Vue 渲染
  hudRef.value?.setPhase(snap.phase)

  // 跨拍：推进敌人
  if (detectBeatTick(snap, lastBeatSeen)) {
    lastBeatSeen = snap.beat
    tickBeat(snap.beat)
  }
}

/** 跨过一拍时发生的事 */
function tickBeat(beat: number): void {
  // 敌人行动
  enemies.value = advanceEnemies(enemies.value, player.value, floor.value, save.cleared, beat)

  // 呼吸光闪一下
  beatPulse.value = true
  window.setTimeout(() => {
    beatPulse.value = false
  }, 90)

  // 玩家面前的敌人 id（给可攻击高亮用）
  // 这个每次走位都会变，放在这里刷新最省事
}

/* ────────────────────────────────────────────────────────────
 * 交互：键鼠都走同一个 act()
 * ──────────────────────────────────────────────────────────── */

/** 错拍时的"顿"提示 */
const missFlash = ref(false)
/** 实时节奏判定反馈（传给 HUD 显示 PERFECT / GOOD / 脱拍 / 别连按） */
const judgment = ref<{ text: string; kind: 'perfect' | 'good' | 'miss'; seq: number } | null>(null)
let judgeTimer = 0
let judgeSeq = 0

/** 严格卡拍防连按状态：每拍仅限 1 次有效移动，脱拍或狂点会锁定当前拍并在狂点时顺延惩罚 */
let lastActedBeat = -1
let lockedUntilBeat = -1
let lastMissAt = 0

function resetStrictBeatGuards(): void {
  lastActedBeat = -1
  lockedUntilBeat = -1
  lastMissAt = 0
  judgment.value = null
  window.clearTimeout(judgeTimer)
}

function showJudgment(text: string, kind: 'perfect' | 'good' | 'miss'): void {
  judgment.value = { text, kind, seq: ++judgeSeq }
  window.clearTimeout(judgeTimer)
  judgeTimer = window.setTimeout(() => {
    judgment.value = null
  }, 560)
}

function triggerStrictMiss(reason: string, beatToLock: number): void {
  const nowMs = performance.now()
  const beatDuration = 60000 / Math.max(60, save.bpm)
  // 狂点惩罚：若距上次脱拍不足 0.7 拍仍继续连按，把锁顺延到下一拍，杜绝“靠手速盲点撞拍”
  const isMashing = nowMs - lastMissAt < beatDuration * 0.7
  lastMissAt = nowMs
  const lockTarget = isMashing ? beatToLock + 1 : beatToLock
  lockedUntilBeat = Math.max(lockedUntilBeat, lockTarget)

  combo.value = comboMiss(combo.value)
  audio.miss()
  showJudgment(isMashing ? '狂点锁定 · 停一拍' : reason, 'miss')
  missFlash.value = true
  window.setTimeout(() => {
    missFlash.value = false
  }, 180)
}

/**
 * 朝一个方向行动（严格卡拍判定）。
 *
 * 只有单次按键准确落在当前拍点窗口内、且该拍尚未行动或被脱拍锁定，
 * 才允许移动或攻击；任何脱拍、提前抢拍、重复连按都会被直接拦截并断连。
 */
function act(dir: 'up' | 'down' | 'left' | 'right'): void {
  if (scene.value !== 'play') return
  // 击破动画期间冻结输入，否则可以边碎边跳第二次
  if (breakingId.value) return

  const judge = clock.judgeInput()

  if (!judge.hit) {
    const reason = judge.offsetMs < 0 ? '偏早 · 脱拍' : '偏晚 · 脱拍'
    triggerStrictMiss(reason, judge.nearestBeat)
    return
  }

  if (judge.nearestBeat <= lastActedBeat) {
    triggerStrictMiss('每拍一步 · 别连按', judge.nearestBeat)
    return
  }

  if (judge.nearestBeat <= lockedUntilBeat) {
    triggerStrictMiss('脱拍锁定 · 等下一拍', judge.nearestBeat)
    return
  }

  lastActedBeat = judge.nearestBeat
  combo.value = comboHit(combo.value)
  audio.hit()
  showJudgment(judge.quality === 'perfect' ? 'PERFECT' : 'GOOD', judge.quality)

  const fr = floor.value
  /*
   * 【为什么先问 intentToMove，再谈攻击】
   *   攻击成立的真正条件是"按下这个方向后，那一格有敌人"。
   *   如果拿 resolveAttack() 先判，它读的是 player.facing——也就是
   *   上一次的朝向，按下新方向时朝向还没变，判定会指错格。
   *   所以先用 intent 定位"目标格"，转身后再用 resolveAttack 取跳转参数。
   */
  const intent = intentToMove(player.value, dir, fr, enemies.value, save.cleared)

  if (intent.type === 'attack') {
    player.value = turnOnly(player.value, dir)
    const hit = resolveAttack(player.value, enemies.value, save.cleared)
    if (hit) void breakEnemy(hit.enemy)
    return
  }

  if (intent.type === 'move') {
    player.value = moveTo(dir, intent.x, intent.y)
    audio.step()
    // 楼梯常开：走上去就进下一层，不需要清任何敌人
    if (onStair(player.value, fr)) goNextFloor()
    return
  }

  // 撞墙：只转身，不移动（转向本身是有意义的反馈）
  player.value = turnOnly(player.value, dir)
}

/** 击破：播动画 + 跳转 */
async function breakEnemy(foe: Enemy): Promise<void> {
  breakingId.value = foe.id
  audio.breakEnemy()

  // 记进存档，下次再进这层不会复活
  if (!save.cleared.includes(foe.id)) {
    save.cleared.push(foe.id)
    persist()
  }

  // 【为什么只暂停音频和时钟，不 pause scene】
  //   场景仍是 'play'，这样击破动画能播完；
  //   输入靠 breakingId 非空来挡（见 act 开头的守卫），不会误触。
  clock.pause()
  audio.pause()

  // 给击破动画留时间（0.66s 动画 + 一点点余量）
  await new Promise((r) => window.setTimeout(r, 760))

  breakingId.value = null

  if (save.pureGame) {
    // 不跳转时原页面不会销毁，必须主动恢复此前冻结的时钟和声音
    clock.resume()
    audio.resume(clock.toNext() / 1000)
    lastBeatSeen = clock.snapshot().beat
    return
  }

  // 附录系先切页签，再跳 hash
  if (typeof foe.moyuTab === 'number') setMoyuTab(foe.moyuTab)

  await router.push({
    path: foe.path,
    hash: foe.hash ? `#${foe.hash}` : undefined,
  })
}

/** 进下一层。楼梯常开，不需要清任何敌人 */
async function goNextFloor(): Promise<void> {
  const next = floor.value.floor + 1
  const nextDef =
    getFloor(next) ?? (floor.value.floor > LAST_FLOOR ? generateEndlessFloor(next) : null)
  audio.stair()
  clock.pause()
  // 换层只停节拍调度，不把主增益拉低；上楼音效和下一层开头才能正常出声
  audio.stop()

  floorBanner.value = nextDef ? nextDef.name : '通关'

  await new Promise((r) => window.setTimeout(r, 900))

  if (!nextDef) {
    // 通关
    scene.value = 'clear'
    floorBanner.value = ''
    return
  }

  enterFloor(nextDef)
}

/** 进入一张新地图；普通层和无尽层共用，避免存档或音频只修了一边 */
function enterFloor(nextDef: FloorDef): void {
  floor.value = nextDef
  player.value = createPlayer(nextDef)
  enemies.value = cloneFloorEnemies(nextDef)
  save.floor = nextDef.floor
  persist()

  floorBanner.value = ''

  // 新地图从第 0 拍重新对齐视觉与音频
  clock.start()
  clock.setBpm(save.bpm)
  audio.start(clock.toNext() / 1000)
  audio.setBpm(save.bpm)
  lastBeatSeen = 0
  resetStrictBeatGuards()
}

/** 通关页自愿进入无尽；LAST_FLOOR 会随手写地图数量自动后移 */
function enterEndless(): void {
  scene.value = 'play'
  enterFloor(generateEndlessFloor(LAST_FLOOR + 1))
}

/* ────────────────────────────────────────────────────────────
 * 鼠标点格
 * ──────────────────────────────────────────────────────────── */

function onCellClick(x: number, y: number): void {
  if (scene.value !== 'play') return
  const dx = x - player.value.x
  const dy = y - player.value.y

  // 只受理相邻格：点远处的格子没有"自动寻路"，会让人以为坏了
  if (Math.abs(dx) + Math.abs(dy) !== 1) return

  if (dx === 1) act('right')
  else if (dx === -1) act('left')
  else if (dy === 1) act('down')
  else if (dy === -1) act('up')
}

/** 面前的敌人（HUD 和地图都要） */
const targetId = computed(() => {
  const foe = enemies.value.find((e) => !save.cleared.includes(e.id) && inFrontOf(e, player.value))
  return foe?.id ?? null
})

/* ────────────────────────────────────────────────────────────
 * 场景切换
 * ──────────────────────────────────────────────────────────── */

/** 开始新游戏 */
function startGame(): void {
  clock.start()
  clock.setBpm(save.bpm)
  lastBeatSeen = 0
  resetStrictBeatGuards()

  /*
   * 音频必须在用户手势里初始化，所以放在这里（不是 onMounted）。
   * 第一拍的延迟传视觉时钟的 toNext —— 两边节拍相位对齐，
   * 玩家听到的鼓点才和画面呼吸是同一拍。
   */
  audio.start(clock.toNext() / 1000)
  audio.setMuted(save.muted)
  audio.setBpm(save.bpm)

  if (!save.seenIntro) {
    /*
     * 首次规则要盖在游戏上，但此时节拍已经在走了。
     * 【为什么先暂停再显示规则】
     *   规则页是给人读的，读的时候敌人在动、连击在跑，
     *   回来一看已经乱了。暂停时钟和音频，读完再恢复。
     */
    clock.pause()
    audio.pause()
    scene.value = 'intro'
    return
  }

  scene.value = 'play'
}

/** 继续：读存档的楼层 */
function continueGame(): void {
  const f =
    getFloor(save.floor) ??
    (save.floor > LAST_FLOOR ? generateEndlessFloor(save.floor) : FLOORS[0]!)
  floor.value = f
  player.value = createPlayer(f)
  enemies.value = cloneFloorEnemies(f)
  combo.value = createCombo()
  startGame()
}

/** 暂停：冻结一切 */
function pauseGame(): void {
  if (scene.value !== 'play') return
  scene.value = 'paused'
  clock.pause()
  audio.pause()
}

/** 恢复 */
function resumeGame(): void {
  if (scene.value !== 'paused') return
  scene.value = 'play'
  clock.resume()
  audio.resume(clock.toNext() / 1000)
  lastBeatSeen = clock.snapshot().beat
  resetStrictBeatGuards()
}

/** 关闭首次规则 */
function dismissIntro(): void {
  save.seenIntro = true
  persist()
  scene.value = 'play'
  // 规则期间时钟和音频是冻结的，这里必须成对恢复，并对齐相位
  clock.resume()
  audio.resume(clock.toNext() / 1000)
  lastBeatSeen = clock.snapshot().beat
  resetStrictBeatGuards()
}

/** 离开地牢：回首页 */
function exitGame(): void {
  clock.destroy()
  audio.destroy()
  void router.push('/')
}

/** 重开：清除击破记录与楼层 */
function restart(): void {
  save.floor = 1
  save.cleared = []
  combo.value = createCombo()
  floor.value = FLOORS[0]!
  player.value = createPlayer(floor.value)
  enemies.value = cloneFloorEnemies(floor.value)
  scene.value = 'play'
  clock.start()
  clock.setBpm(save.bpm)
  audio.start(clock.toNext() / 1000)
  audio.setBpm(save.bpm)
  lastBeatSeen = 0
  resetStrictBeatGuards()
  persist()
}

/* ────────────────────────────────────────────────────────────
 * 键盘
 * ──────────────────────────────────────────────────────────── */

function onKeydown(e: KeyboardEvent): void {
  // Esc：冻结 / 恢复
  if (e.key === 'Escape') {
    e.preventDefault()
    if (scene.value === 'play') pauseGame()
    else if (scene.value === 'paused') resumeGame()
    return
  }

  // M：静音
  if (e.key === 'm' || e.key === 'M') {
    if (scene.value === 'play' || scene.value === 'paused') toggleMute()
    return
  }

  const dir = dirFromKey(e.key)
  if (!dir) return

  // 方向键在页面上会滚动，必须吃掉；同时屏蔽长按自动连发，严判只接受独立敲击
  e.preventDefault()
  if (e.repeat) return

  if (scene.value !== 'play') return
  act(dir)
}

/* ────────────────────────────────────────────────────────────
 * 生命周期
 * ──────────────────────────────────────────────────────────── */

function toggleSiteTheme(): void {
  settings.value.theme = resolvedTheme.value === 'neon' ? 'daylight' : 'neon'
}

onMounted(() => {
  unlockStamp('rhythm-enter')
  checkDesktop()
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', checkDesktop)
  // 跟随主站当前主题（Daylight 暖纸 / Neon 霓虹），不再强行劫持成独立地牢色
  audio.setMuted(save.muted)

  // 只换名字，保留敌人当前坐标；年表加载失败时继续使用板块名
  void loadBrowse()
    .then((list) => {
      animeRoster.value = list
      enemies.value = withAnimeNames({ ...floor.value, enemies: enemies.value }, list).enemies
    })
    .catch(() => {})

  rafId = requestAnimationFrame(loop)
})

onUnmounted(() => {
  cancelAnimationFrame(rafId)
  window.clearTimeout(judgeTimer)
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', checkDesktop)
  clock.destroy()
  audio.destroy()
})

/* ────────────────────────────────────────────────────────────
 * HUD 用到的派生值
 * ──────────────────────────────────────────────────────────── */

const hudCleared = computed(() => enemies.value.filter((e) => save.cleared.includes(e.id)).length)
const hudTotal = computed(() => floor.value.enemies.length)
const hasSave = computed(() => save.cleared.length > 0 || save.floor > 1)
const beatWindow = BEAT_WINDOW_MS
</script>

<template>
  <div class="rhythm-page">
    <!-- 移动端 / 窄屏：只给提示，不加载游戏 -->
    <div v-if="!isDesktop" class="rhythm-narrow">
      <p class="narrow-kicker">rhythm dungeon</p>
      <h1 class="narrow-title">这一页需要更大的屏。</h1>
      <p class="narrow-text">
        地牢用键盘方向键操作，屏幕太小时格子和立绘都看不清。
        <br />
        换一台桌面浏览器再来。
      </p>
      <RouterLink to="/" class="narrow-back">回到首页</RouterLink>
    </div>

    <template v-else>
      <!-- 节拍呼吸：整页边缘随拍亮一下 -->
      <div class="beat-veil" :class="{ 'is-pulse': beatPulse }" aria-hidden="true" />

      <!-- ── 标题画面 ── -->
      <Transition name="rhythm-fade">
        <section v-if="scene === 'title'" class="scene scene--title">
          <div class="title-card">
            <TapeLabel>BONUS · 回声记录</TapeLabel>
            <p class="title-kicker">rhythm dungeon</p>
            <h1 class="title-main">节奏地牢</h1>
            <p class="title-sub">
              踩在拍子上走，撞上它就是攻击。
              <br />
              击破一个板块，就走进那个板块。
            </p>

            <div class="title-actions">
              <button
                v-if="hasSave"
                type="button"
                class="rhythm-btn rhythm-btn--primary"
                @click="continueGame"
              >
                继续 · 第 {{ save.floor }} 层
              </button>
              <button
                type="button"
                class="rhythm-btn"
                :class="{ 'rhythm-btn--primary': !hasSave }"
                @click="startGame"
              >
                {{ hasSave ? '从头开始' : '开始游戏' }}
              </button>
            </div>

            <ul class="title-keys">
              <li>
                <kbd>↑</kbd>
                <kbd>↓</kbd>
                <kbd>←</kbd>
                <kbd>→</kbd>
                /
                <kbd>WASD</kbd>
                移动
              </li>
              <li>
                <kbd>Esc</kbd>
                冻结
              </li>
              <li>
                <kbd>M</kbd>
                静音
              </li>
            </ul>

            <p class="title-foot">进入时会播放合成的节拍声，可随时静音。</p>
          </div>
        </section>
      </Transition>

      <!-- ── 首次规则 ── -->
      <Transition name="rhythm-fade">
        <section v-if="scene === 'intro'" class="scene scene--intro">
          <div class="intro-card">
            <p class="intro-kicker">怎么玩</p>
            <ol class="intro-list">
              <li>
                <b>严格踩在节拍上走。</b>
                节拍严判窗口 ±{{
                  beatWindow
                }}ms，且每拍仅限一步。只有踩准拍点才会移动或攻击；脱拍或狂点会被直接拦截并断连。
              </li>
              <li>
                <b>撞上去就是攻击。</b>
                面朝相邻的敌人按方向键，击破它。
              </li>
              <li>
                <b>{{ save.pureGame ? '纯游戏已开启。' : '击破即跳转。' }}</b>
                {{
                  save.pureGame
                    ? '击破后留在地牢继续玩；关闭右上“纯玩”即可恢复板块跳转。'
                    : '打碎敌人就去对应板块；开启右上“纯玩”可留在地牢。'
                }}
              </li>
            </ol>
            <button type="button" class="rhythm-btn rhythm-btn--primary" @click="dismissIntro">
              知道了
            </button>
          </div>
        </section>
      </Transition>

      <!-- ── 游戏中 ── -->
      <section v-if="scene === 'play' || scene === 'paused'" class="scene scene--play">
        <RhythmHud
          ref="hudRef"
          :floor-name="floor.name"
          :floor-no="floor.floor"
          :last-floor="LAST_FLOOR"
          :cleared="hudCleared"
          :total="hudTotal"
          :combo="combo.count"
          :best="combo.best"
          :form="form"
          :bpm="save.bpm"
          :muted="save.muted"
          :pure-game="save.pureGame"
          :judgment="judgment"
          @toggle-form="setForm(form === 'illust' ? 'pixel' : 'illust')"
          @toggle-mute="toggleMute"
          @toggle-pure="togglePureGame"
          @set-bpm="setBpm"
          @pause="pauseGame"
          @exit="exitGame"
        />

        <div class="board-wrap" :class="{ 'is-miss': missFlash, 'is-shake': Boolean(breakingId) }">
          <RhythmBoard
            :floor="floor"
            :player="player"
            :enemies="enemies"
            :cleared="save.cleared"
            :form="form"
            :breaking-id="breakingId"
            :target-id="targetId"
            :beat-pulse="beatPulse"
            @cell="onCellClick"
          />
        </div>

        <!-- 暂停遮罩 -->
        <Transition name="rhythm-fade">
          <div v-if="scene === 'paused'" class="pause-veil">
            <div class="pause-card">
              <p class="pause-kicker">paused</p>
              <h2 class="pause-title">冻结</h2>
              <p class="pause-text">
                节拍、敌人、跳动都停在原地。
                <br />
                按
                <kbd>Esc</kbd>
                或下面这个按钮继续。
              </p>
              <div class="pause-actions">
                <button type="button" class="rhythm-btn rhythm-btn--primary" @click="resumeGame">
                  继续
                </button>
                <button type="button" class="rhythm-btn" @click="restart">从头开始</button>
                <button type="button" class="rhythm-btn" @click="exitGame">离开</button>
              </div>
            </div>
          </div>
        </Transition>

        <!-- 楼层切换遮罩 -->
        <Transition name="rhythm-veil">
          <div v-if="floorBanner" class="floor-veil">
            <p class="floor-kicker">descend</p>
            <p class="floor-name">{{ floorBanner }}</p>
          </div>
        </Transition>
      </section>

      <!-- ── 通关 ── -->
      <Transition name="rhythm-fade">
        <section v-if="scene === 'clear'" class="scene scene--clear">
          <p class="clear-kicker">floor {{ LAST_FLOOR }} cleared</p>
          <h2 class="clear-title">走到尽头了。</h2>
          <p class="clear-text">
            {{ LAST_FLOOR }} 层都走完了。可以继续深入随机生成的无尽地牢，也可以从头再走一遍。
          </p>
          <div class="clear-actions">
            <button type="button" class="rhythm-btn rhythm-btn--primary" @click="enterEndless">
              进入无尽模式
            </button>
            <button type="button" class="rhythm-btn" @click="restart">从头再来</button>
            <button type="button" class="rhythm-btn" @click="exitGame">回到首页</button>
          </div>
        </section>
      </Transition>

      <!-- 离开页面的小通道与主题/声音开关（标题页） -->
      <button v-if="scene === 'title'" type="button" class="corner-exit" @click="exitGame">
        <ArrowLeft :size="13" />
        <span>回到首页</span>
      </button>

      <div v-if="scene === 'title'" class="corner-tools">
        <button
          type="button"
          class="corner-sound"
          :title="resolvedTheme === 'neon' ? '切换到日间暖纸' : '切换到夜间霓虹'"
          @click="toggleSiteTheme"
        >
          <Sun v-if="resolvedTheme === 'neon'" :size="13" />
          <Moon v-else :size="13" />
          <span>{{ resolvedTheme === 'neon' ? '日间' : '夜间' }}</span>
        </button>

        <button
          type="button"
          class="corner-sound"
          :title="save.muted ? '当前静音' : '当前有声'"
          @click="toggleMute"
        >
          <VolumeX v-if="save.muted" :size="13" />
          <Volume2 v-else :size="13" />
          <span>{{ save.muted ? '静默' : '有声' }}</span>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.rhythm-page {
  position: relative;
  /* 透出主站的 PageBackdrop 插画氛围 + 一层极淡的同人志樱粉微光 */
  min-height: 100dvh;
  border-radius: 0;
  padding: 20px clamp(12px, 2.4vw, 28px) 24px;
  background: radial-gradient(
    ellipse 70% 42% at 50% -6%,
    color-mix(in srgb, var(--accent) 12%, transparent),
    transparent 65%
  );
  overflow: hidden;
}

/* ── 节拍呼吸：四周一圈樱粉微光随拍亮起 ────────────────── */
.beat-veil {
  position: absolute;
  inset: 0;
  pointer-events: none;
  border-radius: inherit;
  box-shadow: inset 0 0 0 0 var(--rhythm-torch-soft);
  transition: box-shadow 140ms var(--ease-out);
}

.beat-veil.is-pulse {
  box-shadow: inset 0 0 0 3px var(--rhythm-torch-soft);
}

/* ── 通用场景容器 ────────────────────────────────────── */
.scene {
  position: relative;
  z-index: 2;
}

.scene--title,
.scene--intro,
.scene--clear {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 14px;
  min-height: calc(100dvh - 80px);
  text-align: center;
}

/* ── 标题：同人志扉页纸卡 ─────────────────────────────── */
.title-card {
  width: min(520px, 100%);
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 36px 32px 30px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 84%, transparent);
  backdrop-filter: blur(12px) saturate(1.25);
  -webkit-backdrop-filter: blur(12px) saturate(1.25);
  box-shadow: var(--shadow-lift);
}

.title-kicker {
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.28em;
  text-transform: uppercase;
  color: var(--accent);
}

.title-main {
  font-family: var(--font-display);
  font-size: clamp(2.4rem, 6vw, 3.8rem);
  line-height: 1.1;
  color: var(--ink);
}

.title-sub {
  font-family: var(--font-quote);
  font-size: 14.5px;
  line-height: 1.95;
  color: var(--ink-soft);
}

.title-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  justify-content: center;
  margin-top: 6px;
}

.title-keys {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  justify-content: center;
  margin-top: 8px;
  font-size: 11.5px;
  color: var(--ink-soft);
}

.title-foot {
  margin-top: 2px;
  font-family: var(--font-quote);
  font-size: 11.5px;
  color: var(--ink-soft);
  opacity: 0.78;
}

/* ── 按钮：沿用主站樱粉胶囊 ────────────────────────────── */
.rhythm-btn {
  padding: 10px 24px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  font-size: 13.5px;
  color: var(--ink);
  transition:
    transform var(--t-fast) var(--ease-spring),
    border-color var(--t-fast) var(--ease-out),
    background-color var(--t-fast) var(--ease-out),
    box-shadow var(--t-fast) var(--ease-out);
}

.rhythm-btn:hover {
  transform: translateY(-2px);
  border-color: var(--accent);
}

.rhythm-btn--primary {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--accent-ink);
  box-shadow: 0 8px 22px color-mix(in srgb, var(--accent) 30%, transparent);
}

.rhythm-btn--primary:hover {
  filter: brightness(1.06);
  color: var(--accent-ink);
}

/* ── 首次规则 ─────────────────────────────────────────── */
.intro-card {
  width: min(560px, 100%);
  display: grid;
  justify-items: start;
  gap: 14px;
  padding: 26px 28px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  text-align: left;
}

.intro-kicker {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  color: var(--rhythm-torch);
}

.intro-list {
  display: grid;
  gap: 10px;
  margin: 0;
  padding-left: 18px;
  font-size: 13px;
  line-height: 1.95;
  color: var(--ink-soft);
  list-style: decimal;
}

.intro-list b {
  color: var(--ink);
  font-weight: 600;
}

/* ── 游戏布局 ─────────────────────────────────────────── */
/*
 * 【为什么给游戏场景一个确定的高度】
 *   棋盘是 13:9。只按宽度铺满时，1280 宽下会算出 837px 高，
 *   加上 HUD 就超出 720 的视口，最下面一行要滚动才看得见。
 *   这里把整个场景钉成"一屏减掉页面上下 padding"，HUD 占自身高度，
 *   剩下的全给棋盘；棋盘再用 100cqh 反算宽度，保证完整落在一屏内。
 */
.scene--play {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 14px;
  height: calc(100dvh - 48px);
}

.board-wrap {
  position: relative;
  /* 让 .board 能用 100cqh 读到"这里还剩多少高度" */
  container-type: size;
  display: grid;
  place-items: center;
  min-height: 0;
  /* 错误提示：整个棋盘轻微一缩，像被按了一下 */
  transition: transform 120ms var(--ease-out);
}

.board-wrap.is-miss {
  transform: scale(0.994);
}

.board-wrap.is-shake {
  animation: board-hit-shake 220ms var(--ease-out);
}

@keyframes board-hit-shake {
  0%,
  100% {
    transform: translate3d(0, 0, 0);
  }
  25% {
    transform: translate3d(-4px, 2px, 0);
  }
  55% {
    transform: translate3d(4px, -2px, 0);
  }
  80% {
    transform: translate3d(-2px, 1px, 0);
  }
}

/* ── 暂停 / 楼层遮罩 ─────────────────────────────────── */
.pause-veil,
.floor-veil {
  position: fixed;
  inset: 0;
  z-index: var(--z-drawer);
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--bg) 82%, transparent);
  backdrop-filter: blur(4px);
}

.pause-card {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding: 30px 34px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--surface);
  text-align: center;
}

.pause-kicker,
.floor-kicker,
.clear-kicker {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.3em;
  text-transform: uppercase;
  color: var(--rhythm-torch);
}

.pause-title {
  font-family: var(--font-display);
  font-size: 28px;
}

.pause-text {
  font-size: 12.5px;
  line-height: 1.9;
  color: var(--ink-soft);
}

.pause-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: center;
  margin-top: 4px;
}

.floor-name {
  margin-top: 10px;
  font-family: var(--font-display);
  font-size: clamp(1.8rem, 4vw, 2.6rem);
  color: var(--ink);
  text-shadow: 0 0 30px var(--rhythm-torch-soft);
}

/* ── 通关 ─────────────────────────────────────────────── */
.clear-title {
  font-family: var(--font-display);
  font-size: clamp(2rem, 5vw, 3rem);
}

.clear-text {
  max-width: 420px;
  font-size: 13.5px;
  line-height: 1.95;
  color: var(--ink-soft);
}

.clear-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  justify-content: center;
}

/* ── 角落按钮 ─────────────────────────────────────────── */
.corner-tools {
  position: absolute;
  bottom: 16px;
  right: 18px;
  display: flex;
  gap: 8px;
  z-index: 5;
}

.corner-exit,
.corner-sound {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 13px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--surface) 82%, transparent);
  backdrop-filter: blur(10px);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
  transition:
    color var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out);
}

.corner-exit {
  position: absolute;
  bottom: 16px;
  left: 18px;
  z-index: 5;
}

.corner-exit:hover,
.corner-sound:hover {
  border-color: var(--accent);
  color: var(--accent);
}

/* ── 窄屏提示 ─────────────────────────────────────────── */
.rhythm-narrow {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 12px;
  min-height: 62dvh;
  text-align: center;
}

.narrow-kicker {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.28em;
  text-transform: uppercase;
  color: var(--rhythm-torch);
}

.narrow-title {
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 5vw, 2rem);
}

.narrow-text {
  font-size: 13px;
  line-height: 1.9;
  color: var(--ink-soft);
}

.narrow-back {
  margin-top: 6px;
  padding: 9px 22px;
  border-radius: var(--r-pill);
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 13px;
}

/* ── kbd ──────────────────────────────────────────────── */
kbd {
  display: inline-block;
  min-width: 18px;
  padding: 0 4px;
  border-radius: 3px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1.7;
  text-align: center;
  color: var(--ink);
}

/* ── 过渡 ─────────────────────────────────────────────── */
.rhythm-fade-enter-active,
.rhythm-fade-leave-active {
  transition: opacity var(--t-base) var(--ease-out);
}

.rhythm-fade-enter-from,
.rhythm-fade-leave-to {
  opacity: 0;
}

.rhythm-veil-enter-active,
.rhythm-veil-leave-active {
  transition: opacity var(--t-slow) var(--ease-out);
}

.rhythm-veil-enter-from,
.rhythm-veil-leave-to {
  opacity: 0;
}

/* ── 减少动效 ─────────────────────────────────────────── */
[data-motion='off'] .beat-veil {
  transition: none;
}

[data-motion='off'] .rhythm-btn:hover {
  transform: none;
}

@media (prefers-reduced-motion: reduce) {
  .rhythm-btn:hover {
    transform: none;
  }
}
</style>
