# 素材来源登记表

> **这个文件是干什么的**
>
> 站上每一张插画都必须在这里登记一行。`npm run content:index` 会读这张表生成
> 「素材来源」页（`/credits`）。如果某张图没登记，构建不会失败，但页面上就不会出现它——
> 所以换图之后记得回来加一行。
>
> **表格格式**：第一行必须是表头，列的顺序随意，但列名要一致：
>
> | 文件名 | 作品名 | 作者 | 出处 | 许可 | 获取日期 | 级别 | 备注 |
>
> **级别怎么填**
>
> - `A` —— 明确可商用/可自由使用（CC0、CC BY、明确授权）
> - `B` —— 需要署名（CC BY、CC BY-SA 等），已在「作者」列写明
> - `C` —— 来源为同人/官方图的二次传播，版权归属原权利方，仅个人非商业展示
>
> 本站目前所有插画均为 `C` 级：个人非商业展示，不提供转载或商用授权。
> 如你是权利方且不希望作品出现在这里，请通过仓库 Issues 联系下架。
>
> **关于动漫封面（`../images/anime/`）**：年表与评分表的封面来自 AniList 的作品条目，
> 0.4.0 起统一放在 `public/images/anime/`，文件名是作品的稳定英文 ID（例如
> `cowboy-bebop.webp`，即年表详情页 `/anime/cowboy-bebop`）。数量太多，逐个列行
> 会把这张表撑成一堵墙，所以合并成一行登记；每张图对应的 AniList 条目记录在
> `public/data/anime/items/*.json` 的 `legacy.anilistId` 字段里。

