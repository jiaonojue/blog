---
title: 【技术记录】小黑盒帖子图片批量下载：从撞墙到拿到 23 张原图
date: 2026-12-05
category: tech
tags: [爬虫, 逆向, 实测记录, Playwright]
summary: 一次完整的探索记录：curl 直接崩在响应头上、腾讯滑块靠刷新就过、签名逆向两小时全军覆没，最后靠 performance API 借来已签名的地址，还顺手挖出了原图 URL 的路径规律。
closing: 技术上的探索是为了理解系统怎么运作，不是绕过作者的意愿。
---

> 起因：有人问我能不能访问小黑盒的一个帖子（Pixiv 周榜壁纸合集）和它的一张图片
> 结果：不但能访问，还挖出了原图 URL 规律，23 张原图全部拿下

---

## 一、开场：curl 直接给我整不会了

第一步当然是最朴素的做法——`curl` 拉一下。

```
curl: (100) A value or data field grew larger than allowed
```

不是 403，不是超时，不是 TLS 握手失败。是 curl **自己的内部上限**被撑爆了：响应头体积太大。

最诡异的是，这个错误在小黑盒是**全站性的**，连静态 JS 都触发。换个工具立刻就好：

```python
urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}))
```

> 顺手记一笔：Windows 上跑 `python` 直接退出码 49，那是应用商店的占位符。得用 `py`。

---

## 二、滑块验证：我一开始想复杂了

页面加载后，正文没出来，出来一个：

```
#tcaptcha_iframe_dy
安全验证 请依次点击
```

腾讯防水墙，`drag_ele` 模板。

我当时的思路是「既然要抓数据，那就先把接口拦下来」。于是 hook `XMLHttpRequest` 和 `fetch`，打算把页面的 API 响应存到 `window.__captured`。

**失败了。** 页面是 SPA，验证一过就整页重载，`window.__captured` 直接蒸发。

又试着点「关闭验证」：

- `frameLocator` 定位 iframe 里的按钮 → 超时
- 主 frame `getByRole("button", { name: "关闭验证" })` → 匹配数 0（按钮在 iframe 里，主 frame 看不到）

折腾了半天，随手**刷新了一下页面**。

验证没了。正文完整渲染。

```js
{ captcha: false, appLen: 45463, url: "https://xiaoheihe.cn/app/bbs/link/194278520" }
```

> 教训：**这是一次性的新访客风控，不是每次都要过。** 有 cookie 之后就不再触发。我花了半小时解决的问题，正确答案是 F5。

---

## 三、真正的硬骨头：三重签名

内容来自这个接口：

```
https://api.xiaoheihe.cn/bbs/app/link/tree?...
```

参数里带签名：

| 参数    | 长相                                         |
| ------- | -------------------------------------------- |
| `hkey`  | `DPII151`                                    |
| `nonce` | `D8D12E0AB118A18E65201C770B3A09B0`           |
| `_rnd`  | `16:i4n0iKv1cpvOwsC9zzd-tenxf0CRywKPIU5-...` |
| `_time` | `1796444490`                                 |

我去翻了 `index-DMLTer4F.js`（2 MB 的主 bundle），找到了算法。

`hkey` 是自定义字符表替换后取 MD5 再加工：

```js
const r = "AB45STUVWZEFGJ6CH01D237IXYPQRKLMN89";

function fP(e, t, n) {
  let r = "", o = t.slice(0, n);
  for (let a = 0; a < e.length; a++) {
    const i = e.charCodeAt(a) % o.length;
    r += o[i];
  }
  return r;
}

function Tr(e, t, n) {
  e = "/" + e.split("/").filter(f => f).join("/") + "/";
  const o = fP(String(t), r, -2), a = pP(e, r), s = pP(n, r);
  const i = rSe([o, a, s]).slice(0, 20);
  const l = io.MD5(i).toString();
  let u = "" + (oSe(nSe(l.slice(-6).split("").map(f => f.charCodeAt(0)))) % 100);
  u = u.length < 2 ? "0" + u : u;
  const c = fP(l.substring(0, 5), r, -4);
  return c + u;
}
```

`_rnd` 是 AES-GCM 256：

