---
title: 4K 全谱 BMS 音游引擎：谱面解析、同步变速与实时判定
date: 2026-12-24
category: tech
tags: [教程, BMS, 音游, Canvas, WebAudio]
summary: 把一个独立的 4K 下落式 BMS 音游整进静态博客，既要查谱预览、联网导出，又要 60fps 游玩与「音画同步慢速练习」。这篇带你读懂 BMS 谱面结构、Canvas 渲染循环与双仓音频托管。
closing: 音游的核心不是炫酷特效，而是「时间轴唯一真源」——所有音符位置都必须向音频时钟看齐。
tutorialGroup: 音游与节奏地牢
tutorialOrder: 1
---

摸鱼分区第 7 页 **「查谱」（`BmsViewer.vue`）** 是一个完整的 **4K 下落式 BMS 查谱与游玩工作台**。它不仅能秒速检索全谱库、预览高密度交互/纵连、一键导出 PNG 谱面图，还能直接在浏览器里打歌并支持 **0.5x～1.5x 音画同步变速**。

---

## 一、架构总览：为什么拆分「解析层 / 渲染层 / UI 层」？

```text
blog-data/bms/ (索引与谱面) + blog-audio-a/b/ (分片 MP3 音频)
        │
        ▼
[1] src/lib/bms/renderer.ts    纯 TS 谱面解析器（读小节/BPM/变速/长条 LN/SV）+ 静态导出渲染
        │
        ▼
[2] src/components/content/BmsViewer.vue
    ├── 左侧曲库检索 + 难度筛选 + 联网导出谱面图
    ├── 中央 60fps Canvas 实时游玩 / 查谱预览 + 右侧 Minimap 小地图
    └── Web Audio 同步变速引擎 + 判定统计（MARVELOUS / PERFECT / GREAT / GOOD / MISS）
```

---

## 二、BMS 谱面怎么变成屏幕上的下落音符？

Python 类比：`.bms` 文件本质上是一份按「小节号 + 轨道号」排列的文本事件表。解析器做三件事：

1. **提取元数据**：标题、曲师、初始 `#BPM`、难度、音频映射 `#WAVxx`；
2. **展开时间轴**：把每个小节的分数位置（例如第 12 小节的 `1/4` 处）按实时 BPM 换算成**精确毫秒时间戳 `timeMs`**（遇 `#BPMxx` 变速或 `#STOPxx` 停顿则分段积分）；
3. **归并 4 轨音符**：把单键（Tap）与长条（Long Note，记录 `startMs` + `endMs`）按时间排序，方便渲染器用二分查找只画当前视口内可见的几十个音符——哪怕一首曲子有 5,000 个键，每帧绘制也只需不到 1 毫秒。

---

## 三、核心难点：真「音画同步慢速」是怎么做的？

很多初学者做音游慢速时，只把音符下落速度（Scroll Speed）调慢，结果**音频还是原速、谱面密度反而挤成一团，根本看不清！**

真正的练谱慢速必须让 **音频流速与谱面时间轴一起按比例变慢**（例如 `0.75x`）：

```ts
// 1. HTMLAudioElement / Web Audio 同步降速，同时保持音调不跑偏
audio.playbackRate = playRate.value           // 0.5 ~ 1.5
audio.preservesPitch = true                   // 慢速不变低沉鬼畜声！

// 2. 音符 Y 坐标永远直接读 audio.currentTime（绝不自己累加 deltaTime！）
const songMs = audio.currentTime * 1000
const y = judgeLineY - (note.timeMs - songMs) * scrollPxPerMs
```

因为 `songMs` 直接以 `audio.currentTime` 为唯一真源：

- 降到 `0.7x` 时，音频变慢 30%，相邻音符的时间间隔自然拉宽，肉眼清晰看清复杂交互；
- 哪怕浏览器偶然卡顿一帧，音符下一帧也会自动贴回音频真实位置，**永远不会音画漂移**。

---

## 四、为什么音频要拆成 `blog-audio-a` 与 `blog-audio-b`？

整套 BMS 曲库的背景音频接近 1 GB，直接放进 `blog-data` 会撞到 GitHub 单仓体积红线。因此通过构建脚本 `scripts/build-bms-data.mjs` 按单仓 ≤ 500 MB 自动哈希分到两个自有仓库，在索引里记录每首歌的归属仓，前端动态拼出 `https://jiaonojue-assets.github.io/blog-audio-a/...`，主站零体积压力。

---

## 五、全屏与交互细节（实战踩过的坑）

- **全屏鼠标隐身**：早期全屏后找不到鼠标调速度/切歌，通过恢复全屏原生指针（`cursor: auto !important`）解决；
- **按键不抢全局快捷键**：4K 键位默认 `D / F / J / K`，游玩态阻止默认滚动并与 `MoyuZone` 的左右翻页隔离；
- **默认不自动播音**：打开查谱页绝不自动放歌，只有你主动点击播放/开始游玩才解码出声。

## 六、改哪里 · 速查表

| 你想改什么                             | 文件位置                               |
| -------------------------------------- | -------------------------------------- |
| 查谱台界面、游玩主循环、判定与变速控制 | `src/components/content/BmsViewer.vue` |
| BMS 文本解析、小节时间换算、谱面导出   | `src/lib/bms/renderer.ts`              |
| 曲库索引构建脚本                       | `scripts/build-bms-data.mjs`           |
| 远程音频分片仓配置                     | `src/data/site.config.ts`              |
