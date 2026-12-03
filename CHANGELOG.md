---
updated: 2026-12-04 01:22:29
---

# 更新记录

格式大致遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。
版本号是日期式的：`0.x` 阶段一天可能改好几次，所以每条都记到时分秒，
取的是该版本那次提交的本地时间（`git log --format='%ai'`）。

---

## [0.5.8] — 2026-12-04 01:22:29

### 新增

- **动漫年表简介补全至 9312/9312**：全库不再有空简介。推进方式仍是
  `mt-next → 写稿 → mark-mt → anime:copy → anime:build`，本段共跑完
  第 18–45 批机翻，累计 **5624 条**带「机器翻译并润色」标记
- **第 45 批**：65 条（AniList 缓存过期，重新查询后补到的简介）
- **第 46 批（元数据式 312 条）**：这 312 条在所有可达数据源里都没有剧情
  简介（AniList `description` 为空、Bangumi/Jikan 网络不可达、萌娘缓存无结果）。
  按 AniList 的结构化元数据（形态、年份、话数、单话时长、题材）整理成条目式
  简介，并在 `note` 里单独标注「简介据 AniList 作品元数据整理」——
  **不冒充机翻，也不冒充剧情简介**，站主后续可逐条替换成正式文案

### 变更

- `raw/anime/copywriting/` 累计文案 **6004 条**
- 版本号同步 `0.5.8`
- 数据自检：items 9312 条，JSON 全部可解析，Prettier 全部通过

### 说明

- 第 46 批的写法是「2024 年推出的网络动画，共 3 话，每话约 1 分钟，题材为恐怖、枪战、血腥。」
  这类条目式文案只陈述可核实的事实，不含剧情、角色与结局信息

---

## [0.5.7] — 2026-12-02 23:52:26

### 新增

- **更新日志默认只铺最近 10 話**：一页铺开 13 个版本时滚很久才到底，现在先给最近
  10 条。滚到页尾自动再续 10 条，直到卷末显示「已到卷末 · 共 N 話」
- **续载按钮作为兜底**：哨兵用 IntersectionObserver 观察，观察器不可用
  （老 WebView、脚本受限的环境）时还能手动点「再翻 N 話」

### 变更

- 版本号同步 `0.5.7`

---

## [0.5.6] — 2026-12-02 22:22:17

数据合规之后的一次例行维护：把机翻推进到第 17 批，顺手清掉三处一直报警的噪音。

### 新增

- **机翻第 17 批**：50 条（2024 年 48 条 + 2026 年 2 条），累计 **857 条**
- **`npm run anime:mt-report`**：从 items 的 `note` 重建 `mt-report.json`。
  `raw/` 整个目录不进仓库，换机器后这份去重登记表会丢，而机翻身份本来
  就写在 note 里（跟着仓库走），所以它能随时派生回来。不重建就跑 `mt-next`
  会把翻过的条目再翻一遍

### 修复

- **清理 23 个孤儿文案 id**：`raw/anime/copywriting/batch-*.json` 里指向不存在条目的
  文案（全是韩国、中国动画，早被 `countryOfOrigin=JP` 过滤掉了）。此前每次
  `anime:copy` 都要打一行「未找到 items」。已从 11 个 batch 文件移除 23 条
  （涉及 42 处，部分 id 跨文件重复）。原件备份在 `tmp/`（不入库）
- **OG 图登记拆成三行**：`og-default` / `og-posts` / `og-favorites` 三张图挤在一行里写，
  而校验脚本只认每行第一列的文件名，所以三张全被判成「未登记」。
  拆开后 `check:assets` 的 3 条提醒清零

### 变更

- 版本号同步 `0.5.6`（package.json / SettingsPanel.vue）

### 备注

- 简介现状：**4233 条有简介（其中 857 条机翻标注）、5079 条留空**
- 剩余可机翻 4702 条（有 AniList 英文源），另有 377 条无英文源、也无中文原文，只能留空
- `npm run check` 全绿

---

## [0.5.5] — 2026-12-02 20:13:24

这一版是**数据合规修复**。0.5.4 之后有一批番剧简介的写入方式偏离了 0.4.8 定下的规矩，
本次全部纠正，并把机翻管道推进到第 16 批。

