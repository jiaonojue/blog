---
title: 图片站批量下载能力测试报告
date: 2026-12-05
category: tech
tags: [爬虫, Python, 实测记录, 图片]
summary: 五个二次元图站逐个用真实 HTTP 请求试了一遍：只有触站和虾萌还能用。附各站的 CDN 主机、内部接口、分辨率上限，以及一份排错速查表。
closing: 结论只有一句：能用的只剩两个，而它们给的东西并不一样。
---

> 测试日期：2026-12-05
> 测试方式：真实 HTTP 请求 + 实际下载文件校验（非推测）
> 测试脚本：`batch_download.py`

---

## 一、结论速览

| 网站                             | 状态          | 能否下载 | 批量下载 | 备注                         |
| -------------------------------- | ------------- | -------- | -------- | ---------------------------- |
| **huashi6.com**（触站）          | ✅ 正常       | ✅ 可以  | ✅ 支持  | 未登录只能拿到 1600px 压缩图 |
| **pixivic.com**（虾萌 ShareMoe） | ✅ 正常       | ✅ 可以  | ✅ 支持  | 可下真原图，需换图片主机     |
| **pixivel.com**                  | ❌ 已失效     | ❌ 无法  | ❌ 无法  | 域名被接管，跳广告站         |
| **moepixivic.com**               | ❌ 域名不存在 | ❌ 无法  | ❌ 无法  | NXDOMAIN                     |
| **vilipix.com**                  | ❌ 被反诈拦截 | ❌ 无法  | ❌ 无法  | 302 跳 js96110.com.cn        |

**可直接使用的只有 2 个：huashi6.com 和 pixivic.com。**

---

## 二、逐个站点详情

### 1. huashi6.com（触站）— 可用

**访问要点**

- `https://huashi6.com/` 会 301 → `https://www.huashi6.com/`，必须用带 `www` 的地址
- 首页 HTML 被 gzip 压缩，直接 curl 不加 `--compressed` 会得到乱码
- curl 抓 `www.huashi6.com` 时可能报 `curl: (100) A value or data field grew larger than allowed`（响应头过大），**改用 Python urllib 即可绕过**

**图片 CDN**

| 主机               | 状态                          |
| ------------------ | ----------------------------- |
| `img2.huashi6.com` | ✅ 可用，主力图片域           |
| `img.huashi6.com`  | ⚠️ 图片路径可用，但根路径 502 |
| `res2.huashi6.com` | ✅ 静态资源（JS/CSS）         |
| `pic.huashi6.com`  | ❌ DNS 不存在                 |

**关键限制：未登录只给压缩图**

作品详情 API 返回的 `fileSize` 声明是原图大小（如 3076454 = 3MB），但实际下载只有 350KB。实测分辨率：

```
声明 2160x3528 → 实际下载 1600x2613
```

`originalPath` 里含 `thumbnail` 段，去掉该段会 404。也就是说：**未登录状态下拿不到真原图，只有 1600px 宽的压缩版**。真原图需要登录 Cookie 或走 App 接口。

**内部 API（公开可访问，无需登录）**

基础域名：`https://rt.huashi6.com`（从 `h6main.js` 的 `apiRoot` 配置中提取）

| 用途               | 接口                                            |
| ------------------ | ----------------------------------------------- |
| 日榜               | `/front/works/rank_page?index=1&size=20&type=1` |
| 最新作品           | `/front/works/new_works_page?count=20`          |
| 热门               | `/front/works/hotlist?index=1`                  |
| 作品详情（含多图） | `/front/works/detail?id=<workId>`               |
| 画师列表           | `/front/painter/list?size=20&index=1`           |
| 画师详情           | `/front/painter/detail?id=<painterId>`          |

请求头需要带 `Referer: https://www.huashi6.com/` 和 `Origin`。

**画师作品列表的特殊之处**

`/front/works/advance/painterWorks/list?painterId=25526` 返回 0 条（未登录无权限）。
改用 SSR 页面 + 分页路由：

