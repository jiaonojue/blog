/**
 * 站点配置 —— 你想改站名、昵称、网址，只需要改这个文件。
 *
 * 【改仓库名怎么办】
 *   1. 把下面 base 改成 '/新仓库名/'
 *   2. 把 vite.config.ts 里的 BASE 改成同样的值
 *   两项必须一致，否则整站白屏。
 */

export const site = {
  /** 站点名，显示在浏览器标签、页脚、文章标题后面 */
  title: '回声记录',
  /** 你的昵称，显示在页脚「© 2026 xxx」和关于页 */
  handle: 'jiaonojue',
  /** 一句话介绍，首页大标题下面会做打字机效果 */
  tagline: '看番、写码、随手记一点什么',

  /** SEO 描述，80 字以内，会出现在搜索结果和分享卡片里 */
  description: '一个写番剧感想、技术备忘与生活随笔的个人博客。',

  /** 站点网址，末尾带斜杠。部署到 GitHub Pages 后改成真实地址 */
  url: 'https://jiaonojue.github.io',
  /** 子路径前缀，必须以 / 开头和结尾 */
  base: '/blog/',

  /** 建站年份，用于页脚版权 */
  since: 2026,

  /** 页脚那句诗 / 彩蛋文案 */
  footerNote: '慢一点也没关系，路还长。',

  /** 素材下架通道：权利方看到自己的图想让我撤，从这里联系 */
  issuesUrl: 'https://github.com/jiaonojue/blog/issues',

  /**
   * 数据仓库 —— 番剧数据、封面、小说这些大文件住在另一个仓库里，
   * 主仓库只放网页本身（不然 1GB 的 Pages 上限迟早撑爆）。
   *
   * 【网址怎么来的】
   *   数据仓库 jiaonojue/blog-data 也开了 GitHub Pages，
   *   网址 = 主域名 + 仓库名。末尾不要带斜杠，代码里统一拼。
   *
   * 【enabled 是搬家总开关】
   *   true  = /data/anime*、/images/anime/、/novels/ 从数据仓库加载；
   *   false = 全部回落主站自己的 public/ 目录（搬家前的老样子）。
   *   数据仓库哪天抽风，把 enabled 改成 false 提交一次就能回退。
   */
  dataRepo: {
    enabled: true,
    url: 'https://jiaonojue-assets.github.io/blog-data',
  },

  /**
   * 4K BMS 查谱音频双仓分片（方案 A1）。
   *
   * 【为什么拆成两个独立音频仓】
   *   536 首原版 .ogg 合计约 981 MB，塞进主站或 blog-data 会突破 GitHub Pages
   *   1 GB 软上限。按字节均分成 blog-audio-a（268 首 / ~490 MB）与
   *   blog-audio-b（268 首 / ~490 MB），谱面本身的 30 个分片（~10 MB）仍住 blog-data。
   *   即使还没推音频仓，页面内也支持「挂音频目录」离线零延迟直读本机 audio/。
   */
  bmsAudio: {
    enabled: true,
    shards: {
      a: 'https://jiaonojue-assets.github.io/blog-audio-a/audio',
      b: 'https://jiaonojue-assets.github.io/blog-audio-b/audio',
    },
  },

  /**
   * 明日方舟中日双语剧情文库与 AVG 剧场自有资源仓群（零字节占用主站与 blog-data 仓库）：
   *   · url      : 89 卷双语结构化 JSON + 本地兜底插画/立绘（jiaonojue-assets/blog-terra）
   *   · bgUrl    : 900 张官方场景背景 + 1,253 张全屏 CG WebP（jiaonojue-assets/blog-terra-bg）
   *   · chUrl    : 7,761 张官方角色透明差分立绘 WebP（jiaonojue-assets/blog-terra-ch）
   *   · audioUrl : 1,931 条官服 BGM 与剧情音效/环境音 MP3（jiaonojue-assets/blog-terra-audio）
   */
  terra: {
    enabled: true,
    url: 'https://jiaonojue-assets.github.io/blog-terra',
    bgUrl: 'https://jiaonojue-assets.github.io/blog-terra-bg',
    chUrl: 'https://jiaonojue-assets.github.io/blog-terra-ch',
    audioUrl: 'https://jiaonojue-assets.github.io/blog-terra-audio',
  },

  /**
   * 蔚蓝档案全剧情 Spine 2D 动态剧场自有资源仓群（主线 + 活动 + 社团支线 + 迷你 + 学生羁绊）：
   *   · url     : 索引、映射表、分片路由表 shards.json 与全部剧情脚本（jiaonojue-assets/blog-kivotos）
   *   · orgBase : 分片素材仓根域名（自动按 shards.json 路由至 blog-kivotos-bg / spine-* / audio-*）
   */
  kivotos: {
    enabled: true,
    url: 'https://jiaonojue-assets.github.io/blog-kivotos',
    orgBase: 'https://jiaonojue-assets.github.io',
  },

  /**
   * 摸鱼区日语学习系统离线标注与词典分片自有仓库（0 字节进主站）：
   *   · 开发期自动优先走 Vite 中间件 /__dev_jp__/ 直读 E:\blog-assets\blog-jp
   *   · 生产环境按需懒加载分片（逐节分词/振假名/文节/语法 + 256 词典分片 + 词书）
   */
  jp: {
    enabled: true,
    url: 'https://jiaonojue-assets.github.io/blog-jp',
  },

  /**
   * 功能开关。
   * 这是"默认值"，访客还能在设置面板里自己改（主题、动效那些）。
   * 想让某项彻底消失，就把对应组件从页面里删掉。
   */
  features: {
    /** 关于页插画 + 站主对话气泡 */
    aboutIllustration: true,
    /** 自定义光标（小圆点 + 跟随环） */
    customCursor: true,
    /** 首页花瓣粒子 */
    petals: false,
    /** 站内搜索（Pagefind） */
    search: true,
  },
} as const

