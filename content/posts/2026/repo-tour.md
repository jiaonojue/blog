---
title: 看懂这个项目的文件夹
date: 2026-12-07
category: tech
tags: [教程, 建站, 目录]
summary: 这个项目其实是两个 git 仓库：主仓库放网页，数据仓库放番剧和封面。这篇把每个文件夹是干什么的、哪些能改、哪些千万别碰，一次讲清楚。看完你就能定位「想改 X 该去动 Y」。
closing: 目录结构读懂了，剩下的全是往里放东西。
tutorialGroup: 起步
tutorialOrder: 2
---

上一篇[从零建这个站](/posts/2026/how-to-build-this-site)把项目跑起来了。这一篇带你把文件夹逐个看一遍——目标是：以后想改任何东西，你都能说出「这该去动哪个文件」。

先给一个 Python 类比：这个项目对你来说，就像你写过的一个 Python 工程——`src/` 是包目录，`scripts/` 是你放工具脚本的地方，`content/` 是你自己摆的数据文件。区别只有一个：Python 工程跑起来是个命令行程序，这个工程跑起来是一本书。

## 先记住最大的结构：两个仓库

```text
myFirHtml/          ← 主仓库（这个网页本身）
└── data-repo/      ← 数据仓库（番剧、封面、小说，独立 git）
```

为什么拆两个？因为番剧资料有 **9312 条 JSON 和约 273MB 封面图**。GitHub 单文件限制 100MB，仓库总体积太大推送也慢。所以：

- **主仓库**只放网页代码和文章，几 MB；
- **数据仓库**放番剧、封面、小说这些大文件，网页上线后从 `https://你的用户名.github.io/blog-data/` 远程加载（GitHub Pages 的规矩：`用户名.github.io/仓库名`）。

日常改文章、改页面都在主仓库；动番剧数据才进 `data-repo/`。它是独立的 git 仓库，有自己的提交记录。

## content/ —— 你写的一切

```text
content/
├── posts/2026/     文章，一年一个文件夹
├── favorites/      收藏页，一部作品一个 md
├── gallery/        相册页，一张图一个 md
├── tools/          工具箱，一个工具一个 md
├── about.md        关于页
└── now.md          Now 页
```

Python 类比：`content/` 就是 `data/` 目录里的一堆 `.json` 配置——代码不写死任何内容，运行时读进来。区别是格式用 Markdown，因为正文要排版。

每个 md 开头有一段 `---` 包着的 **frontmatter**（元信息），像 Python 类的 `__init__` 参数：

```markdown
---
title: 看懂这个项目的文件夹
date: 2026-12-07
category: tech
summary: 一句话摘要，列表页显示用。
---
```

下面才是正文。构建脚本 `scripts/build-content-index.mjs` 读所有 md，检查必填字段（缺了直接报错，不会静默生成坏页面），渲染成 HTML 存进 `src/generated/`。

## src/ —— 前端源码

Python 类比：这就是你的包目录，别的文件用 `@/xxx` 引它（相当于 `from mypackage import xxx`）。

| 目录           | 是什么                                                  | 类比                  |
| -------------- | ------------------------------------------------------- | --------------------- |
| `pages/`       | 页面。一个路由对应一个 `.vue` 文件                      | 每个 URL 一个处理函数 |
| `components/`  | 组件。可复用的小部件（卡片、胶带标签、文章卡片）        | 可复用的类            |
| `composables/` | 组合式函数。跨页面共享的逻辑（读内容、主题、阅读进度）  | 工具模块              |
| `lib/`         | 纯函数层。不碰界面，只做计算（番剧匹配就在这）          | `utils.py`            |
| `data/`        | 站点配置。站名、导航、FAB 板块入口都在 `site.config.ts` | `config.py`           |
| `styles/`      | 设计令牌。**全站颜色只许写在这里**，页面只引用变量      | 常量表                |
| `generated/`   | 构建产物。**不要手改**，每次构建重新生成                | `__pycache__/`        |
| `router/`      | 路由表。URL 和页面的对应关系                            | URL 分发              |

想加一个新页面？`src/router/index.ts` 顶部的注释写了三步：建 `.vue` → 加路由 → 加导航。

## scripts/ —— 命令的实体

`package.json` 里每条 `"npm run xxx"` 命令，背后都是这里的脚本：

