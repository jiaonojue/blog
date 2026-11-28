<script setup lang="ts">
/**
 * 描边框 —— 按钮外沿的一圈真 path。
 *
 * 【为什么单独做成组件】
 *   如果由指令在 mounted 时插 SVG，按钮的文字一更新（比如「复制」→「已复制」），
 *   Vue 的 setElementText 会把指令插进去的节点一起清掉，描边就没了。
 *   做成正常子节点，Vue 只管更新文本，不动它。
 *
 * 【为什么 pathLength=100】
 *   不用测量周长，dasharray 按百分比写：满圈是 100，画一半就是 50。
 *   元素宽度变了也不用重新算。
 *
 * 【几何尺寸写在 fx.css 里】
 *   SVG 的 width/height 属性不接受 calc()，而描边以路径为中心向两侧各画一半，
 *   直接铺满 100% 会让右、下两边被宿主裁掉半个线宽。
 *   所以 x/y/width/height 用 CSS 的几何属性往里收 0.75px。
 */
const props = withDefaults(defineProps<{ radius?: number }>(), { radius: 999 })
</script>

<template>
  <svg class="fx-ink" aria-hidden="true" focusable="false" preserveAspectRatio="none">
    <rect pathLength="100" :style="{ rx: `${props.radius}px` }" />
  </svg>
</template>