- 第 1 页：`https://www.huashi6.com/painter/<id>`
- 第 N 页：`https://www.huashi6.com/painter/<id>_<N>`

从页面里的 `window.__INITIAL_STATE__` 解析 `painter.painterWorks.datas`。注意每页只 SSR 渲染 4 条，不是 20 条。

**作品详情页 URL 的坑**

以下全部 404，不要浪费时间尝试：

```
/works/1938092
/works/detail/1938092
/works/detail?id=1938092
/detail/1938092
```

作品数据只能通过 API 拿，没有独立 HTML 页。

**实测结果**

```
触站日榜：5/5 成功
触站画师页：4/4 成功（1018KB / 885KB / 563KB / 633KB）
```

---

### 2. pixivic.com（虾萌 ShareMoe）— 可用，可下真原图

**注意：这个站就是你提到的 `pixivel.com` 的正确拼写。** `pixivel.com` 已经废了，`pixivic.com` 活得很好，现在改名叫「虾萌 ShareMoe」。

**核心发现：i.pximg.net 被 DNS 污染，但有现成代理**

Pixiv 官方图片域 `i.pximg.net` 在你的网络下解析到 `31.13.85.2`（Facebook 的 IP），必然超时。

ShareMoe 从 `/app/kvConfigs/effective` 接口下发了图片代理配置：

```json
{"host": "o.edcms.pw", "ip": "o.edcms.pw", "protocol": "https"}
```

**用法：把 URL 里的 `i.pximg.net` 替换成 `o.edcms.pw` 即可**

```python
# 原始（会超时）
https://i.pximg.net/img-original/img/2025/12/06/21/50/52/138300597_p0.jpg
# 替换后（实测 200，820KB，image/jpeg）
https://o.edcms.pw/img-original/img/2025/12/06/21/50/52/138300597_p0.jpg
```

**API 地址**：`https://pix.ipv4.host`（从 `index-B_jyCTjC.js` 的 `apiBaseUrl` 默认值提取）

| 用途         | 接口                                                 | 是否需登录  |
| ------------ | ---------------------------------------------------- | ----------- |
| 日榜         | `/ranks?page=1&pageSize=30&date=YYYY-MM-DD&mode=day` | ❌ 免登录   |
| 周榜         | `/ranks?...&mode=week`                               | ❌          |
| 月榜         | `/ranks?...&mode=month`                              | ⚠️ 常返回空 |
| 专题列表     | `/spotlights?page=1&pageSize=20`                     | ❌          |
| 专题内作品   | `/spotlights/<id>/illustrations`                     | ❌          |
| 画师详情     | `/artists/<id>`                                      | ❌          |
| 画师作品汇总 | `/artists/<id>/summary`                              | ❌          |
| 作品详情     | `/illusts/<id>`                                      | ✅ 需登录   |
| 图片代理配置 | `/app/kvConfigs/effective`                           | ❌          |

**日期格式的坑**：`date` 必须是 `2026-12-01` 这种带横线的格式。写成 `20261201` 会返回 500。

**数据结构**：`imageUrls` 是**列表的列表**（多图作品每张图一个字典），取 `original` 字段：

```python
urls = [d.get("original") or d.get("large") for d in item["imageUrls"]]
```

**实测结果**

```
虾萌日榜：3 个作品 / 7 张图，全部成功，共 9.9MB
  - 152695527 → 3 图（1673KB / 605KB / 706KB）
  - 152689964 → 1 图（5262KB PNG，45283x60732 真原图）
  - 152718873 → 1 图（1637KB）
虾萌专题：2 个作品 / 3 张图，全部成功，共 4.0MB
```

**下载速度对比**：虾萌给的是真原图，单张动辄 2-5MB，分辨率上万像素。触站给的是 1600px 压缩图。要原图优先用虾萌。

---

### 3. pixivel.com — 已失效

- `https://pixivel.com/` → 302 跳 `http://survey-matt.com`（广告站）
- `http://pixivel.com/` → 200，但内容只是一段 JS 跳转脚本，带 JWT 参数

