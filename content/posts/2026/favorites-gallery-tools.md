---
title: 收藏、相册、工具箱：三个内容板块的数据格式
date: 2026-12-07
category: tech
tags: [教程, 建站, 内容]
summary: 顶栏里的收藏、相册、工具箱不走文章系统——一个板块一个目录，一个条目一个 md，frontmatter 就是记录本身。这篇把三个板块的字段、必填项和「写了却不显示」的坑一次讲完。
closing: 数据格式对了，页面是白来的。
tutorialGroup: 写作与发布
tutorialOrder: 4
---

文章之外，顶栏还有三个板块：**收藏**、**相册**、**工具箱**。它们不走 `content/posts/`——每个板块一个目录，一个条目一个 md。Python 类比：每个 md 就是一行数据库记录，目录就是表，构建脚本负责建表和校验。

[上一篇](/posts/2026/how-to-add-post)讲过文章的必填字段和报错格式，这篇规矩完全一样：**必填字段缺了，构建直接报错**，长这样：

```text
[内容错误] content/favorites/foo.md 缺少必填字段：title, status
```

## 收藏：content/favorites/

一部作品一个 md（如 `frieren.md`）：

```markdown
---
title: 葬送的芙莉莲
type: anime
status: 已看完
score: 9.5
cover: /art/favorites/frieren.webp
link: https://bangumi.tv/subject/400602
sample: true
---

近五年最喜欢的番。它把"失去"讲得很轻，所以更重。
```

| 字段     | 必填 | 说明                                                                                                                      |
| -------- | ---- | ------------------------------------------------------------------------------------------------------------------------- |
| `title`  | ✅   | 作品名                                                                                                                    |
| `type`   | ✅   | **只认四个值**：`anime` / `game` / `music` / `book`。筛选标签按这四个生成——写别的值，「全部」里看得到，点哪个标签都不显示 |
| `status` | ✅   | 进度，纯文本随便写（已看完 / 在追 / 弃了）                                                                                |
| `score`  | 可选 | 数字，不写按 0                                                                                                            |
| `cover`  | 可选 | 封面图站内路径。`anime` / `game` 显示成大卡片，`music` / `book` 是行式条目                                                |
| `artist` | 可选 | 作者或画师名                                                                                                              |
| `link`   | 可选 | 外链（Bangumi、Steam 之类）                                                                                               |
| 正文     | —    | **正文就是推荐语**，会被整体放进条目的备注——不用在正文里重复标题                                                          |

两个细节：封面图照旧先过 WebP 管道（见[图片两篇](/posts/2026/image-pipeline-from-raw-to-webp)）；`sample: true` 是「示例内容」标记，页面会贴 SAMPLE 胶带——不编造经历是站规，正式收录你真看过的作品时不需要这行。

收藏页**不做排序**：条目顺序 = 构建时系统读目录的顺序（Windows 上就是文件名字母序），想控制先后就给文件名加编号前缀，比如 `01-frieren.md`。

## 相册：content/gallery/

一张图一个 md：

```markdown
---
title: 便利店的光
date: 2026-10-30
image: /gallery/convenience-store.webp
caption: 凌晨的便利店像一个小岛。进去买瓶水，出来又是深夜。
sample: true
---
```

- `title`、`image` 必填。`image` 是站内路径——原图先压成 WebP 放进 `public/gallery/`，这里写 `/gallery/xxx.webp`。
- `date` 可选但**建议写**：相册按日期倒序排，没写日期的排最后。
- 说明文字二选一：写进 frontmatter 的 `caption`，或者直接写在正文里。两处都有时 `caption` 优先。

## 工具箱：content/tools/

一个工具一个 md：

```markdown
---
name: 哔哩哔哩
desc: 看番的地方。用得最多的功能是"稍后再看"。
url: https://www.bilibili.com/
icon: coffee
group: 生活
sample: true
---
```

- `name`、`desc`、`url` 必填。
- `icon` 可选，默认 `link`。**图标表只有五个键**，定义在 `src/pages/Tools.vue` 的 `iconMap`：`pen`、`palette`、`code`、`coffee`、`link`。图标跟组无关，纯装饰；写了表里没有的键会静默退回外链图标——和导航图标一个脾气。
- `group` 可选，默认 `生活`。但页面**只渲染四个组**：写作、设计、开发、生活。写了别的值，条目整个消失——这是三个板块里最隐蔽的坑：不报错、不显示，构建还是绿的。

## 改哪里 · 速查表

| 你想         | 去动                                                                       |
| ------------ | -------------------------------------------------------------------------- |
| 收录一部作品 | `content/favorites/` 新建 md                                               |
| 上一张图     | `content/gallery/` 新建 md（图先进 `public/gallery/`）                     |
| 加一个工具   | `content/tools/` 新建 md                                                   |
| 改条目       | Studio「页面 / 板块」页签（见[电脑版 Studio](/posts/2026/studio-desktop)） |
| 报错缺少字段 | 对照上面的必填表补齐，重建索引再看                                         |

写完（或用 Studio 改完）重建内容索引：`npm run content:index`，或 Studio「构建」页签点一下。三个页面的排版、筛选、灯箱全是现成的——数据对，页面就是白来的。

下一篇[更新日志与两块活页](/posts/2026/changelog-now-about)讲剩下的三个单文件页面：changelog、now、about。