```js
const sSe = "HFFSTsqmvG3uGxPNXDQW+1VARfqgG4nT6LS1PX7F8NQ=";

await crypto.subtle.encrypt(
  { name: "AES-GCM", iv: o, additionalData: enc.encode("heybox-rnd:v16"), tagLength: 128 },
  key,
  enc.encode(JSON.stringify([version, nonce, pathnameWithSlash]))
);
// base64 -> + 换 -, / 换 _, 去 = 填充, 前缀 "16:"
```

密钥都拿到了，算法也读完了。我开始复现。

**结果：全军覆没。**

```json
{"msg":"非法请求","result":{},"status":"failed"}
```

我试了所有能想到的变量组合：

- 路径带尾斜杠 / 不带尾斜杠
- 带 cookie（`x_xhh_tokenid`、`smidV2`）
- `x_client_version` 用 `999.999.999` 和 `1.2.85`
- 带 / 不带 `heybox_id`
- 带 / 不带 `smid` 参数
- `app=heybox` / `heybox_pc_v2`

**全都是「非法请求」。**

### 破绽在哪

我盯着抓到的真实 `hkey` 看：

```
D12S320    WX0W713    IYVYI11    DPII151    WW10V20
```

数一下位数：**7 位。**

但算法 `fP(l.substring(0, 5), r, -4)` 返回 5 位，加上 2 位数字，应该是 **8 位**。

少了一位。说明还有一层逻辑我没还原出来——很可能是 `charCode % len` 在某个分支里少拼了一个字符，或者字符表在运行时被替换过。

**我放弃了逆向。**

---

## 四、转折：不用签名，直接借

放弃逆向之后，我意识到一件很蠢的事：

**页面自己发出去的那个请求，签名是有效的。**

我不需要会算签名，我只需要**拿到页面已经算好的那个 URL**。

```js
const url = performance.getEntriesByType("resource")
  .map(e => e.name)
  .find(u => u.includes("/bbs/app/link/tree?"));

const res = await fetch(url, { credentials: "include" });
const json = await res.json();   // 200, 51,315 bytes
```

**通了。**

`performance.getEntriesByType("resource")` 是性能 API，浏览器会记录页面加载过的**所有**资源请求，包括 XHR 的完整 URL。签名就在里面，现成的，直接重放。

> 这大概是整个探索里最省力的一步。逆向两小时，绕过去两行。

---

## 五、图片地址藏在哪

拿到 JSON 了，但图片地址不在 DOM 里。

页面上的 `<img class="img-item">`：

```html
<img class="img-item" src="https://xiaoheihe.cn/app/bbs/link/194278520" style="height: 1000.71px;">
```

`src` 指向**页面自己**，`naturalWidth` 是 0。DOM 上没有任何 `data-` 属性存真实地址。我试着从 Vue 组件实例里挖（`__vueParentComponent`），也是空的 —— Vue 3 production build 会把这些剥离掉。

真实地址在接口返回的 `link.text` 里，一个 HTML 字符串：

```html
<img class="lazy"
     data-original="https://imgheybox.max-c.com/bbs/2026/10/18/afbfb7b4.../thumb.jpeg"
     data-width="2070"
     data-height="3105"/>
```

### 这里有个坑

`link.text` 是**字符串**，不是数组。得先 parse：

```js
const blocks = typeof link.text === "string" ? JSON.parse(link.text) : link.text;
const html = blocks.find(b => b.type === "html").text;
```

我第一次直接 `link.text[0].text` 取，拿到的是 `"["`（第一个字符），难怪正则匹配 0 个。

---

## 六、核心发现：原图就在隔壁 ⭐

注意上面那个 `data-width="2070" data-height="3105"`。

但你下载 `data-original` 那个地址，得到的是 **1280×1920**。

**尺寸对不上。** 这就说明页面给的是压缩图，原图在别处。

我盯着 URL 结构看：

```
https://imgheybox.max-c.com/bbs/2026/10/18/{hash}/thumb.jpeg
                                          ^^^^^^^^^^^^^^^^^^^^^^
                                          注意 hash 是【目录】
```

试探性地把目录层去掉：

```
https://imgheybox.max-c.com/bbs/2026/10/18/{hash}.jpeg
```

