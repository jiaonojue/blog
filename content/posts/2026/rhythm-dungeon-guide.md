---
title: 节奏地牢实战：无漂移时钟、严判防狂点与无尽地图生成
date: 2026-12-24
category: tech
tags: [教程, 节奏地牢, 游戏引擎, 算法]
summary: 把整站导航做成一款《节奏地牢》彩蛋小游戏（/rhythm），核心技术都在纯函数层 src/lib/rhythm/ 里。这篇拆解无漂移锚点时钟、严判防狂点锁定、回合敌人 AI 与无尽地图生成器。
closing: 先把游戏核心写成不碰 DOM 的纯函数，Vue 就只剩下「把状态画出来」这一件轻松事。
tutorialGroup: 音游与节奏地牢
tutorialOrder: 2
---

在全站任意搜索框输入 `lingjueding` 回车（或直接访问 `/rhythm`），就能进入本站隐藏彩蛋 **「节奏地牢」**。踩着节拍走格、撞上板块敌人击破后即可传送到对应页面，也能开启「纯玩」一路冲向无尽地牢。

这一篇是绝佳的 **「前端小游戏架构范本」**——它把所有逻辑拆成纯 TypeScript 模块放进 `src/lib/rhythm/`，页面组件 `src/pages/Rhythm.vue` 干净到极点。

---

## 一、模块分层：纯算法与界面彻底解耦

```text
src/lib/rhythm/           ← 纯逻辑层（0 Vue 依赖，Python 开发者秒懂）
├── clock.ts              ← 无漂移节拍时钟 + 严格卡拍判定 judgeInput()
├── audio.ts              ← Web Audio 合成器（零音频文件，实时合成鼓点/命中/脱拍声）
├── grid.ts               ← 移动意图 intentToMove()、碰撞与攻击判定
├── enemies.ts            ← 敌人跨拍移动 AI
├── floors.ts             ← 固定主题楼层定义
├── endless.ts            ← 无限随机地牢生成器（保证连通有解）
├── combo.ts / save.ts    ← 连击评级与 localStorage 存档
└── types.ts              ← 全局状态类型定义

src/pages/Rhythm.vue      ← 游戏主循环 + 键鼠交互
src/components/rhythm/    ← 纯展示层（RhythmBoard.vue / RhythmHud.vue / RhythmStandee.vue）
```

---

## 二、核心技术 1：为什么绝不能用 `setInterval` 做节拍器？

`setInterval(fn, 500)` 每隔几秒就会累积几毫秒事件循环误差，玩两分钟音画就彻底脱节。

`src/lib/rhythm/clock.ts` 采用 **「锚点 + 累计流逝时间」** 算法：

```ts
// 记录起点时刻 anchor，任意瞬间反推当前走到第几拍：
const total = paused ? elapsed : elapsed + (performance.now() - anchor)
const beatFloat = total / beatMs(currentBpm)
const nearestBeat = Math.round(beatFloat)
const offsetMs = Math.round((beatFloat - nearestBeat) * beatMs(currentBpm))
```

- **永不漂移**：不管运行 10 分钟还是 1 小时，拍点误差永远为 0；
- **无缝暂停**：按 `Esc` 冻结时把流逝时长存进 `elapsed`，恢复时重设 `anchor = performance.now()` 即可丝滑续拍；
- **换 BPM 不跳拍**：切换 90 / 120 / 150 BPM 时按当前已走拍数等比换算，连击不断。

---

## 三、核心技术 2：严判防狂点算法（`v0.22.1` 升级版）

早期版本允许脱拍照样移动，结果玩家狂按方向键也能通关，失去了节奏游戏的灵魂。升级后的严判包含 **四道防线**：

1. **屏蔽长按连发**：`onKeydown` 第一行检查 `if (e.repeat) return`，按住方向键不放绝不触发移动；
2. **自适应严格窗口**：`strictWin = Math.min(120, Math.round(beatMs * 0.24))`（120 BPM 时 ±120ms，150 BPM 时收窄至 ±96ms，确保相邻拍窗口绝不重叠）；
3. **每拍仅限一步**：记下 `lastActedBeat = judge.nearestBeat`，同一拍按第二次直接拦截并弹出 `每拍一步 · 别连按`；
4. **脱拍锁 + 狂点顺延惩罚**：
   - 偏早/偏晚脱拍直接 `return` **原地不动、不攻击、连击归零**，并锁定 `nearestBeat`；
   - 若距离上次脱拍不足 `0.7` 拍还在狂按，自动把锁顺延到 `nearestBeat + 1` 并弹出 `狂点锁定 · 停一拍`——彻底杜绝靠手速盲点撞中节拍！

---

## 四、核心技术 3：零重渲染的 60fps 节拍条

如果每帧把节拍进度 `phase (0~1)` 写进 Vue `ref`，页面每秒会触发 60 次虚拟 DOM diff！

`RhythmHud.vue` 暴露了一个 `setPhase(p)` 方法，主循环 `requestAnimationFrame` 直接把值写进 DOM 节点的 CSS 变量 `--p`，**每秒 60 帧零 Vue 重渲染**：

```ts
function setPhase(p: number): void {
  barEl.value?.style.setProperty('--p', p.toFixed(4))
}
```

---

## 五、改哪里 · 速查表

| 你想改什么                       | 文件位置                                                |
| -------------------------------- | ------------------------------------------------------- |
| 严判毫秒窗口、BPM 档位           | `src/lib/rhythm/clock.ts`                               |
| 狂点惩罚逻辑、键盘与鼠标点格交互 | `src/pages/Rhythm.vue`                                  |
| 顶栏节拍条、判定角标样式         | `src/components/rhythm/RhythmHud.vue`                   |
| 合成器鼓点与音效音色             | `src/lib/rhythm/audio.ts`                               |
| 手写楼层或无尽随机生成规则       | `src/lib/rhythm/floors.ts`、`src/lib/rhythm/endless.ts` |