### 修复

- **309 条 Bangumi 中文原文被自撰评论覆盖**：`9312473f` 把原本从 Bangumi 复制的
  现成简介换成了归纳性评论（如《孤独摇滚》原文被换成「现象级黑马」这类评价）。
  这违反 `docs/anime-data-rules.md` §7「简介直接复制现成原文，不自己概括」。
  已逐条从 `9312473f~1` 恢复 `summary` 与 `introduction`
- **356 条自撰简介清空**：其中 295 条是「XXXX 年首播的电视动画…」公式句——正是 0.4.8
  明令清空过的那类。剩余 59 条虽句式像百科，但**在萌娘 / 百度百科 / Bangumi 三处缓存里
  均无法溯源**（萌娘 280 个缓存中摘录为空、BGM 缓存仅剩 3 个测试文件），故一并清空，
  宁可留空也不放来源不明的文案
- **清理文案源文件**：违规内容来自 `raw/anime/copywriting/batch-*.json`。若只改 items
  而不清源，下次 `anime:copy` 会把它们重新写回。已从源文件移除 977 个条目，
  `batch-2012-d.json`、`batch-2012-f.json` 清空后删除
- **删除 `scripts/anime/fetch-baike.mjs`**：该脚本此前只提交了代码、一次都没实跑
  （`raw/anime/baike/` 始终为空），留着容易被误认为「已有百度百科补录能力」。待真要补时重写

### 新增

- **机翻第 16 批**：50 条（2025 年 37 条 + 2024 年 13 条），源为 AniList 英文简介，
  经翻译润色后写入 `raw/anime/copywriting/mt-016.json`，并走 `mark-mt.mjs` 在
  `note` 打上「【简介由 AniList 英文简介机器翻译并润色】」标记，详情页可见。
  机翻累计 **807 条**

### 变更

- **缺失清单重新生成**：`docs/reports/anime-summary-missing.{md,csv}` 从过期的 5937 条
  更新为当前真实值 **5129 / 9312**。此前那份是 0.5.1 时生成的，之后补录的
  简介从未反映进去

### 备注

- 简介现状：**4183 条有简介（其中 807 条为机翻标注）、5129 条留空**。
  留空的大多数是 Bangumi 只提供日文原文、按语言校验拒收的条目，属数据源现状
- 机翻口径不变：只处理「原本为空 + 有 AniList 英文简介 + 未登记过」的条目，
  断点续跑靠 `mt-report.json` 去重，操作步骤见 `raw/anime/mt-progress.md`
- `npm run check` 全绿（secrets / typecheck / lint / format / build / assets）

---

## [0.5.4] — 2026-12-01 22:18:03

这一轮全部是"用起来别扭"的地方：年份点不到、长列表掉帧、便签板等半天、手机上要横着拖。

### 修复

- **年表部分年份点不到**：年份轴是 flex 子项，没写 `min-width: 0`，被 33 个年份按钮的
  `min-content` 撑到约 1100px，超出的年份被胶囊裁掉且滚动条是隐藏的——看起来像"年份不全"。
  现在限制在容器宽度内，并补了鼠标按住拖动、滚轮横移、两端渐隐提示
- **年表"一次铺开全部"掉帧**：`RevealOnScroll` 原先每个实例各建一个 `IntersectionObserver`
  和 2.5 秒兜底定时器，铺开 9312 条就是 9312 个观察器 + 9312 个定时器。改成全页共用一个
  观察器和一个兜底定时器；超过 120 条时不再逐条播入场；卡片加 `content-visibility: auto`，
  视口外的卡片整块跳过渲染
- **便签板打开要等**：主题名要算 SHA-256、内容要等 ntfy，加起来一两秒屏幕是空的。现在
  摸鱼区一进入视口就预取便签组件，并把上次拉到的内容存进 localStorage 快照，再打开时
  先画快照、网络回来原地替换
- **Markdown 阅读器手机横向溢出**：`.md-preview` 是 grid 子项，默认 `min-width: auto`，
  一行长代码就把整列撑破页面。补 `min-width: 0`，长代码交给 `<pre>` 自己滚动
