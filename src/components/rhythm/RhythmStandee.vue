<script setup lang="ts">
/**
 * 战棋徽章立牌 —— 地牢里每位角色的圆形/像素棋子。
 *
 * 【为什么改成「格内徽章棋子」而不是铺满整格的方块】
 *   23 张原图各有完全不同的背景色（红底、白底、米黄底），整格铺满会把石砖棋盘
 *   盖成一块块拼贴贴纸，再怎么压暗角都像发灰的方块。
 *   把立绘装进略缩进格内的精雕徽章框（插画用圆章、像素用切角复古卡），
 *   并按 `center 22%` 稳定聚焦面部：
 *     1. 地牢石砖与格线完整露出来，画面立刻清爽立体；
 *     2. 原图自带彩底变成有意设计的头像底色，不再和石地打架；
 *     3. 玩家用荧光苔光环、可攻击敌人用暖火把脉冲环，敌我与攻击状态一眼分明；
 *     4. 击破时叠加斜向斩击光弧与七片火星，打击感干脆利落。
 */
import { computed } from 'vue'
import { standeeUrl, type RhythmForm } from '@/lib/rhythm/art'

const props = withDefaults(
  defineProps<{
    slug: string
    label: string
    form: RhythmForm
    broken?: boolean
    breaking?: boolean
    marked?: boolean
    attackable?: boolean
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
    <!-- 落在地砖上的柔影：让棋子有“站在石头上”的体积感 -->
    <span class="token-shadow" aria-hidden="true" />

    <!-- 角色徽章本体 -->
    <div class="token-frame">
      <img
        class="standee-img"
        :src="src"
        :alt="label"
        :draggable="false"
        decoding="async"
        loading="lazy"
      />
      <span class="token-gloss" aria-hidden="true" />
    </div>

    <span class="standee-name">{{ label }}</span>

    <!-- 击破时的斜向斩击光弧与飞溅火星 -->
    <span v-if="breaking" class="standee-slash" aria-hidden="true" />
    <span v-if="breaking" class="standee-shards" aria-hidden="true">
      <i v-for="n in 7" :key="n" :style="{ '--i': n }" />
    </span>
  </div>
</template>

<style scoped>
.standee {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  pointer-events: none;
  z-index: 3;
}

/* ── 底座阴影（跟随双主题，日间柔暖影、夜间深影）─────────── */
.token-shadow {
  position: absolute;
  bottom: 7%;
  left: 16%;
  right: 16%;
  height: 18%;
  border-radius: 50%;
  background: radial-gradient(
    ellipse at center,
    color-mix(in srgb, var(--ink) 34%, transparent) 0%,
    transparent 72%
  );
  pointer-events: none;
}

/* ── 战棋徽章框：同人志徽章质感，日间暖纸白边 / 夜间霓虹边 ── */
.token-frame {
  position: relative;
  width: 78%;
  height: 78%;
  border-radius: 50%;
  overflow: hidden;
  border: 2px solid color-mix(in srgb, var(--line) 60%, var(--ink-soft) 40%);
  background: var(--surface);
  box-shadow:
    0 4px 10px color-mix(in srgb, var(--ink) 20%, transparent),
    inset 0 0 0 1px color-mix(in srgb, var(--surface) 60%, transparent);
  transform-origin: center 70%;
  animation: token-breathe 3.2s var(--ease-in-out) infinite;
  transition:
    border-color var(--t-fast) var(--ease-out),
    box-shadow var(--t-fast) var(--ease-out),
    border-radius var(--t-fast) var(--ease-out);
}

/* 玩家棋子略大一圈，配站点主色系青绿光环，一眼辨认 */
.standee--player .token-frame {
  width: 84%;
  height: 84%;
  border-width: 2.5px;
  border-color: var(--rhythm-moss);
  box-shadow:
    0 0 0 3px var(--rhythm-moss-soft),
    0 0 14px color-mix(in srgb, var(--rhythm-moss) 42%, transparent),
    0 4px 12px color-mix(in srgb, var(--ink) 24%, transparent);
  animation-duration: 2.2s;
}

/* 像素形态：切角复古像素卡，对比度微提，避免糊成一团 */
.is-pixel .token-frame {
  border-radius: 16%;
  border-style: solid;
  box-shadow:
    0 3px 0 color-mix(in srgb, var(--ink) 28%, transparent),
    0 0 0 1px color-mix(in srgb, var(--surface) 45%, transparent);
}

.standee--player.is-pixel .token-frame {
  box-shadow:
    0 0 0 2px var(--rhythm-moss-soft),
    0 3px 0 color-mix(in srgb, var(--ink) 28%, transparent),
    0 0 12px color-mix(in srgb, var(--rhythm-moss) 38%, transparent);
}

/* ── 角色肖像：统一聚焦面部上方（center 22%） ──────────── */
.standee-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 22%;
}

.is-pixel .standee-img {
  image-rendering: pixelated;
  image-rendering: crisp-edges;
  filter: contrast(1.08) saturate(1.06);
}

/* 极轻的内圈压边与顶部柔光，让徽章像一枚嵌了玻璃的棋子 */
.token-gloss {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(
      circle at 50% 45%,
      transparent 60%,
      color-mix(in srgb, var(--ink) 22%, transparent) 100%
    ),
    linear-gradient(155deg, rgba(255, 255, 255, 0.22) 0%, transparent 42%);
}

@keyframes token-breathe {
  0%,
  100% {
    transform: translateY(0) scale(1);
  }
  50% {
    transform: translateY(-2.5%) scale(1.015);
  }
}

/* ── 名字牌（跟随主站表面色，日间白纸黑字、夜间深紫白字）── */
.standee-name {
  position: absolute;
  bottom: 1px;
  left: 50%;
  transform: translateX(-50%);
  max-width: 96%;
  box-sizing: border-box;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  border: 1px solid var(--line);
  box-shadow: 0 2px 6px color-mix(in srgb, var(--ink) 18%, transparent);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.03em;
  line-height: 1.45;
  white-space: nowrap;
  color: var(--ink);
  opacity: 0.9;
  transition:
    opacity var(--t-fast) var(--ease-out),
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.standee.is-marked .standee-name {
  opacity: 1;
  color: var(--ink);
  border-color: var(--rhythm-moss);
}

.standee.is-attackable .standee-name {
  opacity: 1;
  color: var(--rhythm-torch);
  border-color: var(--rhythm-torch);
}

/* ── 可攻击高亮：暖火把瞄准脉冲环 ──────────────────────── */
.standee.is-attackable .token-frame {
  border-color: var(--rhythm-torch);
  box-shadow:
    0 0 0 3px var(--rhythm-torch-soft),
    0 0 16px color-mix(in srgb, var(--rhythm-torch) 62%, transparent),
    0 4px 12px rgba(0, 0, 0, 0.65);
  animation: attack-pulse 0.8s var(--ease-in-out) infinite;
}

@keyframes attack-pulse {
  0%,
  100% {
    transform: scale(1);
  }
  50% {
    transform: scale(1.05);
  }
}

/* ── 击破动画 + 斜向斩击光弧 ───────────────────────────── */
.standee.is-breaking .token-shadow,
.standee.is-breaking .standee-name {
  opacity: 0;
  transition: opacity 140ms var(--ease-out);
}

.standee.is-breaking .token-frame {
  animation: token-break 0.62s var(--ease-in-out) forwards;
}

@keyframes token-break {
  0% {
    transform: scale(1) rotate(0);
    opacity: 1;
    filter: brightness(1);
  }
  15% {
    transform: scale(1.16) rotate(-5deg);
    opacity: 1;
    filter: brightness(2.4) saturate(0.2);
  }
  42% {
    transform: scale(0.92) rotate(6deg);
    filter: brightness(1.4);
  }
  100% {
    transform: translateY(-32%) scale(0.45) rotate(14deg);
    opacity: 0;
    filter: brightness(0.6);
  }
}

.standee-slash {
  position: absolute;
  left: -10%;
  right: -10%;
  top: 50%;
  height: 4px;
  border-radius: var(--r-pill);
  background: linear-gradient(90deg, transparent, #fff 45%, var(--rhythm-torch) 75%, transparent);
  box-shadow: 0 0 14px var(--rhythm-torch);
  transform: translateY(-50%) rotate(-32deg) scaleX(0);
  animation: slash-cut 260ms var(--ease-out) forwards;
  z-index: 6;
}

@keyframes slash-cut {
  0% {
    opacity: 1;
    transform: translateY(-50%) rotate(-32deg) scaleX(0.15);
  }
  45% {
    opacity: 1;
    transform: translateY(-50%) rotate(-32deg) scaleX(1.15);
  }
  100% {
    opacity: 0;
    transform: translateY(-50%) rotate(-32deg) scaleX(1.3);
  }
}

/* ── 击破碎屑火星 ──────────────────────────────────────── */
.standee-shards {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 7;
}

.standee-shards i {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--rhythm-torch);
  box-shadow: 0 0 6px var(--rhythm-torch);
  opacity: 0;
  animation: shard-fly 0.56s var(--ease-out) forwards;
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
    transform: translate(-50%, -50%) scale(1.1);
  }
  100% {
    opacity: 0;
    transform: translate(calc(-50% + var(--tx)), calc(-50% + var(--ty))) scale(0.2);
  }
}

/* ── 减少动效 ──────────────────────────────────────────── */
[data-motion='off'] .token-frame {
  animation: none;
}

[data-motion='off'] .standee.is-breaking .token-frame {
  animation: token-break 0.2s steps(2, end) forwards;
}

[data-motion='off'] .standee-shards,
[data-motion='off'] .standee-slash {
  display: none;
}

@media (prefers-reduced-motion: reduce) {
  .token-frame {
    animation: none;
  }

  .standee-shards,
  .standee-slash {
    display: none;
  }
}
</style>
