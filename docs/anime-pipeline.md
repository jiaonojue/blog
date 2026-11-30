# 动漫年表 · 数据管道手册（给未来的执行者）

> 这份文档回答一个问题：**当站主说「添加 xxxx 年到 xxxx 年的所有番剧」时，你该做什么。**
> 收录规则的裁决依据在 `docs/anime-data-rules.md`，这份文档只讲流程。
> 两份一起读。先读规则，再跑管道。第 0 节的「栏目定位」和「经验教训」必读——那是 0.4.0 实际踩坑换来的。

---

## 〇、栏目定位（先看这个，别再改错位置）

**年表是隐藏栏目，唯一的入口是首页摸鱼分区（`MoyuZone`）第四页的入口卡。**

- 它**不在** `navItems` 导航里（0.4.1 起已移除，站主明确要求"只可以从摸鱼分区进入"）——别手贱把它加回导航，哪怕是 `visible: false` 也不行（`visible: false` 会出现在设置面板里，等于半公开）
- 顶栏在摸鱼分区激活时显示的"年表"栏目按钮、FAB 里模式的"年表"扇叶，跳的都是摸鱼分区内部的年表页签，不是 `/anime` 路由——它们属于摸鱼分区体系，保留
- 详情页 `/anime/:id` 保留路由与 SSG 预渲染（搜索引擎或文章引用可以直接落到详情页），详情页的「回年表」按钮回到 `/anime`
- 摸鱼分区的五个栏目定义在 `src/composables/useMoyuZone.ts` 的 `MOYU_TABS`；入口卡组件是 `src/components/content/AnimeChronicleCard.vue`

## 〇·五、经验教训（0.4.0 实跑换来的，省你半小时排障）

0. **中文名优先试 manami 离线库**（站主 2026-11-30 指定，详见 §〇·六）：`manami-project/anime-offline-database` 的 `synonyms` 里中文别名比 AniList 自带的多得多。**下次补中文名先跑这条管道**，别再一上来就爬萌娘百科。
1. **数据源可达性**（2026-11-30 实测，链路修复后）：AniList GraphQL ✅ 通；GitHub release ✅ 通（走 `ghproxy.net` 镜像，见 §〇·六）；萌娘百科 `api.php` ✅ 通；`api.bgm.tv` ❌ 本机 SNI 阻断，走 GitHub Actions 境外网络（见 §〇·七）；`zh.wikipedia.org` ❌ 超时。**重试前先 curl 探测，别对着不可达的源白等**。
   - 萌娘百科 `api.php` 的搜索接口已返回 `Unauthorized API call`（匿名调用被封），网页搜索虽然 200 但误判严重；`raw.githubusercontent.com` 在本环境被重置（真实 IP 也握手失败）。
2. **限速器死锁**：`lib.mjs` 的 `RateLimiter` 里，**429 重试绝不能递归调用 `anilistQuery` 重新入队**——下一个槽位在等当前任务 settle，当前任务又在等重试结果，互相等待 → 事件循环清空 → Node 以 exit 13 无声退出。重试循环必须放在同一队列槽位内部（现在的实现已修正，改它之前想清楚）。
3. **顶层 await + fetch 必须带超时**：`AbortSignal.timeout(30_000)`。挂死的请求会拖住整个限速队列，进程以 exit 13 静默死亡，日志只有一行 `Detected unsettled top-level await`。
4. **`useSeo()` 不能在 Promise.then 里调**：它内部用 `useRoute()`/`useHead()`，异步上下文拿不到组件实例会抛错，被 catch 吞掉后页面显示"没有资料"（实际是 SEO 报错）。详情页这类"数据到了才有标题"的场景用响应式 `useHead`（见 `AnimeItem.vue` 的写法）。
5. **管道出口必须调 `prettierWrite()`**（`lib.mjs`）：`JSON.stringify` 会展开所有数组，而项目 Prettier 把短标量数组折成单行（`"aliases": ["Air"]`）。凡是重写 items/派生文件的脚本，出口统一调一次，否则 `npm run check` 的 format:check 会挂一长串 JSON。
6. **写文案时的三条铁律**（违反任何一条都会产出不能上线的文本）：
   - 绝不把「改编自XX？保守处理……更正：」式的犹豫文本写进产出文件——**作者名只写 100% 确定的**，其余一律「改编自同名漫画/轻小说/游戏」
   - **不写具名角色**（含 introduction；用「少年」「少女」「主角」）
   - 写完跑残留正则自查：`/保守|更正|？——|housing|改编from/`，命中即清理
