# 文档总目录

所有教程按「你想做什么」分四路。**先看右边那栏再点进去**，别翻错份。

| 你想做什么                                                     | 看这份                                         |
| -------------------------------------------------------------- | ---------------------------------------------- |
| 改站名 / 颜色 / 导航、写文章、加番剧评分、换字体、上传前查密钥 | [EDITING.md](EDITING.md)（修改教程，最常用）   |
| 把网站从零推上 GitHub Pages，以及以后怎么发布、怎么回滚        | [DEPLOY.md](DEPLOY.md)（部署教程）             |
| 不想碰命令行，在本地用图形界面改文章、建番剧条目、传图、构建   | [studio.md](studio.md)（Studio 编辑器）        |
| 想知道站点内部怎么运转：构建管线、预渲染、数据派生             | [ARCHITECTURE.md](ARCHITECTURE.md)（架构说明） |
| 想知道新功能背后的原理：标题匹配、防抖代次、本地存储、FAB 热区 | [how-it-works.md](how-it-works.md)（原理对照） |

## 按内容再细分

**写文章相关**

- frontmatter 每个字段怎么填：[EDITING.md](EDITING.md) §4，或站内教程《怎么往这个站加一篇文章》（`content/posts/2026/how-to-add-post.md`）
- 图片去哪找、怎么压 WebP、怎么登记来源：[ART-SOURCING.md](ART-SOURCING.md)
- 从零建一个这样的站（Vue 3 + vite-ssg 入门）：站内教程《零基础建站》（`content/posts/2026/how-to-build-this-site.md`）

**番剧数据相关**

- 加一部番到评分表（含 0.7.0 起的离线资料库匹配）：[EDITING.md](EDITING.md) §11
- 「添加 xxxx 年到 xxxx 年的所有番剧」抓取管道、简介校验、机翻补录：[anime-pipeline.md](anime-pipeline.md)
- 收录规则（只收日本动画、简介必须中文原文等）：[anime-data-rules.md](anime-data-rules.md)
- 手写源在 `public/data/anime/items/`，其余都是派生文件，不要手改

**半年后回来接手**

- 哪些文件能动、哪些是半成品、当时为什么这么选：[HANDOVER.md](HANDOVER.md)
- 每次改动的流水账：仓库根目录 `CHANGELOG.md`（站内 `/changelog` 页由它渲染）

**零散资料（不用常看）**

- `reference/` — 需求稿、评分原始表
- `reports/` — 抓取进度、简介缺口清单