| 命令                  | 脚本                             | 干什么                        |
| --------------------- | -------------------------------- | ----------------------------- |
| `npm run dev`         | `build-content-index.mjs` + vite | 起本地预览（127.0.0.1:5178）  |
| `npm run build`       | `postbuild.mjs` 等               | 构建整站 + sitemap + 搜索索引 |
| `npm run check`       | 串联六道检查                     | 质量门禁（下一篇细讲）        |
| `npm run images`      | `optimize-images.py`             | 缩图转 WebP（真的是 Python）  |
| `npm run studio`      | `studio.mjs`                     | 本地可视编辑器（4318 端口）   |
| `npm run anime:build` | `build-anime-data.mjs`           | 重建番剧派生数据              |

Python 类比：`package.json` 的 `scripts` 段就是 `Makefile` 或者你项目的 `run.sh`——把常用命令起个短名。

## public/ 与 data-repo/ —— 静态资源

`public/` 里的文件**原样复制**进发布目录，路径即 URL：`public/art/posts/foo.webp` → 站上 `/art/posts/foo.webp`。Python 类比：跟 `.py` 同目录的资源文件，`open()` 时直接写相对路径。

`data-repo/`（在项目根目录下，是独立 git 仓库）：

```text
data-repo/
├── data/anime/items/   9312 条番剧 JSON，一条一个文件
├── images/anime/       封面 WebP
├── novels/             小说（读本页签）
└── manga/              漫画
```

它的 JSON 有自己的排版惯例：**短数组写一行**（`"tags": ["音乐", "乐队"]`），超过 100 字符才换行。Studio 的保存功能会保持这个格式，但如果你手动改，别把数组拆成多行——不然每次保存都会产生无意义的格式差异。

## studio/ 与 android/ —— 两个编辑器

- `studio/`：本地可视编辑器的**前端页面**（纯 HTML+JS，无框架）。跑 `npm run studio` 后浏览器打开 `http://127.0.0.1:4318`，能点选着改文章、页面、番剧。
- `android/`：把 Studio 装进手机的 **APK 构建工程**。`node android/build-apk.mjs` 出一个安装包；手机上离线写稿，回家同步。

它们都只是「让你少打字」的工具，删掉也不影响站点本身。

## docs/ —— 说明书

| 文件                  | 讲什么                            |
| --------------------- | --------------------------------- |
| `README.md`           | 文档总目录，按「你想做什么」查    |
| `EDITING.md`          | 日常改内容的完整手册（最常用）    |
| `DEPLOY.md`           | 发布上线与回滚                    |
| `ARCHITECTURE.md`     | 架构决策的来龙去脉                |
| `studio.md`           | Studio 编辑器的功能与边界         |
| `ART-SOURCING.md`     | 去哪找图、什么图能用、怎么登记    |
| `anime-pipeline.md`   | 番剧数据的抓取管道                |
| `anime-data-rules.md` | 番剧资料的收录规则（入库前裁决）  |
| `how-it-works.md`     | 原理 → 代码对照，给想知道为什么的 |

> `HANDOVER.md` 是站主写给未来自己的交接备忘，参考价值不大，可以跳过。

## 千万别手改的目录

| 目录               | 为什么                                                |
| ------------------ | ----------------------------------------------------- |
| `node_modules/`    | 依赖包，`npm install` 自己管理                        |
| `dist/`            | 构建产物（含 `dist/pagefind` 搜索索引），每次构建重写 |
| `src/generated/`   | 内容索引，每次构建重写                                |
| `.studio-backups/` | Studio 的自动备份，出事时拿来手动恢复                 |

## 改哪里 · 速查表

| 你想                   | 去动                                                    |
| ---------------------- | ------------------------------------------------------- |
| 写一篇文章             | `content/posts/2026/` 新建 md（或用 Studio）            |
| 改站名、导航、FAB 入口 | `src/data/site.config.ts`                               |
| 加一个新页面           | `src/pages/` + `src/router/index.ts` + `site.config.ts` |
| 换主色                 | `src/styles/tokens.css` 只改 `--accent` 两行            |
| 加一部番剧             | Studio 番剧页签，或 `data-repo/data/anime/items/`       |
| 换首页大图             | `public/art/bg/`（见 `docs/EDITING.md` 第 9 节）        |
| 改构建流程             | `scripts/` 下对应脚本 + `package.json` 的 `scripts` 段  |

下一篇[质量门禁](/posts/2026/quality-gate)讲 `npm run check`——你每次保存后那道自动检查在防什么。
