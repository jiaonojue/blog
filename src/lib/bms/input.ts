/**
 * BMS 键盘 / 手柄（Gamepad API）/ 全局快捷键绑定管理。
 *
 * 绑定配置存在 localStorage（'site:bms:bind:v1'），
 * 冲突时自动交换键位，不丢已有设置。
 */
import type { BmsBindings, BmsHotkeyAction } from './types'

const BIND_KEY = 'site:bms:bind:v1'

export const DEFAULT_BIND: BmsBindings = {
  gamepad: [0, 1, 2, 3],
  keyboard: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
  hotkeys: {
    pause: 'Space',
    restart: 'KeyR',
    prev: 'ArrowLeft',
    next: 'ArrowRight',
    mode: 'KeyM',
  },
}

export const HOTKEY_LABELS: Record<BmsHotkeyAction, string> = {
  pause: '暂停 / 继续',
  restart: '重播',
  prev: '上一首',
  next: '下一首',
  mode: '自动 / 手动切换',
}

export const HOTKEY_ACTIONS: readonly BmsHotkeyAction[] = [
  'pause',
  'restart',
  'prev',
  'next',
  'mode',
]

const PAD_NAMES = [
  'A / ×',
  'B / ○',
  'X / □',
  'Y / △',
  'LB',
  'RB',
  'LT',
  'RT',
  'Back',
  'Start',
  'L3',
  'R3',
  '↑',
  '↓',
  '←',
  '→',
  'Guide',
]

export function cloneDefaultBind(): BmsBindings {
  return {
    gamepad: [...DEFAULT_BIND.gamepad],
    keyboard: [...DEFAULT_BIND.keyboard],
    hotkeys: { ...DEFAULT_BIND.hotkeys },
  }
}

export function loadBind(): BmsBindings {
  if (typeof localStorage === 'undefined') return cloneDefaultBind()
  try {
    const raw = JSON.parse(localStorage.getItem(BIND_KEY) || 'null') as Partial<BmsBindings> | null
    if (
      raw &&
      Array.isArray(raw.gamepad) &&
      Array.isArray(raw.keyboard) &&
      raw.gamepad.length >= 4 &&
      raw.keyboard.length >= 4
    ) {
      return {
        gamepad: [
          Number(raw.gamepad[0]) || 0,
          Number(raw.gamepad[1]) || 1,
          Number(raw.gamepad[2]) || 2,
          Number(raw.gamepad[3]) || 3,
        ],
        keyboard: [
          String(raw.keyboard[0] || DEFAULT_BIND.keyboard[0]),
          String(raw.keyboard[1] || DEFAULT_BIND.keyboard[1]),
          String(raw.keyboard[2] || DEFAULT_BIND.keyboard[2]),
          String(raw.keyboard[3] || DEFAULT_BIND.keyboard[3]),
        ],
        hotkeys: {
          ...DEFAULT_BIND.hotkeys,
          ...(raw.hotkeys ?? {}),
        },
      }
    }
  } catch {
    /* 损坏数据直接退回默认 */
  }
  return cloneDefaultBind()
}

export function saveBind(bind: BmsBindings): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(BIND_KEY, JSON.stringify(bind))
  } catch {
    /* 隐私模式写不进就留在本轮内存 */
  }
}

export function padName(btn: number, mapping: string): string {
  if (mapping === 'standard' && btn >= 0 && btn < PAD_NAMES.length) {
    return PAD_NAMES[btn]!
  }
  return `按键 ${btn}`
}

export function keyName(code: string): string {
  if (!code) return '—'
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  const map: Record<string, string> = {
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
    Space: '空格',
    Semicolon: ';',
    Comma: ',',
    Period: '.',
    Slash: '/',
    ShiftLeft: 'LShift',
    ShiftRight: 'RShift',
  }
  return map[code] ?? code
}

export function assignGamepad(bind: BmsBindings, lane: number, btn: number): string {
  const prev = bind.gamepad.indexOf(btn)
  let swapped = ''
  if (prev >= 0 && prev !== lane) {
    bind.gamepad[prev] = bind.gamepad[lane]!
    swapped = `（与轨道 ${prev + 1} 交换）`
  }
  bind.gamepad[lane] = btn
  saveBind(bind)
  return swapped
}

export function assignKeyboard(bind: BmsBindings, lane: number, code: string): string {
  const notes: string[] = []
  const prev = bind.keyboard.indexOf(code)
  if (prev >= 0 && prev !== lane) {
    bind.keyboard[prev] = bind.keyboard[lane]!
    notes.push(`与轨道 ${prev + 1} 交换`)
  }
  for (const k of HOTKEY_ACTIONS) {
    if (bind.hotkeys[k] === code) {
      bind.hotkeys[k] = bind.keyboard[lane]!
      notes.push(`与「${HOTKEY_LABELS[k]}」交换`)
    }
  }
  bind.keyboard[lane] = code
  saveBind(bind)
  return notes.length ? `（${notes.join('、')}）` : ''
}

export function assignHotkey(bind: BmsBindings, action: BmsHotkeyAction, code: string): string {
  const old = bind.hotkeys[action]
  const notes: string[] = []
  for (const k of HOTKEY_ACTIONS) {
    if (k !== action && bind.hotkeys[k] === code) {
      bind.hotkeys[k] = old
      notes.push(`与「${HOTKEY_LABELS[k]}」交换`)
    }
  }
  const lane = bind.keyboard.indexOf(code)
  if (lane >= 0) {
    bind.keyboard[lane] = old
    notes.push(`与轨道 ${lane + 1} 交换`)
  }
  bind.hotkeys[action] = code
  saveBind(bind)
  return notes.length ? `（${notes.join('、')}）` : ''
}

export interface GamepadState {
  connected: boolean
  id: string
  mapping: string
  prev: boolean[]
}

export function createGamepadState(): GamepadState {
  return { connected: false, id: '', mapping: '', prev: [] }
}

/** 轮询当前手柄连接状态与新按下的按键编号（上升沿） */
export function pollGamepadEdges(state: GamepadState): {
  changedConnection: boolean
  edges: number[]
} {
  let pads: (Gamepad | null)[]
  try {
    pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : []
  } catch {
    pads = []
  }

  const gp = pads.find((p) => p && p.connected) ?? null
  const was = state.connected
  if (!gp) {
    state.connected = false
    state.prev = []
    return { changedConnection: was, edges: [] }
  }

  state.connected = true
  state.id = gp.id || 'Gamepad'
  state.mapping = gp.mapping || ''
  const edges: number[] = []
  const btns = gp.buttons ?? []
  for (let i = 0; i < btns.length; i++) {
    const b = btns[i]!
    const cur = Boolean(b.pressed || b.value > 0.5)
    if (cur && !state.prev[i]) edges.push(i)
    state.prev[i] = cur
  }
  return { changedConnection: !was, edges }
}
