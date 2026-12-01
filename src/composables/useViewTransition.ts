/**
 * 原生 View Transition 页面转场 —— 让"从哪儿点进来的"决定动画起点。
 *
 * 【为什么不用 pjax / 重型库】
 *   本站是 vite-ssg，每次跳转本来就是同一个文档内换组件，
 *   浏览器原生的 same-document View Transition 正好覆盖这个场景。
 *
 * 【怎么做到"每一次起点都不一样"】
 *   1. 指针按下时记下最近的 [data-vt-src] 元素（文章卡片、工具卡、导航项……）
 *   2. 导航前给它挂上 view-transition-name: vt-src
 *   3. 新页面渲染完，把这个名字交给目标页的 [data-vt-dst]（标题）
 *   4. 浏览器于是把"卡片"平滑地长成"标题"——起点就是访客刚才看的地方
 *
 * 【为什么挂在 beforeEach 上，而不是拦点击】
 *   拦点击要自己 router.push，会绕过 RouterLink 的行为（自定义 @click、
 *   键盘回车、无 JS 时的普通链接）。挂在路由守卫上，所有导航——链接、
 *   返回按钮、书脊随机翻页、浏览器前进后退——都走同一条路，一个都不漏。
 *
 * 【为什么守卫要返回一个 Promise】
 *   View Transition 的快照时机是"旧快照 → 回调里改 DOM → 新快照"。
 *   如果让导航立刻完成，回调还没来得及等 DOM 更新，新旧快照会一模一样，
 *   动画等于没有。所以先挂起导航，等浏览器拍完旧快照、回调里放行、
 *   页面真正渲染完，才让新快照落地。
 *
 * 【为什么等 afterEach 而不是等两帧】
 *   页面组件是动态 import 的。第一次进某个页面要下载并执行那个 chunk，
 *   可能远超两帧。固定等两帧会拍到"新页面还没挂上"的空壳，
 *   动画就变成旧页淡出、什么也没长出来。这里等导航确认（afterEach），
 *   再等 Vue 刷完 DOM，才交出新快照。
 */
import type { Router } from 'vue-router'
import { nextTick } from 'vue'
import { motionEnabled } from '@/composables/useSettings'

/** 共享元素的转场名。全站只允许一个，同名两个元素会让整段转场被跳过 */
const VT_NAME = 'vt-src'

/** 路由 chunk 加载超过这个时间就不再冻结旧快照，直接放行导航（无转场） */
const VT_FAST_NAV = 120

/** 原生 API 是否存在。构建时没有 document，这里必须是安全的 */
export const supportsViewTransition = (): boolean =>
  typeof document !== 'undefined' && typeof document.startViewTransition === 'function'

/** 正在跑一段转场：期间新的导航直接放行，避免排队互相打断 */
let busy = false

/**
 * 当前这段转场结束的 promise。
 *
 * 【给谁用】顶栏的 FLIP 动画。转场期间 DOM 被静态快照盖住，真实动画跑在下面
 * 根本看不见；所以顶栏要等快照动画放完、真实页面露出来之后再飞。
 */
let currentVTDone: Promise<void> | null = null

/**
 * 等到当前这段页面转场结束再返回。
 * 先让出一个宏任务，确保 RouterLink 触发的路由守卫已经跑起来、登记好转场。
 */
export async function afterViewTransition(): Promise<void> {
  await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
  if (currentVTDone) await currentVTDone
}

/**
 * 导航时登记的 DOM 变更，在 VT 拍"新快照"之前落地。
 *
 * 【为什么需要这个】
 *   元素 @click 处理器先于路由守卫执行。如果点击时就改了 DOM，
 *   VT 拍旧快照时元素已经在新位置，两张快照一样，动画就没了。
 *   登记到回调里再改，旧快照=旧位置、新快照=新位置，浏览器自动补间。
 */
let pendingMutations: Array<() => void> = []

function flushMutations(): void {
  const list = pendingMutations
  pendingMutations = []
  for (const fn of list) fn()
}

/** 让一个 DOM 变更跟着这次页面转场一起发生；没有转场时立即执行 */
export function withViewTransition(fn: () => void): void {
  // 动效关 / 不支持 VT / 已有转场在跑：登记了也不会有人 flush，直接执行
  if (!motionEnabled.value || busy || !supportsViewTransition()) {
    fn()
    return
  }
  pendingMutations.push(fn)
}

/** 最近一次按下指针时所在的转场源元素 */
let sourceEl: HTMLElement | null = null

