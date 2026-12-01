# 动漫年表 1995+ 补全进度

> 自动/半自动补全过程中的现场记录，防止会话中断后丢失上下文。

## 状态

- 当前阶段：按年份补全 1995+ 日本动画（只日漫、中文标题优先、简介复制中文原文，不截断）
- 最近更新：2026-12-01（本会话，持续推进中）

## 已完成

- 1997-1999：此前已补全并提交（见 git log）。
- 2000：AniList 按季抓取完成（129 条）；封面已优化为 WebP；Bangumi 映射 76 个，已抓取并回写。
  - `apply-bgm-year --year 2000`：`titleChanged 1, titleStillNotZh 37, summaryFilled 39, summaryEmpty 90, summaryRejectedJp 36`
  - 修复了 `tmp/apply-bgm-year.mjs` 的 changed-flag bug（先赋值再比较导致摘要未写盘），已重跑。
  - 重复标题消歧：`denshin-mamotte-shugogetten`→`传心 守护月天！`，`jojo-no-kimyou-na-bouken-2000`→`JOJO的奇妙冒险 (2000)`，`ojamajo-doremi-sharp`→`小魔女DoReMi ♯`。
  - `npm run anime:build` 通过；`npm run check` 全绿。

## 缺口（按最新派生 index）

- 1995-2027：所有年份均已有系统化 AniList/BGM 抓取与回写记录（1995:118, 1996:129, 1997:122, 1998:140, 1999:146, 2000:129, 2001:171, 2002:179, 2003:174, 2004:215, 2005:217, 2006:277, 2007:257, 2008:248, 2009:266, 2010:272, 2011:305, 2012:342, 2013:348, 2014:392, 2015:366, 2016:442, 2017:432, 2018:422, 2019:371, 2020:345, 2021:418, 2022:377, 2023:415, 2024:393, 2025:396, 2026:382, 2027:106）。
- 仍主要缺：空简介（全库 5937/9312 缺；`docs/reports/anime-summary-missing.*` 为权威清单），尤其 2025-2027 受 BGM 中文简介覆盖不足，多为日文被拒收；另有少量 titleStillNotZh/未命中 BGM 条目。
- 2012-2015 早先条目较多，但仍有较多空简介与个别非中文标题待回头清理。

## 进度记录

