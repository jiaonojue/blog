<script setup lang="ts">
/**
 * 立绘 —— 地牢里的一张贴图小人。
 *
 * 【为什么拆成一个组件】
 *   玩家和敌人长得一样（都是一张图 + 影子 + 名字牌），
 *   只是"谁的"不同。合成一个组件，两边的动画、影子、形态切换
 *   就只会写一遍，改一处两边都变。
 *
 * 【受击和击破为什么不用 JS 动画】
 *   击破只有 0.6 秒，用 CSS keyframes 就够了；
 *   用 requestAnimationFrame 反而要处理暂停、组件卸载、快速连续命中。
 *   唯一需要注意的是：动画停在原地等用户点，所以 CSS 动画要设 forwards。
 */
import { computed } from 'vue'
import { standeeUrl, type RhythmForm } from '@/lib/rhythm/art'

const props = withDefaults(
  defineProps<{
    /** 立绘 slug */
    slug: string
    /** 显示名（脚底的名字牌） */
    label: string
    /** 形态 */
    form: RhythmForm
    /** 是否已击破（画碎裂） */
    broken?: boolean
    /** 是否正在被击破动画中 */
    breaking?: boolean
    /** 是否面朝玩家/被指着（画一圈高亮） */
    marked?: boolean
    /** 是否在玩家面前（可攻击提示） */
    attackable?: boolean
    /** 体型：玩家比敌人略大 */
    size?: 'player' | 'enemy'
  }>(),
  {
    broken: false,
    breaking: false,
    marked: false,
    attackable: false,
    size: 'enemy',
  },
)

const src = computed(() => standeeUrl(props.slug, props.form))

/** 像素形态要关闭插值，否则边缘会糊 */
const isPixel = computed(() => props.form === 'pixel')
</script>

<template>
  <div
    v-if="!broken"
    class="standee"
    :class="[
      `standee--${size}`,
      {
        'is-breaking': breaking,
        'is-marked': marked,
        'is-attackable': attackable,
        'is-pixel': isPixel,
      },
    ]"
  >
    <img
      class="standee-img"
      :src="src"
      :alt="label"
      :draggable="false"
      decoding="async"
      loading="lazy"
    />

    <span class="standee-name">{{ label }}</span>

    <!-- 击破时往上飘的碎屑，纯装饰 -->
    <span v-if="breaking" class="standee-shards" aria-hidden="true">
      <i v-for="n in 7" :key="n" :style="{ '--i': n }" />
    </span>
  </div>
</template>

<style scoped>
.standee {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  /*
   * 【盒子就是格子】
   *   组件铺满父级 .occupant（正好一格），图片在里面 inset: 0。
   *   早年用 display: grid + 百分比高度，自动行高会把比例算歪；
   *   后来又让立绘高出一格（165%），结果头探进上一格、玩家移动时
   *   看着对不上格子。现在盒子、图片、格子三者恒等，不存在偏移。
   */
  pointer-events: none;
  /* 击破碎屑和受击脉冲会越过格子边，下排压住上排才符合前后关系；z-index 由父级 occupant 按行给定 */
  z-index: 3;
}

/* ── 图片 ──────────────────────────────────────────────── */
/*
 * 【立绘严格待在格子内，并用 cover 铺满】
 *   之前有两个极端都试过，都不行：
 *     1) 高度放到格子的 165%（玩家 178%）→ 头探出上一格、身体往两侧溢出，
 *        玩家移动时看起来跟格子对不上（站主："不在格子里 / 错位明显"）
 *     2) 整张图 contain 塞进格子 → 人物太小，像一块贴纸
 *   定下来的折中：盒子严格等于格子（inset: 0），图片用 object-fit: cover
 *   铺满盒子、裁掉上下边。人物比 contain 大很多，且永远不出格。
 *
 *   ── 为什么裁上下而不是裁左右
 *     格子是正方形；原图宽高比 0.68~1.0，都比正方形"瘦"。
 *     cover 会先按宽度铺满、上下溢出，正好把原图上下多余的留白裁掉，
 *     人物本身几乎不受影响（这批图人物都居中、头顶脚下都有余量）。
 *
 *   ── 为什么用 object-position: center bottom
 *     人物是站姿，脚在画面底部。bottom 对齐能让"脚踩格子下沿"，
 *     裁切从上边进去，不会切到脸。
 */
