---
updated: 2026-11-30 14:30:00
---

# 更新记录

格式大致遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。
版本号是日期式的：`0.x` 阶段一天可能改好几次，所以每条都记到时分秒，
取的是该版本那次提交的本地时间（`git log --format='%ai'`）。

---

## [0.4.7] — 2026-11-30 14:30:00

修复两条数据管道的联网问题。下载工具放在**项目外**的工具箱
`C:\Users\jueding\Documents\anime-network-kit\`（双击 `一键下载.bat`，教程见其 `README.md`），
项目里只留经验文档与必需的 Actions workflow。

### 新增

- **项目外工具箱**：`netdoctor.mjs`（网络自检）、`fetch-manami.mjs`（manami 多链路下载）、
  `fetch-bgm.mjs`（Bangumi 双通道抓取）、`一键下载.bat`、`README.md`。
  所有请求带 `--noproxy '*'` 和 `-4`，**开不开 Steam++ 都能用**——
  Steam++ 会改系统代理（`127.0.0.1:26561`）和 hosts，这些脚本不依赖也不修改它们
- **`.github/workflows/fetch-bgm.yml`**：唯一留在项目里的网络相关文件，Bangumi 抓取的
  Actions 境外网络出口，必须留在 main 分支才能被 `workflow_dispatch` 触发

### 修复

- **GitHub 下载链路**：实测 `raw.githubusercontent.com` 与官方 release download 在本机被重置，
  工具箱脚本多链路回退（官方直连 → `ghproxy.net` → `gcore.jsdelivr.net`），已成功下载
  `anilist-minified.json`（1.6MB）与全量库（zst 5.8MB → 解压 59MB / 41537 条）。
  下载文件放 `tmp/anime-offline-database/`（之前对话指定），0.4.6 里「下载链路不通」的备注作废
- **Bangumi 抓取链路**：定位为本机 DNS 污染 + SNI 级阻断（换 Cloudflare 真实 IP 后 TLS 仍被 reset，
  换端口无效，公共代理要 key 或已失活），工具箱脚本先试本机直连（绕开系统代理/IPv6），
  不通则借 Actions 境外网络，简介原文落到 `tmp/anime-bgm/{id}.json`

### 变更

- `docs/anime-pipeline.md` §〇·五 / §〇·六 / §〇·七 更新网络环境说明，下载/抓取改指向项目外工具箱，
  路径改为 `tmp/`；第 6 步简介底稿来源加上 Bangumi 原文优先。
  0.4.7 初版曾把脚本放进 `scripts/anime/`，本次按站主「本对话文件不放项目目录」的要求移出。

---

## [0.4.6] — 2026-11-30 11:55:00

站主指定新的番剧中文名数据源：`manami-project/anime-offline-database`。本次先把下载方式、
对接流程和实测结果记进更新日志与管道手册；等下载链路通了，下次补中文名优先走这条管道。

### 新增

- **manami 离线库接入说明**（`docs/anime-pipeline.md` §〇·六）——下次补中文名的首选来源：
  - 库地址：<https://github.com/manami-project/anime-offline-database>，许可 ODbL-1.0 + DbCL-1.0，
    每周更新（2026-27 版 41537 条）；数据文件在 releases，不在仓库主分支
  - 下载：`curl -L -o raw/anime/manami/anilist-minified.json \
'https://github.com/manami-project/anime-offline-database/releases/download/2026-27/anilist-minified.json'`
    （约 2MB，够用；全量库 59MB / zst 6MB 按需下；`raw/` 不进仓库）
  - 用法：从每条记录的 `sources` 里取 `anilist.co/anime/{id}`，按 `anilistId` 对齐本站
    `items/{id}.json`（老条目在 `legacy.anilistId`），从 `synonyms` 里挑纯中文名（含汉字、
    不含假名/韩文/西里尔），只改 `title` 不改 id/year/ratings，跑 `prettierWrite` +
    `npm run anime:build`，命中数与改名清单记进 CHANGELOG
  - **限制**：这个库没有简介字段，中文简介仍要另找来源

### 修复

- 0.4.5 提交里混进 172 张已删条目的孤儿封面（删条目在前、转码在后导致清单漏掉），
  已全部清除，封面与条目现在严格一一对应（各 1826）

### 备注

- 本环境实测：`api.github.com` 可读 README / releases 元数据但很快触发 403 限流，
  `raw.githubusercontent.com` 与 release download 均超时不通（后者 302 跳到 API）。
  本次只通过 API 读到 README，确认字段结构与中文别名样例（Death Note → 「死亡笔记」）；
  下载链路通了以后按上面流程批量跑即可。

---

## [0.4.5] — 2026-11-30 10:42:00

2013—2015 年表入库 + 全库只留日本动画 + 一批交互与性能修正。

### 新增

- **2013—2015 年入库**：12 个季度 1557 条原始条目，IP 聚合后新建 1210 条；
  封面 1245 张转码为 300×450 WebP（≤80KB）
- **全库只收日本动画**：用 AniList 官方 `countryOfOrigin` 字段逐条核对 1998 条，
  剔除 172 条中国 / 韩国 / 台湾作品（含对应封面），全库 1826 条全部为日本动画；
  抓取与聚合脚本内置过滤，后续批次自动挡掉非日本条目
- **标题去罗马音**：1663 条罗马音标题改为作品官方名（日文汉字/假名或中文译名），
  其中 153 条采用 AniList 中文 synonym；`build-items.mjs` 现在会把 `anilistId` 写进新条目
- **评分表列表速览**：鼠标悬浮某部番超过 1.4 秒或点击封面，弹出小窗展示封面、评分、
  七维条、简介与收藏状态；触屏自动禁用
- **时间轴不再超屏**：年份轴按连续年份分段铺排，宽度自适应容器，不用再左右拖动
- **年表简介不截断**：卡片简介取消行数上限与省略号，移动端也恢复显示
- **右下角菜单直达更新日志**：常规扇叶新增「更新」，连点解锁的里模式扇叶重算位置避免重叠
- **FAB 萝莉头像重裁**：15 张徽章按脸部重新校准裁切坐标，覆盖生成 80/160px 两套 PNG

### 变更

- **动效共享帧循环**：光标光斑、自定义光标、指针临近感应原先各开一条 `requestAnimationFrame`，
  鼠标静止时也在空转；现在合并为一条共享调度，收敛即停帧，动画曲线与阻尼参数不变
- 年表卡片简介数据层仍沿用既有文案，前端不再做字数截断

### 修复

- AniList 抓取查询补上 `countryOfOrigin` 字段，旧缓存由一次性补查脚本回填
- 修正「幸运星」条目 legacy `anilistId` 错配导致的误判（封面 ID 1887 才是正版）

---

## [0.4.4] — 2026-11-29 23:11:39

年表浏览自由度：选定年份后能自己决定一次看多少条，不再被 40 条截断。

### 新增

- 年份 / 全部模式下工具行多出「显示 N 条」下拉：**40 / 100 / 200 / 全部**，切换即时重铺
- 底部出现「再显示 N 条」与「一次铺开剩余 X 条」按钮，不用反复点年份切换
- 年份轴「全部」按钮带上全库总数，状态行显示「最近 N 条 · 全库 X 部」

---