- 2001：抓取完成，build-items 新建 170，BGM 映射 106，apply 结果 titleChanged 122/titleStillNotZh 48/summaryFilled 60/summaryEmpty 111/summaryRejectedJp 46；消歧 `x-tv`→`X战记 (TV)`；anime:build OK。
- 2002：新建 179，BGM 映射 129，apply 结果 titleChanged 135/titleStillNotZh 44/summaryFilled 75/summaryEmpty 104/summaryRejectedJp 51；消歧 `tenshi-no-shippo-specials`→`天使的尾巴 Special`；anime:build OK。
- 2003：新建 173，BGM 映射 130，apply 结果 titleChanged 133/titleStillNotZh 40/summaryFilled 73/summaryEmpty 101/summaryRejectedJp 56；消歧 `green-green-ova`→`钟之音学园 OVA`；anime:build OK。
- 2004：新建 215，BGM 映射 164，apply 结果 titleChanged 170/titleStillNotZh 45/summaryFilled 97/summaryEmpty 118/summaryRejectedJp 60；消歧 `onegai-twins-ova`、`wind-a-breath-of-heart-2004`、`wolfs-rain-ova`；anime:build OK。
- 2005：新建 214，BGM 映射 163，apply 结果 titleChanged 161/titleStillNotZh 54/summaryFilled 103/summaryEmpty 114/summaryRejectedJp 56；消歧 `comic-party-revolution-ova`、`kidou-shinsengumi-moeyo-ken`→`机动新撰组 萌之剑 OVA`；anime:build OK。
- 2006：新建 270，BGM 映射 212，apply 结果 titleChanged 213/titleStillNotZh 57/summaryFilled 124/summaryEmpty 153/summaryRejectedJp 82；消歧 `gunparade-orchestra-ova`、`kujibiki-unbalance-tv`、`otogi-juushi-akazukin-ova`；anime:build OK。
- 2007：新建 251，BGM 映射 196，apply 结果 titleChanged 197/titleStillNotZh 55/summaryFilled 116/summaryEmpty 141/summaryRejectedJp 73；消歧 `school-days-tv`、`sky-girls-ova`、`tokimeki-memorial-only-love-tokimeki-no-yuuki`；anime:build OK。
- 2008：新建 244，BGM 映射 184，apply 结果 titleChanged 185/titleStillNotZh 59/summaryFilled 125/summaryEmpty 123/summaryRejectedJp 53；消歧 `candy-boy-side-story-for-archive`、`junjou-romantica-ova`、`kyou-no-go-no-ni-2008`；anime:build OK（曾遇到一次写文件 UNKNOWN，重试通过）。
- 2009：新建 260，BGM 映射 203，apply 结果 titleChanged 205/titleStillNotZh 56/summaryFilled 126/summaryEmpty 140/summaryRejectedJp 71；消歧 `fight-ippatsu-juuden-chan-ova`、`kiddy-girl-and-pilot`、`to-love-ru-ova`；anime:build OK。
- 2010：新建 262，BGM 映射 183，apply 结果 titleChanged 189/titleStillNotZh 73/summaryFilled 113/summaryEmpty 159/summaryRejectedJp 65；消歧 `break-blade-1-kakusei-no-toki`→`破刃之剑 觉醒之刻`、`chis-sweet-home-ova`、`kuruneko-season-2`、`moyashimon-cgi-anime`、`sora-no-otoshimono-ova`、`black-rock-shooter-ova`、`nurarihyon-no-mago-ova`；items 总数 4600；anime:build OK。
- 2011：抓取 394 条（滤掉 34 非日漫）→ 314 IP → 新建 294；封面 WebP 处理 294；BGM 映射 203（AniList 187 + 标题 16），未命中 102；apply 结果 titleChanged 203/titleStillNotZh 91/summaryFilled 121/summaryEmpty 184/summaryRejectedJp 78；消歧 `aa-megami-sama-2011`→`我的女神 OVA`、`amagami-ss-ova`、`chi-sui-maru-2nd-season`→`吸血丸 第二季`、`hakuouki-ova`、`hunter-hunter-2011`→`猎人 (2011)`、`mirai-nikki-ova`、`yondemasu-yo-azazel-san`→`恶魔阿萨谢尔在召唤你 OVA`；items 总数 4894；anime:build OK。
- 2016：抓取 526 条（滤掉 97 非日漫）→ 448 IP → 新建 430；封面 WebP 430；BGM 映射 348（AniList 329 + 标题 19），未命中 94；apply 结果 titleChanged 332/titleStillNotZh 99/summaryFilled 216/summaryEmpty 226/summaryRejectedJp 107；消歧 `baki-saikyou-shikeishuu-hen`→`刃牙 最凶死刑囚篇`、`berserk`→`剑风传奇 (2016)`、`bikini-warriors-ova`、`bonobono-2016`、`gakuen-handsome-the-animation`→`学园帅哥 剧场版`、`koukaku-no-pandora-ghost-urn`、`magi-sinbad-no-bouken-ova`、`saiki-kusuo-no-nan-ona`、`to-love-ru-darkness-2nd-ova`；items 总数 5324；anime:build OK。
- 2017：抓取 526 条中的 2017 季度全部（滤非日漫后）→ 新建 417；封面 WebP 417；BGM 映射 324（AniList 300 + 标题 24），未命中 108；apply 结果 titleChanged 304/titleStillNotZh 115/summaryFilled 180/summaryEmpty 252/summaryRejectedJp 102；消歧 `100-pascal-sensei-tv-short`、`duel-masters-2017`→`决斗大师 (2017)`、`kino-no-tabi-the-beautiful-world-the-animated-series`→`奇诺之旅 (2017)`、`little-witch-academia-tv`→`小魔女学园 (TV)`、`mahoujin-guru-guru-movie`→`咕噜咕噜魔法阵 剧场版`；items 总数 5741；anime:build OK。
- 2018：新建 407；封面 WebP 407；BGM 映射 337（AniList 318 + 标题 19），未命中 85；apply 结果 titleChanged 315/titleStillNotZh 92/summaryFilled 182/summaryEmpty 240/summaryRejectedJp 124；消歧 `baki`→`刃牙 (2018)`、`ongaku-shoujo-tv`→`音乐少女 (TV)`、`piano-no-mori-tv`→`钢琴之森 (TV)`；items 总数 6148；anime:build OK。
- 2019：新建 360；封面 WebP 360；BGM 映射 296（AniList 278 + 标题 18），未命中 75；apply 结果 titleChanged 276/titleStillNotZh 84/summaryFilled 138/summaryEmpty 233/summaryRejectedJp 132；消歧 `africa-no-salaryman-tv`→`非洲的动物上班族 (TV)`、`joshikausei`→`女子高中生 (2019)`、`joshikousei`→`女子高中生 (2006)`、`the-idolm-ster-sidem-wake-atte-mini-specials`；items 总数 6508；anime:build OK。
- 2020：新建 337；封面 WebP 337；BGM 映射 248（AniList 239 + 标题 9），未命中 97；apply 结果 titleChanged 230/titleStillNotZh 108/summaryFilled 117/summaryEmpty 228/summaryRejectedJp 118；消歧 `kyochuu-rettou-movie`→`巨虫列岛 剧场版`、`zo-zo-zo-zombie-kun-2020`→`佐佐桑比 (2020)`；items 总数 6845；anime:build OK。
- 2021：新建 414；封面 WebP 414；BGM 映射 299（AniList 293 + 标题 6），未命中 119；apply 结果 titleChanged 295/titleStillNotZh 119/summaryFilled 116/summaryEmpty 302/summaryRejectedJp 169；消歧 `hakuouki-ova-2021`→`薄樱鬼 (2021)`、`shaman-king-2021`→`通灵王 (2021)`；items 总数 7259；anime:build OK。
- 2022：新建 367；封面 WebP 367；BGM 映射 280（AniList 266 + 标题 14），未命中 97；apply 结果 titleChanged 278/titleStillNotZh 89/summaryFilled 120/summaryEmpty 257/summaryRejectedJp 149；消歧 `spriggan-ona`→`遗迹守护者 ONA`、`totsukuni-no-shoujo-2022`→`外之国的少女 (2022)`；items 总数 7626；anime:build OK。
- 2023：新建 410；封面 WebP 410；BGM 映射 313（AniList 307 + 标题 6），未命中 102；apply 结果 titleChanged 312/titleStillNotZh 98/summaryFilled 144/summaryEmpty 271/summaryRejectedJp 161；消歧 `aikatsu-10th-story-mirai-e-no-starway-2023`、`bakugan`→`爆丸 (2023)`、`zenryoku-usagi-2023`→`全力兔子 (2023)`；items 总数 8036；anime:build OK。
- 2024：新建 392；封面 WebP 392；BGM 映射 316（AniList 313 + 标题 3），未命中 77；apply 结果 titleChanged 308/titleStillNotZh 84/summaryFilled 102/summaryEmpty 291/summaryRejectedJp 207；消歧 `boukyaku-battery-tv`→`失忆投捕 (TV)`、`dokodemo-makibao`→`热斗小马 (2024)`、`eiyuu-kyoushitsu-ova`、`mecha-ude-tv`→`机械手臂 (TV)`、`tasuuketsu-judgement-assizes-the-original-animation`；items 总数 8428（anime:build 首次遇文件占用 UNKNOWN，重试通过）；anime:build OK。
- 2025：新建 396；封面 WebP 396；BGM 映射 309（AniList 308 + 标题 1），未命中 87；apply 结果 titleChanged 309/titleStillNotZh 87/summaryFilled 39/summaryEmpty 357/summaryRejectedJp 260；消歧 `jigoku-sensei-nube-2025`→`地狱老师 (2025)`；items 总数 8824；anime:build OK。
- 2026：新建 488（含 2027 季度，2027 条目 106 条无 BGM 匹配）；封面 WebP 488；BGM 映射 301（AniList 263 + 标题 38），未命中 81；apply 结果 titleChanged 293/titleStillNotZh 89/summaryFilled 4/summaryEmpty 378/summaryRejectedJp 294（2026 为未播完年份，BGM 简介几乎全为日文，中文简介几乎不可得）；消歧 `dandelion`→`蒲公英 (2026)`、`tanuki-to-kitsune-tv`→`小狸猫与小狐狸 (TV)`；items 总数 9312；anime:build OK。
- 缺失简介报告：见 `docs/reports/anime-summary-missing.*`；当前口径 5937 / 9312 条缺简介。

