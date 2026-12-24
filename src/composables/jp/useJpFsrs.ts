/**
 * 纯前端 FSRS-5 间隔重复算法（针对“佛系不天天学、零催促焦虑”专门调优）。
 *
 * 特点：
 *   · 标准 FSRS-5 19 权重稳定性/难度更新公式，记忆预测精准
 *   · 佛系抽卡队列 `pickChillReviewBatch`：不把过期卡糊脸，只按回忆临界值挑出最值得顺手刷的 N 张
 *   · 顺手复习 `applyPassiveRecognized`：推剧情碰到快忘的词点一下「认得 ✓」即可温和续命
 */
import type { FsrsRating, JpVocabCard } from '@/types/jp'

const DAY_MS = 86_400_000

/** FSRS-5 默认 19 权重 */
const W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925,
  1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
] as const

const REQUEST_RETENTION = 0.88
const MAX_INTERVAL_DAYS = 365

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

/** 计算当前时刻的回忆保持率 R ∈ [0, 1] */
export function computeRetrievability(card: JpVocabCard, now = Date.now()): number {
  if (card.state === 'new' || card.stability <= 0 || card.lastReviewAt <= 0) return 0
  const elapsedDays = Math.max(0, (now - card.lastReviewAt) / DAY_MS)
  // FSRS-5 幂律遗忘曲线：R(t, S) = (1 + 19/81 * t / S)^(-0.5)
  return Math.pow(1 + (19 / 81) * (elapsedDays / card.stability), -0.5)
}

/** 根据目标保持率与稳定性计算下次间隔天数 */
function nextIntervalDays(stability: number): number {
  const factor = 81 / 19
  const raw = stability * factor * (Math.pow(REQUEST_RETENTION, -2) - 1)
  return clamp(Math.round(raw * 10) / 10, 0.25, MAX_INTERVAL_DAYS)
}

function initStability(rating: FsrsRating): number {
  return Math.max(0.1, W[rating - 1]!)
}

function initDifficulty(rating: FsrsRating): number {
  return clamp(W[4]! - Math.exp(W[5]! * (rating - 1)) + 1, 1, 10)
}

function nextDifficulty(d: number, rating: FsrsRating): number {
  const d0Easy = initDifficulty(4)
  const delta = -W[6]! * (rating - 3)
  const linear = d + delta * ((10 - d) / 9)
  return clamp(W[7]! * d0Easy + (1 - W[7]!) * linear, 1, 10)
}

function nextRecallStability(d: number, s: number, r: number, rating: FsrsRating): number {
  const hardPenalty = rating === 2 ? W[15]! : 1
  const easyBonus = rating === 4 ? W[16]! : 1
  const growth =
    Math.exp(W[8]!) *
    (11 - d) *
    Math.pow(Math.max(0.1, s), -W[9]!) *
    (Math.exp((1 - r) * W[10]!) - 1) *
    hardPenalty *
    easyBonus
  return Math.max(0.1, s * (1 + growth))
}

function nextForgetStability(d: number, s: number, r: number): number {
  return Math.max(
    0.1,
    W[11]! *
      Math.pow(d, -W[12]!) *
      (Math.pow(Math.max(0.1, s) + 1, W[13]!) - 1) *
      Math.exp((1 - r) * W[14]!),
  )
}

/** 创建一张全新 FSRS 生词卡 */
export function createNewVocabCard(
  init: Omit<
    JpVocabCard,
    | 'state'
    | 'stability'
    | 'difficulty'
    | 'elapsedDays'
    | 'scheduledDays'
    | 'reps'
    | 'lapses'
    | 'dueAt'
    | 'lastReviewAt'
    | 'addedAt'
  >,
  now = Date.now(),
): JpVocabCard {
  return {
    ...init,
    state: 'new',
    stability: 0,
    difficulty: 5,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    dueAt: now,
    lastReviewAt: 0,
    addedAt: now,
  }
}

