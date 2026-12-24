---
title: 看懂这个项目的文件夹与多仓全景
date: 2026-12-07
category: tech
tags: [教程, 建站, 目录, 架构]
summary: 这个站已经从早期的单数据仓演进为「1 个主站代码仓 + 14 个自有静态资产仓」架构。这篇用一张全景图和速查表，把每个文件夹是干什么的、哪些能改、哪些千万别碰讲清楚。
closing: 目录结构读懂了，改站就像查字典——想改什么，5 秒定位到文件。
tutorialGroup: 起步
tutorialOrder: 2
---

上一篇[从零建这个站](/posts/2026/how-to-build-this-site)把项目跑起来了。这一篇带你把整个工程的文件夹和仓库地图彻底看懂——目标很简单：**以后你想改任何功能，都能在 5 秒内说出该去动哪个文件。**

> **一句话理解**：主仓 `myFirHtml` 只放「网页代码、文章和轻配置」（几十 MB），所有大体积图片、音游音频、剧场立绘、Spine 模型与离线日语分词词典全部托管在自有 GitHub 组织 `jiaonojue-assets` 的 14 个静态分片仓里。

---

## 一、先看最大的结构：主仓 + 自有资产组织

```text
jiaonojue/blog          ← 主仓库，只放代码与文章
jiaonojue-assets/       ← 自有资产组织（14 个纯静态分片仓），全部零外链自托管：
├── blog-data           ← 9312 条番剧 JSON、封面、小说、漫画、BMS 谱面索引
├── blog-audio-a / b    ← 4K BMS 音游音频分片（每仓 ~500 MB）
├── blog-terra          ← 明日方舟 89 卷双语剧本 JSON
├── blog-terra-bg       ← 明日方舟 900 背景 + 1253 CG（WebP）
├── blog-terra-ch       ← 明日方舟 7921 透明差分立绘（WebP）
├── blog-terra-audio    ← 明日方舟 1931 条官方 BGM/音效（MP3）
├── blog-kivotos        ← 蔚蓝档案 481 篇章 · 3412 节双语剧本 + shards.json 路由表
├── blog-kivotos-bg     ← 蔚蓝档案 2931 张背景/弹窗/头像（WebP）
├── blog-kivotos-spine-a/b/c ← 蔚蓝档案 785 套 Spine 4.2 骨骼模型分片
├── blog-kivotos-audio  ← 蔚蓝档案 1293 条官方 BGM/音效/日配语音
└── blog-jp             ← 双剧场 51.2 万句精标分词、256 分片词典、倒排索引与词书
```

为什么拆这么细？因为 GitHub Pages 建议单仓不超过 1 GB。把所有大资产按类型自动装箱到 **≤ 640 MB/仓**，既能 100% 免费白嫖 GitHub Pages 全球 CDN，又让主站日常 `git push` 永远秒级完成（详细架构见[零成本无限扩容：多仓分片架构](/posts/2026/multi-repo-assets-hosting)）。

---

## 二、主仓库 `myFirHtml` 目录地图

```text
myFirHtml/
├── content/            ← 你写的一切内容（文章、收藏、相册、工具、关于、Now）
├── src/                ← Vue 3 + TypeScript 前端源码（下面拆开讲）
├── scripts/            ← 构建、图片优化、番剧抓取、方舟/BA 数据管道脚本
├── public/             ← 原样拷贝进站点的静态文件（站点背景图、图标等）
├── studio/             ← 本地可视化编辑器（npm run studio）
├── android/            ← Studio 手机端 APK 打包工程
├── docs/               ← 运维与开发文档
├── CHANGELOG.md        ← 全站版本更新日志（自动渲染到 /changelog）
├── package.json        ← 依赖与快捷命令（等价于 Python 的 pyproject.toml）
└── vite.config.ts      ← Vite 构建配置 + 本地开发资产代理中间件
```

### 1. `content/` —— 内容即数据

```text
content/
├── posts/2026/     ← 文章与全部建站教程（一个 .md = 一篇文章）
├── favorites/      ← 收藏页（一部作品一个 .md）
├── gallery/        ← 相册页（一张图一个 .md）
├── tools/          ← 工具箱介绍条目
├── about.md        ← 关于页
└── now.md          ← Now 近况页
```

每个 `.md` 文件开头都有一段 `---` 包裹的 **frontmatter**（相当于 Python 里的元信息字典）。构建脚本 `scripts/build-content-index.mjs` 会校验必填字段、用 Shiki 高亮代码块，再把结果输出到 `src/generated/`。

### 2. `src/` —— 前端源码分层

Python 类比：`src/` 就是你的核心包目录，代码里用 `@/xxx` 引用它（等价于 `from src import xxx`）。

