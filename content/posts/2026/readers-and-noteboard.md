---
title: 读本、漫画与便签墙：离线阅读器、全屏兜底与 ntfy 互动
date: 2026-12-24
category: tech
tags: [教程, 阅读器, 漫画, ntfy, 全屏]
summary: 摸鱼分区里的轻小说读本、条漫/翻页漫画阅读器，以及纯静态站竟然能实时留言的便签墙是怎么实现的？这篇一次讲清三大基础组件与跨端全屏 composable 的封装技巧。
closing: 优秀的工具组件应该像乐高积木——写好一个全屏 composable，全站四个阅读器直接共用。
tutorialGroup: 摸鱼分区引擎
tutorialOrder: 2
---

摸鱼分区的前半段承载了最经典的三种摸鱼形态：**看小说（`NovelReader.vue`）**、**看漫画（`MangaReader.vue`）** 和 **贴便签（`NoteBoard.vue`）**。它们背后隐藏着纯静态站做富交互的三个实用模式。

---

## 一、读本与漫画：静态分章 + 书签持久化

### 1. 小说读本（`NovelReader.vue`）

如果把一本 50 万字的轻小说整本打包成一个 JSON，每次打开都要等几秒。本站的做法是 **「索引 + 按章拆分」**：

```text
blog-data/novels/
├── index.json              ← 书目清单与各章标题（仅几 KB）
└── <bookId>/
    ├── 001.html            ← 经 scripts/novel.mjs 白名单清洗后的安全章节 HTML
    └── 002.html
```

- 切章时只拉当前这一章（通常 15~40 KB），并预读下一章；
- 字号、行距、纸色、上次读到的章节与滚动百分比全部存在 `localStorage`，下次点开原位续读；
- 安全性：因为渲染用了 `v-html`，所以**所有 HTML 都在构建期经过白名单标签清洗**，绝不直接渲染未清洗的外部 HTML。

### 2. 漫画阅读器（`MangaReader.vue`）

支持「双页/单页翻页」与「条漫竖滑」两种阅读姿势，图片统一走 WebP 并启用原生 `loading="lazy"` + 相邻 2 页预加载；滚动事件统一绑定 `@scroll.passive` 避免阻塞主线程。

---

## 二、纯静态站如何做出实时便签墙？（`NoteBoard.vue` + `ntfy.sh`）

没有后端数据库，访客发的便签存在哪？答案是借助开源轻量化消息通道 **`ntfy.sh`**（`src/composables/useNotes.ts`）：

```text
访客写好便签 + 可选贴图
   ↓  HTTP POST
https://ntfy.sh/<你的公开主题名>  （免费自带最近消息缓存 + SSE/JSON 轮询）
   ↓  HTTP GET ?poll=1
所有访客浏览器拉取最近便签列表 → 渲染成手账便签纸
```

- **本地草稿兜底**：即使网络临时不可用或处于离线状态，也能作为私人本地便签本正常使用；
- **隐私注意**：`ntfy` 主题名相当于公开频道，不要在里面放任何私密信息，也绝不在代码里写死私有鉴权密码。

---

## 三、跨端全屏核心封装：`useReaderFullscreen.ts`

小说、漫画、明日方舟、蔚蓝档案四个阅读器都需要「沉浸式全屏」。最初直接调 `el.requestFullscreen()` 时踩过三个经典大坑：

1. **横屏剧场被强锁竖屏**：早期代码全屏后一律调用 `screen.orientation.lock('portrait')`，导致明日方舟和蔚蓝档案剧场在手机横屏时被强拧回竖屏！
2. **自定义鼠标指针在全屏下隐身**：站点开启了自定义光标圆点（挂在 `<body>`），但原生全屏只渲染目标元素子树，导致全屏里找不到鼠标！
3. **iOS Safari 与部分内置 WebView 拒绝/挂起 `requestFullscreen()`**：点击全屏毫无反应。

现在 `src/composables/useReaderFullscreen.ts` 用一套干净的封装一次性全部解决：

```ts
// 1. 允许剧场显式传入 { portrait: false } 关闭竖屏锁
const { isFullscreen, toggleFullscreen } = useReaderFullscreen(rootEl, { portrait: false })

// 2. 给原生 requestFullscreen() 加 350ms 超时竞态，不支持或挂起时自动降级为 CSS 全屏态
await Promise.race([
  el.requestFullscreen(),
  new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 350)),
])
```

同时在 CSS 中通过 `:global(html.has-custom-cursor .is-fullscreen) { cursor: auto !important; }` 恢复系统原生指针，完美解决全屏光标消失问题。

---

## 四、改哪里 · 速查表

| 模块                   | 核心文件                                                              |
| ---------------------- | --------------------------------------------------------------------- |
| 轻小说阅读器与构建脚本 | `src/components/content/NovelReader.vue`、`scripts/novel.mjs`         |
| 漫画阅读器             | `src/components/content/MangaReader.vue`                              |
| 便签墙与 ntfy 同步     | `src/components/content/NoteBoard.vue`、`src/composables/useNotes.ts` |
| 通用全屏封装           | `src/composables/useReaderFullscreen.ts`                              |