7. **断点续传看 migration-report / report 文件**：迁移与抓取脚本都以"报告文件 + 已存在的产出文件"为跳过依据，重跑安全；但 `migrate-174.mjs` 这类一次性脚本重跑前先看它读哪些缓存。
8. **AniList 的 `seasonYear` 语义**：会把上年 12 月的番归进下一年 WINTER——按年聚合时用条目的 `startDate.year` 而不是查询参数，跨年冬季番才不会归错年。
9. **`Page` 分页硬上限 5000 条**：按年抓会撞墙，所以按季度抓（每季余量充足）。
10. **同 IP 多版本评分的坑**：底表里同一 IP 的两版可能各有一条评分（如凉宫 2006/2009）。规则是一个 IP 一条，但站主的评分是两条独立事实——**先分立建档、note 里互相标注，合并裁决留给站主**，别自作主张丢数据。
11. **验证顺序**：`npm run check` 全绿 → 起 dev/preview 用浏览器过一遍年表页/详情页/摸鱼分区入口卡 → 确认 dist 里 `dist/anime/{id}.html` 数量与 items 一致。SSG 预渲染的详情页 HTML 里只有骨架（数据是 onMounted fetch 的），grep 正文搜不到简介是**正常**的，水合后才有。
12. **文案批次之间是深合并**：`apply-copywriting.mjs` 对多个批次文件按字段深合并（0.4.2 起）——早期版本用 `Object.assign` 按「文件→整个条目」浅覆盖，导致「只有 introduction 的批次」把「带 summary 的批次」整个顶掉（表现为 introduction 全写入、summary 全空）。写新批次时不用再担心，但别删深合并逻辑。

---

## 〇·六、manami 离线库：批量补中文名（站主指定优先）

> 数据源：<https://github.com/manami-project/anime-offline-database>
> 许可：ODbL-1.0 + DbCL-1.0（用数据时在 CHANGELOG 里注明出处，别抹掉来源）。

### 这个库有什么、没什么

- **有**：每条动画的 `sources`（各家数据库 URL，含 `https://anilist.co/anime/{id}`）、`title`、`synonyms`（多语言别名，中文覆盖很全）、`tags`、`animeSeason`、`type`、`episodes`、`score`。
- **没有**：**简介**（description）。中文简介不要指望它，还要另找来源（见 §第 3 步）。
- 规模：2026-27 版 41537 条，每周更新；数据文件已从仓库移到 releases。

### 怎么下载

数据文件不在仓库主分支，在 releases（`latest` 永远指向最新版，也有 `2026-27` 这类周版本）。

**下载工具在项目外的工具箱里**：`C:\Users\jueding\Documents\anime-network-kit\`（双击 `一键下载.bat`
选 `[2]` / `[3]`，或命令行 `node fetch-manami.mjs` / `--full`）。那份脚本多链路自动回退
（官方直连 → `ghproxy.net` → `gcore.jsdelivr.net`），所有请求带 `--noproxy '*'` 和 `-4`，
**开不开 Steam++ 都能用**；详细教程见工具箱的 `README.md`。

**下载文件放在 `tmp/anime-offline-database/`**（站主 2026-11-30 指定，`tmp/` 已 gitignore，不进仓库）：

```
tmp/anime-offline-database/
  anilist-minified.json                        1.6MB，补中文名够用
  anime-offline-database-minified.json.zst     5.8MB 压缩包
  anime-offline-database-minified.json         60MB 解压后全量库（41537 条）
```

原始命令（网络好的机器直接跑）：

```bash
curl -L -o tmp/anime-offline-database/anilist-minified.json \
  'https://github.com/manami-project/anime-offline-database/releases/download/2026-27/anilist-minified.json'
curl -L -o tmp/anime-offline-database/anime-offline-database-minified.json.zst \
  'https://github.com/manami-project/anime-offline-database/releases/download/2026-27/anime-offline-database-minified.json.zst'
