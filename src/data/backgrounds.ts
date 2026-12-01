/**
 * 背景图分配规则 —— 纯函数，不依赖 Vue。
 *
 * 【为什么单独一个文件】
 *   useBackground.ts 在浏览器里用它挑图，postbuild.mjs 在构建时也要知道
 *   首页会挑中哪张，才能把那张图写进 index.html 的 preload。
 *   两边共用同一份清单和哈希，改了背景图才不会"预加载的和实际显示的对不上"。
 */

/**
 * 可用的背景图清单。
 * 新增图片时：把 WebP 放进 public/art/bg/，然后在这里加一个文件名。
 * 数量和文件名都会参与分配，加图之后所有页面的背景会重新洗一遍——
 * 这是正常的，只要每次结果都一样就行。
 */
export const BACKGROUNDS = [
  'bg-02.webp',
  'bg-03.webp',
  'bg-04.webp',
  'bg-06.webp',
  'bg-10.webp',
  'bg-12.webp',
  'bg-15.webp',
  'bg-16.webp',
  'bg-17.webp',
  'bg-19.webp',
  'bg-20.webp',
  'bg-21.webp',
  'bg-24.webp',
  'bg-25.webp',
  'bg-26.webp',
  'bg-29.webp',
  'bg-33.webp',
  'bg-34.webp',
  'bg-35.webp',
  'bg-37.webp',
  'bg-39.webp',
  'bg-41.webp',
  'bg-42.webp',
  'bg-43.webp',
] as const

/**
 * 字符串 → 32 位无符号整数。
 * FNV-1a：短、快、分布均匀，用来把文章路径打散成背景编号足够。
 */
function hash(str: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** 按 key 稳定地取一个背景文件名 */
export function backgroundName(key: string): string {
  return BACKGROUNDS[hash(key) % BACKGROUNDS.length] ?? BACKGROUNDS[0]!
}