.standee-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center bottom;
  /* 让立绘在暗底上有一点发光边，和背景拉开 */
  filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.65));
  animation: standee-breathe 3.6s var(--ease-in-out) infinite;
}

.standee--player .standee-img {
  filter: drop-shadow(0 0 10px var(--rhythm-moss-soft)) drop-shadow(0 3px 6px rgba(0, 0, 0, 0.6));
}

/* 像素形态：关掉浏览器平滑，边缘才是硬的 */
.is-pixel .standee-img {
  image-rendering: pixelated;
  image-rendering: crisp-edges;
}

/* ── 压暗：把格子边缘融进石地 ────────────────────────────── */
/*
 * 【为什么需要这一层】
 *   原图直出（带背景）铺满格子后，每格都是一块浅色方块，
 *   九张连起来像拼贴墙，格线被图片完全盖住（站主看完截图后的判断）。
 *
 * 【为什么不给整张图盖一层灰】
 *   均匀压暗会连人脸一起压灰，人物反而不突出。
 *   这里只压四边：径向渐变中心保持全透明（人物所在），
 *   越靠近格线越暗，到格子角上已经接近石地的深色。
 *   于是格线重新可见，人物也因为边缘变暗而对比更强。
 *
 *   渐变用 ellipse 62% 60% 而不是默认的 far-corner：
 *   默认半径会顺势就把整格都罩住，中心透明区太小；
 *   收窄后 40% 以内完全透明（脸和身体都在这里），
 *   左右格线约压到五成、上下格线四到五成、格角最暗。
 *   颜色走 --bg 再混透明，和名字牌、角落提示用的是同一套底色。
 */
.standee::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(
    ellipse 62% 60% at 50% 45%,
    transparent 40%,
    color-mix(in srgb, var(--bg) 34%, transparent) 70%,
    color-mix(in srgb, var(--bg) 82%, transparent) 100%
  );
}

/* 击破时图片会飞走，压暗层跟着淡出，否则原地会剩一块黑框 */
.standee.is-breaking::after {
  opacity: 0;
  transition: opacity 0.16s var(--ease-out);
}

/*
 * 呼吸浮动：幅度收到 -1.5%。
 *   原来 -4% 是在"立绘比格子高"的前提下设计的，那点位移不显眼；
 *   现在图片贴满格子，-4% 会让人明显看到上下跳动、像没对齐格子。
 *   收到 -1.5% 只留一点"活着"的感觉，不影响位置判断。
 */
@keyframes standee-breathe {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-1.5%);
  }
}

.standee--player .standee-img {
  animation-duration: 2.4s;
}

/* ── 名字牌 ────────────────────────────────────────────── */
/*
 * 【为什么要限制在格子内】
 *   名字可以是「Fate/kaleid liner 魔法少女☆伊莉雅」这种长串。
 *   原来 white-space: nowrap 不加约束，牌子会横向长到两三个格子宽，
 *   压住隔壁的立绘，让整盘看起来"乱、对不上格子"。
 *   加 max-width: 100% + 省略号，牌子永远只占自己这一格。
 *
 *   【为什么默认更淡】
 *   立绘现在铺满格子，名字牌压在人物下半身。九张牌同时 0.85 不透明
 *   会很吵；降到 0.45 平时几乎只剩轮廓，被指着（is-marked / 可攻击）
 *   时才亮起来——信息还在，画面干净。
 */
.standee-name {
  position: absolute;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  max-width: 100%;
  box-sizing: border-box;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 1.5px 7px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--bg) 78%, transparent);
  border: 1px solid var(--rhythm-grid);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.04em;
  line-height: 1.5;
  white-space: nowrap;
  color: var(--ink-soft);
  backdrop-filter: blur(2px);
  opacity: 0.45;
  transition: opacity var(--t-fast) var(--ease-out);
}

.standee.is-marked .standee-name,
.standee.is-attackable .standee-name {
  opacity: 1;
  color: var(--ink);
  border-color: var(--rhythm-moss);
}

/* ── 可攻击提示：一圈暖黄的呼吸边 ──────────────────────── */
/*
 * 【为什么 pulse 从 1.045 缩到 1.01】
 *   图片现在严格贴满格子（cover），1.045 的放大等于让立绘向外顶出 4.5%，
 *   在相邻格之间会看到边缘互相压。1.01 的幅度几乎看不出位移，
 *   但配合发光边框仍然足够提示"这个能打"。
 */
