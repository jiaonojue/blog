import { ViteSSG } from 'vite-ssg'
import App from './App.vue'
import { routerOptions } from './router'
import { applySettings, settings, motionEnabled } from './composables/useSettings'
import { installViewTransitions } from './composables/useViewTransition'
import { vMagnetic, vInk, vRipple } from './directives/fx'

import './styles/fonts.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/prose.css'
import './styles/print.css'
import './styles/fx.css'

/**
 * 应用入口。
 * ViteSSG 会在构建时把每个路由渲染成真实 HTML 文件（利于 SEO 和直接访问子页面）。
 */
export const createApp = ViteSSG(App, routerOptions, ({ app, router, isClient }) => {
  // 微交互指令：按钮上写 v-ink / v-magnetic / v-ripple 即可
  app.directive('ink', vInk)
  app.directive('magnetic', vMagnetic)
  app.directive('ripple', vRipple)

  if (!isClient) return

  applySettings()

  // 每个页面都检查一次设置，保证刷新后主题不丢
  router.afterEach(() => {
    applySettings()
  })

  /*
   * 原生 View Transition：让跳转从"被点的那个元素"出发。
   * 不支持时这个函数直接返回空清理函数，站点退回 Vue 自己的 drift/fade。
   */
  installViewTransitions(router)

  // 把"当前是否允许多效"暴露给 CSS，供个别组件判断
  document.documentElement.dataset.motion = motionEnabled.value ? 'on' : 'off'
  void settings
})
