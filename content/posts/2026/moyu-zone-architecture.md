---
title: 摸鱼分区 2.0：宽幕书脊架、「袋とじ」吸顶拆封与懒加载架构
date: 2026-12-24
category: tech
tags: [教程, 摸鱼分区, Vue, 懒加载, 吸顶转场]
summary: 首页滚到底之后，9 个重型子应用（读本、抽签、猜番、年表、便条、漫画、4K 查谱、明日方舟、蔚蓝档案）如何从局促的 640px 横滑盒升级成 1600px 宽幕书脊工作台，并用「袋とじ」物理拆封衔接白昼正文？
closing: 好的分区过渡不是生硬切个黑底，而是让「翻到封底夹层」这件事有物理手感，且绝不拖慢首屏与高刷帧率。
tutorialGroup: 摸鱼分区引擎
tutorialOrder: 1
---

首页底部的 **摸鱼分区（`MoyuZone.vue`）** 是整站内容最密集的地方——足足装了 **9 个独立子应用**。在 `v0.24.0` 之前，它是一个套在 `1200px` 容器里、最高只有 `640px` 的横向轨道盒；重构为 **深夜附录 B-SIDE 2.0** 后，它突破了正文列宽，变成了一座 **`1600px × 860px` 的宽幕同人志工作台**。

这篇带你拆解 `MoyuZone.vue` + `useMoyuZone.ts` 的四大工程设计：宽幕书脊架构、「袋とじ」吸顶拆封曲线、三级懒加载防线，以及如何加第 10 页。

---

## 一、核心结构：方案 A 可折叠同人志书脊 + 宽幕舞台

```text
section#moyu (.moyu, height: 210vh, overflow: visible)
 └── .portal-sticky (position: sticky; top: 0; height: 100dvh; padding-bottom: 80px)
      ├── .night-atelier          ← 静态暗房底纹 + 制图网格 + 全开后启动的萤火画布
      ├── .fukuro-curtain / .iris ← 「袋とじ」左右锯齿封袋纸 + 朱砂火漆印（支持切暗房光圈）
      └── .moyu-workbench         ← 宽幕主壳：min(1600px, 100vw - 32px) × clamp(560px, 100dvh - 102px, 860px)
           ├── .atelier-topbar    ← 极细顶标 + 「裁切掀页 / 暗房光圈」转场切换
           └── .shell-a           ← grid-template-columns: 242px minmax(0, 1fr)（可折为 74px）
                ├── .spine-rack   ← 三组同人志书脊（剧场与日语 / 阅读与音游 / 番剧与摸鱼）+ 弹簧液态滑块
                └── .stage-frame  ← 精简 40px 刊号栏 + 快门扫光 + 9 个 v-show 异步子应用面板
```

### 为什么不改动 `MOYU_TABS` 原始下标，而是另建 `MOYU_GROUPS`？

`site.config.ts`、右下角 `FabMenu.vue` 以及节奏地牢 `Rhythm.vue` 的跳转全部依赖 `moyuTab` 的原始数字下标（`0` 读本 ～ `8` 蔚蓝档案）。直接打乱数组顺序会让所有外部跳转错位！

因此我们在 `src/composables/useMoyuZone.ts` 里采用 **数据下标与视觉分组解耦**：

```ts
// 保持 0..8 稳定下标，所有既有入口零破坏
export const MOYU_TABS: readonly MoyuTab[] = [ /* 0 读本 ... 8 蔚蓝档案 */ ]

// 方案 A 左侧书脊架的三组编排顺序（元素值映射回 MOYU_TABS 下标）
export const MOYU_GROUPS: readonly MoyuSpineGroup[] = [
  { name: '剧场与日语', indices: [8, 7] },
  { name: '阅读与音游', indices: [6, 0, 5] },
  { name: '番剧与摸鱼', indices: [3, 1, 2, 4] },
]
```

同时把 9 个面板从旧版的 `width: 900%` 横向长轨道改为 **`v-if="shouldMountTab(i)"` + `v-show="moyuTab === i"`**：既保留已打开页的阅读进度与音频状态，又根治了非当前页获得焦点时把整条轨道意外滚偏的顽疾。

---

## 二、「袋とじ」吸顶拆封曲线与 100% 全开驻留区

如果只把入场动画做成普通的滚轮联动，很容易踩中一个经典体验坑：**滚到能看清内容时还没完全打开，继续往下滚到完全打开时内容已经被滚出屏幕顶边。**

