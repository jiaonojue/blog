/**
 * 分层日语朗读与跟读控制引擎（严格永不自动播音 + 原声优先 + 本地离线语音优先 + BGM 自动闪避）。
 *
 * 音源优先级：
 *   1. 蔚蓝档案官方日配原声（voUrl）
 *   2. 可选本机 VOICEVOX 端点（如 http://127.0.0.1:50021）
 *   3. 浏览器本地离线 ja-JP 语音（localService === true，0 网络延迟秒发声）
 *   4. 若无本地日语语音，回退至浏览器在线 ja-JP 语音
 */
import { ref } from 'vue'
import { jpSettings } from '@/composables/jp/useJpDb'
import type { JpSpeechRate } from '@/types/jp'

const SPEED_STEPS: readonly JpSpeechRate[] = [0.6, 0.8, 1, 1.25]

type DuckerFn = (ducked: boolean) => void

const isSpeaking = ref(false)
const activeMode = ref<'idle' | 'sentence' | 'word'>('idle')
const looping = ref(false)
const activeSourceKind = ref<'vo' | 'voicevox' | 'tts' | ''>('')

let activeAudioEl: HTMLAudioElement | null = null
let loopTimer = 0
let speakDelayTimer = 0
let activeToken = 0
let cachedVoices: SpeechSynthesisVoice[] = []
const duckers = new Set<DuckerFn>()

function warmVoices(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  try {
    const list = window.speechSynthesis.getVoices()
    if (list.length) cachedVoices = list
  } catch {
    /* ignore */
  }
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  warmVoices()
  try {
    window.speechSynthesis.addEventListener('voiceschanged', warmVoices)
  } catch {
    /* ignore */
  }
}

function notifyDuck(ducked: boolean): void {
  for (const fn of duckers) {
    try {
      fn(ducked)
    } catch {
      /* ignore */
    }
  }
}

export function registerJpBgmDucker(fn: DuckerFn): () => void {
  duckers.add(fn)
  return () => {
    duckers.delete(fn)
  }
}

function pickBestJaVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  const fresh = window.speechSynthesis.getVoices()
  if (fresh.length) cachedVoices = fresh
  const jaVoices = cachedVoices.filter((v) => v.lang.toLowerCase().startsWith('ja'))
  if (!jaVoices.length) return null

  if (jpSettings.voiceName) {
    const exact = jaVoices.find((v) => v.name === jpSettings.voiceName)
    if (exact) return exact
  }

  // 优先本机离线语音（localService === true），彻底避免云端 Online TTS 1~2 秒网络合成等待
  const localJa = jaVoices.filter((v) => v.localService)
  if (localJa.length) {
    const localPreferred = [/haruka/i, /ayumi/i, /sayaka/i, /kyoko/i, /o-ren/i, /ichiro/i]
    for (const rx of localPreferred) {
      const hit = localJa.find((v) => rx.test(v.name))
      if (hit) return hit
    }
    return localJa[0] ?? null
  }

  // 无本地离线日语语音时再回退云端语音
  const onlinePreferred = [/nanami/i, /keita/i, /google\s*日本語/i, /microsoft.*japan/i]
  for (const rx of onlinePreferred) {
    const hit = jaVoices.find((v) => rx.test(v.name))
    if (hit) return hit
  }
  return jaVoices[0] ?? null
}

function stopCurrentPlayback(clearLoop = true): void {
  activeToken += 1
  if (clearLoop) looping.value = false
  if (loopTimer) {
    window.clearTimeout(loopTimer)
    loopTimer = 0
  }
  if (speakDelayTimer) {
    window.clearTimeout(speakDelayTimer)
    speakDelayTimer = 0
  }
  if (activeAudioEl) {
    try {
      activeAudioEl.onended = null
      activeAudioEl.onerror = null
      activeAudioEl.pause()
      activeAudioEl.src = ''
    } catch {
      /* ignore */
    }
    activeAudioEl = null
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel()
      }
    } catch {
      /* ignore */
    }
  }
  isSpeaking.value = false
  activeMode.value = 'idle'
  activeSourceKind.value = ''
  notifyDuck(false)
}

async function playAudioUrlOnce(url: string, rate: number, token: number): Promise<boolean> {
  return new Promise((resolve) => {
    const el = new Audio(url)
    el.crossOrigin = 'anonymous'
    el.playbackRate = rate
    activeAudioEl = el
    const finish = (ok: boolean) => {
      if (activeAudioEl === el) activeAudioEl = null
      el.onended = null
      el.onerror = null
      resolve(ok)
    }
    el.onended = () => finish(true)
    el.onerror = () => finish(false)
    if (token !== activeToken) {
      finish(false)
      return
    }
    void el.play().catch(() => finish(false))
  })
}

