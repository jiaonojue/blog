---
title: 从零建这个站：写给只会 Python 的人
date: 2026-12-04
category: tech
tags: [教程, Vue, 建站, 部署]
summary: 不需要先学完 JavaScript。这篇按"先跑起来、再拆开看"的顺序，把这个站从空文件夹到 GitHub Pages 的每一步写清楚：每段代码做什么、为什么这么写、坏了先看哪里。
closing: 先让它跑，再让它好看。顺序反了，两件事都做不成。
tutorialGroup: 起步
tutorialOrder: 1
---

这篇教程假设你只会 Python：知道 `list`、`dict`、函数、`pip install`，没写过前端。下面每个概念都会先给一个 Python 类比，再落到这个站真实的文件和代码。

整篇按四步走：**跑起来 → 有内容 → 有页面 → 能上线**。不追求一次讲完所有细节，只保证每一步都能验证。

> **30 秒看懂整套课表路线**：本课把骨架搭起来后，后续按「[目录与多仓全景](/posts/2026/repo-tour) → [视觉设计令牌](/posts/2026/theme-tokens-and-ui) → [顶栏 GPU 调优](/posts/2026/motion-nav-fab-perf) → [摸鱼 9 页引擎](/posts/2026/moyu-zone-architecture) → [4K 音游](/posts/2026/bms-4k-rhythm-engine) / [节奏地牢](/posts/2026/rhythm-dungeon-guide) → [方舟](/posts/2026/arknights-avg-theater) / [蔚蓝档案动态剧场](/posts/2026/blue-archive-spine-theater) → [13 仓零成本托管](/posts/2026/multi-repo-assets-hosting)」一路打通全站！

---

## 0. 先看成品是什么

这个站是**静态网站**：没有数据库、没有后端服务器。构建时把每个页面提前生成成 HTML 文件，传到 GitHub Pages 上，访问者拿到的是现成文件。

技术栈只有四样：

| 名字       | 作用                      | Python 类比                      |
| ---------- | ------------------------- | -------------------------------- |
| Vue 3      | 把数据变成页面            | Jinja2 模板                      |
| TypeScript | 给 JavaScript 加类型      | 带类型注解的 Python              |
| Vite       | 开发服务器 + 打包         | 没有直接对应，类似 `uv` + 打包器 |
| vite-ssg   | 构建时把每个路由生成 HTML | 静态站点生成器                   |

为什么不用 Flask：Flask 需要一个一直运行的进程；GitHub Pages 只放静态文件。预渲染就是"构建时把 Flask 该算的都算完，把结果存成 HTML"。

---

## 1. 装工具，建空项目

### 1.1 装 Node

