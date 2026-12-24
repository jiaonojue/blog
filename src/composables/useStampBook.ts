/**
 * H1 · 同人志集章护照（全站隐藏成就 & 朱红印泥盖章系统）。
 *
 * 【设计哲学】
 *   把整站的彩蛋与互动串成一本漫展集章册：全部记录只存本机 localStorage
 *   （site:stamps:v1），绝不上报、绝不追踪。首次加载时自动回溯本机已有的
 *   既読记录、追番记录、Elo 对决记录与里模式解锁状态，静默补齐对应印章；
 *   之后每解锁一枚新印章，弹出轻量和纸盖章提示条。
 */
import { computed, ref } from 'vue'

export type StampCategory = '阅读' | '动漫' | '音游' | '日语' | '探索'

export interface StampDef {
  id: string
  /** 印章内 2-4 字古风印文 */
  seal: string
  /** 印章名称 */
  name: string
  category: StampCategory
  /** 解锁后的文案 */
  desc: string
  /** 未解锁时的漫展寻宝线索 */
  hint: string
  /** 印泥手盖微倾角（度），让每枚章像手工盖上去 */
  tilt: number
}

export const STAMPS: readonly StampDef[] = [
  {
    id: 'first-read',
    seal: '初読',
    name: '第一页翻完',
    category: '阅读',
    desc: '认真读完一篇站内文章，滚到「本页完」盖下既読印。',
    hint: '打开任意一篇文章，一直读到文末的「本页完」。',
    tilt: -7,
  },
  {
    id: 'bookworm',
    seal: '蔵書',
    name: '同人志常客',
    category: '阅读',
    desc: '累计读完 5 篇站内文章，书脊已经翻出了折痕。',
    hint: '累计读完 5 篇不同文章并触发既読印。',
    tilt: 5,
  },
  {
    id: 'ura-mode',
    seal: '里门',
    name: '里世界居民',
    category: '探索',
    desc: '连续轻点右下角小圆头像，展开三圈摸鱼星盘。',
    hint: '在菜单展开时，试着多点几次右下角的小圆头像。',
    tilt: -5,
  },
  {
    id: 'omni-search',
    seal: '寻声',
    name: '回声检索者',
    category: '探索',
    desc: '呼出全站命令面板，一口气搜遍文章、年表与 4K 谱面。',
    hint: '按下 Ctrl + K（或 /）呼出全站命令面板。',
    tilt: 6,
  },
  {
    id: 'rhythm-enter',
    seal: '踏拍',
    name: '地牢潜入者',
    category: '音游',
    desc: '穿过隐藏密道，踏入站内秘密房间「节奏地牢」。',
    hint: '在搜索框输入站主的秘密暗号，或找到通往地牢的门。',
    tilt: -8,
  },
  {
    id: 'bms-first',
    seal: '四键',
    name: '四轨音游人',
    category: '音游',
    desc: '在摸鱼区 4K 查谱台打开谱面并进入下落预览 / 游玩。',
    hint: '前往首页摸鱼附录第 7 页「查谱」，切到下落预览或手动游玩。',
    tilt: 4,
  },
  {
    id: 'pk-judge',
    seal: '决断',
    name: '皇城大法官',
    category: '动漫',
    desc: '在番剧皇城 PK 台完成至少 5 轮直觉 1v1 对决。',
    hint: '前往工具箱「番剧 PK 台」，完成 5 轮盲评二选一。',
    tilt: -6,
  },
  {
    id: 'grid9-author',
    seal: '九宫',
    name: '生涯制图师',
    category: '动漫',
    desc: '制作并导出了一张专属「生涯番剧九宫格」高清海报。',
    hint: '在工具箱「口味与九宫格」里点击导出高清 PNG 海报。',
    tilt: 7,
  },
  {
    id: 'watchlist-add',
    seal: '追番',
    name: '新番记录员',
    category: '动漫',
    desc: '记录了第一部追番进度，或成功接通了 Bangumi 同步。',
    hint: '在动漫年表或作品详情页标记任意一部番剧的追番状态。',
    tilt: -4,
  },
  {
    id: 'star-explorer',
    seal: '星海',
    name: '制作社观测员',
    category: '动漫',
    desc: '俯瞰了 9,312 部作品织成的二次元制作社星系图。',
    hint: '前往工具箱「二次元星图」，点击聚焦任意制作社星系。',
    tilt: 5,
  },
  {
    id: 'bingo-line',
    seal: '宾果',
    name: '二次元浓度达标',
    category: '动漫',
    desc: '在 5×5 番剧 Bingo 盘中成功点亮一整条横/竖/斜连线。',
    hint: '前往工具箱「番剧 Bingo」，勾选看过的作品连成至少一条线。',
    tilt: -9,
  },
  {
    id: 'time-travel',
    seal: '时光',
    name: '新番时光旅人',
    category: '动漫',
    desc: '拨动新番时空机，翻阅了某一年份的复古动画特刊。',
    hint: '前往工具箱「新番时空机」，切换到任意年份并挑出穿越三选。',
    tilt: 6,
  },
  {
    id: 'annual-report',
    seal: '年鉴',
    name: '年度看番编年史',
    category: '动漫',
    desc: '生成了属于自己的同人志封底风年度观影总结卡。',
    hint: '前往工具箱「年度看番总结」，导出一次年度总结卡。',
    tilt: -5,
  },
  {
    id: 'scrapbook-maker',
    seal: '手账',
    name: '同人志剪贴师',
    category: '探索',
    desc: '在同人志手账剪贴簿里拼贴并导出了一页专属手账。',
    hint: '前往工具箱「手账剪贴簿」，自由拼贴并导出一次手账 PNG。',
    tilt: 8,
  },
  {
    id: 'jp-starter',
    seal: '初学',
    name: '日语启程者',
    category: '日语',
    desc: '在明日方舟或蔚蓝档案剧场中开启日语学习模式并收下第一张生词卡。',
    hint: '在摸鱼区第 8 或第 9 页开启「学日语」，点选任意词条收入生词本。',
    tilt: -6,
  },
  {
    id: 'jp-100',
    seal: '百語',
    name: '百词收藏家',
    category: '日语',
    desc: '生词本与双作语料累计达到 100 条，双语阅读渐入佳境。',
    hint: '在日语学习系统中累计收录 100 条生词或双语台词。',
    tilt: 5,
  },
  {
    id: 'jp-7days',
    seal: '七日',
    name: '细水长流',
    category: '日语',
    desc: '佛系学习累计打卡达到 7 天，不赶进度也能走出很远。',
    hint: '累计有 7 天产生过日语学习记录（收词、复习或推剧情阅读）。',
    tilt: -7,
  },
  {
    id: 'jp-sea',
    seal: '語海',
    name: '五十万句巡航',
    category: '日语',
    desc: '累计推进双语台词超过 500 句，或使用 50 万句台词搜索探寻语境。',
    hint: '在学习模式下累计阅读 500 句剧情，或在工作台使用一次台词搜索引擎。',
    tilt: 6,
  },
] as const

