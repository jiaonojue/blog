---
title: 番剧生态与 Bangumi 同步：年表、星图与本地工具箱
date: 2026-12-24
category: tech
tags: [教程, 番剧, Bangumi, 工具箱]
summary: 9312 条番剧数据落盘之后，前台怎么把它玩出花？这篇串讲年表、宇宙星图、口味雷达、PK 竞技场、Bangumi 个人追番实时同步，以及纯浏览器零上传的 PDF/DOCX/Markdown 工具箱。
closing: 静态站也能做出动态应用的体验——秘密在于「静态公开库 + 客户端私有状态 + 跨域直连 API」。
tutorialGroup: 番剧与互动工具
tutorialOrder: 2
---

上一篇[番剧数据](/posts/2026/anime-data)讲了 9312 条番剧 JSON 是怎么抓、怎么编译成索引的。这一篇讲前端如何把一份静态 JSON 变成整套可交互的 **ACG 个人档案馆**，以及零后端的 **Bangumi 同步** 和 **隐私工具箱** 原理。

---

## 一、同一份数据，七种交互视角

前端通过 `src/composables/useAnimeChronicle.ts` 统一按需拉取 `blog-data` 里的索引文件，不同视图只做轻量的纯函数聚合，不重复发请求：

| 模块组件                | 玩法与核心实现                                                 |
| ----------------------- | -------------------------------------------------------------- |
| `AnimeChronicle.vue`    | 按年份分片懒加载的时间轴，只拉当前展开年份的 `years/2024.json` |
| `AnimeRadar.vue`        | 统计高分番标签权重，用内联 SVG 绘制多维口味雷达图              |
| `AnimeGalaxy.vue`       | 番剧宇宙星图：按年份与共同标签连线，支持高亮关联作品           |
| `AnimeAnnualReport.vue` | 按观看年份汇总数量、均分、最爱类型与年度 Top 榜单              |
| `AnimeTimeMachine.vue`  | 穿越到任意年份，回顾当年播出的高分经典与个人标记               |
| `AnimeArena.vue`        | 两两对比淘汰赛（类似锦标赛冒泡），帮选择困难症排出心中 Top 榜  |
| `AnimeBingo.vue`        | 生成 5×5 看番宾果卡，点格连线并统计达成数                      |

---

## 二、零后端实现 Bangumi 实时追番同步（`useBangumiSync.ts`）

纯静态站没有服务器存你的密码，那怎么同步 Bangumi（番组计划）的「想看 / 在看 / 看过 / 评分」呢？

```text
浏览器（用户填入个人 Access Token，仅存本机 localStorage）
   │
   ├── 拉取：GET https://api.bgm.tv/v0/users/{uid}/collections?subject_type=2
   │         → 按标题/别名匹配站内番剧 ID（src/lib/anime-match.mjs）
   │
   └── 写回：POST https://api.bgm.tv/v0/users/-/collections/{subjectId}
             → 改状态/进度/评分即时同步回 Bangumi
```

### 安全与设计要点

1. **Token 绝不进仓库、绝不经过第三方中转**：全程只存在你自己的浏览器 `localStorage`，直连官方 `https://api.bgm.tv`；
2. **智能匹配去重**：优先使用精确 `bgmId` 映射，其次通过 `anime-match.mjs` 归一化中文/日文/别名进行模糊匹配；
3. **追番抽屉 `WatchlistDrawer.vue`**：全站任意页面都可以一键拉出管理「在看/想看/看过」，支持离线编辑与一键双向同步。

---

## 三、本地工具箱 `/tools`：为什么号称「文件绝不上传」？

本站 `/tools` 里的 **DOCX 转 PDF**、**PDF 阅读与拆分**、**Markdown 实时预览** 等工具，全都在用户自己的浏览器内存中完成处理：

- **DOCX 预览与导出（`DocxToPdf.vue`）**：借助 `docx-preview` 把 `.docx`（本质是 ZIP 包里的 XML）在浏览器直接渲染成高保真排版节点，再调用浏览器原生打印管线导出矢量 PDF；
- **PDF 渲染（`pdfjs-dist`）**：把 `pdf.worker.min.mjs` 拆成独立 worker chunk，打开 `/tools` 才加载，首页零体积开销；
- **独立 chunk 隔离**：工具箱所有重依赖只被 `/tools` 路由动态 `import()`，普通访客浏览首页和文章完全不下载这些代码。

---

## 四、改哪里 · 速查表

| 你想改什么                                 | 文件位置                                     |
| ------------------------------------------ | -------------------------------------------- |
| Bangumi 同步接口与字段映射                 | `src/composables/useBangumiSync.ts`          |
| 追番抽屉与状态筛选 UI                      | `src/components/content/WatchlistDrawer.vue` |
| 番剧星图 / 雷达 / 竞技场 / 宾果 / 年度报告 | `src/components/tools/Anime*.vue`            |
| 本地工具箱页面与扩展条目                   | `src/pages/Tools.vue`、`content/tools/*.md`  |
