---
title: 摸鱼分区架构：9 页横向轨道、懒挂载与暗场切换
date: 2026-12-24
category: tech
tags: [教程, 摸鱼分区, Vue, 懒加载]
summary: 首页滚到底之后，9 个完全不同的应用（读本、抽签、猜番、年表、便签、漫画、4K 查谱、明日方舟、蔚蓝档案）是怎么塞进同一屏且绝不拖慢首屏的？这篇拆解 MoyuZone 的核心工程设计。
closing: 让重型功能互不打架的诀窍只有六个字：按需挂载、隔离作用域。
tutorialGroup: 摸鱼分区引擎
tutorialOrder: 1
---

首页底部的 **摸鱼分区（`MoyuZone.vue`）** 是整站内容最密集的地方——足足装了 **9 个独立子应用**。如果打开首页就把这 9 个组件一股脑全加载，首屏会瞬间暴涨到好几 MB、同时打出几十个网络请求。

这篇带你拆解 `MoyuZone.vue` 是怎么做到「首页零负担、切页 60fps 丝滑、进出自动切暗场」的。

---

## 一、核心结构：一屏定高 + 9 页横向轨道

```text
.stage-clip (overflow: hidden; 固定视口高度 clamp(400px, 62vh, 640px))
 └── .stage-track (width: 900%; transform: translate3d(-N * 11.11%, 0, 0))
      ├── .stage-page [0] 读本 NovelReader
      ├── .stage-page [1] 抽签 AnimeGacha
      ├── .stage-page [2] 猜番 AnimeQuiz
      ├── .stage-page [3] 年表 AnimeChronicleCard
      ├── .stage-page [4] 便条 NoteBoard
      ├── .stage-page [5] 漫画 MangaReader
      ├── .stage-page [6] 查谱 BmsViewer
      ├── .stage-page [7] 明日方舟 TerraReader
      └── .stage-page [8] 蔚蓝档案 KivotosReader
```

### 为什么不用写死的 `900%` 和 `11.11%`？

页数以后还会继续加！所有几何参数都由 `MOYU_TABS.length` 动态算出来，通过 CSS 变量注入：

```ts
const pagePct = computed(() => 100 / MOYU_TABS.length)
const trackStyle = computed(() => ({
  '--page-pct': `${pagePct.value}%`,
  '--track-w': `${MOYU_TABS.length * 100}%`,
  transform: `translate3d(-${moyuTab.value * pagePct.value}%, 0, 0)`,
}))
```

这样以后在 `src/composables/useMoyuZone.ts` 里加第 10 个页签，轨道宽度和平移百分比自动对齐，不用改一行 CSS。

---

## 二、三级懒加载防线（保证首页永远轻快）

| 防线层级             | 实现机制                                                    | 解决什么问题                                                                |
| -------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| **第一层：异步拆包** | 全部 9 个子组件用 `defineAsyncComponent(() => import(...))` | 首页主包 `index.js` 保持 ~130 KB gzip，不打包 PixiJS/Spine/音游代码         |
| **第二层：视口触发** | `IntersectionObserver({ rootMargin: '400px' })` 监测滚动    | 访客只看首页上半段时，`live = false`，9 个子组件一个都不挂载                |
| **第三层：按页挂载** | `shouldMountTab(i)` 仅挂载当前页与用户点过的页              | 就算滚进摸鱼区，不点「蔚蓝档案」就不会拉 Spine 引擎，不点「查谱」不拉谱面库 |

此外，为了让你点「年表」和「便条」不出现空白等待，滚进摸鱼区后会用 `requestIdleCallback` 在浏览器空闲帧偷偷预热这两个极轻量的 chunk（几十 KB）。

---

## 三、进出自动切暗场 + 顶栏滑到底部

当摸鱼区跨过屏幕垂直中线时，`moyuActive`（全局响应式状态，定义在 `useMoyuZone.ts`）变成 `true`：

1. `MoyuZone.vue` 把 `data-zone="moyu"` 挂到 `<html>` 根标签 → 全站瞬间切入夜间暗场（背景压暗、字体提亮、网格微光显现）；
2. `NavDock.vue` 监听到 `moyuActive === true` → 桌面顶栏用纯 GPU `translate3d` 平滑滑到底部，栏目从「首页/文章/收藏…」自动交叉淡入为 9 个摸鱼页签。

---

## 四、键盘快捷键防冲突守卫

摸鱼区支持按键盘 `← / →` 左右翻页，但内部很多子应用自己也要用方向键（比如查谱页切歌、剧场里上一句/下一句、便签输入框打字）。

做法是在 `onKey` 顶部加一行精准的事件目标守卫：

```ts
if (target?.closest('.reader, .bms-viewer, .terra-reader, .kivotos-reader, input, textarea, select')) {
  return
}
```

只要焦点或光标落在阅读器、音游、剧场或输入框里，外层翻页主动让权，绝不抢键。

---

## 五、想给摸鱼区加第 10 页？只需 4 步

1. 在 `src/composables/useMoyuZone.ts` 的 `MOYU_TABS` 末尾追加 `{ key, label, unit }`；
2. 在 `src/components/content/MoyuZone.vue` 用 `defineAsyncComponent` 引入组件并加一个 `.stage-page`；
3. 在 `src/data/site.config.ts` 的 `siteSections` 登记 `{ key, label, group: '摸鱼', moyuTab: 9, icon }`；
4. 在 `src/components/fab/FabMenu.vue` 的图标与短名表补一行。

跑一遍 `npm run check`，桌面、手机横滑与右下角三环悬浮球全部自动同步！
