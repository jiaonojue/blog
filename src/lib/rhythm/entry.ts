/**
 * 节奏地牢 —— 秘密入口。
 *
 * 【为什么单独一个文件】
 *   三个搜索框（顶栏、年表、评分表）都要认这串暗号。如果各写一遍，
 *   将来改暗号要改三处，漏一处就变成"有的地方能进有的地方不能"。
 *
 * 【为什么暗号是 lingjueding】
 *   站主的昵称拼音。看起来像在搜某个番剧名，不会让人一眼看穿。
 *
 * 【为什么必须 exact 匹配】
 *   如果允许"包含"，正常搜「lingjueding 什么什么」会被劫持到游戏页，
 *   那就变成一个 bug 而不是彩蛋了。
 */
import { useRouter } from 'vue-router'

/** 暗号，小写比较 */
export const RHYTHM_PASSCODE = 'lingjueding'

/**
 * 判断一次搜索输入是否是暗号。
 * 大小写不敏感，前后空格忽略。
 */
export function isRhythmPasscode(value: string): boolean {
  return value.trim().toLowerCase() === RHYTHM_PASSCODE
}

/**
 * 给搜索框用的回车拦截。
 *
 * 用法：
 *   const enterRhythm = useRhythmEntry()
 *   <input @keydown.enter="enterRhythm(query)" />
 *
 * 返回 true 表示"已经处理掉了，调用方不要再执行正常搜索"。
 */
export function useRhythmEntry() {
  const router = useRouter()
  return function tryEnter(value: string): boolean {
    if (!isRhythmPasscode(value)) return false
    void router.push('/rhythm')
    return true
  }
}