| 文件名 | 作品名 | 作者 | 出处 | 许可 | 获取日期 | 级别 | 备注 |
|---|---|---|---|---|---|---|---|
| `hero.webp` | 水彩田园山景 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7165236 | 仅个人展示 | 2026-11-25 | C | 原创风景插画，无人物 |
| `about.webp` | 树下读书 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=6671115 | 仅个人展示 | 2026-11-25 | C | 原创插画 |
| `posts/frieren.webp` | 芙莉莲 · 黄昏海岸 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7272265 | 仅个人展示 | 2026-11-25 | C | 同人插画 |
| `posts/yurucamp.webp` | 摇曳露营 · 富士山 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=2263721 | 仅个人展示 | 2026-11-25 | C | 官方宣传图二次传播 |
| `posts/mob.webp` | 灵能百分百 · 能量 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7276879 | 仅个人展示 | 2026-11-25 | C | 同人插画 |
| `posts/your-name.webp` | 你的名字 · 黄昏山顶 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=2528903 | 仅个人展示 | 2026-11-25 | C | 同人插画 |
| `posts/vue-ssg.webp` | 宿舍书桌 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=3671438 | 仅个人展示 | 2026-11-25 | C | 原创插画 |
| `favorites/frieren.webp` | 芙莉莲 · 花海 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7205300 | 仅个人展示 | 2026-11-25 | C | 同人插画，竖版 |
| `favorites/yurucamp.webp` | 摇曳露营 · 富士山 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=2263721 | 仅个人展示 | 2026-11-25 | C | 与文章封面同源 |
| `favorites/mob.webp` | 灵能百分百 · 双人 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=6061813 | 仅个人展示 | 2026-11-25 | C | 同人插画，竖版 |
| `favorites/your-name.webp` | 你的名字 · 双人 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=5293524 | 仅个人展示 | 2026-11-25 | C | 同人插画，竖版 |
| `favorites/stardew.webp` | 像素书房 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7334940 | 仅个人展示 | 2026-11-25 | C | 原创像素画，作者署名见画面 |
| `favorites/hollow-knight.webp` | 地下神殿 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=3929678 | 仅个人展示 | 2026-11-25 | C | 原创奇幻插画 |
| `../gallery/evening-train.webp` | 赛博夜景 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=5752919 | 仅个人展示 | 2026-11-25 | C | 原创场景插画 |
| `../gallery/convenience-store.webp` | 白昼街道 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=3703337 | 仅个人展示 | 2026-11-25 | C | 原创场景插画 |
| `../gallery/rainy-crossing.webp` | 粉樱几何 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=4384 | 仅个人展示 | 2026-11-25 | C | 原创插画 |
| `../gallery/summer-clouds.webp` | 云与夏空 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7250237 | 仅个人展示 | 2026-11-25 | C | 原创插画 |
| `../gallery/desk.webp` | 漂浮书桌 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=4133 | 仅个人展示 | 2026-11-25 | C | 原创插画 |
| `../gallery/night-lamp.webp` | 夜巷路灯 | 未标注 | https://safebooru.org/images/3562/573108398f535c48273f72315f8396cf5fbf0a0b.png | 仅个人展示 | 2026-11-25 | C | 原创场景插画 |
| `../gallery/seaside-dusk.webp` | 海边黄昏 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=3635505 | 仅个人展示 | 2026-11-25 | C | 原创风景插画 |
| `../gallery/window-afternoon.webp` | 走廊光影 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7250237 | 仅个人展示 | 2026-11-25 | C | 原创插画 |
| `favicon.svg` | 印章图标 | 本站自制 | — | 本站所有 | 2026-11-25 | A | 纯 SVG 手写，无外部素材 |
| `og-default.webp` | 分享卡片底图（默认） | 本站自制 | — | 本站所有 | 2026-11-25 | A | 用 hero.webp 加工而成，WebP 版 |
| `og-posts.webp` | 分享卡片底图（文章） | 本站自制 | — | 本站所有 | 2026-11-25 | A | 用 hero.webp 加工而成，WebP 版 |
| `og-favorites.webp` | 分享卡片底图（收藏） | 本站自制 | — | 本站所有 | 2026-11-25 | A | 用 hero.webp 加工而成，WebP 版 |
| `bg/bg-02.webp` | 草坡与云 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7338193 | 仅个人展示 | 2026-11-26 | C | 背景图，暖调草地 |
| `bg/bg-03.webp` | 秋日小屋 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7320516 | 仅个人展示 | 2026-11-26 | C | 背景图，秋色 |
| `bg/bg-04.webp` | 峡谷城堡 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7318491 | 仅个人展示 | 2026-11-26 | C | 背景图，暖橙奇幻 |
| `bg/bg-06.webp` | 绿荫凉亭 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7345566 | 仅个人展示 | 2026-11-26 | C | 背景图，明亮绿调 |
| `bg/bg-10.webp` | 夜里的木屋 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7298512 | 仅个人展示 | 2026-11-26 | C | 背景图，夜景暖灯 |
| `bg/bg-12.webp` | 月下城堡 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7282335 | 仅个人展示 | 2026-11-26 | C | 背景图，暗紫奇幻 |
| `bg/bg-15.webp` | 晴空天台 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7252723 | 仅个人展示 | 2026-11-26 | C | 背景图，蓝天都市 |
| `bg/bg-16.webp` | 暮色城市 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7252407 | 仅个人展示 | 2026-11-26 | C | 背景图，深蓝夜景 |
| `bg/bg-17.webp` | 湖畔秋林 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7320513 | 仅个人展示 | 2026-11-26 | C | 背景图，红叶倒影 |
| `bg/bg-19.webp` | 玻璃拱廊 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7295065 | 仅个人展示 | 2026-11-26 | C | 背景图，冷绿建筑 |
| `bg/bg-20.webp` | 层叠山丘 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7278664 | 仅个人展示 | 2026-11-26 | C | 背景图，清新绿 |
| `bg/bg-21.webp` | 海边白屋 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7290228 | 仅个人展示 | 2026-11-26 | C | 背景图，夏日海岸 |
| `bg/bg-24.webp` | 沿海公路 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7263845 | 仅个人展示 | 2026-11-26 | C | 背景图，晴空公路 |
| `bg/bg-25.webp` | 空教室 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7309803 | 仅个人展示 | 2026-11-26 | C | 背景图，夕照教室 |
| `bg/bg-26.webp` | 荒原落日 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7269808 | 仅个人展示 | 2026-11-26 | C | 背景图，暖橙黄昏 |
| `bg/bg-29.webp` | 积云 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7315583 | 仅个人展示 | 2026-11-26 | C | 背景图，极简天空 |
| `bg/bg-33.webp` | 猫耳房间 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7298553 | 仅个人展示 | 2026-11-26 | C | 背景图，室内暖调 |
| `bg/bg-34.webp` | 紫藤庭院 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7296704 | 仅个人展示 | 2026-11-26 | C | 背景图，紫粉色调 |
| `bg/bg-35.webp` | 林间石阶 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7260064 | 仅个人展示 | 2026-11-26 | C | 背景图，淡绿静谧 |
| `bg/bg-37.webp` | 湖与远山 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7252393 | 仅个人展示 | 2026-11-26 | C | 背景图，开阔天空 |
| `bg/bg-39.webp` | 紫色花田 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7269731 | 仅个人展示 | 2026-11-26 | C | 背景图，暮色花野 |
| `bg/bg-41.webp` | 雪山热气球 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7269698 | 仅个人展示 | 2026-11-26 | C | 背景图，粉调清晨 |
| `bg/bg-42.webp` | 拱桥夕照 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7269691 | 仅个人展示 | 2026-11-26 | C | 背景图，紫金黄昏 |
| `bg/bg-43.webp` | 天空之城 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7094129 | 仅个人展示 | 2026-11-26 | C | 背景图，蓝绿奇幻 |
| `girls/notes-desk.webp` | 房间里抱着兔子玩偶 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=3524891 | 仅个人展示 | 2026-11-28 | C | 便条板密钥门旁的插画，宽屏显示 |
| `girls/insert-01.webp` | 三人茶会 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=82301 | 仅个人展示 | 2026-11-28 | C | 首页「插画页」中挿之一 |
| `girls/insert-02.webp` | 出门前排好队 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=1322640 | 仅个人展示 | 2026-11-28 | C | 首页「插画页」中挿之二 |
| `girls/insert-03.webp` | 楼梯间的光 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=2370 | 仅个人展示 | 2026-11-28 | C | 首页「插画页」中挿之三 |
| `girls/insert-04.webp` | 放学路上 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=234631 | 仅个人展示 | 2026-11-28 | C | 首页「插画页」中挿之四 |
| `girls/insert-05.webp` | 烟花的那天 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=211263 | 仅个人展示 | 2026-11-28 | C | 首页「插画页」中挿之五 |
| `girls/insert-06.webp` | 夏天的猫 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=927 | 仅个人展示 | 2026-11-28 | C | 首页「插画页」中挿之六 |
| `girls/girl-p4.webp`（含 @2x） | 紫发小恶魔举叉牌 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7274361 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像之一，透明底 Q 版，2026-12-01 按脸重裁 |
| `girls/girl-p5.webp`（含 @2x） | 紫发小恶魔举白牌 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7274570 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像之二，透明底 Q 版，与 p4 同角色，2026-12-01 按脸重裁 |
| `girls/girl-l6.webp`（含 @2x） | 水手服小萝莉 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=6849187 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像之三，白底，2026-12-01 按脸重裁 |
| `girls/girl-k1.webp`（含 @2x） | 银发兽耳蓝裙 | karv | https://safebooru.org/index.php?page=post&s=view&id=6903234 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像，同画师成套 |
| `girls/girl-c01.webp`（含 @2x） | 白发蓝瞳睡衣 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7175355 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像，透明底，2026-12-01 按脸重裁 |
| `girls/girl-c06.webp`（含 @2x） | 粉发女仆 Q 版 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7294360 | 仅个人展示 | 2026-12-01 | C | FAB 菜单头像；旧图缺原图 ID 且构图偏右，2026-12-01 换成这张大眼 Q 版并重新裁切 |
| `girls/girl-c07.webp`（含 @2x） | 蓝发泳圈敬礼 | 未标注 | https://safebooru.org （safebooru 检索，post ID 未能回查） | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像；缺原图 ID |
| `girls/girl-d05.webp`（含 @2x） | 紫发闭眼害羞 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=3876791 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像 |
| `girls/girl-d07.webp`（含 @2x） | 金发红裙笑脸 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=6654709 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像，2026-12-01 按脸重裁 |
| `girls/girl-k04.webp`（含 @2x） | 黄帽粉围巾冬季 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=3537580 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像，2026-12-01 按脸重裁 |
| `girls/girl-k06.webp`（含 @2x） | 黑发双马尾泳装 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=153848 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像 |
| `girls/girl-k09.webp`（含 @2x） | 浴衣棉花糖夏日祭 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=5141927 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像，2026-12-01 按脸重裁 |
| `girls/girl-l02.webp`（含 @2x） | 金发麻花辫白花帽 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=2977020 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像，fate 系同人 |
| `girls/girl-o02.webp`（含 @2x） | 棕发双马尾粉帽 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7264158 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像 |
| `girls/girl-o04.webp`（含 @2x） | 棕发蓝裙害羞 | 未标注 | https://safebooru.org/index.php?page=post&s=view&id=7292885 | 仅个人展示 | 2026-11-29 | C | FAB 菜单头像，2026-12-01 按脸重裁 |
| ../images/anime/ 共 174 张 | 动漫年表封面合集 | 各作品版权方 | https://anilist.co | 仅个人展示 | 2026-11-26 | C | 年表 / 评分表 / 抽签 / 猜番共用；0.4.0 从 art/anime 迁入，文件名为作品稳定 ID，对应 AniList 条目见 items 的 legacy.anilistId |

---

## 怎么加一条

1. 把图片放进 `public/art/`（或 `public/art/posts/`、`public/gallery/`）
2. 在下面表格末尾加一行，`文件名` 列写**相对于 public 的路径**，不要带开头的 `/`
   - 例：`art/posts/新文章.webp`
3. 保存，然后跑 `npm run content:index`
4. 打开 `/credits` 页确认新的一行出现了

> 表头不要动。分隔行 `|---|---|` 那一行也不要动，脚本靠它区分表头和内容。