## 下一步

1. 回头清理 1995-2000 与 2012-2015 的空简介/非中文标题：优先用 BGM 已有但被拒收的日文条目找中文源（若无可靠中文原文则保持留空，记录原因）；titleStillNotZh 的按 `anime-title-source-manami.md` 与 BGM 中文名再补一轮。
2. 2025-2027 由于 BGM 中文简介覆盖率低，保留空简介并在缺失报告中可追踪；后续可在 BGM 中文简介补全后重跑 `apply-bgm-year.mjs`。
3. 每批完成后更新本文件与 `docs/reports/anime-summary-missing.*`，并按项目纪律跑 `npm run check`、更新 CHANGELOG、提交推送。
4. 前端待办（来自既有 todo）：NavDock FLIP 时序、FAB「更新」按钮偶发不跳 changelog、首屏加载慢/年表入口出现慢、全站页面/功能/设备检查。

## 注意事项

- 只收 `countryOfOrigin=JP`。
- 简介：复制现成中文原文，不自拟、不截断；含假名/汉字占比不达标的 BGM summary 要拒收留空。
- 标题：中文优先；无可靠中文名时保留原名但记录。
- 图片：封面统一 WebP，走 `optimize-covers.py`。
- check-assets 对 CREDITS.md 的 OG webp 只有提醒，不阻塞。
