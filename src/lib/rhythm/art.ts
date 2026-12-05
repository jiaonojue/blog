/**
 * 节奏地牢 —— 立绘地址。
 *
 * 【为什么单独一个文件而不是塞进 types】
 *   types.ts 是纯类型，编译后什么都不剩；
 *   这里要 import withBase()（会读 site.config），属于运行时代码。
 *   混在一起会让只想拿类型的组件被迫加载站点配置。
 *
 * 【为什么地址不写在 floors.ts 的敌人定义里】
 *   图片住在数据仓库，路径规则（withBase 的分流）只该有一处。
 *   敌人只记 id，取图时按 id 拼——将来换图床只改这里。
 */

import { withBase } from '@/composables/useContent'
import type { RhythmSave } from './types'

/** 立绘形态 */
export type RhythmForm = RhythmSave['form']

/** 取某个位置的立绘地址。key 就是敌人 id / player / 楼梯之外的任意 slug */
export function standeeUrl(key: string, form: RhythmForm): string {
  return withBase(`/images/rhythm/${form}/${key}.webp`)
}

/** 玩家立绘（存档里 player 永远是玩家） */
export function playerUrl(form: RhythmForm): string {
  return standeeUrl('player', form)
}
