---
title: 更新日志与两块活页：changelog、now、about 怎么维护
date: 2026-12-07
category: tech
tags: [教程, 建站, 内容]
summary: /changelog 不是手写的页面——仓库根目录一个 CHANGELOG.md，构建时自动拆成「話」，话号、版本胶带、日期全白来。now 和 about 同理：一个 md 一块活页。这篇讲三个文件的格式和各自的脾气。
closing: 版本史写给读者，now 写给自己，about 写给第一次来的人。
tutorialGroup: 写作与发布
tutorialOrder: 5
---

除了文章和三个数据板块（[上一篇](/posts/2026/favorites-gallery-tools)），站上还有三块「活页」：**更新日志**（/changelog）、**Now**（/now）、**关于**（/about）。它们都是单个 md，不进文章列表，改动后重建索引就生效。Python 类比：posts 是一张表，这三块是三份单例配置文件。

## `CHANGELOG.md` —— /changelog 是拆出来的

文件在**仓库根目录**（不放 content/）。格式骨架：

```markdown
## [0.13.0] — 2026-12-07 13:12:57

这版做了什么的一段话，显示在版本号下面。

### 新增

- 一条记录

### 修复

- 另一条记录
```

规则就四条：

1. **每个版本一个 `## [版本号] — 日期` 标题**。日期精确到秒——一天里可能发好几版，构建靠秒分先后。分隔符是长破折号 `—`。
2. 版本号下面、第一个 `###` 之前的段落是这版的**引子**。
3. **`### 分类` 随便起名**（新增 / 修复 / 变更都行），每组成一节，页面上渲染成和纸小标签。
4. 第一个 `##` 之前的文字是页面顶部的**引言**，写一次就够。

构建时 `scripts/build-content-index.mjs` 把它拆成「話」：第几个版本就是第几話，每話印话号、版本胶带、日期。**站上显示的版本号一律来自这些标题**——`package.json` 里的 `version` 字段只是 npm 的元数据，站点代码不读它，习惯上顺手同步一下就行。

发新版的标准动作：

```bash
# 1. 在 CHANGELOG.md 顶部加一段新版本（引子 + 分类小节）
# 2. 顺手同步 package.json 的 version（可选）
# 3. 本地看效果
npm run build
```

本地预览确认 /changelog 出现新話，再 push（发布流程见[部署那篇](/posts/2026/deploy-pipeline)）。

## `now.md` —— 只留进行时

`content/now.md`，frontmatter 只有一个字段：

```markdown
---
updated: 2026-11-24
---

## 这周在做什么
……
```

- `updated` 显示在页面的「最后更新」位置，**记得随内容一起改**——忘了改不报错，全靠自觉。
- 正文随便写，Markdown 照常渲染。语义是**进行时**：只保留当前状态，不堆历史——历史归 CHANGELOG。

## `about.md` —— 带两个数据区的自我介绍

`content/about.md`：正文是自我介绍，frontmatter 里挂两个可选列表：

```yaml
qa:
  - q: 你是谁？
    a: ……
  - q: 这个站是干什么的？
    a: ……
timeline:
  - year: 2026
    text: 开始建这个站。
```

- `qa` 渲染成页面上的问答区，`timeline` 是年表。
- 两个字段都可选：不是数组就当空，页面照常渲染正文。
- 这是自我介绍，照实写就行——这站不编造经历的站规主要是给示例内容定的：示例要打 `sample: true`。

## 三块活页的共同脾气

- 都在**构建期**渲染，和文章走同一套 Markdown 管线（代码高亮、标题 id、外链新窗口）。改完要重建：`npm run content:index` 或 Studio「构建」页签。
- 不进文章列表、不进 sitemap 的自动部分——changelog 在 `postbuild.mjs` 的 staticPaths 里手动登记过（机制见[加板块那篇](/posts/2026/new-section)）。
- 改坏了先看构建报错，再翻 Studio 备份（`.studio-backups/`，见[电脑版 Studio](/posts/2026/studio-desktop)）。

## 改哪里 · 速查表

| 你想       | 去动                                 |
| ---------- | ------------------------------------ |
| 发新版     | 仓库根 `CHANGELOG.md` 顶部加一段     |
| 汇报近况   | `content/now.md`（记得改 `updated`） |
| 改自我介绍 | `content/about.md` 正文              |
| 加一问一答 | `about.md` 的 `qa` 列表              |
| 加年表一行 | `about.md` 的 `timeline` 列表        |

到这里，[整个教程系列](/tutorials)就完整了：起步四篇建站，写作与发布五篇管内容，图片管道三篇管图，番剧数据一篇管库，加板块一篇扩站。回头从[第一篇](/posts/2026/how-to-build-this-site)再读一遍，整个站就是一个「内容 → 索引 → 页面 → 校验 → 发布」的循环。
