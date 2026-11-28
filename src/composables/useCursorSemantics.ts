/**
 * 指针语义 —— 光标形态 + 跟随提示共用的一套"光标该长什么样"的约定。
 *
 * 【为什么不是每个组件自己判断】
 *   之前 CursorDot 里写死了一句 `closest('a, button, input, summary, [role="button"]')`，
 *   结果是全站所有可点的东西都变成同一个放大的圈。但访客真正想知道的是
 *   "这个点了会发生什么"：是复制、是放大、是跳去外面，还是打开一段文字。
 *
 * 【怎么用】
 *   在元素上写 data-cursor="copy"，光标就变成复制图标；
 *   再写 data-tip="复制这段代码"，停留一会儿光标旁边会浮出一行小字。
 *   都不写的话，退回原来的通用判断（链接/按钮放大）。
 *
 * 【为什么用 data 属性而不是给每个组件传 props】
 *   提示和光标形态是"视觉旁注"，不该进组件的 props 契约；
 *   而且文章正文、代码块是构建期渲染的 HTML，拿不到 Vue 的 props。
 *   data 属性是唯一能让两者共用的写法。
 */
export type CursorKind =
  'default' | 'pointer' | 'text' | 'copy' | 'zoom' | 'open' | 'external' | 'drag'

/** 每种形态对应的一小段 SVG（24×24 视框，描边式，和站内图标同一套语言） */
export const CURSOR_GLYPH: Record<Exclude<CursorKind, 'default'>, string> = {
  pointer: '',
  text: '<path d="M12 5v14M8 5v14M5 8h14M5 16h14" />',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2" /><path d="M15 5H6a2 2 0 0 0-2 2v9" />',
  zoom: '<circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5M8.5 11h5M11 8.5v5" />',
  open: '<path d="M14 4h6v6M20 4l-8 8" /><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />',
  external:
    '<path d="M14 4h6v6M20 4l-8 8" /><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />',
  drag: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />',
}

/**
 * 从事件目标往上找最近的语义标记。
 *
 * 【为什么先找 data-cursor 再退回原生判断】
 *   语义标记优先：一个 <a data-cursor="external"> 要显示外链图标，
 *   而不是被当成普通链接放大。找不到标记时，才按标签名猜。
 */
export function readCursorKind(el: Element | null): CursorKind {
  if (!el) return 'default'

  const marked = el.closest('[data-cursor]') as HTMLElement | null
  if (marked) {
    const kind = marked.dataset.cursor as CursorKind | undefined
    if (kind) return kind
  }

  // 代码块里选中文字时给 I 型，方便看出"这里可以选"
  if (el.closest('pre, code, .prose p, .prose li')) {
    if (window.getSelection()?.toString()) return 'text'
  }
  if (el.closest('input, textarea, [contenteditable="true"]')) return 'text'
  if (el.closest('a, button, summary, [role="button"], [role="tab"]')) return 'pointer'
  return 'default'
}

/** 从事件目标往上找最近的提示文本 */
export function readTip(el: Element | null): string {
  if (!el) return ''
  const marked = el.closest('[data-tip]') as HTMLElement | null
  return marked?.dataset.tip?.trim() ?? ''
}
