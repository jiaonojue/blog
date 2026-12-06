/**
 * 节奏地牢的番剧名单。
 *
 * 只替换显示名，不碰图片渲染：同一层使用一段连续但不重复的年表条目，
 * 楼层号决定起点，因此刷新和继续存档后名字仍然稳定。
 */

import type { AnimeCard } from '@/types/anime'
import type { FloorDef } from './types'

function floorOffset(floor: number, size: number): number {
  let hash = Math.imul(floor, 2654435761)
  hash ^= hash >>> 16
  return (hash >>> 0) % size
}

/** 给一层的敌人分配番剧中文名；年表未载入时保留板块名作为回退 */
export function withAnimeNames(floor: FloorDef, anime: readonly AnimeCard[]): FloorDef {
  if (!anime.length) return floor
  const start = floorOffset(floor.floor, anime.length)
  return {
    ...floor,
    enemies: floor.enemies.map((enemy, index) => {
      const entry = anime[(start + index) % anime.length]!
      return { ...enemy, label: entry.title }
    }),
  }
}
