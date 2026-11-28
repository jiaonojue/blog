/**
 * 三个微交互指令：磁吸、SVG 描边、坐标波纹。
 *
 * 【为什么用指令，不用组件】
 *   要加这些效果的都是"已经存在的按钮"——番剧表的「加入榜单」、
 *   Markdown 阅读器的「复制」、图片压缩的「全部下载」。
 *   为了加一圈描边去把每个按钮包成 <FxButton>，模板会多一层、
 *   样式选择器全部要改。指令只在元素上加属性、挂监听，
 *   按钮的 DOM 结构一个字都不用动。
 *
 * 【为什么描边不用指令插 SVG】
 *   带文字插值的按钮重渲染时会走 setElementText，把指令插进去的子节点一起清掉。
 *   所以描边由 <InkFrame> 组件渲染成正常子节点，指令只管"点击时闪一下"。
 */
import type { ObjectDirective } from 'vue'
import { motionEnabled } from '@/composables/useSettings'
import { clamp, hasFinePointer } from '@/composables/useMotion'

/* ══ 磁吸 ══════════════════════════════════════════════════
 *
 * 光标进入按钮外圈 44px 内，按钮朝光标方向偏移最多 5px；
 * 离开后靠 CSS 的 --ease-spring 弹回去。
 *
 * 【为什么用 translate 属性而不是 transform】
 *   按钮自己可能已经有 hover 的 translateY(-2px)。
 *   用独立的 translate 属性，两个位移自动叠加，不用改原有样式。
 */
const MAG_RADIUS = 44
const MAG_MAX = 5

function onMagnetMove(this: HTMLElement, e: PointerEvent): void {
  if (!motionEnabled.value) return
  const r = this.getBoundingClientRect()
  const cx = r.left + r.width / 2
  const cy = r.top + r.height / 2
  const dx = e.clientX - cx
  const dy = e.clientY - cy
  // 用"到矩形边缘的距离"判断是否进入感应圈，比到中心更贴合卡片的形状
  const edgeX = Math.max(0, Math.abs(dx) - r.width / 2)
  const edgeY = Math.max(0, Math.abs(dy) - r.height / 2)
  const dist = Math.hypot(edgeX, edgeY)
  if (dist > MAG_RADIUS) {
    this.style.setProperty('--mag-x', '0px')
    this.style.setProperty('--mag-y', '0px')
    return
  }
  // 越近吸得越多，但永远不超过 5px——再大就像按钮在躲鼠标
  const pull = (1 - dist / MAG_RADIUS) * MAG_MAX
  const len = Math.hypot(dx, dy) || 1
  this.style.setProperty('--mag-x', `${((dx / len) * pull).toFixed(2)}px`)
  this.style.setProperty('--mag-y', `${((dy / len) * pull).toFixed(2)}px`)
}

function onMagnetLeave(this: HTMLElement): void {
  this.style.setProperty('--mag-x', '0px')
  this.style.setProperty('--mag-y', '0px')
}

export const vMagnetic: ObjectDirective<HTMLElement> = {
  mounted(el) {
    if (!hasFinePointer()) return
    el.dataset.magnetic = ''
    el.addEventListener('pointermove', onMagnetMove, { passive: true })
    el.addEventListener('pointerleave', onMagnetLeave)
  },
  unmounted(el) {
    el.removeEventListener('pointermove', onMagnetMove)
    el.removeEventListener('pointerleave', onMagnetLeave)
  },
}

/* ══ 描边闪烁 ══════════════════════════════════════════════
 *
 * 点击时整圈压一下再松开，像盖章。描边本身由 <InkFrame> 画。
 */
export const vInk: ObjectDirective<HTMLElement> = {
  mounted(el) {
    el.dataset.ink = ''
    el.addEventListener('pointerdown', () => {
      if (!motionEnabled.value) return
      el.classList.remove('is-ink-flash')
      // 强制回流，让同一个类名连续点击也能重新触发动画
      void el.offsetWidth
      el.classList.add('is-ink-flash')
      window.setTimeout(() => el.classList.remove('is-ink-flash'), 460)
    })
  },
}

/* ══ 坐标波纹 ══════════════════════════════════════════════
 *
 * 圆从点下去的那一点长出来，不是从按钮中心。
 * 元素需要 overflow: hidden，由 fx.css 里的 [data-ripple] 负责。
 */
export const vRipple: ObjectDirective<HTMLElement> = {
  mounted(el) {
    el.dataset.ripple = ''
    el.addEventListener('pointerdown', (e) => {
      if (!motionEnabled.value) return
      const r = el.getBoundingClientRect()
      const dot = document.createElement('span')
      dot.className = 'fx-ripple'
      dot.style.left = `${clamp(e.clientX - r.left, 0, r.width)}px`
      dot.style.top = `${clamp(e.clientY - r.top, 0, r.height)}px`
      el.appendChild(dot)
      window.setTimeout(() => dot.remove(), 640)
    })
  },
}
