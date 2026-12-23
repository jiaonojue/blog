---
title: 蔚蓝档案 Spine 4.2 全剧情剧场：PixiJS 懒加载与全量编译管道
date: 2026-12-24
category: tech
tags: [教程, 蔚蓝档案, Spine, PixiJS, Python]
summary: 在静态博客里完整复刻蔚蓝档案推剧情体验（481 篇章 · 3412 节全分类 + 5 槽位 Spine 4.2 骨骼动画 + 多分支选项 + 三轨音配），同时保持首页主包零增长！这篇是全站技术含金量最高的一课。
closing: 重型渲染引擎并不可怕，只要把它关进异步懒加载 chunk，首页永远轻如鸿毛。
tutorialGroup: 二次元动态剧场
tutorialOrder: 2
---

摸鱼分区第 9 页 **「蔚蓝档案」（`KivotosReader.vue` + `KivotosSpineStage.vue`）** 完整收录了全游 6 大分类共 **481 篇章 · 3,412 节**中日双语剧情（主线 25 卷、活动 62 篇、社团支线 26 篇、迷你 17 篇、275 位学生羁绊与特别剧情），并用真实 **PixiJS v7 + Spine 4.2** 在浏览器里实时渲染会呼吸、眨眼、换表情、冒情绪气泡的 5 槽位骨骼立绘。

---

## 一、整体数据与渲染架构

```text
[离线编译期 · Python 管道 scripts/kivotos/]
  21 张官服 ExcelDB 表 (359 MB)
     ↓ build-kivotos-data.py (XXH32 哈希对齐 + OpenCC 简繁与术语校准)
  E:\blog-assets\blog-kivotos\ (48.4 MB: index.json + tables.json + 3412 节 stories/*.json)
     ↓ sync-kivotos-assets.py (WebP 压缩 + Spine 4.2 + 音轨按 ≤640 MB 原子分仓)
  6 个自有仓库 + shards.json 动态寻址表

[浏览器运行时 · 严格按需懒加载]
  首页 index.js (130 KB gzip，完全不含 PixiJS！)
     ↓ 用户点进「蔚蓝档案」才异步加载
  KivotosReader.js (10 KB) + KivotosSpineStage.js (193 KB，含 PixiJS v7 + Spine 4.2)
     ↓ 按 shards.json 精准路由到 6 个 jiaonojue-assets.github.io 静态仓
```

---

## 二、离线编译器拆解（`build-kivotos-data.py`）

蔚蓝档案的官方剧本表（`ScenarioScriptExcel_0..3.json` 共 41.7 万行）藏着四个极易踩坑的官方格式规范，我们在编译器里全部精准还原：

1. **XXH32 哈希对齐**：官服 `script_kr` 里的角色名（如 `준코`、`유우카`）和情绪气泡（如 `[반응]`、`[땀]`）不是直接写 ID，而是用 **XXHash32 (seed=0)** 哈希后去查 `ScenarioCharacterNameExcel` 和 `ScenarioCharacterEmotionExcel`；
2. **有 `#` 和无 `#` 含义完全不同**：
   - 不带 `#`（`3;유우카;06;台词`）：角色在 3 号槽位登场、换 06 号表情并作为当前发言人；
   - 带 `#`（`#3;em;[?]` / `#3;h` / `#3;black` / `#3;m1` / `#3;hide`）：给 3 号槽位挂情绪气泡、切全息滤镜、切剪影、换槽位或退场；
3. **多分支选肢语法**：选项行以 `[s]` / `[ns]` 或多行 `[s1]...\n[s2]...` 呈现，选中 `[s2]` 后前端将状态机分支锁到 `activeBranchSg = 2`，后续跳过不匹配的 `sg` 分支行，走出不同对话；
4. **称呼占位符防重复**：官服文案普遍写作 `[USERNAME]老师` / `[USERNAME]先生`。如果默认称呼也填「老师」就会拼成「老师老师」——前端 `formatText()` 专门用前瞻正则 `(?=[老师|先生])` 处理，留空时优雅显示「老师 / 先生」，填自定义名字（如「夏莱」）时显示「夏莱老师」。

---

## 三、Spine 4.2 渲染引擎核心细节（`KivotosSpineStage.vue`）

这是全站最容易踩坑的图形学部分，我们把实战总结出的 **三条铁律** 直接交给你：

### 铁律 1：Spine 运行时主次版本必须严格对齐

蔚蓝档案 `.skel` 二进制头为 **`4.2.33`**。如果 npm 默认装到 `4.3.x`，`SkeletonBinary` 会直接解析失败！因此 `package.json` 必须精确锁死：

```json
"pixi.js": "^7.4.3",
"@esotericsoftware/spine-pixi-v7": "4.2.121"
```

### 铁律 2：高分屏必须用 `app.screen` 而不是 `app.renderer`

当 PixiJS 开启 `resolution: Math.min(devicePixelRatio, 2)` 时，`app.renderer.width` 是物理像素（2 倍大），而舞台坐标系是逻辑 CSS 像素（`app.screen.width`）。误用 `renderer.width` 会把角色直接甩出屏幕外！

### 铁律 3：按「光环顶端」锚定构图

蔚蓝档案角色骨骼原点 `(0, 0)` 在腰部、光环顶端在 Spine Y 轴正方向 `+1400 ~ +1550`。直接把 `spine.y` 放到底部会截掉头顶光环，正确公式是按 `topY = data.y + data.height` 从画布顶缘向下精确留白：

```ts
const topY = rawY + rawH > 200 ? rawY + rawH : rawH * 0.62
const topMargin = stageH * (isMobile ? 0.16 : isFullscreen ? 0.08 : 0.1)
const targetY = topMargin + topY * scale
```

再配合 **双轨道动画**（Track 0 循环 `Idle_01` 呼吸眨眼、Track 1 叠加独立表情动画 `01~99`）与说话人 `tint` 高亮/压暗，就获得了和游戏本体几乎一致的舞台表现。

---

## 四、改哪里 · 速查表

| 你想改什么                                          | 文件位置                                       |
| --------------------------------------------------- | ---------------------------------------------- |
| 剧场目录、双语对话、选项分支、透明度与 2 秒自动隐退 | `src/components/content/KivotosReader.vue`     |
| PixiJS v7 + Spine 4.2 五槽舞台、情绪气泡与光环构图  | `src/components/content/KivotosSpineStage.vue` |
| 三轨音频（BGM / 音效 / 305 条官方日配语音）         | `src/composables/useKivotosAudio.ts`           |
| 动态分片寻址（`shards.json`）                       | `src/composables/useKivotosLibrary.ts`         |
| 全量数据拉取、编译与自动分片脚本                    | `scripts/kivotos/`                             |
