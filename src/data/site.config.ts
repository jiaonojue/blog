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
 *   moyuTab 是摸鱼分区的页签下标（0 读本 / 1 抽签 / 2 猜番 / 3 年表 / 4 便条）。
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
  { key: 'anime', label: '动漫年表', group: '页面', path: '/anime', icon: 'calendar' },
  { key: 'scores', label: '我的评分表', group: '页面', path: '/tools', icon: 'chart' },
  { key: 'posts', label: '全部文章', group: '页面', path: '/posts', icon: 'pen' },
  { key: 'favorites', label: '收藏', group: '页面', path: '/favorites', icon: 'star' },
  { key: 'gallery', label: '相册', group: '页面', path: '/gallery', icon: 'image' },
  { key: 'changelog', label: '更新日志', group: '页面', path: '/changelog', icon: 'scroll' },
  { key: 'about', label: '关于', group: '页面', path: '/about', icon: 'info' },
] as const

/** 文章分类。改这里会影响文章列表的筛选器 */
export const categories = [
  { key: 'anime', label: '番剧' },
  { key: 'tech', label: '技术' },
  { key: 'essay', label: '随笔' },
  { key: 'fragment', label: '碎片' },
] as const

export type CategoryKey = (typeof categories)[number]['key']
