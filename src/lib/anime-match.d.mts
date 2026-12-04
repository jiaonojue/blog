/** 匹配索引里的一条作品（由 scripts/build-anime-data.mjs 生成） */
export interface MatchEntry {
  id: string
  title: string
  originalTitle: string
  aliases: string[]
  year: number
  cover: string
}

/** match-index.json 的压缩元组：[id, 中文名, 原名, 别名[], 年份] */
export type MatchIndexTuple = [string, string, string, string[], number]

/** createAnimeMatcher 两种输入都认：完整对象或索引元组 */
export type MatchInput = MatchEntry | MatchIndexTuple

export interface MatchHit {
  entry: MatchEntry
  score: number
  via: 'exact' | 'contains' | 'fuzzy'
  matched: string
}

export interface MatchOptions {
  limit?: number
  threshold?: number
}

export declare function normalizeTitle(input: string): string
export declare function stripSeasonMarks(input: string): string
export declare function titleVariants(input: string): string[]
export declare function diceSimilarity(a: string, b: string): number
export declare function compareTitles(
  query: string,
  candidate: string,
): { score: number; via: string; matched: string }
export declare const MATCH_THRESHOLD: number
export declare function createAnimeMatcher(
  entries: readonly MatchInput[],
): (query: string, options?: MatchOptions) => MatchHit[]
