---
title: 顶栏、悬浮球与 120fps 动效性能调优实战
date: 2026-12-24
category: tech
tags: [教程, 性能, 动画, GPU]
summary: 为什么同样是「顶栏滑到底部」和「滚动收缩」，改对 CSS 就能从掉帧卡顿变成 120fps 丝滑？这篇拆解浏览器渲染管线、NavDock GPU 重构、三环悬浮球几何算法与重绘隔离技巧。
closing: 流畅的秘诀不是少做动效，而是只让 GPU 干它最擅长的 transform 和 opacity。
tutorialGroup: 设计系统与动效
tutorialOrder: 2
---

网页动效卡顿，90% 都不是电脑性能差，而是代码不小心触发了浏览器的 **主线程重排（Layout Thrashing）**。这一篇直接拿本站刚刚在 `v0.22.2` 优化过的顶栏（`NavDock.vue`）、背景层（`PageBackdrop.vue`）和右下角三环悬浮球（`FabMenu.vue`）当活教材，讲透浏览器渲染性能的核心规律。

---

## 一、先懂一条铁律：浏览器画一帧的三道工序

```text
[1] Layout（重排）  → 算每个元素在哪、有多宽多高（最贵！改 top/height/padding/font-size 都会触发）
[2] Paint（重绘）   → 把文字、阴影、圆角、模糊画成像素（次贵！改 box-shadow/backdrop-filter 触发）
[3] Composite（合成）→ GPU 把现成图层平移/缩放/调透明（几乎免费！只改 transform / opacity）
```

> **核心口诀**：一切高频过渡（滚动、滑动、悬停位移）**只动 `transform` 和 `opacity`**，绝不对 `top / left / width / height / padding / font-size / margin` 做动画！

---

## 二、实战案例 1：`NavDock.vue` 顶栏掉帧根治

本站顶栏有两个很酷的交互：滚入摸鱼分区时**整条胶囊从屏幕顶部滑到底部**；普通页面往下滚超过一段距离时**顶栏轻微收缩**。

### 为什么旧版会卡？

1. 滑到底部原本写的是 `transition: top 520ms` → 520ms 内每一帧都在重排，叠加 `backdrop-filter: blur(14px) saturate(1.4)` 每帧对整屏重做高斯模糊；
2. 滚动收缩同时过渡 `height`、`padding`、`font-size`、`box-shadow` → 文字逐帧重排、光标附近明显抖动。

### 优化后的纯 GPU 写法（当前线上代码）

```css
.nav-dock {
  position: fixed;
  top: 16px;
  transform: translate3d(0, 0, 0);
  will-change: transform;
  contain: layout style;
  transition: transform 380ms cubic-bezier(0.22, 1, 0.36, 1);
}

/* 滑到底部：直接用 translate3d + calc(100dvh)，100% 走 GPU 合成层！ */
.nav-dock.is-appendix {
  transform: translate3d(0, calc(100dvh - 56px - 32px), 0);
}

/* 滚动收缩：只做 GPU scale(0.94)，零重排、零文字重算 */
.nav-dock.is-scrolled:not(.is-left):not(.is-right) .dock-inner {
  transform: translate3d(0, -2px, 0) scale(0.94);
}
```

配套在 JS 滚动监听里加了 **rAF 按帧节流 + 迟滞阈值（Hysteresis）**：往下过 `110px` 才收缩，往上回到 `50px` 以下才展开，避免停在 `90px` 临界点反复横跳。

---

## 三、实战案例 2：重绘隔离与模糊克制

- **`PageBackdrop.vue` 加上 `contain: strict`**：告诉浏览器「这个固定全屏背景层的内部变化绝不会影响兄弟节点布局」，省掉整棵 DOM 树的重算；
- **`MoyuZone.vue` 轨道用 `translate3d` + 每页 `contain: layout style`**：9 个重型摸鱼页横滑时只做图层平移，不波及外部布局；
- **克制 `backdrop-filter` 半径**：将高开销的 `blur(14px) saturate(1.4)` 收敛为 `blur(10px)`，观感几乎一致但 GPU 采样开销减半。

---

## 四、实战案例 3：`FabMenu.vue` 右下角三环悬浮球

当站点扩展到 9 个摸鱼入口 + 多个主站页面时，原本的单弧扇形菜单会严重拥挤。`FabMenu.vue` 采用极坐标 **三同心圆弧自动分环算法**：

```text
内环（r = 78px）  ：5 个高频核心入口
中环（r = 136px） ：前 5 个摸鱼入口
外环（r = 194px） ：剩余摸鱼与快捷入口（自动按角度等分展开）
```

所有按钮的位置在展开时通过 `transform: translate3d(x, y, 0) scale(1)` 弹出，并配合 `transition-delay` 形成错落展开的波浪手感。

---

## 五、动效无障碍红线

并非所有访客都喜欢动画（或有眩晕倾向）。本站严格支持两层开关：

1. 系统级 `@media (prefers-reduced-motion: reduce)`；
2. 站内设置面板的「关闭动效」（挂在 `<html data-motion="off">`）。

你在写任何新动效时，只需读取 `motionEnabled`（来自 `useSettings.ts`）并在 CSS 里保留关闭态兜底，就能自动遵守规范。

## 六、改哪里 · 速查表

| 你想调整                                | 文件位置                                 |
| --------------------------------------- | ---------------------------------------- |
| 顶栏滑动、侧栏飞行、手机端底部 9 栏横滑 | `src/components/layout/NavDock.vue`      |
| 右下角悬浮球圆环半径、图标与入口映射    | `src/components/fab/FabMenu.vue`         |
| 背景插画视差与暗场滤镜                  | `src/components/layout/PageBackdrop.vue` |
| 摸鱼横向滑动轨道                        | `src/components/content/MoyuZone.vue`    |