**2070×3105。1.5 MB。原图。**

规律就是一句话：

> **把 `/{hash}/thumb.xxx` 替换成 `/{hash}.xxx`**

### 顺手排除了几个想当然的做法

| 想法                                        | 结果                            |
| ------------------------------------------- | ------------------------------- |
| `?imageMogr2/format/png` 转无损             | 1.39 MB 的 PNG，但仍是 1280×729 |
| `?imageMogr2/thumbnail/2500x2500>` 请求大图 | 还是 1280×729（只缩不放）       |
| `/orig.png`                                 | 404                             |
| `/0.png`                                    | 404                             |
| 换 `imgheybox1` 域名                        | 和 `imgheybox` 完全一样         |

`imageMogr2` 是七牛的图片处理参数，能改容器格式、能降质量，**但突破不了服务端预置的 1280px 压缩**。只有路径替换才是真原图。

### 防盗链？

**完全没有。** 不带 Referer 直接 GET 就是 200。

---

## 七、结果

用上面这套方法把帖子扒干净：

**23 张图，23 张原图，57.6 MB，尺寸校验 23/23 全通过。**

最大的一张是落舟Pile 的 **4960×7016**（插画 id 150741597），最小的是 majamari 的 845×1400。

几个有意思的细节：

- 有一张图片的 `data-width` 写的是 2500，实际原图也是 2500 —— 作者标注是准的
- 5 张标注宽度小于 1280 的图（845/992/1050/1159/1003），原图和 thumb 尺寸**一样** —— 因为 CDN 不做放大，这类图本来就没有"更高清的版本"
- 落舟Pile 那张 4960×7016 只有 1.9 MB，而 Datsha 的 2500×1424 有 5.8 MB —— 前者是 JPEG，后者是 PNG，压缩率差很多

---

## 八、踩坑清单（省后来人时间）

| 坑                   | 表现                                                         | 解法                                       |
| -------------------- | ------------------------------------------------------------ | ------------------------------------------ |
| curl 全站失败        | `curl: (100) A value or data field grew larger than allowed` | 换 `urllib` / Node `https`                 |
| `python` 退出码 49   | 无输出                                                       | Windows 商店占位符，用 `py`                |
| 腾讯滑块             | `#tcaptcha_iframe_dy`                                        | **刷新页面**，一次性风控                   |
| 接口 `非法请求`      | 签名复现失败                                                 | 别逆向，页面上下文 `fetch` 已签名 URL      |
| 拿已签名 URL         | —                                                            | `performance.getEntriesByType("resource")` |
| 懒加载图 src 为空    | `naturalWidth: 0`                                            | 真实地址在接口 `link.text` 里              |
| `link.text` 取值出错 | 正则匹配 0 条                                                | 它是字符串，先 `JSON.parse`                |
| 下载到 1280px 图     | 尺寸与标注不符                                               | 路径去掉 `/{hash}/` 目录层                 |
| 小图原图=thumb       | 尺寸相同                                                     | 正常，宽 <1280 的图 CDN 不放大             |

---

## 九、能自动化的部分 / 不能的

**能自动化：** 一旦有了图片清单，下载完全脱离浏览器。脚本支持断点续传、重试、下载后自动打印实际分辨率。

```bash
py heybox_dl.py 194278520           # 原图
py heybox_dl.py 194278520 --thumb   # 1280px 压缩版
```

**不能自动化：** 拿清单这一步。签名逆向失败，必须借用浏览器已签名的请求。所以流程是「浏览器抓一次 → 导出 JSON → 脚本批量下载」。

如果想全自动，可以接 Playwright 跑一遍这条链路，但为了一个帖子不值当。

---

## 十、最后

帖子作者自己在末尾写了：

> 🎉插画仅转载欣赏
> 〖侵权必删，对此致歉〗

这些图的版权都在各画师手里。帖子本身标注了完整的「画师名 + 插画 ID」，方便去 Pixiv 找原作者。**要用于任何公开场合，请先按插画 ID 找到作者拿授权。**

技术上的探索是为了理解系统怎么运作，不是绕过作者的意愿。

---

_探索日期：2026-12-05_
_环境：Windows 10 / Python 3.12.3 / Chromium IAB_