zstd -d tmp/anime-offline-database/anime-offline-database-minified.json.zst
```

README 与 schema 在 master 分支，可用 `gcore.jsdelivr.net` 或 `api.github.com` 读：

```bash
curl -L 'https://gcore.jsdelivr.net/gh/manami-project/anime-offline-database@master/README.md'
```

### 怎么对齐到本站数据

1. `anilist-minified.json` 的每条记录带 `sources`，从里面挑出 `anilist.co/anime/{id}` 的 ID。
2. 本站 `items/{id}.json` 已有 `anilistId`（老条目在 `legacy.anilistId`），按这个 ID 对齐——**不要用标题猜匹配**，会像萌娘网页搜索那样张冠李戴。
3. 从命中的 `synonyms` 里挑纯中文名：含汉字、且不含日文假名 / 韩文 / 西里尔字母；优先取最短的那个（通常是通行译名，如「死亡笔记」而不是「死亡筆記本」）。
4. 只写 `title`，**不改 `id` / `year` / `ratings`**；写完跑 `prettierWrite([ITEMS_DIR])` 和 `npm run anime:build`。
5. 命中率、改名清单写进 `CHANGELOG.md`——站主明确要求把「使用方法和过程」记在更新日志里。

### 实测记录（2026-11-30）

下载链路已修复并跑通：`npm run anime:manami` 经 `ghproxy.net` 成功下载
`anilist-minified.json`（1.6MB，deadEntries 193170 条）与全量库
`anime-offline-database-minified.json.zst`（5.8MB → 解压 59MB / 41537 条），数据完整可读。
（`synonyms` 里 Death Note → 「死亡笔记」/「死亡筆記本」样例已确认。）
此前 0.4.6 因链路不通改用 AniList 自带 synonyms 补的 153 条中文名，可用全量库复核覆盖。

---

## 〇·七、Bangumi 简介抓取：本机被 SNI 阻断，走 GitHub Actions

> 适用：站主要求「去 Bangumi 抓番剧简介原文」时。本机 `api.bgm.tv` 连不上，别再对着它 curl 白等。

### 为什么本机不行

- 本地 DNS 把 `api.bgm.tv` / `bgm.tv` 解析到随机假 IP（Facebook 段 `31.13.x.x` 等）；
- 用 DoH（`doh.pub`）查到真实 IP 是 Cloudflare 段（`104.26.8.23` 等），但用 `--resolve` 强制指定后
  TLS 握手仍被 reset —— **SNI 级阻断**，换 IP / 换端口（8443、2053…）都无效；
- 公共 CORS 代理要么要 key、要么已失活；本机注册表里记录的代理端口（`127.0.0.1:26561`）没有进程在监听。

### 抓取流程

**抓取工具在项目外的工具箱里**：`C:\Users\jueding\Documents\anime-network-kit\`（双击 `一键下载.bat`
选 `[4]`，或命令行 `node fetch-bgm.mjs --ids 2,1313`）。那份脚本双通道自动选择，
所有请求带 `--noproxy '*'`，开不开 Steam++ 都能用；详细教程见工具箱的 `README.md`。

抓下来的简介原文落在 `tmp/anime-bgm/{id}.json`（`tmp/` 已 gitignore）。

脚本逻辑：

1. 通道 A 本机直连（curl `--noproxy '*'` + `-4`，绕开 Steam++ 系统代理和 IPv6 污染，
   10s 超时）；网络环境正常时直接用，无需 Actions。
2. 本机不通则走通道 B：从 `git credential` 读 GitHub token（需 `workflow` scope），
   触发本仓库的 `.github/workflows/fetch-bgm.yml`，在 Actions 的境外网络里 curl Bangumi API。
3. 轮询运行完成，下载 `bgm-subjects` artifact 并解压到 `tmp/anime-bgm/`。
4. 输出只保留 `id / name / name_cn / summary / date / platform`，**summary 是简介原文**，
   文案管道按第 6 步规则复制（去掉剧透结尾、裁到规定字数）。

### 注意事项

- workflow 文件（`.github/workflows/fetch-bgm.yml`）必须留在 `main` 分支，GitHub API 才能通过
  `workflow_dispatch` 触发它——这是唯一必须留在项目里的网络相关文件；
- token 走 `git credential fill`（本机已配 credential manager），也可显式 `GITHUB_TOKEN=xxx`；
- `tmp/` 已 gitignore，抓下来的简介原文不进仓库；
- 单批别塞太多 ID（Actions 有运行时长限制），大批量分批跑。

---

## 一、架构速览（30 秒版）

```
唯一手写源                    派生文件（脚本生成，不要手改）
─────────────                ─────────────────────────────
public/data/anime/items/     → public/data/anime/index.json      年份轴
  {id}.json （一部作品）      → public/data/anime/latest.json    首屏 40 条
