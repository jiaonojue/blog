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
    <span class="standee-glow" aria-hidden="true" />
    <span class="standee-shadow" aria-hidden="true" />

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
  display: grid;
  place-items: end center;
  /* 立绘底部对齐格子底部，脚踩在地上 */
  pointer-events: none;
  /* 名字牌不能被格子裁掉 */
  z-index: 3;
  /* 立绘本身要压住下方的地面格子，用 translate 抬起来一点 */
  transform: translateY(-6%);
}

/* ── 脚下光圈 ──────────────────────────────────────────── */
.standee-glow {
  position: absolute;
  bottom: 8%;
  left: 50%;
  width: 58%;
  aspect-ratio: 1;
  transform: translateX(-50%) scaleY(0.42);
  border-radius: 50%;
  background: radial-gradient(circle, var(--rhythm-moss-soft), transparent 70%);
  opacity: 0;
  transition: opacity var(--t-base) var(--ease-out);
}

.standee.is-marked .standee-glow {
  opacity: 1;
}

/* ── 影子 ──────────────────────────────────────────────── */
.standee-shadow {
  position: absolute;
  bottom: 6%;
  left: 50%;
  width: 46%;
  height: 9%;
  transform: translateX(-50%);
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.5);
  filter: blur(3px);
}

/* ── 图片 ──────────────────────────────────────────────── */
.standee-img {
  position: relative;
  width: 88%;
  height: 88%;
  object-fit: contain;
  object-position: bottom center;
  /* 让立绘在暗底上有一点发光边，和背景拉开 */
  filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.65));
  animation: standee-breathe 3.6s var(--ease-in-out) infinite;
}

.standee--player .standee-img {
  width: 94%;
  height: 94%;
  filter: drop-shadow(0 0 10px var(--rhythm-moss-soft)) drop-shadow(0 3px 6px rgba(0, 0, 0, 0.6));
}

/* 像素形态：关掉浏览器平滑，边缘才是硬的 */
.is-pixel .standee-img {
  image-rendering: pixelated;
  image-rendering: crisp-edges;
}

/* 呼吸浮动：敌人是慢的，玩家快一点（玩家要有存在感） */
@keyframes standee-breathe {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-4%);
  }
}

.standee--player .standee-img {
  animation-duration: 2.4s;
}

/* ── 名字牌 ────────────────────────────────────────────── */
.standee-name {
  position: absolute;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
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
  opacity: 0.85;
  transition: opacity var(--t-fast) var(--ease-out);
}

.standee.is-marked .standee-name {
  opacity: 1;
  color: var(--ink);
  border-color: var(--rhythm-moss);
}

/* ── 可攻击提示：一圈暖黄的呼吸边 ──────────────────────── */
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
    transform: scale(1.045);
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