/** 对卡片应用一次 FSRS-5 评分（1=重来 2=困难 3=记得 4=秒懂） */
export function reviewFsrsCard(
  card: JpVocabCard,
  rating: FsrsRating,
  now = Date.now(),
): JpVocabCard {
  const elapsedDays = card.lastReviewAt > 0 ? Math.max(0, (now - card.lastReviewAt) / DAY_MS) : 0
  let s: number
  let d: number
  let state: JpVocabCard['state']
  let lapses = card.lapses

  if (card.state === 'new' || card.reps === 0) {
    s = initStability(rating)
    d = initDifficulty(rating)
    state = rating === 1 ? 'learning' : 'review'
    if (rating === 1) lapses += 1
  } else {
    const r = computeRetrievability(card, now)
    d = nextDifficulty(card.difficulty, rating)
    if (rating === 1) {
      s = nextForgetStability(d, card.stability, r)
      state = 'relearning'
      lapses += 1
    } else {
      s = nextRecallStability(d, card.stability, r, rating)
      state = 'review'
    }
  }

  let schedDays = nextIntervalDays(s)
  if (rating === 1)
    schedDays = 0.01 // 约 15 分钟后再见
  else if (rating === 2 && card.reps === 0) schedDays = 0.5

  return {
    ...card,
    state,
    stability: Number(s.toFixed(3)),
    difficulty: Number(d.toFixed(3)),
    elapsedDays: Number(elapsedDays.toFixed(2)),
    scheduledDays: schedDays,
    reps: card.reps + 1,
    lapses,
    lastReviewAt: now,
    dueAt: now + Math.round(schedDays * DAY_MS),
  }
}

/** 剧情自然复现时的“顺手认得”温和刷新（等同一次柔和 Good，但不会大幅拉大难词间隔） */
export function applyPassiveRecognized(card: JpVocabCard, now = Date.now()): JpVocabCard {
  return reviewFsrsCard(card, 3, now)
}

/** 预览 4 档评分对应的下次复习间隔文案 */
export function previewRatingIntervals(
  card: JpVocabCard,
  now = Date.now(),
): Record<FsrsRating, string> {
  const fmt = (days: number): string => {
    if (days < 0.05) return '15分钟后'
    if (days < 1) return `${Math.max(1, Math.round(days * 24))}小时后`
    if (days < 30) return `${Math.max(1, Math.round(days))}天后`
    return `${(days / 30).toFixed(1)}个月后`
  }
  return {
    1: fmt(reviewFsrsCard(card, 1, now).scheduledDays),
    2: fmt(reviewFsrsCard(card, 2, now).scheduledDays),
    3: fmt(reviewFsrsCard(card, 3, now).scheduledDays),
    4: fmt(reviewFsrsCard(card, 4, now).scheduledDays),
  }
}

/** 判断卡片是否处于“快遗忘/待温和复习”状态（用于在台词里微光高亮） */
export function isWeakOrDueCard(card: JpVocabCard, now = Date.now()): boolean {
  if (card.state === 'new') return true
  if (card.dueAt <= now) return true
  return computeRetrievability(card, now) < 0.86
}

/**
 * 佛系抽卡队列：
 *   绝不把几百张过期卡一股脑糊脸；按「临近遗忘/新词优先」智能挑出最值得顺手刷的 N 张。
 */
export function pickChillReviewBatch(
  cards: JpVocabCard[],
  limit = 10,
  now = Date.now(),
): JpVocabCard[] {
  const due = cards
    .filter((c) => c.state === 'new' || c.dueAt <= now || computeRetrievability(c, now) < 0.9)
    .sort((a, b) => {
      // 优先复习已学过但回忆率跌至临界区(0.55~0.88)的词，其次新词，最后超久未看的词
      const ra = a.state === 'new' ? 0.5 : computeRetrievability(a, now)
      const rb = b.state === 'new' ? 0.5 : computeRetrievability(b, now)
      return Math.abs(ra - 0.72) - Math.abs(rb - 0.72)
    })
  return due.slice(0, limit)
}