export type StampId = (typeof STAMPS)[number]['id']

const STORAGE_KEY = 'site:stamps:v1'

/** 已解锁印章映射：id -> 解锁时间戳（ms） */
export const unlockedStamps = ref<Record<string, number>>({})
/** 集章护照弹窗开关（全局共享，任意入口可呼出） */
export const stampBookOpen = ref(false)
/** 当前正在弹出的新印章提示 */
export const activeStampToast = ref<StampDef | null>(null)

let hydrated = false
let toastTimer = 0
const toastQueue: StampDef[] = []

function persist(): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(unlockedStamps.value))
  } catch {
    /* 隐私模式忽略 */
  }
}

function flushToast(): void {
  if (activeStampToast.value || !toastQueue.length) return
  const next = toastQueue.shift()!
  activeStampToast.value = next
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    activeStampToast.value = null
    window.setTimeout(flushToast, 260)
  }, 4600)
}

export function dismissStampToast(): void {
  window.clearTimeout(toastTimer)
  activeStampToast.value = null
  window.setTimeout(flushToast, 180)
}

export function openStampBook(): void {
  dismissStampToast()
  stampBookOpen.value = true
}

/**
 * 解锁一枚印章。
 * @param id 印章 ID
 * @param silent 静默补盖（用于启动回溯历史记录，不刷屏弹窗）
 */
export function unlockStamp(id: StampId, silent = false): boolean {
  if (typeof window === 'undefined') return false
  if (unlockedStamps.value[id]) return false
  const def = STAMPS.find((s) => s.id === id)
  if (!def) return false

  unlockedStamps.value = {
    ...unlockedStamps.value,
    [id]: Date.now(),
  }
  persist()

  if (!silent) {
    toastQueue.push(def)
    flushToast()
  }
  return true
}

/** 客户端挂载后初始化，并静默回溯已有的本地足迹 */
export function initStampBook(): void {
  if (hydrated || typeof localStorage === 'undefined') return
  hydrated = true

  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, number>
      if (parsed && typeof parsed === 'object') {
        unlockedStamps.value = parsed
      }
    }
  } catch {
    /* ignore */
  }

  // 静默回溯老访客的既有足迹
  try {
    const readRaw = localStorage.getItem('site:read:v1')
    if (readRaw) {
      const reads = JSON.parse(readRaw) as unknown[]
      if (Array.isArray(reads)) {
        if (reads.length >= 1) unlockStamp('first-read', true)
        if (reads.length >= 5) unlockStamp('bookworm', true)
      }
    }
    if (localStorage.getItem('fab:secret:v1') === '1') {
      unlockStamp('ura-mode', true)
    }
    const eloRaw = localStorage.getItem('site:anime:elo:v1')
    if (eloRaw) {
      const elo = JSON.parse(eloRaw) as { rounds?: number }
      if (typeof elo?.rounds === 'number' && elo.rounds >= 5) {
        unlockStamp('pk-judge', true)
      }
    }
    const wlRaw = localStorage.getItem('site:anime:watchlist:v1')
    if (wlRaw) {
      const wl = JSON.parse(wlRaw) as Record<string, unknown>
      if (wl && Object.keys(wl).length > 0) unlockStamp('watchlist-add', true)
    }
  } catch {
    /* ignore */
  }
}

export const unlockedCount = computed(
  () => STAMPS.filter((s) => Boolean(unlockedStamps.value[s.id])).length,
)

export const totalStamps = STAMPS.length