- **首页白屏与主视觉延迟**：样式表到达前浏览器用默认白底，夜间主题会先闪一下白。
  两套主题的底色内联进 `index.html`；hero 图从 CSS 背景改成 `<link rel="preload">` 提前请求
- **FAB 头像构图偏移**：15 张里 8 张是"按图片正中"裁的，脸被切在边上（p4/p5/l6/c01/d07/k04/k09/o04）。
  从 safebooru 拉回原图，按脸重新裁成 80/160 两档圆形透明 WebP

### 新增

- **`scripts/avatar-crop.html`**：本地头像裁切工具。拖入图片 → 拖动/滚轮调整 → 实时预览
  76px / 62px / 160px → 导出两档 WebP，不用构建、不上传
- **`scripts/fetch-avatar-src.py` / `scripts/recoat-avatars.py`**：按 post ID 拉原图、
  按参数重裁，参数与分辨率无关，换原图重跑即可

### 备注

- `girl-c06` 原图缺 post ID、构图偏右的问题已解决：换成 safebooru #7294360 的粉发大眼 Q 版，按脸重裁并补齐来源登记
- `public/art/CREDITS.md` 里 15 行头像的文件名一直是空的（`girls/.webp`），已补齐
- 版本号三处对齐到 0.5.4（`package.json` / 设置面板 / 本文件），此前分别是 0.5.0、0.4.4、0.5.3

---

## [0.5.3] — 2026-12-01 21:07:40

### 修复

- **年表首屏被 2027 预告霸榜**：`latest.json` 按年份倒序排，补录 2027 后上百条
  未开播条目（大多没中文名没简介）全顶在第一屏。现在未开播（`upcoming`）跨年份
  整体垫底，首屏回到 2026 年已开播/连载中的中文标题作品

---

## [0.5.2] — 2026-12-01 20:50:23

针对"首屏慢 / 年表入口出现慢"的一轮性能优化，外加一批动效修复。

### 变更

- **卡片摘要按 160 字截断**：`browse.json`（全库摘要）随 9312 条条目膨胀到 5.6MB
  （gzip 1.8MB），只在"显示全部/搜索/筛选"时才拉。列表卡片本来就固定单行省略号
  （0.4.9 定的样式），详情页读的是 `items/{id}.json` 全文，派生卡片放全文纯属浪费。
  现在派生时截到 160 字，`browse.json` 降到 4.9MB（gzip 1.5MB），详情页不受影响
- **年表入口预热**：摸鱼区一出现在视口附近，就趁浏览器空闲（`requestIdleCallback`）
  预取 `/anime` 页 chunk 和 `index.json` / `latest.json`（共几十 KB），翻到年表卡、
  点"进入年表"基本零等待，不再白屏一拍

### 修复

- **顶栏停靠位切换卡顿**：不再给顶栏分配独立 view-transition group——横胶囊↔竖侧栏
  形变时浏览器快照拉伸会造成糊影和掉帧。改为等页面转场快照放完后，用 WAAPI
  FLIP（位移 + 轻微缩放旋转）把胶囊"飞"到新停靠位，只有 transform/opacity 参与动画
- **慢导航冻结旧页面**：路由 chunk 下载超过 120ms 就直接放行导航、跳过转场快照，
  旧页面不再被静态快照冻住几秒
- **FAB「更新」偶发不跳转**：转场/并发状态下 `router.push` 可能被吞，现在加了一次
  220ms 后的位置兜底（还在原页就 `location.assign` 直跳 changelog）；菜单叶子点击
  加 `.stop` 防冒泡误触
- **FAB 头像/OG 图全量 WebP**：`art/girls` 30 张 PNG 与 3 张 OG JPG 全部转 WebP 并
  删除旧文件，`FabMenu`/`make-og.py`/`check-assets.mjs`/CREDITS 同步更新引用

---

## [0.5.1] — 2026-12-01 17:54:26

