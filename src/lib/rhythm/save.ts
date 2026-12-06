/**
 * 节奏地牢 —— 存档。
 *
 * 【为什么所有读写都包 try/catch】
 *   localStorage 在无痕模式、被禁用 Cookie、存储配额满时会直接抛错。
 *   游戏不能因为存不进去就崩掉——存档是锦上添花，不是必需品。
 *
 * 【为什么带版本号 v】
 *   将来改结构（比如加新设置项）时，版本对不上就整档丢弃重来，
 *   比写一堆迁移代码简单可靠。
 */

import { DEFAULT_BPM } from './clock'
import type { RhythmSave } from './types'

const KEY = 'rhythm-dungeon-save'
const VERSION = 1

/** 默认存档 */
export function defaultSave(): RhythmSave {
  return {
    v: VERSION,
    floor: 1,
    cleared: [],
    form: 'illust',
    bpm: DEFAULT_BPM,
    muted: false,
    pureGame: false,
    seenIntro: false,
  }
}

/** 读存档。没有 / 损坏 / 版本不符 都返回默认档 */
export function loadSave(): RhythmSave {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultSave()
    const parsed = JSON.parse(raw) as Partial<RhythmSave>
    if (parsed.v !== VERSION) return defaultSave()
    return {
      ...defaultSave(),
      ...parsed,
      floor:
        typeof parsed.floor === 'number' && Number.isSafeInteger(parsed.floor) && parsed.floor > 0
          ? parsed.floor
          : 1,
      // 新增设置不提升 VERSION：旧档缺字段时继承 false，不清掉已有进度
      pureGame: parsed.pureGame === true,
      // 数组字段必须重新校验，防止旧档里是脏数据
      cleared: Array.isArray(parsed.cleared)
        ? parsed.cleared.filter((x): x is string => typeof x === 'string')
        : [],
    }
  } catch {
    return defaultSave()
  }
}

/** 写存档。失败静默忽略 */
export function writeSave(save: RhythmSave): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(save))
  } catch {
    /* 存不进去不影响当前这一局 */
  }
}

/** 删档 */
export function clearSave(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* 忽略 */
  }
}

/**
 * 已知悉的敌人 id 集合，用来在换层时过滤掉上一层的敌人。
 *
 * 【为什么要按层过滤】
 *   存档里存的是全局的击破名单。进第 2 层时只该看到第 2 层的敌人，
 *   但击破名单仍然保留第 1 层的记录——回到第 1 层时那些敌人不该复活。
 */
export function clearedIds(save: RhythmSave): string[] {
  return save.cleared
}
