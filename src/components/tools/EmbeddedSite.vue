<script setup lang="ts">
/**
 * 内嵌外站 —— 工具页「行情 / 指数」两个页签的内容。
 *
 * 【为什么用 iframe 而不是跳走】
 *   这两个站是"随时瞟一眼"的行情工具：看两眼就走，跳走再回来会丢工具页的状态。
 *   嵌进页面，切页签就能看，符合工具页"待在页面里用一会儿"的定位。
 *
 * 【为什么有"新窗口打开"按钮】
 *   对方哪天加了禁止内嵌的响应头（X-Frame-Options / CSP），
 *   页面会空白且无法从我们这边检测。这时按钮是唯一出路，
 *   所以它常驻在工具条上，不指望用户猜。
 *
 * 【为什么上次访问的网址不在"最近使用"里重复记】
 *   recent 只记页签级（embedded:key），站内翻到哪一页不追踪——
 *   对方是单页应用，地址会变，记了也没意义。
 */
import { computed, ref } from 'vue'
import type { EmbeddedSite } from '@/data/site.config'
import { ExternalLink, RefreshCw, ShieldAlert } from '@lucide/vue'

const props = defineProps<{ site: EmbeddedSite }>()

/**
 * iframe 的地址放 computed：换站点时跟着变。
 * 用 replace 去掉 url 末尾的斜杠，避免拼出双斜杠。
 */
const frameUrl = computed(() => {
  const base = props.site.url.replace(/\/$/, '')
  return `${base}${props.site.path}`
})

/** 递增这个数就会重建 iframe（= 刷新） */
const reloadKey = ref(0)

/**
 * 对方禁止内嵌时 iframe 加载失败是静默的：onload 也会触发，
 * 但内容为空。浏览器出于安全不允许读跨域文档，检测不了。
 * 所以这里只提供一个"打不开？"的常驻提示，不假装能检测。
 */
const hintOpen = ref(false)
</script>

<template>
  <div class="embed-site">
    <!-- 工具条：站名 + 操作。手机上也要一眼看到"去哪了、怎么出去" -->
    <header class="embed-bar">
      <span class="embed-mark" aria-hidden="true" />
      <div class="embed-name">
        <strong>{{ site.site }}</strong>
        <span>{{ site.desc }}</span>
      </div>

      <div class="embed-actions">
        <button
          type="button"
          class="embed-btn"
          title="重新加载"
          aria-label="重新加载"
          @click="reloadKey++"
        >
          <RefreshCw :size="14" :stroke-width="1.9" />
        </button>
        <a
          class="embed-btn embed-goto"
          :href="frameUrl"
          target="_blank"
          rel="noopener noreferrer"
          title="在新窗口打开"
        >
          <ExternalLink :size="14" :stroke-width="1.9" />
          <span>新窗口</span>
        </a>
      </div>
    </header>

    <!-- 画面空白时用户能点开这条说明，不走投屏 -->
    <button type="button" class="embed-hint-toggle" @click="hintOpen = !hintOpen">
      <ShieldAlert :size="11" :stroke-width="1.9" aria-hidden="true" />
      打不开或一片空白？点这里
    </button>
    <p v-if="hintOpen" class="embed-hint">
      有些网站禁止被别的页面内嵌显示，浏览器会拦成空白。点右上角「新窗口」在独立标签页里打开即可。
    </p>

    <div class="embed-frame-wrap">
      <iframe
        :key="reloadKey"
        class="embed-frame"
        :src="frameUrl"
        :title="`${site.site} 内嵌页面`"
        referrerpolicy="no-referrer"
        loading="lazy"
        allow="fullscreen"
      />
    </div>
  </div>
</template>

<style scoped>
.embed-site {
  display: grid;
  gap: 8px;
}

/* ── 工具条 ───────────────────────────────────────────── */
.embed-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--surface);
}

.embed-mark {
  width: 3px;
  height: 26px;
  flex: 0 0 auto;
  border-radius: 2px;
  background: var(--accent);
}

.embed-name {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.embed-name strong {
  font-size: 13.5px;
}

.embed-name span {
  font-size: 11px;
  color: var(--ink-soft);
  /* 手机上截断而不是换行把工具条撑高 */
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.embed-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

/*
 * 触控热区：视觉 30px，::after inset:-7px 扩到 44px。
 * 站里的老规矩，手机上手一抖就点不中 30px。
 */
.embed-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  min-width: 30px;
  padding: 0 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
  font-size: 11.5px;
  cursor: pointer;
  transition:
    border-color var(--t-fast) var(--ease-out),
    color var(--t-fast) var(--ease-out);
}

.embed-btn::after {
  content: '';
  position: absolute;
  inset: -7px;
}

.embed-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}

@media (max-width: 767px) {
  .embed-goto span {
    display: none;
  }
}

/* ── 空白提示 ─────────────────────────────────────────── */
.embed-hint-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  justify-self: start;
  padding: 2px 0;
  font-size: 10.5px;
  color: var(--ink-soft);
  opacity: 0.75;
}

.embed-hint-toggle:hover {
  opacity: 1;
  color: var(--accent);
}

.embed-hint {
  margin: 0;
  padding: 8px 12px;
  border-radius: var(--r-input);
  border: 1px dashed var(--line);
  background: var(--bg-soft);
  font-size: 12px;
  line-height: 1.7;
  color: var(--ink-soft);
}

/* ── 画面 ─────────────────────────────────────────────── */
.embed-frame-wrap {
  overflow: hidden;
  border-radius: var(--r-input);
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.embed-frame {
  display: block;
  width: 100%;
  /* 桌面给足高度；手机上用副屏高度的比例，别把页面撑出好几屏 */
  height: min(72vh, 760px);
  border: 0;
}

@media (max-width: 767px) {
  .embed-frame {
    height: 66vh;
  }
}
</style>
