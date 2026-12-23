---
title: 怎么加一个新板块：以 /tutorials 为例
date: 2026-12-07
category: tech
tags: [教程, 建站, 板块]
summary: 想给站点添一个新页面？这篇拿刚上线的教程课表当例子，把六个要动的文件按顺序列一遍——包括那个最容易漏的坑：新导航项会默认出现在顶栏，除非你多改一行。懒得手改？文末还有 Studio 一键生成的捷径。
closing: 加板块是体力活，难的不是写，是记全。所以有了这篇。
tutorialGroup: 多仓托管与扩展
tutorialOrder: 2
---

这套站加一个新板块要动六个文件。不难，但**容易漏**——漏一个，板块就是「存在但不可达」或「可达但搜索引擎不知道」。这篇拿 `/tutorials`（本站的教程课表）当活例子，它 2026-12-07 刚照着这个流程上线。

## 先想清两个问题

**内容放哪？** 两种选择：内容是文章（教程、随笔）就进 `content/posts/`，页面只做索引；内容自成体系（收藏页、工具箱）就建独立数据目录。教程选了前者——教程就是文章，frontmatter 加个字段标记分组，详情页的目录、高亮、批注全是白来的。

**入口在哪？** 顶栏只放 5 个主页面（这是设计决定）。新板块默认走 FAB 板块面板（右下角小按钮 → 「板块」）；顶栏想要的话访客可在设置里勾出来。

## 六步

### ① 页面本体：`src/pages/Tutorials.vue`

一个 `.vue` 文件，`<script setup>` 里从 `@/composables/useContent` 取数据，`<template>` 排版，`<style scoped>` 是这一页的私有样式。标题用 `useSeo()` 设好——浏览器标签页和分享卡片都靠它。

### ② 路由：`src/router/index.ts`

```ts
{
  path: '/tutorials',
  name: 'tutorials',
  component: () => import('@/pages/Tutorials.vue'),
},
```

Python 类比：Flask 的 `@app.route('/tutorials')`。加了路由，URL 就能访问——但导航上还没有它。

### ③ 导航注册：`src/data/site.config.ts`

两处：`navItems`（顶栏候选）加 `{ key: 'tutorials', label: '建站教程', path: '/tutorials', visible: false }`；`siteSections`（FAB 板块面板）加一行 `{ key: 'tutorials', label: '建站教程', group: '页面', path: '/tutorials', icon: 'graduation' }`。

**icon 是字符串**，`FabMenu.vue` 的 `NAV_ICONS` 表里有对应组件；用了表里没有的 key 会静默退回指南针图标。新图标要在那张表里补一行。

### ④ ⚠️ 默认隐藏列表：`src/composables/useSettings.ts`

这是**最容易漏的一步**。顶栏显隐的机制是「隐藏名单」：`hiddenNav` 默认值 `['tools', 'tutorials', 'now', 'credits']` 是一张**显式列表**，顶栏只隐藏名单里的 key——名单里没有的新板块**会默认出现在顶栏**。

`/tutorials` 上线当天就踩了这一步：忘了同步，顶栏悄悄变成 6 项。所以记住：**navItems 加新 key，`hiddenNav` 默认值里必须同步加上**（除非你真的想让它上顶栏）。

### ⑤ sitemap：`scripts/postbuild.mjs`

`staticPaths` 数组里加 `'/tutorials'`。这个数组是给搜索引擎的站点地图——不在这里的页面，搜索引擎要靠页内链接自己爬。

### ⑥ 内容：frontmatter 或数据文件

教程类（文章 + 分组字段）：

```markdown
---
title: 怎么加一个新板块
date: 2026-12-07
category: tech
summary: 一句话摘要。
tutorialGroup: 多仓托管与扩展
tutorialOrder: 2
---
```

写完跑 `npm run content:index`（或 Studio 构建页签的「重建内容索引」），字段就进了 `src/generated/content.json`。

### 收尾：验证

```bash
npm run check
```

浏览器里过一遍：页面能开、入口能点、清掉 localStorage 看默认态顶栏是不是还是 5 项。全绿再 push。

## 走捷径：Studio 的「新建板块」页签

上面六步，Studio 把它们打包成了一个表单：`npm run studio` → 「新建板块」页签。填板块标识（小写英文，决定路径 `/key`）和显示名，再选形态——**空白单页**，内容写在 vue 里；**文章索引型**，像 /tutorials 收一组文章，会多出两个字段（收录分组 group、文章分类 category），写入时自动生成一篇带 `sectionGroup` 的开篇文并重建内容索引。

点「生成预览」，右侧把将要改动的每个文件都摆出来给你过目——上面说的六处一个不落。确认没问题再点「确认写入」落盘，被改的文件照旧进 `.studio-backups/` 备份。

那为什么还要会手改？因为预览页里那些 diff 就是六步的实体。哪天板块有特殊需求（比如要自己的子路由、要独立的数据目录），Studio 的模板盖不住，你手改时得知道每一步在干什么。

## 改哪里 · 速查表

| 步骤           | 文件                                                      |
| -------------- | --------------------------------------------------------- |
| ① 页面         | `src/pages/<Name>.vue`                                    |
| ② 路由         | `src/router/index.ts`                                     |
| ③ 导航 + FAB   | `src/data/site.config.ts`（两处）+ `FabMenu.vue` 的图标表 |
| ④ 顶栏默认显隐 | `src/composables/useSettings.ts` 的 `hiddenNav`           |
| ⑤ sitemap      | `scripts/postbuild.mjs` 的 `staticPaths`                  |
| ⑥ 内容         | `content/` 下的 md                                        |

加板块这条线到此讲完。整个系列覆盖了哪些板块，回[课表](/tutorials)翻一眼；从[第一篇](/posts/2026/how-to-build-this-site)再读一遍你会发现，整个站就是一个「内容 → 索引 → 页面 → 校验 → 发布」的循环，每一篇教程讲的都是这个循环上的一环。
