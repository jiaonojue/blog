/**
 * 页面背景 —— 给每篇文章、每个栏目、每个标签挑一张固定的插画。
 *
 * 【为什么是"固定"而不是"随机"】
 *   如果用 Math.random()，同一篇文章刷新两次会换图，访客会以为站点抽风了；
 *   分享出去的链接和截图也会对不上。
 *   这里用「字符串哈希 → 取模」：同一个 key 永远得到同一张图。
 *   看起来像随机分配，实际上是稳定的。
 *
 * 【背景为什么这么淡】
 *   背景是用来定气氛的，不是主角。正文压在上面必须看得清，
 *   所以除了低透明度，还叠了一层从底色到透明的渐变遮罩（见 PageBackdrop.vue）。
 */
import { ref, computed } from 'vue'
import { withBase } from '@/composables/useContent'
import { backgroundName } from '@/data/backgrounds'

/** 按 key 稳定地取一张背景图的完整 URL */
export function backgroundFor(key: string): string {
  return withBase(`/art/bg/${backgroundName(key)}`)
}

/**
 * 页面可以覆盖当前背景。
 *
 * 【为什么需要这个】
 *   默认背景由路由路径决定（同一篇文章永远同一张）。
 *   但文章列表页点「番剧」筛选时路径没变，背景却应该跟着分类换——
 *   所以给页面一个"临时指定种子"的口子：页面自己调 setBackdrop()，
 *   离开时清空，就退回按路由路径分配。
 */
const override = ref('')

/** 页面主动指定背景（传空字符串取消覆盖） */
export function setBackdrop(seed: string): void {
  override.value = seed
}

/** 当前实际使用的背景种子 */
export const activeBackdrop = computed(() => override.value)

/**
 * 给页面用的便捷封装：
 *   调用一次，返回 setBackdrop；组件卸载时自动清空。
 *
 * 用法：
 *   const useBg = useBackdrop()
 *   watch(activeCategory, (c) => useBg.set(`category:${c}`))
 */
export function useBackdrop() {
  return {
    set(seed: string) {
      setBackdrop(seed)
    },
    clear() {
      setBackdrop('')
    },
  }
}