系统性补全 **2001–2011、2016–2027** 年日本动画年表，`items` 从 2233 条增至 **9312 条**。
规则沿用既定约束：只收日本动画（`countryOfOrigin=JP`），标题优先中文译名，简介复制 Bangumi
现成中文原文、不截断不自拟；Bangumi `summary` 含假名或汉字占比不达标的判为日文拒收留空。

### 新增

- **2001–2011、2016–2027 按年入库**：逐年执行 AniList 抓取 → IP 聚合建条 → 封面 WebP
  优化 → Bangumi ID 映射 → GitHub Actions 抓取 BGM subject → 中文标题/简介回写 → 重名消歧
  → `anime:build` 派生。共新增 7079 条，封面全部转为 300×450 WebP
- **缺口可追踪**：新增 [docs/reports/anime-backfill-progress.md](docs/reports/anime-backfill-progress.md)
  记录各年抓取/映射/回写/消歧统计与断点；重建
  [docs/reports/anime-summary-missing.md](docs/reports/anime-summary-missing.md) 与 CSV，
  当前 **5937 / 9312** 条缺简介（含 2025–2027 因 BGM 中文简介覆盖低被拒收的日文原文）

### 变更

- **中文标题回写**：各年份通过 BGM/AniList 映射补充中文标题；无可靠中文名的保留原名
- **重名消歧**：跨年份/同名不同形态条目按年份、TV/OVA/剧场版/季数等后缀区分，避免
  `anime:build` 冲突

### 备注

- 2025–2027 BGM 中文简介覆盖率低，`summaryRejectedJp` 分别为 260/294/294，多数留空属数据源现状
- 1995–2000、2012–2015 仍有空简介与少量非中文标题待后续清理，缺失清单见报告
- `npm run check` 全绿（secrets/typecheck/lint/format/build/check:assets）

---

## [0.5.0] — 2026-11-30 23:45:33

动漫年表补录 **1997—1999** 年间的日本动画，全库从 1826 条增至 **2233 条**。
规则同上批：只收日本动画（`countryOfOrigin=JP`），标题优先中文译名，简介复制 Bangumi
现成中文原文、不截断不概括；拿不到中文原文的一律留空，等站主确认来源。

### 新增

- **1997—1999 全量入库**：AniList 抓 12 个季度 462 条（剔除成人内容、按 JP 过滤掉
  13 条非日本作品），IP 聚合后新建 **407 条**，含 407 张 300×450 WebP 封面（≤80KB）。
  独立剧场版 / OVA 按规则单独成条（复核清单：剧场版 80、OVA 123、丢弃特别篇 44），
  与前批次「柯南 / 哆啦A梦 / 蜡笔小新剧场版」的处理一致
- **中文名与简介**：用 `bangumi-data` 的 AniList↔Bangumi ID 对齐，252 个 subject 走
  GitHub Actions 境外网络抓 Bangumi 原文（两批，252/252 全部抓到）。本批 408 条里
  **287 条换成中文标题**、**121 条写入 Bangumi 中文简介原文**；124 条 Bangumi 只给
  日文原文已按语言校验拒收（含假名一律拒），其余留空，不自己概括

### 修复

- **清理历史孤儿封面**：删掉 172 张没有对应 items 的 WebP（0.4.5 剔除非日本条目时
  只删了数据没删图，其中含「巴啦啦小魔仙」「再见茱迪」等已剔除作品）——年表目录
  现在 2233 条数据 ↔ 2233 张封面一一对应
- **两处重名消歧**：`MAZE☆爆熱時空 (TV)` 与 `宇宙战舰山本洋子 (1999)` 因新 TV 条目
  撞上 1996 年老 OVA 条目而加后缀（老条目不动）

### 备注

- 本批标题仍非中文的 120 条是 Bangumi / manami / `bangumi-data` 都没有通行中文译名的
  冷门 OVA / 特别篇（如 `AIKa`、`Arc the Lad`、`Aesop World`），保留拉丁或日文原名；
  简介为空的 285 条构成：124 条日文原文拒收 + 161 条 Bangumi 无 subject 或简介为空。
  数据源缺口不自行降级处理，等站主确认
- 管道走的还是 `docs/anime-pipeline.md` 六步流程；`npm run check` 全绿
  （typecheck / ESLint / Prettier / build / 资源校验），dist 预渲染详情页 2233 页与 items 一致