我们的解法是把 `210vh` 跑道里的 `110vh` 吸顶行程拆成两段：

```text
[未吸顶滑近]      rectTop: 55%vh → 0       → 进度 p: 0.00 → 0.22（火漆印亮起、封袋微裂）
[吸顶前 54% 行程] stickyScrolled: 0 → 60vh → 进度 p: 0.22 → 1.00（左右暖纸彻底掀离、舞台立正）
[吸顶后 46% 行程] stickyScrolled: 60→110vh → 进度 p 稳锁 1.00（100%全开舒适驻留，绝不滚走！）
```

### 三个必踩的工程细节

1. **祖先绝不能写 `overflow-x: hidden`**：Chrome/Edge 中只要 `body` 或任何祖先带了 `overflow-x: hidden`，内部的 `position: sticky` 会直接失效。全站统一在 `html` 使用 `overflow-x: clip`，`.moyu` 自身保持 `overflow: visible`，只在 `.portal-sticky` 内部做 `overflow: clip`；
2. **全开后立刻清空 `transform`**：当 `p >= 0.995` 进入驻留区时，主动把 `.moyu-workbench` 的 `transform` 设为 `none`，既释放超大 GPU 合成纹理，又避免破坏子组件内部原生 `:fullscreen` 与悬浮查词弹窗定位；
3. **跨组件联动避让**：进入暗场（`moyuActive = true`）时，左边缘的 `BookSpine.vue` 平滑退场让位给九册书脊架，底部的 `NavDock.vue` 滑至底端，`.portal-sticky` 通过 `padding-bottom: 80px` 精确留出安全净空；点击火漆印或通过 `#moyu` 锚点跳入时，调用 `jumpToFullyOpenStage()` 直接落入 `72%` 驻留区正中。

---

## 三、三级懒加载防线（首屏零增量）

| 防线层级             | 实现机制                                                    | 解决什么问题                                                                          |
| -------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **第一层：异步拆包** | 全部 9 个子组件用 `defineAsyncComponent(() => import(...))` | 首页主包保持轻量，绝不打包 PixiJS / Spine / BMS / 日语引擎                            |
| **第二层：提前预热** | `IntersectionObserver({ rootMargin: '1400px' })` 提前唤醒   | 在访客滑到「卷末四格 / 空白页」时提前把当前页 chunk 装好，掀页不卡                    |
| **第三层：按页挂载** | `shouldMountTab(i)` 仅挂载当前页、年表页与用户主动点过的页  | 不点某册就不下载它的重型引擎与数据分片；空闲帧用 `requestIdleCallback` 预热年表与便条 |

---

## 四、键盘快捷键守卫与响应式折行

- **键盘让权**：外层监听 `← / →` 按 `MOYU_VISUAL_ORDER` 切册，但若焦点位于 `.reader, .bms-viewer, .terra-reader, .kivotos-reader, input, textarea, select` 或当前处于 4K 查谱页（`moyuTab === 6`），立即让权给子应用；
- **三档自适应**：
  - `> 1040px`：完整 `242px` 书脊架（可手动收起至 `74px`）；
  - `721px–1040px`：半屏窄窗自动折成 `74px` 细图标柱，把宽度留给主舞台；
  - `≤ 720px`：移动端自动转为顶部单行横滑书脊条，底部避让手机端 `NavDock`。

---

## 五、想给摸鱼区加第 10 页？只需 4 步

1. 在 `src/composables/useMoyuZone.ts` 的 `MOYU_TABS` 末尾追加 `{ key, label, unit, group, chip, sub, toneVar }`，并在 `MOYU_GROUPS` 对应分组的 `indices` 里填入新下标 `9`；
2. 在 `src/components/content/MoyuZone.vue` 用 `defineAsyncComponent` 引入新组件，追加到 `TAB_COMPONENTS` 并给 `TAB_ICONS` 配一个 `@lucide/vue` 图标；
3. 在 `src/data/site.config.ts` 的 `siteSections` 登记 `{ key, label, group: '附录', path: '/', hash: 'moyu', moyuTab: 9, icon }`；
4. 在 `src/components/fab/FabMenu.vue` 的图标与短名映射表补一行。

跑一遍 `npm run check`，桌面书脊、手机单行横滑、底部 `NavDock` 与三环悬浮球全部自动同步。
