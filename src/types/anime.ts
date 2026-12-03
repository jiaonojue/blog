/**
 * 动漫年表的数据类型 —— 与 scripts/build-anime-data.mjs 的派生输出一一对应。
 *
 * 【主数据在哪】
 *   items/{id}.json 是唯一手维护源（docs/anime-data-rules.md）；
 *   这里定义的都是它投影成"卡片 / 详情 / 搜索索引"之后的形状。
 */

/** 作品状态。classic 是给年表年代分段用的软标记（见规则 §6） */
export type AnimeStatus = 'classic' | 'ongoing' | 'upcoming' | 'finished'

/** 年表网格卡片（latest.json / years/{y}.json / browse.json 的行） */
export interface AnimeCard {
  id: string
  title: string
  originalTitle: string
  /** 别名（日文名 / 英文名 / 各地译名），搜索会一起匹配 */
  aliases: string[]
  year: number
  status: AnimeStatus
  cover: string
  summary: string
  tags: string[]
  studio: string
  /** 底表是否有站主评分（评分雷达只在详情页展开） */
  hasRatings: boolean
  /** 综合分（score/1800 换算成十分制），没评分就没有这个字段 */
  score10?: number
}

/** index.json：年份轴 + 版本信息 */
export interface AnimeIndex {
  version: number
  generatedAt: string
  total: number
  rated: number
  years: { year: number; count: number }[]
  /** 全量类型计数（按数量降序），类型下拉用；旧数据可能没有 */
  tags?: { tag: string; count: number }[]
}

/** items/{id}.json 的完整资料（详情页用） */
export interface AnimeItem extends AnimeCard {
  aliases: string[]
  introduction: string
  note: string
  /** 站主七维评分（只迁移过的作品才有） */
  ratings?: {
    art: number
    sound: number
    char: number
    logic: number
    plot: number
    theme: number
    taste: number
    score: number
  }
}

/** 状态的中文徽章文案 */
export const STATUS_LABEL: Record<AnimeStatus, string> = {
  classic: '经典',
  finished: '完结',
  ongoing: '播出中',
  upcoming: '待播',
}