/** 导航里所有可用的页面。visible 为 false 的默认隐藏，访客可在设置里勾出来 */
export const navItems = [
  { key: 'home', label: '首页', path: '/', visible: true },
  { key: 'posts', label: '文章', path: '/posts', visible: true },
  { key: 'favorites', label: '收藏', path: '/favorites', visible: true },
  { key: 'gallery', label: '相册', path: '/gallery', visible: true },
  { key: 'about', label: '关于', path: '/about', visible: true },
  { key: 'tools', label: '工具箱', path: '/tools', visible: false },
  { key: 'tutorials', label: '建站教程', path: '/tutorials', visible: false },
  { key: 'now', label: 'Now', path: '/now', visible: false },
  { key: 'credits', label: '素材来源', path: '/credits', visible: false },
] as const

export type NavItem = (typeof navItems)[number]
export type NavKey = NavItem['key']

/**
 * 右下角 FAB「板块」面板里的全部入口。
 *
 * 【以后加了新页面 / 新板块，改这里】
 *   group 决定它落在哪一栏；path + hash 决定跳转位置；
 *   moyuTab 是摸鱼分区的页签下标（0 读本 / 1 抽签 / 2 猜番 / 3 年表 / 4 便条 / 5 漫画 / 6 查谱）。
 *   icon 用字符串，FabMenu 里有一张图标映射表——这里不 import 组件，
 *   配置文件保持纯数据。
 *
 * 【为什么不复用 navItems】
 *   navItems 是顶栏的 5 个主页面，且带"访客可隐藏"开关；
 *   板块面板要的是"全站所有能去的地方"，包括首页内部锚点和附录页签。
 *   两者职责不同，硬合并会让顶栏的显隐逻辑污染面板。
 */
export interface SiteSection {
  key: string
  label: string
  group: '首页' | '附录' | '页面'
  path: string
  hash?: string
  moyuTab?: number
  icon: string
}

