/**
 * 附录（摸鱼分区）的共享状态。
 *
 * 【为什么单独一个文件】
 *   顶部导航要在"滑到附录"时把自己的链接换成附录的栏目，
 *   书脊也要在进入附录书匣时自动让位，
 *   而导航、书脊和附录分属不同组件树，共享这里的 ref 就能自然同步。
 *
 * 【为什么不能调整 MOYU_TABS 的数组顺序】
 *   site.config.ts、FabMenu、Rhythm 地牢等入口都按 0~8 下标直达对应栏目。
 *   左侧书脊架的分组展示顺序由 MOYU_GROUPS 独立映射，既保留原有下标兼容，
 *   又让高频栏目（蔚蓝档案 / 明日方舟 / 4K 查谱）在视觉上排在最顺手的位置。
 */
import { ref } from 'vue'

export type MoyuGroupName = '剧场与日语' | '阅读与音游' | '番剧与摸鱼'

export interface MoyuTab {
  /** 稳定的标识，将来加页时不要改已有的 */
  key: string
  /** 导航和页签上显示的名字 */
  label: string
  /** 这一页放的是什么，用在精简顶栏与辅助说明里 */
  unit: string
  /** 书脊架上的所属分组 */
  group: MoyuGroupName
  /** 书脊右侧微型标签 */
  chip: string
  /** 书脊副标题 */
  sub: string
  /** 对应 tokens.css 里的主题强调色变量名 */
  toneVar: string
}

export const MOYU_TABS: readonly MoyuTab[] = [
  {
    key: 'novel',
    label: '读本',
    unit: '一本小说',
    group: '阅读与音游',
    chip: '文库双页',
    sub: '护眼纸感 · 宽幕双栏摊开',
    toneVar: '--moyu-tone-amber',
  },
  {
    key: 'gacha',
    label: '抽签',
    unit: '一次抽签',
    group: '番剧与摸鱼',
    chip: '御神签',
    sub: '今天看哪部随手抽一签',
    toneVar: '--moyu-tone-rose',
  },
  {
    key: 'quiz',
    label: '猜番',
    unit: '一轮猜番',
    group: '番剧与摸鱼',
    chip: '限时速答',
    sub: '看关键词与线索猜番名',
    toneVar: '--moyu-tone-sky',
  },
  {
    key: 'chronicle',
    label: '年表',
    unit: '一格年表',
    group: '番剧与摸鱼',
    chip: '9312部',
    sub: '追番档案与年代评分星系',
    toneVar: '--moyu-tone-mint',
  },
  {
    key: 'notes',
    label: '便条',
    unit: '一块便条板',
    group: '番剧与摸鱼',
    chip: '暗房留言',
    sub: '贴在夜色里的随手小纸条',
    toneVar: '--moyu-tone-mint',
  },
  {
    key: 'manga',
    label: '漫画',
    unit: '一本漫画',
    group: '阅读与音游',
    chip: '原稿宽幅',
    sub: '跨页大图与分镜沉浸浏览',
    toneVar: '--moyu-tone-violet',
  },
  {
    key: 'bms',
    label: '查谱',
    unit: '一张 4K 谱面',
    group: '阅读与音游',
    chip: '1470谱',
    sub: '下落预览 + 键盘实时试玩',
    toneVar: '--moyu-tone-rose',
  },
  {
    key: 'arknights',
    label: '明日方舟',
    unit: '一节明日方舟双语剧情',
    group: '剧场与日语',
    chip: '30.2万句',
    sub: '89卷精标分词 · 日语精读',
    toneVar: '--moyu-tone-amber',
  },
  {
    key: 'kivotos',
    label: '蔚蓝档案',
    unit: '一节蔚蓝档案动态剧情',
    group: '剧场与日语',
    chip: 'VO.原声',
    sub: '481篇 · 3,379节官配剧场',
    toneVar: '--moyu-tone-sky',
  },
] as const

export interface MoyuSpineGroup {
  name: MoyuGroupName
  indices: readonly number[]
}

/** 方案 A 左侧同人志书脊架的三组编排顺序（元素值对应 MOYU_TABS 下标） */
export const MOYU_GROUPS: readonly MoyuSpineGroup[] = [
  { name: '剧场与日语', indices: [8, 7] },
  { name: '阅读与音游', indices: [6, 0, 5] },
  { name: '番剧与摸鱼', indices: [3, 1, 2, 4] },
] as const

/** 按书脊架视觉顺序扁平化后的下标列表，供上一册 / 下一册按书脊顺序切换 */
export const MOYU_VISUAL_ORDER: readonly number[] = MOYU_GROUPS.flatMap((g) => g.indices)

/** 附录是否正占着视口中段。true 时顶部导航换成附录栏目，左边缘书脊退场 */
export const moyuActive = ref(false)

/** 当前翻到第几页（MOYU_TABS 的下标；默认落在新入口 蔚蓝档案 或由外链指定） */
export const moyuTab = ref(8)

export function setMoyuTab(i: number): void {
  moyuTab.value = Math.min(MOYU_TABS.length - 1, Math.max(0, Math.round(i)))
}

/** 翻一页。按 MOYU_TABS 下标步进，供外部快捷键与既有逻辑复用 */
export function stepMoyu(delta: number): void {
  setMoyuTab(moyuTab.value + delta)
}