/**
 * 等浏览器把布局和绘制刷一遍。
 *
 * 【为什么不是 requestAnimationFrame】
 *   实测在 `startViewTransition` 的回调里，rAF **一次都不触发**：
 *   浏览器在快照阶段暂停了渲染帧，等回调返回才恢复。于是 `await twoFrames()`
 *   永远不返回，导航只能靠 900ms 超时兜底放行——表现出来就是"点一下卡一秒、
 *   而且之后所有转场都没了"（busy 一直不释放）。
 *   `setTimeout` 不受快照阶段影响，用它给 Vue 一点时间把新 DOM 落定。
 */
function settleDom(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 32)
  })
}

/** 把共享名字从源元素挪到目标元素 */
function moveNameToDestination() {
  const dst = document.querySelector<HTMLElement>('[data-vt-dst]')
  if (!dst) return
  dst.style.viewTransitionName = VT_NAME
}

/** 收尾：名字全部摘掉，否则下一次转场会因为重名被整段跳过 */
function clearNames() {
  document
    .querySelectorAll<HTMLElement>('[data-vt-dst], [data-dock-vt]')
    .forEach((el) => el.style.removeProperty('view-transition-name'))
  if (sourceEl) sourceEl.style.removeProperty('view-transition-name')
  sourceEl = null
}

/**
 * 装到路由上。只在浏览器里调用一次。
 * 返回清理函数，给 HMR / 卸载用。
 */
export function installViewTransitions(router: Router): () => void {
  if (!supportsViewTransition()) return () => {}

  // 用捕获阶段记录"点的是哪个元素"：RouterLink 自己的处理在冒泡阶段，
  // 我们只读不拦，不影响它。
  const rememberSource = (e: PointerEvent) => {
    const hit = (e.target as Element | null)?.closest('[data-vt-src]')
    sourceEl = hit instanceof HTMLElement ? hit : null
  }
  window.addEventListener('pointerdown', rememberSource, true)

  const stop = router.beforeEach(() => {
    // 动效关掉 / 已经有一段在跑：直接放行，页面瞬间切换
    if (!motionEnabled.value || busy) return true

    busy = true
    let signalDone: (() => void) | null = null
    currentVTDone = new Promise<void>((resolve) => {
      signalDone = resolve
    })
    let released = false
    let resolveNav: (() => void) | null = null
    const navDone = new Promise<void>((resolve) => {
      resolveNav = resolve
    })

    // 导航确认或失败都会放行等待；两个都是一次性的
    const offAfter = router.afterEach(() => resolveNav?.())
    const offError = router.onError(() => resolveNav?.())

    return new Promise<boolean>((resolve) => {
      const release = () => {
        if (released) return
        released = true
        resolve(true)
      }

      // 兜底：浏览器没跑回调 / 导航被别的守卫拦住时，别把页面卡死
      const guardTimer = window.setTimeout(release, 700)

      // 源元素还连着才挂名字；已经不在文档里就不用管
      if (sourceEl?.isConnected) {
        sourceEl.style.viewTransitionName = VT_NAME
      }

      let vt: ViewTransition
      try {
        vt = document.startViewTransition(async () => {
          release()
          // 登记的动作（顶栏停靠位）必须在拍新快照前落地
          flushMutations()
          // 导航完成（含懒加载 chunk 下载）后再等 DOM 刷完。
          // 但如果 chunk 加载太慢，不要冻结旧快照：快速结束回调，让页面正常切换。
          let navFast = false
          await Promise.race([
            navDone.then(() => {
              navFast = true
            }),
            new Promise<void>((r) => window.setTimeout(r, VT_FAST_NAV)),
          ])
          if (!navFast) {
            // 慢导航：不冻结旧快照。让这次 VT 瞬间结束，新页面加载完后自然显示。
            document.documentElement.dataset.vtSkip = '1'
            return
          }
          await nextTick()
          await settleDom()
          // 源元素通常已经被换掉了；还活着的话先把名字摘掉再给目标
          if (sourceEl) sourceEl.style.removeProperty('view-transition-name')
          moveNameToDestination()
          await nextTick()
        })
      } catch {
        // 上一次转场还没结束等情况：放行，退回普通切换
        window.clearTimeout(guardTimer)
        offAfter()
        offError()
        busy = false
        currentVTDone = null
        signalDone?.()
        signalDone = null
        // 没跑成转场：把登记的动作补上，别让顶栏停在旧位置
        flushMutations()
        release()
        return
      }

      vt.finished
        .catch(() => {
          /* 转场被跳过（比如用户又点了一下）不算错误 */
        })
        .finally(() => {
          window.clearTimeout(guardTimer)
          offAfter()
          offError()
          busy = false
          clearNames()
          currentVTDone = null
          signalDone?.()
          signalDone = null
          delete document.documentElement.dataset.vtSkip
        })
    })
  })

  return () => {
    stop()
    window.removeEventListener('pointerdown', rememberSource, true)
  }
}
