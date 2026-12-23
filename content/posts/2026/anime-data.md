---
title: 番剧数据：9312 条从哪来、放哪、怎么改
date: 2026-12-07
category: tech
tags: [教程, 番剧, 数据]
summary: 年表页那些年份轴、评分表、详情页，背后是同一个 JSON 库。这篇讲它的结构：原始数据怎么抓、派生文件怎么生成、匹配层在哪，以及日常改一条数据有哪几条路。
closing: 数据管道的价值在「可重跑」：源头坏了，修好管道比修数据便宜。
tutorialGroup: 番剧与互动工具
tutorialOrder: 1
---

首页摸鱼分区里的[动漫年表](/anime)、评分表、9312 个详情页，背后是**同一份 JSON 库**。这篇讲它的来龙去脉。抓取管道的操作手册（「添加 1995 到 1997 年的所有番剧」那种）在 `docs/anime-pipeline.md`，收录规则的裁决在 `docs/anime-data-rules.md`——那两份是执行者手册，这篇是理解层。

## 数据住在哪

[数据仓库](/posts/2026/repo-tour)的 `data/anime/` 下：

```text
data-repo/data/anime/
├── items/          9312 个 JSON，一条番剧一个文件（源头，人改的就是这）
├── index.json      全量索引（列表页用）
├── latest.json     最近 40 条（首页用）
├── years/          按年份分好的派生文件（年表年份轴用）
├── browse.json     浏览数据
└── match-index.json  搜索匹配索引（minified，约 1.2MB）
```

**关键分工：`items/` 是源头，其余全是派生品。** Python 类比：`items/` 是你的 SQLite 主表，其余全是 `SELECT` 出来的视图——改数据只改主表，然后重跑生成器，视图自动更新。手改视图，下次重建就没了。

## 一条数据的样貌

（真实文件节选，略去几个空字段）

```json
{
  "id": "bang-dream-mygo-ave-mujica",
  "title": "BanG Dream! MyGO!!!!! // Ave Mujica",
  "aliases": [],
  "year": 2027,
  "status": "upcoming",
  "cover": "/images/anime/bang-dream-mygo-ave-mujica.webp",
  "summary": "……",
  "tags": ["音乐", "乐队"]
}
```

格式惯例：**短数组写一行**，超 100 字符才换行。这不是审美偏好——整个库 9312 个文件统一如此，否则每次保存都会在 git diff 里制造成千上万行无意义的格式变化。

## 管道四步（了解即可，操作看手册）

```bash
npm run anime:fetch    # 抓原始数据（AniList GraphQL，带限速器防 429）
npm run anime:zh       # 按原名搜萌娘百科，补中文名与中文简介（有缓存，断了可续跑）
npm run anime:items    # 按年份聚合、拆条、生成 items/*.json
npm run anime:build    # 从 items 重建全部派生文件
```

两条硬规矩（也是站规）：**标题必须是中文名**（萌娘百科搜索匹配，缓存里保留候选名单，匹配错了站主复核时手改），**简介必须是复制来的现成中文原文**（不许自己概括，机翻要打标记）。

## 匹配层是纯函数

「新建条目时输入标题自动匹配资料库」这件事，逻辑住在 `src/lib/anime-match.mjs`——一个**不碰任何界面**的纯函数模块，Python 类比：`utils.py` 里的 `search(query, items, limit=5)`，输入字符串输出候选列表，输入输出都是确定的。

好处有两个：它同时被前端搜索和 Studio 的新建功能复用（一份逻辑两处用）；它不依赖浏览器环境，写测试或换地方用都容易。

## 日常改一条数据的路

按顺手程度排：

1. **Studio 番剧页签**（推荐）：搜到 → 表单改 → 保存。自动备份、格式保证、字段校验都有（见[电脑版 Studio](/posts/2026/studio-desktop)）；
2. **手改 JSON**：直接编辑 `items/xxx.json`，注意数组惯例，改完跑一次 `npm run anime:build` 刷新派生文件；
3. **批量补丁**：`npm run anime:patch`，走 `scripts/apply-patch.mjs`，适合一次改一批。

改完要看到本地效果：Studio 的「构建」页签按「重建番剧数据」，或者命令行跑 `npm run anime:build`。

## 改哪里 · 速查表

| 你想           | 去动                                              |
| -------------- | ------------------------------------------------- |
| 改一条番剧     | Studio 番剧页签，或 `data-repo/data/anime/items/` |
| 重建派生文件   | `npm run anime:build`                             |
| 抓新一季       | `docs/anime-pipeline.md`（管道操作手册）          |
| 改收录规则     | `docs/anime-data-rules.md` 先读，再动抓取脚本     |
| 改匹配算法     | `src/lib/anime-match.mjs`（纯函数层）             |
| 改年表页的样子 | `src/pages/AnimeChronicle.vue` 与 `AnimeItem.vue` |