```html
<html><head><title>Loading...</title></head><body>
<script>window.location.replace('http://pixivel.com/?ch=1&js=eyJ...&sid=...');</script>
</body></html>
```

这是域名被接管的典型特征：原站已死，域名被广告商接手。**无任何图片可下载。**

---

### 4. moepixivic.com — 域名不存在

以下 7 个变体全部 NXDOMAIN：

```
moepixivic.com          www.moepixivic.com
moepixivic.net          moepixivic.org
moepixivic.art          moepixivic.top
moepixivic.site         moepixivic.xyz
moe-pixivic.com
```

`nslookup` 用阿里 DNS(public1.alidns.com) 和 Google DNS(8.8.8.8) 双向确认，都找不到。**这个域名从未注册或已过期，无内容可测。**

---

### 5. vilipix.com — 被反诈系统拦截

DNS 状态不一致，说明正在被处置：

```
vilipix.com      → 0.0.0.0 和 ::（黑洞）
www.vilipix.com  → 156.253.74.167（真实 IP）
```

用真实 IP 强制连接的结果：

```bash
$ curl -D - --resolve www.vilipix.com:80:156.253.74.167 http://www.vilipix.com/
HTTP/1.1 302 Found
Location: http://www.js96110.com.cn/     ← 江苏反诈中心
```

HTTPS 则直接 `Recv failure: Connection was reset`。

**该域名已被反诈系统接管，不可用。**

---

## 三、脚本使用说明

### 环境要求

- Python 3.8+，只用标准库，无需 pip install
- 建议 `py` 命令（Windows 上 `python` 可能是 Microsoft Store 的占位符，会静默失败）

### 命令一览

```bash
# 触站：日榜，取 20 个作品，翻 2 页
py batch_download.py h6 rank --n 20 --pages 2

# 触站：最新作品 30 个
py batch_download.py h6 new --n 30

# 触站：指定画师（画师 ID 从作品数据的 painterId 字段取）
py batch_download.py h6 painter 25526 --pages 3

# 虾萌：日榜原图（日期默认昨天，可手动指定）
py batch_download.py moe rank --n 30 --date 2026-12-01

# 虾萌：专题
py batch_download.py moe spotlight --n 20
```

### 输出目录

```
downloads/
├── huashi6/     # 触站，文件名 <workId>_p<序号>.jpg
└── sharemoe/    # 虾萌，文件名 <illustId>_p<序号>.jpg
```

### 内置保护

- 单请求 3 次重试，指数退避
- 已存在的文件跳过（断点续传）
- 请求间隔 0.3–0.5 秒，避免限流
- 下载内容小于 1KB 判为失败（防 404 页面存成 jpg）

---

## 四、排错速查

| 现象                                            | 原因                  | 解决                                       |
| ----------------------------------------------- | --------------------- | ------------------------------------------ |
| `curl: (100) A value or data field grew larger` | 响应头过大            | 换 Python urllib                           |
| 触站页面中文乱码                                | gzip 未解压           | 加 `--compressed` 或手动 `gzip.decompress` |
| `i.pximg.net` 连接超时                          | DNS 污染到 31.13.85.2 | 替换成 `o.edcms.pw`                        |
| 虾萌 ranks 返回 500                             | 日期格式错            | 用 `2026-12-01`，不要 `20261201`           |
| 触站画师作品 0 条                               | 接口需登录            | 改用 SSR 页面 `/painter/<id>_<page>`       |
| 触站下载图比声明小很多                          | 未登录压缩图          | 正常现象，上限 1600px                      |

---

## 五、合规提醒

- 这些站点内容多为 Pixiv 二创、同人作品，版权归原画师
- 批量下载请限于个人收藏，**不要二次分发或商用**
- 两个站用的都是未公开的内部 API，随时可能变更；脚本失效大概率是接口路径改了，先用 `curl` 单独验证接口是否还活着

---

_报告生成：2026-12-05 | 所有结论基于真实请求与文件校验_
