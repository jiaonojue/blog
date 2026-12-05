/**
 * 节奏地牢 —— 连击。
 *
 * 【什么算连击】
 *   连续几次"踩在拍上"的行动。错拍就断，不是打中敌人才算——
 *   因为移动也该奖励节奏感，不然玩家只会在想打人的时候才踩点。
 *
 * 【为什么错拍不惩罚只断连击】
 *   这是个导航页，不是竞技游戏。错拍只是"这步不算连击"，
 *   照样能走、照样能打，只是分数不长。
 */

/** 连击状态 */
export interface ComboState {
  /** 当前连了几次 */
  count: number
  /** 本局最高连击 */
  best: number
}

/** 初始连击 */
export function createCombo(): ComboState {
  return { count: 0, best: 0 }
}

/** 踩中一拍 */
export function comboHit(c: ComboState): ComboState {
  const count = c.count + 1
  return { count, best: Math.max(c.best, count) }
}

/** 错一拍：连击归零，最高纪录保留 */
export function comboMiss(c: ComboState): ComboState {
  return { count: 0, best: c.best }
}

/**
 * 连击等级 —— 给 UI 上色用。
 *
 * 分档而不是线性，是因为玩家需要"我升了一档"的即时反馈；
 * 数字每 +1 都要读一遍，档位变化一眼就看见。
 */
export function comboLevel(count: number): 0 | 1 | 2 | 3 {
  if (count >= 20) return 3
  if (count >= 10) return 2
  if (count >= 5) return 1
  return 0
}

/** 连击等级的显示名 */
export const COMBO_LABEL: Record<0 | 1 | 2 | 3, string> = {
  0: '',
  1: '顺手',
  2: '入神',
  3: '与拍共生',
}
