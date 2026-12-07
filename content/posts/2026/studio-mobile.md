---
title: 手机上写稿：Studio 手机版
date: 2026-12-07
category: tech
tags: [教程, Studio, Android, 写作]
summary: 一个 70KB 的 Android App：没电脑也能写稿存手机，有网就能直接推 GitHub 让 Actions 自己上线。这篇讲双模式怎么分工、装包从哪来、GitHub 授权怎么点，以及你的令牌存在哪。
closing: 写作的地不应该由工具决定。地铁上写和书桌前写，应该是同一份稿。
tutorialGroup: 写作与发布
tutorialOrder: 3
---

电脑版 Studio（[上一篇](/posts/2026/studio-desktop)）有个前提：电脑得开着。手机版补的就是这个——**人在外面，电脑没开，照样写稿、照样能发**。

它不是网页套壳，是一个原生 Android 壳 + 打包在 APK 里的网页界面，装完离线也能用。

## 装包

电脑上一条命令：

```bash
node android/build-apk.mjs
```

产物在 `tmp/apk-out/studio-<版本>-debug.apk`，拷到手机安装（要允许「安装未知来源应用」）。完整说明在 `android/README.md`。

## 两种模式，各管一段

| 场景                 | 用什么                                                               |
| -------------------- | -------------------------------------------------------------------- |
| 外面，随便写写       | **离线模式**：稿件存 App 私有目录，预览、列表、导出 md 全可用        |
| 家里，和电脑一起干活 | **远程模式**：填电脑地址和令牌，读写仓库文件、Shiki 预览、构建全打通 |
| 外面，写完就想发     | 离线写完点**「直接推 GitHub」**：走 API 一次提交，Actions 照常上线   |

「直接推 GitHub」只推文章 `.md`（路径强制落在 `content/posts/`），图片、小说、漫画不在这条路上——几十 MB 的东西走 API 又慢又容易断，那种还是回家用 git push。

构建、重建索引、「提交并发布」这些要跑 npm 脚本的活，也必须连电脑——手机上没有 Node 环境，也不该有。

## GitHub 授权怎么点

「直接推 GitHub」需要一个授权。点应用里的「授权」，流程是：

1. 填一个 Client ID（GitHub OAuth App 的，在 `android/README.md` 里有申请步骤；只需要 ID，**不需要 Secret**）；
2. 应用给你一个 8 位码，浏览器打开 `github.com/login/device` 输进去；
3. 点授权，完成。

这是 GitHub 标准的设备授权流程（Device Flow），Python 类比：相当于 `requests-oauthlib` 的 device flow——你不用在手机小键盘上抄 40 位令牌，输 8 个字符就行。

**令牌存在哪**：只存在手机的 App 私有目录（SharedPreferences，且禁用了云备份）。不进仓库、不进 git、不上传任何服务器。换手机重装，重新授权一次即可。

## 离线写的稿怎么到家

两条路，随你：

- **直接推**：有网就行，稿子变成 GitHub 上一个正式提交，回家 `git pull` 同步；
- **导出 md**：存到手机「下载」，微信/QQ 传给电脑，放进 `content/posts/`。

## 改哪里 · 速查表

| 你想                   | 去动                                               |
| ---------------------- | -------------------------------------------------- |
| 改手机版界面           | `android/app/src/main/assets/www/app.js`（无框架） |
| 改原生壳/授权/存储     | `android/app/src/main/java/` 下的 Java 源码        |
| 出新版本               | `android/version.json` 的 `code` 加一再构建        |
| 发正式版（自签名）     | `STUDIO_STOREPASS=... node android/build-apk.mjs`  |
| 电脑端开手机可连的模式 | `STUDIO_LAN=1 npm run studio`（会打印令牌）        |

「写作与发布」组还剩图片和番剧两个专题组，都在后面的[课表](/tutorials)里。
