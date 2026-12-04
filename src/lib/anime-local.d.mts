import type { AnimeRow } from '@/composables/useAnimeLibrary'

export declare function makeLocalId(now?: number): string
export declare function rowKey(row: Partial<AnimeRow> | null | undefined): string
export declare function parseExtra(raw: string, makeId?: (now?: number) => string): AnimeRow[]
export declare function findDuplicate(rows: AnimeRow[], name: string): AnimeRow | null
export declare function appendLocalRow(
  list: AnimeRow[],
  input: Partial<AnimeRow> & { name: string },
  makeId?: (now?: number) => string,
): { list: AnimeRow[]; row: AnimeRow | null; duplicate: AnimeRow | null }
export declare function patchLocalRow(
  list: AnimeRow[],
  key: string,
  patch: Partial<AnimeRow>,
): AnimeRow[]
export declare function removeLocalRow(list: AnimeRow[], key: string): AnimeRow[]
export declare function mergeExtras(a: AnimeRow[], b: AnimeRow[]): AnimeRow[]
export declare function serializeExtra(list: AnimeRow[]): string
export declare function isBlankName(name: string): boolean
