---
title: 全站安全红线与性能排查清单（讲师总结篇）
date: 2026-12-24
category: tech
tags: [教程, 安全, 性能, 规范, 总结]
summary: 恭喜你走完从零建站到多仓动态剧场的完整课表！最后一课把整站最值钱的 7 条工程红线与上线前 60 秒自检清单交给你，照着守住它们，站点扩到 100 个功能也不会崩。
closing: 写功能一时爽，守住红线才能一直爽——工程质量是靠自动化门禁护出来的，不是靠记忆力。
tutorialGroup: 多仓托管与扩展
tutorialOrder: 3
---

到这里，你已经把「回声记录」从零基础骨架、设计系统、番剧档案馆、摸鱼 9 大模块、4K 音游、节奏地牢、双语动态剧场到 13 仓零成本自托管架构全部看透了。

最后一课不讲新功能，只交给你一份**价值千金的「工程红线与上线前自查清单」**——这也是资深工程师维护长期项目的核心习惯。

---

## 一、七条绝不越界的工程红线

| 红线                         | 为什么必须守住                                         | 如何自动化保障                                                                                                |
| ---------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| **1. 零密钥/隐私进仓库**     | 公开仓库一旦推上去，就算回滚也会留在 Git 历史里        | `npm run check:secrets` + `.githooks/pre-commit` 拦截 `.env`/Token/私钥，文档与日志不写本机用户名路径         |
| **2. 绝不硬编码颜色**        | 一旦散落 `#fff` / `#333`，换主题和暗场必破图           | 所有颜色定义在 `src/styles/tokens.css`，组件一律用 `var(--*)` + `color-mix()`                                 |
| **3. 绝不自动播音**          | 打开网页突然放音乐是最赶客的行为，且会被现代浏览器拦截 | 剧场、音游、BGM 全部默认静音，必须等用户主动点击声音开关才解码出声                                            |
| **4. 生产零第三方素材外链**  | 别人的图床/仓库随时会删库、限速或 403                  | 所有媒体资产先落盘 `E:\blog-assets\`，再托管到自有 `jiaonojue-assets` 组织                                    |
| **5. 首页主包严格瘦身**      | 首页加载慢一秒，访客就会直接关掉                       | PixiJS/Spine、PDF.js、音游、剧场全部用 `defineAsyncComponent` 或路由懒加载，首页 `index.js` 死守 ~130 KB gzip |
| **6. 高频动效只走 GPU 合成** | 动画写 `top`/`height`/`padding` 必然掉帧卡顿           | 只过渡 `transform` 与 `opacity`，滚动监听加 `passive: true` + `rAF` 节流，重容器加 `contain`                  |
| **7. 必须尊重「减少动效」**  | 照顾晕动症与低配设备访客                               | 全站所有动画接入 `motionEnabled` 与 `prefers-reduced-motion`                                                  |

---

## 二、每次大改上线前的 60 秒黄金检查流

在 PowerShell 终端按顺序跑完以下五道门禁，全绿再 `git push`：

```powershell
# 1. 重建内容索引（改了 content/ 或 CHANGELOG.md 时）
npm.cmd run content:index; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 2. 密钥扫描 + TypeScript 类型检查 + ESLint 零警告
npm.cmd run check:secrets; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm.cmd run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm.cmd run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 3. 生产构建验证（核对 index.js 体积没有意外暴涨）
npx.cmd vite build --outDir tmp/build-verify
Remove-Item -Recurse -Force tmp/build-verify
```

---

## 三、浏览器真机实测必看四项

代码编译通过不代表画面没问题。每次动 UI，务必在 `npm run dev` 下打开开发者工具核对：

1. **Console 面板**：0 个红色报错、0 个未捕获 Promise 异常；
2. **Network 面板**：0 个 `404 / 500` 失败请求，确认没有意外发出第三方陌生域名请求；
3. **双视口检查**：桌面宽屏（`1280×800`）+ 手机竖屏（`390×844`）各看一眼，确认无横向溢出、无底部对话框裁切、弹窗浮层不被横滑容器截断；
4. **隐私习惯小贴士**：日常写公开仓库如果不想露出个人 QQ/常用邮箱，可以把 Git 提交邮箱设为 GitHub 匿名邮箱 `你的用户名@users.noreply.github.com`。

---

## 四、全站架构一句话心法

> **内容写成纯文本（Markdown / JSON）→ 构建脚本负责校验与派生 → 大素材自动分片进自有静态仓 → 前端只按需懒加载 + 用设计令牌统一画皮 + 用 GPU 合成驱动交互。**

掌握了这条心法，你不仅看懂了这个站，更能用同一套方法论从零搭建出任何属于自己的二次元数字花园！
