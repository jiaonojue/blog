---
title: 零成本无限扩容：GitHub Organization 14 仓自动分片架构
date: 2026-12-24
category: tech
tags: [教程, 架构, GitHubPages, 分片, 运维]
summary: 当个人静态博客装进番剧封面、4K 音游音频、明日方舟全套立绘和蔚蓝档案 785 套 Spine 模型，总素材超过 5 GB 时，怎么做到 0 服务器费用、主站毫秒构建、且 100% 脱离第三方外链？
closing: 把资产和代码彻底解耦，并交给一份路由表寻址——你的纯静态博客就拥有了接近无限的免费云存储。
tutorialGroup: 多仓托管与扩展
tutorialOrder: 1
---

GitHub 免费账号有两条隐形天花板：单文件不得超过 **100 MB**，单个仓库建议控制在 **1 GB** 以内。如果把所有番剧封面、音游音频、游戏立绘都塞进主站，不仅早就炸仓，每次改一行文字都要等半天构建。

本站的解法是：**建一个免费的 GitHub Organization（`jiaonojue-assets`），把全站 6 GB+ 静态素材按「单仓 ≤ 760 MB」自动装箱成 14 个纯静态 Pages 仓库，主站主页清爽整洁，线上 100% 自托管零外链。**

---

## 一、架构全景图

```text
本机统一资产库 <本地资产目录>           线上 GitHub Organization (jiaonojue-assets)
├── blog-data        (371 MB)  ──SSH──▶ https://jiaonojue-assets.github.io/blog-data/
├── blog-audio-a/b   (981 MB)  ──SSH──▶ .../blog-audio-a/ , .../blog-audio-b/
├── blog-terra*      (1.7 GB)  ──SSH──▶ .../blog-terra/ , -bg/ , -ch/ , -audio/
├── blog-kivotos*    (2.5 GB)  ──SSH──▶ .../blog-kivotos/ , -bg/ , -spine-a/b/c/ , -audio/
└── blog-jp          (759 MB)  ──SSH──▶ .../blog-jp/ （51 万句精标分词 + 256 分片词典/索引）
                                                  ▲
                                                  │ 动态读 shards.json / 哈希分片精准寻址
                          主站 https://jiaonojue.github.io/blog/ (仅几十 MB！)
```

---

## 二、为什么前端一行代码不用硬编码分片名？—— `shards.json` 路由模式

拿蔚蓝档案的 785 套 Spine 模型举例：它们拆在 `blog-kivotos-spine-a`、`-b`、`-c` 三个仓里。如果前端靠写死字母区间判断哪个角色在哪个仓，以后新增角色重新装箱时前端就会全部 404！

正确做法是 **原子装箱 + 清单寻址**：

1. **原子打包**：`scripts/kivotos/sync-kivotos-assets.py` 打包时把同一个角色的 `.skel` + `.atlas` + 全部贴图 `.png` 当作不可分割的原子单元装进同一个仓（单仓严格 ≤ 640 MB，并优先使用 NTFS 硬链接 `os.link()`，本机零双倍磁盘占用）；
2. **自动产出 `shards.json`**：记录每个资源路径归属哪个仓库，例如 `"spine/yuuka_spr": "blog-kivotos-spine-c"`；
3. **前端动态拼接**：`useKivotosLibrary.ts` 启动时拉一次 `shards.json`（仅 ~40 KB gzip），调用 `kivotosShardUrl(rel)` 自动指向对应仓库的 GitHub Pages 地址。

以后哪怕再扩出 `-spine-d` 或 `-audio-b`，前端源码**一行都不用改**！

---

## 三、两个必须记住的 GitHub Pages 静态托管细节

1. **每个资产仓根目录必放 `.nojekyll` 空文件**：否则 GitHub Pages 默认跑 Jekyll 构建，会直接吞掉下划线开头的目录且大幅拖慢发布速度；
2. **原生跨域头 `Access-Control-Allow-Origin: *`**：GitHub Pages 对静态文件天然返回 `ACAO: *`，因此主站 `jiaonojue.github.io` 里的 PixiJS WebGL 纹理、Canvas 截图和 Web Audio 都能直接合法跨域加载 `jiaonojue-assets.github.io` 的资源，零 CORS 报错。

---

## 四、本地开发怎么秒速预览？（`vite.config.ts` 资产直读中间件）

开发调样式时，总不能每次改完脚本都先 push 到 GitHub 等 Pages 生效吧？

我们在 `vite.config.ts` 里写了轻量开发中间件，仅在 `npm run dev` 本地预览时生效：

```text
浏览器请求 /__dev_kivotos__/index.json                → Vite 直读本地 blog-kivotos/index.json
浏览器请求 /__dev_kivotos_shard__/blog-kivotos-bg/... → Vite 直读本地 blog-kivotos-bg/...
浏览器请求 /__dev_terra__/...                         → Vite 直读本地 blog-terra/...
浏览器请求 /__dev_jp__/...                            → Vite 直读本地 blog-jp/...
```

生产构建（`import.meta.env.DEV === false`）自动切换为 `https://jiaonojue-assets.github.io/...`，一套代码本地毫秒热预览、线上零外链自托管。

---

## 五、改哪里 · 速查表

| 你想改什么                          | 文件位置                                 |
| ----------------------------------- | ---------------------------------------- |
| 各资产仓的线上基址                  | `src/data/site.config.ts`                |
| 本地开发直读资产中间件与 MIME 类型  | `vite.config.ts`                         |
| 蔚蓝档案自动分片装箱脚本            | `scripts/kivotos/sync-kivotos-assets.py` |
| 明日方舟资产同步脚本                | `scripts/terra/`                         |
| 离线日语分词与 256 分片词典构建脚本 | `scripts/jp/build-jp-full.py`            |