| 目录                  | 职责                                    | 核心代表文件                                                                                                                                            |
| --------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pages/`              | 顶层路由页面（1 文件 = 1 页面）         | `Home.vue`、`Posts.vue`、`AnimeChronicle.vue`、`Rhythm.vue`、`Tutorials.vue`                                                                            |
| `components/layout/`  | 全站骨架与导航                          | `NavDock.vue`（GPU 悬浮顶栏）、`PageBackdrop.vue`、`SearchPanel.vue`                                                                                    |
| `components/content/` | 摸鱼分区 9 大核心模块与阅读器           | `MoyuZone.vue`、`BmsViewer.vue`、`TerraReader.vue`、`KivotosReader.vue`、`KivotosSpineStage.vue`、`NovelReader.vue`、`MangaReader.vue`、`NoteBoard.vue` |
| `components/tools/`   | 番剧可视化与本地实用工具                | `AnimeGalaxy.vue`、`AnimeArena.vue`、`AnimeAnnualReport.vue`、`DocxToPdf.vue`                                                                           |
| `components/rhythm/`  | 节奏地牢棋盘、立牌与 HUD                | `RhythmBoard.vue`、`RhythmHud.vue`、`RhythmStandee.vue`                                                                                                 |
| `components/jp/`      | 离线日语精读互动行、查词卡与 7 栏工作台 | `JpInteractiveLine.vue`、`JpWordPopover.vue`、`JpStudyHubModal.vue`、`hub/*.vue`                                                                        |
| `components/fab/`     | 右下角三环悬浮球菜单                    | `FabMenu.vue`                                                                                                                                           |
| `composables/`        | 跨组件响应式状态与音频/数据/日语引擎    | `useSettings.ts`、`useMoyuZone.ts`、`useTerraAudio.ts`、`useKivotosLibrary.ts`、`jp/useJpData.ts`、`jp/useJpFsrs.ts`、`jp/useJpSpeech.ts`               |
| `lib/`                | **纯函数算法层**（不碰 DOM，最易测试）  | `lib/rhythm/clock.ts`、`lib/bms/renderer.ts`、`lib/anime-match.mjs`                                                                                     |
| `data/`               | 全局配置与远程资产基址                  | `site.config.ts`                                                                                                                                        |
| `styles/`             | 全局设计令牌（**全站颜色唯一真源**）    | `tokens.css`、`base.css`、`prose.css`                                                                                                                   |
| `router/`             | URL 到页面的映射表                      | `index.ts`                                                                                                                                              |
| `generated/`          | 自动生成产物（**切勿手改**）            | `content.json`、`bodies.json`                                                                                                                           |

### 3. `scripts/` —— 自动化流水线

| 目录 / 脚本                               | 作用                                                   |
| ----------------------------------------- | ------------------------------------------------------ |
| `build-content-index.mjs`                 | 编译 `content/` Markdown → `src/generated/`            |
| `build-anime-data.mjs` + `scripts/anime/` | 番剧抓取、中文补全与派生索引生成                       |
| `scripts/terra/`                          | 明日方舟 EPUB 解析、官服剧本对齐与音频同步             |
| `scripts/kivotos/`                        | 蔚蓝档案全量剧本表拉取、简繁编译与 640 MB 自动分片装箱 |
| `scripts/jp/`                             | SudachiPy 51.2 万句离线分词、256 分片词典与词书生成    |
| `check-secrets.mjs` / `check-assets.mjs`  | 提交前密钥扫描与静态资源完整性校验                     |
| `postbuild.mjs`                           | SSG 构建后生成 `sitemap.xml` 与 Pagefind 全站搜索索引  |

---

## 三、千万别手改的目录

| 目录               | 原因                                        |
| ------------------ | ------------------------------------------- |
| `node_modules/`    | 第三方依赖包，由 `npm install` 自动维护     |
| `dist/`            | 生产构建产物，每次 `npm run build` 完整重写 |
| `src/generated/`   | 内容构建索引，改了会被覆盖                  |
| `.studio-backups/` | Studio 的自动安全备份，误操作时用来恢复     |

---

## 四、改哪里 · 5 秒速查表

| 你想改什么                 | 直接打开这个文件                                                       |
| -------------------------- | ---------------------------------------------------------------------- |
| 写一篇文章或教程           | `content/posts/2026/` 新建 `.md`（教程加 `tutorialGroup`）             |
| 改站名、导航、资产仓 URL   | `src/data/site.config.ts`                                              |
| 换全站主题主色 / 暗色背景  | `src/styles/tokens.css`                                                |
| 调顶栏动画或摸鱼 9 页顺序  | `src/components/layout/NavDock.vue` / `src/composables/useMoyuZone.ts` |
| 改节奏地牢判定窗口或关卡   | `src/lib/rhythm/clock.ts` / `src/lib/rhythm/floors.ts`                 |
| 改 4K 音游谱面渲染或判定   | `src/components/content/BmsViewer.vue` / `src/lib/bms/renderer.ts`     |
| 改方舟 / 蔚蓝档案剧场样式  | `src/components/content/TerraReader.vue` / `KivotosReader.vue`         |
| 改日语精读、查词卡与工作台 | `src/components/jp/` / `src/composables/jp/`                           |
| 加一个全新页面板块         | 见[怎么加一个新板块](/posts/2026/new-section)                          |

下一篇[质量门禁](/posts/2026/quality-gate)带你认识提交前的六道自动防线。