export const siteSections: readonly SiteSection[] = [
  { key: 'top', label: '首页顶部', group: '首页', path: '/', hash: 'top', icon: 'home' },
  {
    key: 'latest',
    label: '最近在写',
    group: '首页',
    path: '/',
    hash: 'latest',
    icon: 'pen',
  },
  {
    key: 'recent-watch',
    label: '最近在看',
    group: '首页',
    path: '/',
    hash: 'recent-watch',
    icon: 'star',
  },
  {
    key: 'gallery-strip',
    label: '相册条带',
    group: '首页',
    path: '/',
    hash: 'gallery-strip',
    icon: 'image',
  },
  {
    key: 'inserts',
    label: '插画页',
    group: '首页',
    path: '/',
    hash: 'inserts',
    icon: 'sparkles',
  },
  {
    key: 'contents',
    label: '目次',
    group: '首页',
    path: '/',
    hash: 'contents',
    icon: 'list',
  },
  {
    key: 'stats',
    label: '一册数据',
    group: '首页',
    path: '/',
    hash: 'stats',
    icon: 'chart',
  },
  {
    key: 'epilogue',
    label: '卷末四格',
    group: '首页',
    path: '/',
    hash: 'epilogue',
    icon: 'book',
  },
  {
    key: 'moyu',
    label: '摸鱼附录',
    group: '首页',
    path: '/',
    hash: 'moyu',
    icon: 'game',
  },
  { key: 'novel', label: '读本', group: '附录', path: '/', hash: 'moyu', moyuTab: 0, icon: 'book' },
  {
    key: 'gacha',
    label: '抽签',
    group: '附录',
    path: '/',
    hash: 'moyu',
    moyuTab: 1,
    icon: 'dice',
  },
  {
    key: 'quiz',
    label: '猜番',
    group: '附录',
    path: '/',
    hash: 'moyu',
    moyuTab: 2,
    icon: 'game',
  },
  {
    key: 'chronicle-tab',
    label: '年表',
    group: '附录',
    path: '/',
    hash: 'moyu',
    moyuTab: 3,
    icon: 'calendar',
  },
  {
    key: 'notes',
    label: '便条',
    group: '附录',
    path: '/',
    hash: 'moyu',
    moyuTab: 4,
    icon: 'note',
  },
  {
    key: 'manga',
    label: '漫画',
    group: '附录',
    path: '/',
    hash: 'moyu',
    moyuTab: 5,
    icon: 'manga',
  },
  {
    key: 'bms',
    label: '查谱',
    group: '附录',
    path: '/',
    hash: 'moyu',
    moyuTab: 6,
    icon: 'music',
  },
  {
    key: 'arknights',
    label: '明日方舟',
    group: '附录',
    path: '/',
    hash: 'moyu',
    moyuTab: 7,
    icon: 'languages',
  },
  {
    key: 'kivotos',
    label: '蔚蓝档案',
    group: '附录',
    path: '/',
    hash: 'moyu',
    moyuTab: 8,
    icon: 'sparkles',
  },
  { key: 'anime', label: '动漫年表', group: '页面', path: '/anime', icon: 'calendar' },
  { key: 'scores', label: '我的评分表', group: '页面', path: '/tools', icon: 'chart' },
  { key: 'pk', label: '番剧 PK 台', group: '页面', path: '/tools?tab=pk', icon: 'swords' },
  {
    key: 'taste',
    label: '口味与九宫格',
    group: '页面',
    path: '/tools?tab=taste',
    icon: 'sparkles',
  },
  { key: 'galaxy', label: '二次元星图', group: '页面', path: '/tools?tab=galaxy', icon: 'compass' },
  { key: 'bingo', label: '番剧 Bingo', group: '页面', path: '/tools?tab=bingo', icon: 'grid' },
  {
    key: 'timemachine',
    label: '新番时空机',
    group: '页面',
    path: '/tools?tab=timemachine',
    icon: 'clock',
  },
  {
    key: 'annual',
    label: '年度看番总结',
    group: '页面',
    path: '/tools?tab=annual',
    icon: 'calendar',
  },
  {
    key: 'scrapbook',
    label: '手账剪贴簿',
    group: '页面',
    path: '/tools?tab=scrapbook',
    icon: 'scissors',
  },
  { key: 'stamps', label: '集章护照', group: '页面', path: '#stamps', icon: 'award' },
  { key: 'posts', label: '全部文章', group: '页面', path: '/posts', icon: 'pen' },
  { key: 'favorites', label: '收藏', group: '页面', path: '/favorites', icon: 'star' },
  { key: 'gallery', label: '相册', group: '页面', path: '/gallery', icon: 'image' },
  { key: 'tutorials', label: '建站教程', group: '页面', path: '/tutorials', icon: 'graduation' },
  { key: 'changelog', label: '更新日志', group: '页面', path: '/changelog', icon: 'scroll' },
  { key: 'about', label: '关于', group: '页面', path: '/about', icon: 'info' },
] as const

/**
 * 工具页里"内嵌显示"的外部站点页签。
 *
 * 【和 content/tools 下的外链卡片有什么区别】
 *   那边是"点一下跳走"的收藏夹；这里是"待在页面里就能看"的工具，
 *   所以直接 iframe 嵌进工具页，切页签不跳转。
 *
 * 【加减站点改这里就行】
 *   key 要稳定（页签高亮和最近使用都记它）；path 拼在站点 url 后面。
 *   frame 字段是给未来留的口子：哪天某个站禁止内嵌，
 *   就把这条的 frame 设为 false，页签会退化成"只显示新窗口按钮"的说明卡。
 */
export interface EmbeddedSite {
  key: string
  label: string
  /** 站名，显示在工具条上 */
  site: string
  /** 相对地址，拼在 url 后面 */
  path: string
  url: string
  /** 一句话说明，显示在页签提示里 */
  desc: string
  icon: string
  /** 是否允许 iframe 内嵌；默认 true */
  frame?: boolean
}

export const embeddedSites: readonly EmbeddedSite[] = [
  {
    key: 'smis',
    label: '行情',
    site: 'Steam 市场情报站',
    path: '/exchange',
    url: 'https://smis.club',
    desc: 'CS 饰品价格走势、Steam 挂刀行情',
    icon: 'trending',
  },
  {
    key: 'csqaq',
    label: '指数',
    site: 'CSQAQ 饰品指数',
    path: '/exchange',
    url: 'https://csqaq.com',
    desc: 'CS2 饰品大盘指数与走势',
    icon: 'activity',
  },
] as const

/** 文章分类。改这里会影响文章列表的筛选器 */
export const categories = [
  { key: 'anime', label: '番剧' },
  { key: 'tech', label: '技术' },
  { key: 'essay', label: '随笔' },
  { key: 'fragment', label: '碎片' },
] as const

export type CategoryKey = (typeof categories)[number]['key']