去 [nodejs.org](https://nodejs.org/) 下 LTS 版（22 或更高），一路下一步。装完在终端验证：

```bash
node -v    # v22.x.x
npm -v     # 10.x.x
```

`npm` 相当于 Python 的 `pip`，但它是随 Node 一起装的，不用单独装。

再装 Git 和 VS Code。Git 用来存版本、推 GitHub；VS Code 装一个 Vue 官方插件（名字就叫 Vue - Official）。

### 1.2 建项目

随便找个空文件夹，在终端里：

```bash
npm create vite@latest my-site -- --template vue-ts
cd my-site
npm install
npm install vue-router vite-ssg
npm run dev
```

最后一行会给你一个 `http://127.0.0.1:5173` 的地址。打开能看到 Vite 的示例页，就说明环境好了。

`--template vue-ts` 的意思是"用 Vue + TypeScript 的模板"。`npm install` 读 `package.json` 里的依赖并下载，等价于 `pip install -r requirements.txt`。

### 1.3 目录长什么样

```
my-site/
├── index.html          # 唯一的 HTML 入口
├── package.json        # 依赖和命令，等于 pyproject.toml
├── vite.config.ts      # 构建配置
├── src/
│   ├── main.ts         # 程序入口，等于 if __name__ == "__main__"
│   ├── App.vue         # 根组件，所有页面都套在它里面
│   ├── router/         # 路由表：哪个 URL 用哪个页面
│   ├── pages/          # 一个 .vue 文件 = 一个页面
│   ├── components/     # 可复用的小组件
│   └── styles/         # 全局 CSS
└── public/             # 原样拷贝到网站根目录的静态文件
```

关键区别：Python 项目通常按"功能"分文件夹；Vue 项目按"页面 / 组件 / 样式"分。一个 `.vue` 文件就是"HTML + CSS + 一段 JS"装在一起。

---

## 2. 第一段真正的代码

### 2.1 入口：`src/main.ts`

```ts
import { ViteSSG } from 'vite-ssg'
import App from './App.vue'
import { routerOptions } from './router'
import './styles/tokens.css'

// ViteSSG 的 createApp 会在两种环境各跑一次：
// 构建时在 Node 里跑，生成每个页面的 HTML；
// 浏览器里再跑一次，接管页面（叫"水合"，hydration）。
export const createApp = ViteSSG(App, routerOptions, ({ isClient }) => {
  if (!isClient) return
  // 只有浏览器里才执行的代码放这里，比如读 localStorage、装事件监听
})
```

`export const createApp` 不是普通函数调用，而是交给 vite-ssg 的入口。你不需要手动 `new Vue()`。

### 2.2 根组件：`src/App.vue`

```vue
<script setup lang="ts">
import { RouterView } from 'vue-router'
import NavDock from '@/components/layout/NavDock.vue'
</script>

<template>
  <NavDock />
  <main class="app-main">
    <!-- 当前 URL 对应的页面会渲染在这里 -->
    <RouterView />
  </main>
</template>

<style scoped>
.app-main {
  min-height: 60vh;
}
</style>
```

一个 `.vue` 文件分三块：`<script setup>` 写逻辑，`<template>` 写 HTML，`<style scoped>` 写只作用于本组件的 CSS。

`scoped` 很重要：不加的话样式会泄漏到全站。Python 里没有直接对应，可以理解成"这个 CSS 只在本文件生效"。

### 2.3 路由：`src/router/index.ts`

```ts
import type { RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: () => import('@/pages/Home.vue') },
  { path: '/posts', name: 'posts', component: () => import('@/pages/Posts.vue') },
  {
    path: '/posts/:year/:slug',
    name: 'post',
    component: () => import('@/pages/PostDetail.vue'),
  },
]

export const routerOptions = { routes }
```

`import('@/pages/Home.vue')` 是懒加载：访问首页时才下载首页代码，不是一次性把全站 JS 塞给用户。`@` 是 `src/` 的别名，在 `vite.config.ts` 里配。

`:year` / `:slug` 是路径参数，等于 Flask 的 `/posts/<year>/<slug>`。页面里用 `useRoute().params` 取。

### 2.4 第一个页面：`src/pages/Home.vue`

```vue
<script setup lang="ts">
import { ref } from 'vue'

// ref 把一个普通值变成"响应式"的：值变了，页面自动更新。
// 等于 Python 里"变量变了，模板自动重画"，但不用你手动 render。
const count = ref(0)

function add() {
  count.value++
}
</script>

<template>
  <h1>你好，这是首页</h1>
  <p>点了 {{ count }} 次</p>
  <button @click="add">点我</button>
</template>
```

注意两件事：

1. 在 `<script>` 里改值要写 `count.value`；在 `<template>` 里直接写 `count`。这是 Vue 的约定，不是笔误。
2. `@click="add"` 等于 `onclick="add()"`。`@` 是 `v-on:` 的简写。

到这里，`npm run dev` 打开应该能看到首页。先确认这一步，再往下。

---

## 3. 让内容离开代码：Markdown 管线

这个站的文章不写在 `.vue` 里，而是 `content/posts/2026/xxx.md` 一个个 Markdown 文件。好处是写文章不用碰代码。

### 3.1 文章长这样

````md
---
title: 我的第一篇文章
date: 2026-12-04
category: tech
tags: [随笔, 测试]
summary: 一句话概括，列表页会显示。
---

正文从这里开始。支持 **粗体**、`行内代码`、[链接](https://example.com)。

## 二级标题

```python
print("代码块会高亮")
```
````

两条 `---` 中间叫 frontmatter，本质是一个 YAML 字典。构建脚本用 `gray-matter` 把它解析成 JS 对象，等于 Python 的 `yaml.safe_load`。

### 3.2 构建脚本做的事

`scripts/build-content-index.mjs` 的核心逻辑，删到只剩骨架：

```js
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import matter from 'gray-matter'
import MarkdownItAsync from 'markdown-it-async'

const md = MarkdownItAsync({ html: true })

const files = readdirSync('content/posts/2026').filter((f) => f.endsWith('.md'))

const posts = []
const bodies = {}

for (const file of files) {
  const raw = readFileSync(`content/posts/2026/${file}`, 'utf8')
  const { data, content } = matter(raw) // data = frontmatter 字典
  const html = await md.renderAsync(content) // 正文 → HTML

  const slug = file.replace('.md', '')
  const path = `/posts/2026/${slug}` // 详情页 URL；bodies 的键就是它
  posts.push({ ...data, slug, path })
  bodies[path] = html
}

writeFileSync('src/generated/content.json', JSON.stringify({ posts }))
writeFileSync('src/generated/bodies.json', JSON.stringify(bodies))
```

为什么拆成两个文件：`content.json` 只有目录信息（标题、日期、摘要），首页和列表页要用；`bodies.json` 是全文 HTML，只有文章详情页才加载。站里文章不多时差别不大，9000 条番剧数据时这就是"能不能打开"的区别。

`src/generated/` 下的文件**不要手改**，每次 `npm run dev` / `npm run build` 都会重新生成。

### 3.3 列表页怎么读数据

```vue
<script setup lang="ts">
import content from '@/generated/content.json'

const posts = content.posts
</script>

<template>
  <article v-for="p in posts" :key="p.slug">
    <h2>
      <RouterLink :to="`/posts/2026/${p.slug}`">{{ p.title }}</RouterLink>
    </h2>
    <p>{{ p.summary }}</p>
  </article>
</template>
```

`v-for` 等于 Python 的 `for`；`:key` 是给 Vue 的稳定标识，等于数据库主键，别省。

### 3.4 详情页怎么拿正文

列表页只拿到目录，详情页再按 slug 取正文：

```vue
<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import bodies from '@/generated/bodies.json'

const route = useRoute()
const html = ref('')

onMounted(() => {
  html.value = (bodies as Record<string, string>)[String(route.params.slug)] ?? ''
})
</script>

<template>
  <!-- v-html 会把字符串当 HTML 插入；内容是自己写的 md，可信 -->
  <article class="prose" v-html="html" />
</template>
```

`onMounted` 等于"页面挂载完成后执行"，类似 Flask 里视图函数返回前的那段准备，只不过在浏览器里发生。

---

## 4. 样式：只认 CSS 变量

全站颜色不写死，统一放在 `src/styles/tokens.css`：

```css
:root {
  --bg: #fff8f4;
  --ink: #2b2118;
  --accent: #c4553b;
  --radius: 14px;
}

html[data-theme='neon'] {
  --bg: #0b0a12;
  --ink: #e8e3f0;
  --accent: #8f7bff;
}
```

组件里只写 `color: var(--ink)`，不写 `#2b2118`。换主题时只改 `data-theme`，全站跟着变。

这也是一条硬规则：**不要在组件里写死颜色**。写死一次，暗色主题就会有一块地方瞎掉。

---

## 5. 数据量大时：动漫年表的做法

这个站的番剧库有 9312 条。如果首页就 `import 全库.json`，JS 包会大到打不开。所以数据被拆成"按需加载"：

```
public/data/anime/
├── index.json      # 年份轴 + 总数 + 类型计数，6KB
├── latest.json     # 首屏 40 条
├── years/2024.json # 某一年的全部卡片
├── browse.json     # 全库卡片摘要，搜索时才拉（6MB）
└── items/{id}.json # 单部作品详情，详情页才拉
```

加载层用一个"Promise 缓存"防止重复请求：

```ts
const store = new Map<string, Promise<unknown>>()

function loadOnce<T>(key: string, url: string): Promise<T> {
  const cached = store.get(key)
  if (cached) return cached as Promise<T>
  const p = fetch(url).then((r) => r.json())
  store.set(key, p)
  return p as Promise<T>
}
```

`Map` 等于 Python 的 `dict`；`Promise` 可以理解成"未来会有结果的对象"，`await` 之后就是普通值。

页面里第一次点某一年才 `await loadYear(2024)`，第二次点同一年直接拿缓存。首屏永远不碰 6MB 的总目。

### 5.1 9312 个详情页怎么预渲染

vite-ssg 默认只认识固定路由，`/anime/:id` 它不知道有多少个。所以在 `vite.config.ts` 里手动把 id 列表喂给它：

```ts
function animeRoutes(): string[] {
  return readdirSync('public/data/anime/items')
    .filter((f) => f.endsWith('.json'))
    .map((f) => `/anime/${f.slice(0, -5)}`)
}

export default defineConfig({
  ssgOptions: {
    includedRoutes: (paths) => [...paths.filter((p) => !p.includes(':')), '/404', ...animeRoutes()],
  },
})
```

构建时就会生成 9312 个 `dist/anime/{id}.html`。

### 5.2 数据在浏览器里才到，SEO 怎么办

详情页的 `item` 是 `onMounted` 之后才 fetch 的，预渲染时还是空。结果就是 9312 个页面的 `<title>` 全一样。这个站的做法是在构建后处理：`scripts/postbuild.mjs` 逐页读 `items/{id}.json`，把标题、简介、`lang="zh-CN"` 写回静态 HTML。

```js
const item = JSON.parse(readFileSync(`public/data/anime/items/${id}.json`, 'utf8'))
html = html
  .replace(/<title>[^<]*<\/title>/, `<title>${item.title} · 动漫年表</title>`)
  .replace(
    /<meta name="description" content="[^"]*">/,
    `<meta name="description" content="${item.summary}">`,
  )
```

这不是唯一解，但对"数据在客户端、又要 SEO"的静态站很实用。

---

## 6. 上线：GitHub Pages

### 6.1 base 必须对

仓库叫 `blog`，站点地址就是 `https://用户名.github.io/blog/`。所有资源路径都要带 `/blog/` 前缀，否则线上白屏。两处要一致：

```ts
// vite.config.ts
const BASE = '/blog/'

// src/data/site.config.ts
export const site = {
  base: '/blog/',
  url: 'https://用户名.github.io',
}
```

本地开发时 Vite 会自动处理 base；线上必须完全一致，改仓库名就要改这两处。

### 6.2 自动部署

`.github/workflows/deploy.yml` 已在仓库里，push 到 `main` 后 GitHub 自动：

1. `npm ci` 装依赖
2. `npm run check`（类型、lint、格式、构建、素材校验）
3. 把 `dist/` 发布成网站

第一次要去仓库 **Settings → Pages → Source** 选 **GitHub Actions**。之后每次 push，等一两分钟刷新网页即可。

### 6.3 推之前先本地跑一遍

```bash
npm run check
```

它比 `npm run build` 多查类型、lint、格式和素材。本地过了，线上基本不会红。

---

## 7. 最容易踩的坑

| 现象                                      | 原因                       | 处理                                            |
| ----------------------------------------- | -------------------------- | ----------------------------------------------- |
| 刷新子页面 404                            | 静态托管没有服务端重写     | 确认 `dist/404.html` 存在，且用 vite-ssg 预渲染 |
| 线上白屏、资源 404                        | `base` 和仓库名不一致      | 改 `vite.config.ts` 与 `site.config.ts` 两处    |
| `npm run dev` 端口被占                    | 5173 被别的进程占用        | `npm run dev -- --port 5174`                    |
| Windows 报 `UNKNOWN: unknown error, open` | 杀毒/编辑器锁文件          | 重跑一次；仍失败就关掉占用该文件的程序          |
| 中文变乱码                                | 文件不是 UTF-8             | VS Code 右下角切 UTF-8 后另存                   |
| 改了 md 页面没变                          | 只改了文件没触发重建       | 刷新；dev 会自动重建，build 要重新跑            |
| `Cannot find module '@/...'`              | 别名没配                   | 检查 `vite.config.ts` 的 `resolve.alias`        |
| 构建很慢                                  | 预渲染页数多（这里 9000+） | 正常，首次 10 分钟左右                          |

---

## 8. 从 Python 过来的对照表

| Python             | 这里                                         |
| ------------------ | -------------------------------------------- |
| `dict`             | 对象 `{}`                                    |
| `list`             | 数组 `[]`                                    |
| `for x in xs`      | `v-for="x in xs"`                            |
| `if`               | `v-if`                                       |
| `f"{x}"`           | `{{ x }}`                                    |
| `def f():`         | `function f() {}`                            |
| `import x`         | `import x from './x'`                        |
| `pip install`      | `npm install`                                |
| `requirements.txt` | `package.json`                               |
| Jinja2 模板        | `.vue` 的 `<template>`                       |
| Flask 路由         | `router/index.ts`                            |
| `json.load`        | `JSON.parse` / `import data from './x.json'` |

---

## 9. 不想碰命令行：Studio

这个仓库还带一个本地可视化编辑器：

```bash
npm run studio
# 打开 http://127.0.0.1:4318
```

它能改文章、改页面板块、一键新建主站板块（预览每个文件的改动后确认写入）、新建和修改番剧条目（输入标题会自动去本站资料库匹配封面和简介）、把图片自动转成 WebP、跑重建命令。保存前会先把旧文件备份到 `.studio-backups/`，写文件是原子替换，写到一半断电也不会留下半个 JSON。

它只监听本机，没有登录系统，**不要暴露到公网**。改完仍然要自己 `git push`。

详细说明见 `docs/studio.md`。

## 10. 你的下一步

不要一次把这站的所有功能都抄下来。按这个顺序加，每加一个都能跑：

1. 首页 + 关于页（两个静态页面）
2. Markdown 文章列表 + 详情页
3. 一个标签筛选
4. 暗色主题（CSS 变量）
5. 评论/搜索可以先不做
6. 最后再加番剧这种大数据模块

每加一步，`npm run build` 一次，确认没坏再继续。这个站本身也是这么长出来的。