public/images/anime/         → public/data/anime/years/*.json   按年数据
  {id}.webp （300×450）      → public/data/anime/browse.json    全库卡片摘要
                             → public/data/anime.json           评分表底表
                             → public/data/anime-hints.json     猜番提示
                             → public/data/anime-aliases.json   别名表
```

派生命令是 `npm run anime:build`（已挂在 `npm run content:index` 里，build/dev 自动跑）。

---

## 二、标准作业流程：「添加 xxxx 年到 xxxx 年的所有番剧」

站主的这句话 = 按年份区间跑全量抓取并入库。完整流程六步，按顺序执行：

### 第 0 步：确认网络环境

两个数据源：

- **AniList GraphQL**（`graphql.anilist.co`）——列表、英文资料、封面 CDN，本环境已验证可达
- **萌娘百科 MediaWiki API**（`zh.moegirl.org.cn/api.php`）——中文名与中文摘要，已验证可达
- Bangumi（`api.bgm.tv`）本机不可达，但可走 GitHub Actions 境外网络（见 §〇·七）；中文维基在本环境不可达

### 第 1 步：抓 AniList 季度列表

```bash
npm run anime:fetch -- --from 1995 --to 1997
```

- 按季度分文件落盘 `raw/anime/anilist/{year}-{season}.json`，**断点续传**：已有文件跳过，删掉哪个文件就重抓哪个
- 限速约 85 请求/分钟（AniList 上限 90），撞 429 会自动按 Retry-After 退避
- 全量 1995—2027 约 2—4 小时机器时间，**用后台任务跑，别守着**
- 已剔除 adult 内容（fetch 时过滤）

### 第 2 步：补萌娘百科中文资料

```bash
npm run anime:zh -- --from 1995 --to 1997
```

- 按 AniList 的日文原名搜索萌娘，缓存到 `raw/anime/moegirl/{anilistId}.json`
- 缓存里保留**搜索结果前三名候选**，匹配错了不用重抓，直接改 items
- 同样可断点续传

### 第 3 步：IP 聚合并生成 items

```bash
npm run anime:items -- --from 1995 --to 1997
```

这一步做的事（裁决规则见 data-rules §1—§4）：

- 过滤 MUSIC/OTHER；SPECIAL 不单独建条
- IP 归并：续作/剧场版/OVA 按剥离续作标记后的归并键挂到最早年份
- 「只有剧场版的 IP」独立成条（规则允许收录）
- slug 冲突自动加年份后缀
- **已存在的 items 文件只补缺失字段，绝不覆盖人工写过的 summary/introduction/aliases**
- 封面下载原图到 `raw/anime/covers/`

### 第 4 步：封面转码

```bash
npm run anime:covers
```

- 原始 jpg/png → `public/images/anime/{id}.webp`，300×450 cover-fit，质量从 82 往下试直到 ≤80KB
- 依赖 Pillow（`py -m pip install pillow`），单张失败不拖垮整批

### 第 5 步：人工复核（重要，不能跳）

跑完看 `raw/anime/items-report.json`：

| 清单                   | 处理方式                                                  |
| ---------------------- | --------------------------------------------------------- |
| `moegirlLowConfidence` | 中文资料疑似匹配错：对照候选改 items 的 `title`/`summary` |
| `movieOrphan`          | 独立成条的剧场版：确认确实没有 TV 本篇（有就手工归并）    |
| `specialDropped`       | 被丢弃的特别篇：确认不属于任何已收 IP                     |
| `ovaOrphan`            | 独立成条的 OVA：同剧场版处理                              |

手工归并方法：把要并入的条目的信息写进主条目的 `note`，删除多余文件，重跑 build。

### 第 6 步：补文案 + 派生

```bash
# 文案文件放 raw/anime/copywriting/{batch}.json，形状：
# { "作品id": { "summary": "40—80字", "introduction": "150—300字" } }
npm run anime:copy
npm run anime:build
npm run check        # typecheck + lint + format + build + assets 全过才算完
```

**简介怎么写（2026-11-29 站主最新指示）：优先直接复制 Bangumi / 萌娘百科的简介原文，不用逐条自己概括。**

- 底稿来源优先级：① `raw/anime/bgm/{id}.json` 的 `summary`（§〇·七 抓的 Bangumi 简介原文，首选）；
  ② `raw/anime/moegirl/{anilistId}.json` 的 `chosen.extract`（第 2 步已抓好）；
  ③ 都没有时用 AniList 的 `description`（英文）或其他能找到的公开简介
- 直接复制时仍需做最低限度清理：去掉明显剧透结尾、把不匹配的字长裁到 summary 40—80 字 /
  introduction 150—300 字范围；静默去掉「本节内容需随剧情更新」一类编辑提示
- 0.4.0 已完成的 174 条是人工审定的，**不要回炉**；本流程适用于后续批次（含 1995—1996 试入库）
- 说明：萌娘文字按 CC BY-NC-SA 使用，若未来要严格合规，再逐条补来源署名；站主已明确接受当前复制流程

文案规范（data-rules §7）：

- summary 40—80 字，introduction 150—300 字
- **不写具名角色**（用「少年」「少女」「主角」），不剧透结局
- 作者名只写 100% 确定的，其余一律「改编自同名漫画/轻小说/游戏」
- summary 直接用，introduction 详情页用；详情页 introduction 为空时显示优雅降级文案
- 2027 及未来日期的作品 `status: "upcoming"`，页面自动显示「待播」徽章

---

## 三、其他常用操作

### 评分表的「主数据补丁」

评分表底部「导出主数据补丁」下载的 `anime-patch.json`：

```bash
# 1. 文件放进 raw/anime/anime-patch.json
npm run anime:patch    # 2. 合并：改分写回 ratings；本地新增查 AniList 建条目
npm run anime:build    # 3. 派生
```

`anime.json` 是派生文件——**永远不要手改它**，改分改简介都去 `items/{id}.json`。

### 单条作品的手工修正

```bash
# 改任何一条：直接编辑 public/data/anime/items/{id}.json，然后
npm run anime:build
```

id 永不改（它是封面文件名、详情路由、文章引用的唯一锚）。
改 `title` 会同步评分表的 `name`——**marks 叠加层以 name 为键，改名等于丢本地标记**，想清楚再改。

### 数据校验

`build-anime-data.mjs` 自带校验：id 重复、title 重复、缺 year、cover 路径不合规范都会在派生时直接报错。
「title 重复」通常意味着同 IP 拆了两条——按 data-rules §1 合并。

---

## 四、历史记录

- **2026-11-29（v0.4.1）**：站主明确年表为隐藏栏目——从 `navItems` 移除「动漫年表」，唯一入口回到摸鱼分区入口卡；本手册新增「栏目定位」与「经验教训」两节；简介流程最初写为「萌娘底稿改写」，同日站主改为「优先直接复制 Bangumi / 萌娘简介」，以本手册第 6 步为准。
- **2026-11-29（v0.4.0）**：评分表 174 条全部迁移进 items（AniList 挂资料 + 封面改名复制 + 手工修复 4 条搜索失败条目），文案 174 条补齐。旧 `/art/anime/` 目录已删除，封面统一 `/images/anime/{id}.webp`。迁移的一次性脚本在 `scripts/anime/migrate-174.mjs`，收尾脚本在 `tmp/fix-migration.mjs`（留档备查）。
- 已知遗留：底表「凉宫春日的忧郁 2006/2009」两条是同一 IP 的两版评分，暂分立建档（互相的 `note` 里有说明），合并时评分归属由站主裁决。