async function tryVoicevoxOnce(text: string, rate: number, token: number): Promise<boolean> {
  const base = jpSettings.voicevoxUrl.trim().replace(/\/+$/, '')
  if (!base) return false
  try {
    const qRes = await fetch(`${base}/audio_query?text=${encodeURIComponent(text)}&speaker=1`, {
      method: 'POST',
    })
    if (!qRes.ok || token !== activeToken) return false
    const query = (await qRes.json()) as Record<string, unknown>
    query.speedScale = rate
    const sRes = await fetch(`${base}/synthesis?speaker=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(query),
    })
    if (!sRes.ok || token !== activeToken) return false
    const blob = await sRes.blob()
    const objUrl = URL.createObjectURL(blob)
    try {
      return await playAudioUrlOnce(objUrl, 1, token)
    } finally {
      URL.revokeObjectURL(objUrl)
    }
  } catch {
    return false
  }
}

function speakWebSpeechOnce(text: string, rate: number, token: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
      resolve(false)
      return
    }
    try {
      const synth = window.speechSynthesis
      const wasBusy = synth.speaking || synth.pending
      if (wasBusy) synth.cancel()

      const fire = () => {
        if (token !== activeToken) {
          resolve(false)
          return
        }
        const utter = new SpeechSynthesisUtterance(text)
        utter.lang = 'ja-JP'
        utter.rate = rate
        const voice = pickBestJaVoice()
        if (voice) utter.voice = voice
        utter.onend = () => resolve(true)
        utter.onerror = () => resolve(false)
        synth.speak(utter)
      }

      // 若刚刚中断过正在播报的语句，微小让出 16ms 避免 Chromium 吞音或重置卡顿；空闲时 0ms 立即发声
      if (wasBusy) {
        speakDelayTimer = window.setTimeout(() => {
          speakDelayTimer = 0
          fire()
        }, 16)
      } else {
        fire()
      }
    } catch {
      resolve(false)
    }
  })
}

async function speakOnce(
  text: string,
  opts: { voUrl?: string; mode: 'sentence' | 'word' },
  token: number,
): Promise<boolean> {
  const rate = jpSettings.speechRate || 1
  if (opts.voUrl) {
    activeSourceKind.value = 'vo'
    const ok = await playAudioUrlOnce(opts.voUrl, rate, token)
    if (ok || token !== activeToken) return ok
  }
  if (jpSettings.voicevoxUrl.trim()) {
    activeSourceKind.value = 'voicevox'
    const ok = await tryVoicevoxOnce(text, rate, token)
    if (ok || token !== activeToken) return ok
  }
  activeSourceKind.value = 'tts'
  return speakWebSpeechOnce(text, rate, token)
}

export function useJpSpeech() {
  async function speakSentence(text: string, voUrl?: string, enableLoop = false): Promise<void> {
    const clean = text.trim()
    if (!clean && !voUrl) return
    stopCurrentPlayback(!enableLoop)
    looping.value = enableLoop
    const myToken = activeToken
    isSpeaking.value = true
    activeMode.value = 'sentence'
    notifyDuck(true)

    const run = async () => {
      if (myToken !== activeToken) return
      await speakOnce(clean, { voUrl, mode: 'sentence' }, myToken)
      if (myToken !== activeToken) return
      if (looping.value) {
        const waitMs = Math.max(800, Math.round((jpSettings.loopPauseSec || 2) * 1000))
        loopTimer = window.setTimeout(() => {
          void run()
        }, waitMs)
      } else {
        isSpeaking.value = false
        activeMode.value = 'idle'
        activeSourceKind.value = ''
        notifyDuck(false)
      }
    }

    await run()
  }

  async function speakWord(wordOrReading: string): Promise<void> {
    const clean = wordOrReading.trim()
    if (!clean) return
    stopCurrentPlayback(true)
    const myToken = activeToken
    isSpeaking.value = true
    activeMode.value = 'word'
    notifyDuck(true)
    await speakOnce(clean, { mode: 'word' }, myToken)
    if (myToken === activeToken) {
      isSpeaking.value = false
      activeMode.value = 'idle'
      activeSourceKind.value = ''
      notifyDuck(false)
    }
  }

  function toggleLoop(text: string, voUrl?: string): void {
    if (looping.value) {
      stopCurrentPlayback(true)
    } else {
      void speakSentence(text, voUrl, true)
    }
  }

  function cycleSpeechRate(): JpSpeechRate {
    const idx = SPEED_STEPS.indexOf(jpSettings.speechRate)
    const next = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length]!
    jpSettings.speechRate = next
    return next
  }

  function stop(): void {
    stopCurrentPlayback(true)
  }

  return {
    isSpeaking,
    activeMode,
    looping,
    activeSourceKind,
    speechRate: () => jpSettings.speechRate,
    speakSentence,
    speakWord,
    toggleLoop,
    cycleSpeechRate,
    stop,
  }
}
