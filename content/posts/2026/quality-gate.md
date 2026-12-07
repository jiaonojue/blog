---
title: 质量门禁：npm run check 在查什么
date: 2026-12-07
category: tech
tags: [教程, 建站, 测试]
summary: 这个项目没有手写测试，取而代之的是六道自动检查：密钥扫描、类型检查、lint、格式、全量构建、资源校验，用 && 串成一条命令。这篇逐道拆开讲它防的是什么事故、挂了怎么自救。
closing: 门禁的意义不是找茬，是让你敢随时改。
tutorialGroup: 起步
tutorialOrder: 3
---

Python 世界里你大概见过这套组合：`pytest` 跑测试、`flake8` 查代码风格、`black --check` 查格式。这个项目把同样的事做成了**一条命令**：

```bash
npm run check
```

它按顺序跑六道关卡，任何一道失败就整个停下。而且它不只是本地习惯——`.github/workflows/deploy.yml` 里，**发布前的最后一步就是它**。本地全绿，线上才绿。

Python 类比：如果你在 CI 里配过 `flake8 && mypy && pytest && python setup.py build`，那 `npm run check` 就是同一个思路，只是六道关卡的内容不同。

## 六道关卡

### 1. check:secrets —— 别把钥匙提交上去

```bash
node scripts/check-secrets.mjs
```

用 17 条正则扫全仓库（上次运行扫了 359 个文件），找 OpenAI / GitHub / Stripe / Anthropic 等常见密钥的格式特征。

**防的事故**：你调试时把 `sk-xxxx` 粘进代码，忘了删就 `git push`。密钥进了 git 历史，就算下个提交删掉也删不干净——全互联网的爬虫都在盯新提交。

**挂了怎么办**：它会把文件名、行号、密钥类型列出来。把那行删掉或换成环境变量。如果确认是误报（比如文档里举的假例子），把那行的上下文改成不像密钥的写法。

### 2. typecheck —— 类型对不上

```bash
vue-tsc --noEmit
```

Python 类比：`mypy`。TypeScript 的类型标注在**编译前**检查，`--noEmit` 表示只查不产出文件。

**防的事故**：把字符串当数字用、调用了对象上不存在的方法。这类错误运行时才炸，而且往往炸在某个你忘了点开的页面上；类型检查在构建前就拦住。

**挂了怎么办**：报错格式是 `文件:行号:列号 - 错误信息 (错误代码)`，照着改。最常见的两处：漏判 `undefined`（这个项目的可选字段很多，用 `?.` 或 `?? 默认值`），以及 Vue 模板里的变量名拼错。

### 3. lint —— 代码风格与可疑写法

```bash
eslint . --max-warnings 0
```

Python 类比：`flake8`，但配置成「一个警告都不许有」（`--max-warnings 0`）。警告和错误同级，因为有价值的警告一旦允许存在，就会永远躺在那里没人看。

**防的事故**：声明了没用过的变量、`catch` 里吞了错误不报告、Vue 组件的已知反模式。

**挂了怎么办**：

```bash
npx eslint .            # 看全部问题
npx eslint --fix 文件名  # 能自动修的让它修
```

### 4. format:check —— 排版统一

```bash
prettier --check "**/*.{ts,vue,css,mjs,json,md,yml}"
```

Python 类比：`black --check`。Prettier 管的是纯排版：缩进、引号、换行、行宽（这个站限 100 字符）。

**为什么要机器管排版**：手工对齐会消耗注意力，还会在 diff 里制造噪音。交给机器后，协作 diff 里只剩**真实的改动**。

**挂了怎么办**：一条命令修完：

```bash
npm run format
```

注意 `.prettierignore` 里排除的目录（构建产物、数据仓库）不会被碰。

### 5. build —— 真的构建一遍

```bash
npm run build
```

Python 类比：`python -m build`。它做三件事：

1. `content:index`——读 `content/` 全部 md，渲染成 `src/generated/` 里的索引和 HTML（顺带重建 9312 条番剧派生数据）；
2. `vite-ssg build`——预渲染全部页面。目前是 9300+ 个静态 HTML，每页都是完整可读的，不依赖浏览器执行 JS；
3. `build:post`——后处理：生成 sitemap、重写番剧页 meta、生成 Pagefind 搜索索引、盘点体积写入 `site-size.json`。

**防的事故**：一切「本地看着好好的，一构建就炸」的问题——md 缺必填字段、某个组件在 Node 环境用了浏览器 API、图片路径写错。构建是这个项目里最接近「测试」的东西：**它能跑完，站点九成是好的**。

**挂了怎么办**：往回翻日志找第一条红色报错（`&&` 链上真正炸的是它），那才是病根；后面一串错误多数是它的连锁反应。

### 6. check:assets —— 图文对得上

```bash
node scripts/check-assets.mjs
```

查两类事：

1. 内容里引用的每张图（封面、相册、插画）在 `public/` 里真的存在——防「页面上一块空白」；
2. 每张图在 `public/art/CREDITS.md` 里登记了来源——防「用了来源不明的图，自己都不知道」。

**挂了怎么办**：要么把图放进去（走 `npm run images` 管道），要么补登记一行，要么删掉引用。

## 一条命令串起来

`package.json` 里它就是 `&&` 链：

```json
"check": "npm run check:secrets && npm run typecheck && npm run lint && npm run format:check && npm run build && npm run check:assets"
```

Python 类比：`flake8 && mypy && pytest`。`&&` 的语义是「前一个成功才跑后一个」，所以报错时**真正的病根在最上面**，后面整串跳过不算失败。

## 挂了自救速查

| 报错关键词                | 跑什么                           |
| ------------------------- | -------------------------------- |
| `[密钥扫描]`              | 删掉或改写那行，别提交真密钥     |
| `error TS`                | 照行号改类型；可选字段用 `?.`    |
| `eslint` / `warning`      | `npx eslint --fix 文件名`        |
| `Code style issues`       | `npm run format`                 |
| `[内容错误] 缺少必填字段` | 给那个 md 补 frontmatter         |
| `[资源校验]`              | 放图 / 登记来源 / 删引用，三选一 |

## 改哪里 · 速查表

| 你想                   | 去动                                                     |
| ---------------------- | -------------------------------------------------------- |
| 加一道检查             | `package.json` 的 `scripts.check` 链 + `scripts/` 新脚本 |
| 改密钥正则             | `scripts/check-secrets.mjs` 的 `PATTERNS` 数组           |
| 排除某个文件不被格式化 | `.prettierignore`                                        |
| 排除某个文件不被 lint  | `eslint.config.js` 的 `ignores`                          |
| 改发布流程             | `.github/workflows/deploy.yml`                           |

到此「起步」组就完事了：站点能跑、文件夹认得全、每次改动有门禁兜底。下一组[写作与发布](/tutorials)讲日常怎么往站上加东西。