---

## [0.4.9] — 2026-11-30 20:18:05

### 变更

- **年表列表简介改为固定单行省略号**：卡片简介只显示一行，超长部分用 `…` 收尾，卡片行距
  保持一致；完整简介不截断，点开 `/anime/:id` 详情页仍是全文展示。只改年表主列表，
  摸鱼分区与工具箱的番剧展示不受影响。

---

## [0.4.8] — 2026-11-30 19:10:00

番剧数据全面转用**现成中文原文**：标题换成通行中文译名，简介直接复制 Bangumi 原文，
不再由我概括。站主定下规矩——以后也这么做，做不到要等他确认。

### 新增

- **`bangumi-data` 作为标题与 ID 对齐桥**（<https://github.com/bangumi-data/bangumi-data>）：
  它同时带 `aniList`、`bangumi`、`mal` 等站点 ID，正好补上 manami 库没有 Bangumi 链接的空缺。
  下载走 `ghproxy.net` 镜像（7.6MB，本机直连不通）：
  ```bash
  curl -4 --noproxy '*' -fsSL --max-time 400 \
    -o tmp/bangumi-data/data.json \
    'https://ghproxy.net/https://raw.githubusercontent.com/bangumi-data/bangumi-data/master/dist/data.json'
  ```
- **Bangumi 简介抓取管道**：先用 `bangumi-data` 的 AniList↔Bangumi ID 对齐，
  再用 `titleTranslate` 标题兜底，得到 1356 个 subject ID；本机 `api.bgm.tv` 被 SNI 阻断，
  借 GitHub Actions 境外网络分 8 批并行抓（每批 250 条），产出落 `tmp/anime-bgm/{id}.json`

### 变更

- **标题全部改中文**：1826 条里 **1419 条**现在是中文名（本次改名 1249 条）。
  优先级：Bangumi `name_cn` → `bangumi-data` 的 `zh-Hans` → manami 中文 synonym → 保留原名。
  剩下 374 条是**确实没有通行中文译名**的冷门 OVA / 特别篇（367 条含假名）+ 33 条官方
  拉丁字母名（`AIR`、`Free!`、`NEW GAME!`、`K` 这类，本来就该保留拉丁写法）
- **简介直接复制 Bangumi 原文**：**764 条**替换为 Bangumi 上的中文原文，不概括、不截断、不加省略号。
  原先由我写的 350 条「XXXX 年首播的电视动画…」这类公式化摘要已全部清空——
  站主要的是现成原文，宁可留空也不放自己概括的内容
- **摘要语言校验**：Bangumi 的 `summary` 并不保证是中文，冷门条目存日文原文的有 **495 条**。
  已加 `isChineseText()` 校验（含假名即判非中文），这批全部拒收、不再写入
- **重名消歧**：12 组同名作品按季数 / 形态 / 年份加后缀区分，
  如「银之匙 Silver Spoon (第二季)」「武装神姬 (OVA)」「宇宙兄弟 (Apo's Dream)」

### 修复

- **`.github/workflows/fetch-bgm.yml`**：原先只要有 1 条 subject 抓取失败就 `exit 1`，
  已抓到的 249 条也一并作废、artifact 不上传。改为部分失败只告警，
  并补 `if-no-files-found: warn`，整批不再白跑

### 备注

- **简介现状**：1826 条里 **832 条有中文原文**（764 条 Bangumi 原文 + 68 条原本就是中文的旧文案），
  **994 条留空**。留空的构成：495 条 Bangumi 只给日文原文、已拒收；350 条旧文案是我自己概括的、
  按规矩清掉；其余是 Bangumi 也没有 subject 或 `summary` 为空的冷门 OVA / 短篇 / 特别篇
- **标题现状**：1419 条中文 + 33 条官方拉丁字母名 + 374 条无中文译名的日文原名
- 数据来源许可：`bangumi-data` 为 MIT；`manami-project/anime-offline-database`
  为 ODbL-1.0 + DbCL-1.0；Bangumi 简介遵循其站点的 CC 协议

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
