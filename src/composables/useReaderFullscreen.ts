import { onMounted, onUnmounted, ref, type Ref } from 'vue'

/** 当前 TypeScript 的 DOM 声明还没带上 lock，这里只声明用到的能力 */
interface ReaderScreenOrientation {
  lock?: (orientation: 'portrait') => Promise<void>
  unlock?: () => void
}

function readerOrientation(): ReaderScreenOrientation | null {
  if (typeof screen === 'undefined') return null
  return (screen.orientation ?? null) as ReaderScreenOrientation | null
}

/**
 * 阅读器的标准全屏与竖屏锁定。
 * 浏览器不支持或拒绝锁屏时保留普通全屏，不用 CSS 旋转代替。
 */
export function useReaderFullscreen(
  readerEl: Ref<HTMLElement | null>,
  options?: { portrait?: boolean },
) {
  const isFullscreen = ref(false)
  let fallbackActive = false
  let orientationLocked = false
  let unmounted = false

  function unlockPortrait() {
    /* 只解开本组件成功加上的锁，失败或别的组件加的锁都不碰 */
    if (!orientationLocked) return
    orientationLocked = false
    const orientation = readerOrientation()
    if (typeof orientation?.unlock !== 'function') return
    try {
      orientation.unlock()
    } catch {
      /* 有些浏览器退出全屏时会先自行解锁 */
    }
  }

  function syncFullscreen() {
    if (typeof document === 'undefined') return
    const nativeActive = document.fullscreenElement === readerEl.value
    if (nativeActive) fallbackActive = false
    isFullscreen.value = nativeActive || fallbackActive
    if (!isFullscreen.value) unlockPortrait()
  }

  function onFallbackEsc(e: KeyboardEvent) {
    if (fallbackActive && e.key === 'Escape') {
      e.preventDefault()
      fallbackActive = false
      syncFullscreen()
    }
  }

  async function lockPortrait() {
    const orientation = readerOrientation()
    if (typeof orientation?.lock !== 'function') return
    try {
      await orientation.lock('portrait')
      orientationLocked = true
      /* 锁定期间已经退出全屏或卸载的话，不能把这把锁留下 */
      if (
        unmounted ||
        typeof document === 'undefined' ||
        document.fullscreenElement !== readerEl.value
      ) {
        unlockPortrait()
      }
    } catch {
      /* 不支持、权限不足或嵌入限制都退回不锁定方向的全屏 */
    }
  }

  async function exitFullscreen() {
    if (typeof document === 'undefined') return
    if (fallbackActive) {
      fallbackActive = false
      syncFullscreen()
      return
    }
    if (document.fullscreenElement !== readerEl.value) return
    try {
      await document.exitFullscreen()
      syncFullscreen()
    } catch {
      /* 退出被拒绝时仍保持当前全屏状态 */
    }
  }

  async function toggleFullscreen() {
    if (typeof document === 'undefined') return
    if (fallbackActive || document.fullscreenElement === readerEl.value) {
      await exitFullscreen()
      return
    }

    const el = readerEl.value
    if (!el) return

    let nativeOk = false
    if (typeof el.requestFullscreen === 'function') {
      try {
        await Promise.race([
          el.requestFullscreen(),
          new Promise<never>((_, reject) =>
            window.setTimeout(() => reject(new Error('fullscreen-timeout')), 350),
          ),
        ])
        nativeOk = document.fullscreenElement === el
      } catch {
        nativeOk = false
      }
    }

    if (nativeOk) {
      syncFullscreen()
      if (options?.portrait !== false) void lockPortrait()
      return
    }

    /* 原生 Fullscreen API 不可用或被拒（如 iOS Safari / 嵌入 WebView）时，自动降级为 CSS 视口全屏 */
    fallbackActive = true
    syncFullscreen()
  }

  onMounted(() => {
    document.addEventListener('fullscreenchange', syncFullscreen)
    window.addEventListener('keydown', onFallbackEsc)
    syncFullscreen()
  })

  onUnmounted(() => {
    unmounted = true
    fallbackActive = false
    document.removeEventListener('fullscreenchange', syncFullscreen)
    window.removeEventListener('keydown', onFallbackEsc)
    unlockPortrait()
  })

  return { isFullscreen, toggleFullscreen, exitFullscreen }
}