.standee.is-attackable .standee-img {
  filter: drop-shadow(0 0 8px var(--rhythm-torch)) drop-shadow(0 3px 6px rgba(0, 0, 0, 0.6));
  animation:
    standee-breathe 2.4s var(--ease-in-out) infinite,
    attack-pulse 0.9s var(--ease-in-out) infinite;
}

@keyframes attack-pulse {
  0%,
  100% {
    transform: scale(1);
  }
  50% {
    transform: scale(1.01);
  }
}

/* ── 击破动画 ──────────────────────────────────────────── */
.standee.is-breaking .standee-img {
  animation: standee-break 0.66s var(--ease-in-out) forwards;
}

@keyframes standee-break {
  0% {
    transform: scale(1) rotate(0);
    opacity: 1;
    filter: brightness(1) drop-shadow(0 0 0 transparent);
  }
  12% {
    transform: scale(1.12) rotate(-3deg);
    opacity: 1;
    /* 命中瞬间整体打亮，是最重要的反馈 */
    filter: brightness(2.6) saturate(0.2) drop-shadow(0 0 14px #fff);
  }
  38% {
    transform: scale(0.94) rotate(4deg);
    filter: brightness(1.5) saturate(0.6);
  }
  100% {
    transform: translateY(-34%) scale(0.6) rotate(10deg);
    opacity: 0;
    filter: brightness(0.6) blur(2px);
  }
}

/* 碎屑：七片往外飞。
 * 【为什么不用 CSS 三角函数算角度】
 *   cos()/sin() 在部分浏览器上还是新特性，一不支持整条 transform 就失效，
 *   碎屑会全部笔直上飞。直接按第几片写死七个方向，兼容性最好，
 *   而且这七个数还能手调成"不整齐"的样子，比均匀散开更像碎。
 */
/* 碎屑：七片往外飞。
 * 【为什么不用 CSS 三角函数算角度】
 *   cos()/sin() 在部分浏览器上还是新特性，一不支持整条 transform 就失效，
 *   碎屑会全部笔直上飞。直接按第几片写死七个方向，兼容性最好，
 *   而且这七个数还能手调成"不整齐"的样子，比均匀散开更像碎。
 */
.standee-shards {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.standee-shards i {
  position: absolute;
  left: 50%;
  bottom: 32%;
  width: 5px;
  height: 5px;
  border-radius: 1px;
  background: var(--rhythm-torch);
  opacity: 0;
  animation: shard-fly 0.62s var(--ease-out) forwards;
  animation-delay: calc(var(--i) * 8ms);
}

.standee-shards i:nth-child(1) {
  --tx: -42px;
  --ty: -30px;
}
.standee-shards i:nth-child(2) {
  --tx: -18px;
  --ty: -46px;
}
.standee-shards i:nth-child(3) {
  --tx: 8px;
  --ty: -38px;
}
.standee-shards i:nth-child(4) {
  --tx: 34px;
  --ty: -44px;
}
.standee-shards i:nth-child(5) {
  --tx: 48px;
  --ty: -18px;
}
.standee-shards i:nth-child(6) {
  --tx: -34px;
  --ty: -12px;
}
.standee-shards i:nth-child(7) {
  --tx: 20px;
  --ty: -26px;
}

.standee-shards i:nth-child(even) {
  background: #fff;
}

@keyframes shard-fly {
  0% {
    opacity: 1;
    transform: translate(-50%, 0) rotate(0) scale(1);
  }
  100% {
    opacity: 0;
    transform: translate(calc(-50% + var(--tx)), var(--ty)) rotate(160deg) scale(0.3);
  }
}

/* ── 减少动效：只留下最必要的一帧提示 ─────────────────── */
[data-motion='off'] .standee-img {
  animation: none;
}

[data-motion='off'] .standee.is-breaking .standee-img {
  animation: standee-break 0.2s steps(2, end) forwards;
}

[data-motion='off'] .standee-shards {
  display: none;
}

@media (prefers-reduced-motion: reduce) {
  .standee-img {
    animation: none;
  }

  .standee-shards {
    display: none;
  }
}
</style>
