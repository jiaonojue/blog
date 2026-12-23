---
title: 视觉系统与设计令牌：tokens.css 如何驱动全站换肤
date: 2026-12-24
category: tech
tags: [教程, CSS, 设计系统, 主题]
summary: 为什么这个站切换「日间暖纸」「夜间霓虹」甚至滑入「摸鱼暗场」时，全站上百个组件能同时变色却绝不漏网？这篇讲透设计令牌（Design Tokens）与零硬编码规范。
closing: 颜色不在组件里写死，换肤才是一行变量的事，而不是全局查找替换的灾难。
tutorialGroup: 设计系统与动效
tutorialOrder: 1
---

很多新手做完一个浅色网站后，想加个深色模式，结果发现要改 80 个文件里的 `#ffffff` 和 `#333333`。本站能无缝切换 **日间暖纸（Daylight）**、**夜间霓虹（Neon）** 和 **摸鱼暗场（`[data-zone="moyu"]`）**，靠的是一条铁律：**所有颜色只允许定义在 `src/styles/tokens.css`，任何组件绝不写死十六进制色值。**

> **Python 类比**：`tokens.css` 就像你项目里的 `THEME = {...}` 全局常量字典。所有组件只写 `THEME["accent"]`（即 `var(--accent)`），换主题只需要把字典整份换掉，页面代码一行不用动。

---

## 一、三层变量架构：一处定义，全站联动

打开 `src/styles/tokens.css`，核心变量只分三层：

```text
[1] 表面与背景层：--bg（底纸）、--bg-soft（浅垫层）、--surface（卡片表面）、--line（细边框）
[2] 文字与强调层：--ink（主字色）、--ink-soft（次级说明字）、--accent（樱粉主强调）、--accent-ink（强调按钮反白字）
[3] 语义与局部层：--local-ink（次级青蓝点缀）、--stamp-ink（印章/警告红）、--r-card / --r-pill（圆角）、--shadow（阴影）
```

切换主题的原理极其简单：往根标签 `<html>` 上挂 `data-theme` 或 `data-zone` 属性，同一批变量名自动切换成另一套值：

```css
/* 默认：日间暖纸（同人志手账风） */
:root {
  --bg: #faf6f0;
  --surface: #fffdf9;
  --ink: #2b2420;
  --accent: #e0527c;
}

/* 夜间霓虹 & 摸鱼区暗场：覆盖同名变量即可 */
[data-theme='neon'],
[data-zone='moyu'] {
  --bg: #12101a;
  --surface: #1b1727;
  --ink: #f3effa;
  --accent: #ff5c8a;
}
```

### 半透明怎么不写死 `rgba()`？用 `color-mix()`

以前写半透明背景常忍不住写 `rgba(255, 92, 138, 0.16)`，一旦换主题颜色就失真。现代 CSS 直接用 `color-mix()` 动态混色：

```css
.pill-badge {
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--line));
  color: var(--accent);
}
```

这样无论以后把 `--accent` 改成樱粉、晴空蓝还是琥珀金，所有半透明按钮、光晕、边框全部自动跟着变色。

---

## 二、阅读器局部纸张令牌（`--t-*`）

像明日方舟剧场（`TerraReader.vue`）和蔚蓝档案剧场（`KivotosReader.vue`），读者可能想在白天的网站里选「暗夜剧场」或「羊皮纸」背景，而不影响外面的主站主题。

做法是在阅读器根节点定义一层**局部中间令牌**（`--t-bg`、`--t-surface`、`--t-ink`、`--t-accent`）：

- 默认态（`paper-site`）：直接继承主站 `--t-bg: var(--bg)`；
- 独立纸色（`paper-night` / `paper-sepia`）：映射到 `tokens.css` 里的 `--reader-night` 等专用令牌。

内部所有子元素统一只认 `--t-*`，既保留独立换纸能力，又严守零硬编码红线。

---

## 三、主题状态与持久化：`useSettings.ts`

主题切换逻辑全部收敛在 `src/composables/useSettings.ts`：

1. 用户偏好存在 `localStorage`，支持 `'daylight' | 'neon' | 'auto'` 三档；
2. 选 `'auto'` 时通过 `window.matchMedia('(prefers-color-scheme: dark)')` 自动跟随系统；
3. 为防止刷新页面瞬间「白屏闪一下再变黑」，在 `index.html` 的 `<head>` 里放了一段同步小脚本，页面渲染第一帧前就把 `data-theme` 提前挂到 `<html>` 上。

---

## 四、常见踩坑与排错

- **坑 1：写 `:global([data-theme="neon"])` 没生效？**  
  在 `<style scoped>` 里，Vue 会给选择器自动追加哈希属性（如 `.box[data-v-123]`）。因为 `data-theme` 挂在 `<html>` 上、不在组件内部，必须把整条祖先选择器放进 `:global(...)`，或者更好——直接用 CSS 变量，根本不需要写主题分支选择器！
- **坑 2：Canvas 里怎么读 `tokens.css` 颜色？**  
  在绘制前调用 `getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()` 即可拿到当前主题实时色值。

## 五、改哪里 · 速查表

| 你想做什么                         | 文件位置                                      |
| ---------------------------------- | --------------------------------------------- |
| 改全站配色、圆角、阴影、字体变量   | `src/styles/tokens.css`                       |
| 改排版基础样式与文章正文样式       | `src/styles/base.css`、`src/styles/prose.css` |
| 改主题切换、动效开关、默认隐藏导航 | `src/composables/useSettings.ts`              |
| 改设置面板 UI                      | `src/components/layout/SettingsPanel.vue`     |
