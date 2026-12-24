/**
 * 明日方舟剧场模式 AVG 音频引擎（BGM 前奏接循环 + 淡入淡出 + 多通道环境音 + 一次性音效）。
 *
 * 【合规红线】
 *   · 永不自动播音：页面打开及进入剧场默认静音待机（enabled = false），
 *     必须由访客主动点击顶部「声音开」按钮（或按 M 键）后才解锁播放。
 *   · 离开剧场模式或组件卸载时立即平滑停播并释放全部音频通道。
 */
import { ref, watch } from 'vue'
import { terraAudioUrl } from '@/composables/useTerraLibrary'

export interface TerraAudioSnapshot {
  /** BGM 曲目：null 表示停曲，否则为 [introPath, loopPath, scriptVolume] */
  bgm: [string, string, number] | null
  /** 当前仍处于活跃状态的循环环境音效 channel -> [mp3Path, scriptVolume] */
  loops: Record<string, [string, number]>
}

/** 单句触发的一次性音效 [mp3Path, scriptVolume, loopFlag, channel] */
export type TerraSfxCue = [string, number, number, string]

const AUDIO_PREFS_KEY = 'site:terra:audio:v1'

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0))
}

function readableTrackName(path: string): string {
  if (!path) return ''
  const file = path.split('/').pop() || path
  return file.replace(/\.mp3$/i, '').replace(/_(loop|intro)$/i, '')
}

export function useTerraAudio() {
  /** 默认关闭，等待用户主动点开（严格禁止页面自动播音） */
  const enabled = ref(false)
  const bgmVolume = ref(0.55)
  const sfxVolume = ref(0.75)
  const currentTrackLabel = ref('')

  // 从 localStorage 读取上次音量偏好（不自动开启播放）
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(AUDIO_PREFS_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as { bgmVolume?: number; sfxVolume?: number }
        if (typeof parsed.bgmVolume === 'number') bgmVolume.value = clamp01(parsed.bgmVolume)
        if (typeof parsed.sfxVolume === 'number') sfxVolume.value = clamp01(parsed.sfxVolume)
      }
    } catch {
      /* ignore */
    }
  }

  let currentBgmKey = ''
  let currentBgmScriptVol = 0.6
  let duckFactor = 1
  let activeIntroEl: HTMLAudioElement | null = null
  let activeLoopEl: HTMLAudioElement | null = null
  let bgmFadeTimer = 0
  let lastSnapshot: TerraAudioSnapshot = { bgm: null, loops: {} }

  const activeLoopChannels = new Map<
    string,
    { path: string; scriptVol: number; el: HTMLAudioElement }
  >()
  const oneShotPool = new Set<HTMLAudioElement>()

  function persistVolumes(): void {
    if (typeof localStorage === 'undefined') return
    try {
      localStorage.setItem(
        AUDIO_PREFS_KEY,
        JSON.stringify({ bgmVolume: bgmVolume.value, sfxVolume: sfxVolume.value }),
      )
    } catch {
      /* ignore */
    }
  }

  function effectiveBgmVol(scriptVol = currentBgmScriptVol): number {
    return clamp01(scriptVol * bgmVolume.value * duckFactor)
  }

  function setDucked(ducked: boolean): void {
    const next = ducked ? 0.25 : 1
    if (Math.abs(duckFactor - next) < 0.01) return
    duckFactor = next
    if (enabled.value && currentBgmKey) {
      rampBgmVolume(effectiveBgmVol(), ducked ? 160 : 320)
    }
  }

  function effectiveSfxVol(scriptVol: number): number {
    return clamp01(scriptVol * sfxVolume.value)
  }

  function fadeOutAndDispose(el: HTMLAudioElement | null, durationMs = 420): void {
    if (!el) return
    el.onended = null
    const startVol = el.volume
    if (startVol <= 0.01 || el.paused) {
      try {
        el.pause()
        el.src = ''
      } catch {
        /* ignore */
      }
      return
    }
    const steps = Math.max(4, Math.round(durationMs / 35))
    let step = 0
    const timer = window.setInterval(() => {
      step += 1
      const ratio = Math.max(0, 1 - step / steps)
      try {
        el.volume = clamp01(startVol * ratio)
      } catch {
        /* ignore */
      }
      if (step >= steps) {
        window.clearInterval(timer)
        try {
          el.pause()
          el.src = ''
        } catch {
          /* ignore */
        }
      }
    }, 35)
  }

  function rampBgmVolume(targetVol: number, durationMs = 380): void {
    window.clearInterval(bgmFadeTimer)
    bgmFadeTimer = 0
    const target = clamp01(targetVol)
    const els = [activeIntroEl, activeLoopEl].filter((x): x is HTMLAudioElement => Boolean(x))
    if (!els.length) return
    const startVol = els[0]!.volume
    if (Math.abs(startVol - target) < 0.015) {
      for (const el of els) el.volume = target
      return
    }
    const steps = Math.max(4, Math.round(durationMs / 35))
    let step = 0
    bgmFadeTimer = window.setInterval(() => {
      step += 1
      const next = clamp01(startVol + ((target - startVol) * step) / steps)
      for (const el of [activeIntroEl, activeLoopEl]) {
        if (el) el.volume = next
      }
      if (step >= steps) {
        window.clearInterval(bgmFadeTimer)
        bgmFadeTimer = 0
      }
    }, 35)
  }

  function stopBgm(fadeMs = 450): void {
    window.clearInterval(bgmFadeTimer)
    bgmFadeTimer = 0
    fadeOutAndDispose(activeIntroEl, fadeMs)
    fadeOutAndDispose(activeLoopEl, fadeMs)
    activeIntroEl = null
    activeLoopEl = null
    currentBgmKey = ''
    currentTrackLabel.value = ''
  }

  function startBgm(introPath: string, loopPath: string, scriptVol: number): void {
    const loopEff = loopPath || introPath
    const key = `${introPath}|${loopEff}`
    currentBgmScriptVol = scriptVol

    if (key === currentBgmKey && (activeIntroEl || activeLoopEl)) {
      rampBgmVolume(effectiveBgmVol(scriptVol), 360)
      return
    }

    stopBgm(420)
    currentBgmKey = key
    currentTrackLabel.value = readableTrackName(loopEff)

    const targetVol = effectiveBgmVol(scriptVol)
    const hasDistinctIntro = Boolean(introPath && loopEff && introPath !== loopEff)

    if (hasDistinctIntro) {
      const introUrl = terraAudioUrl(introPath)
      const loopUrl = terraAudioUrl(loopEff)
      const introEl = new Audio(introUrl)
      const loopEl = new Audio(loopUrl)
      introEl.crossOrigin = 'anonymous'
      loopEl.crossOrigin = 'anonymous'
      introEl.preload = 'auto'
      loopEl.preload = 'auto'
      loopEl.loop = true
      introEl.volume = 0
      loopEl.volume = targetVol

      activeIntroEl = introEl
      activeLoopEl = loopEl

      introEl.onended = () => {
        if (activeIntroEl !== introEl) return
        activeIntroEl = null
        if (!enabled.value) return
        loopEl.volume = effectiveBgmVol(currentBgmScriptVol)
        void loopEl.play().catch(() => {
          /* ignore autoplay/network error */
        })
      }

      introEl.onerror = () => {
        if (activeIntroEl !== introEl) return
        activeIntroEl = null
        if (!enabled.value) return
        loopEl.volume = effectiveBgmVol(currentBgmScriptVol)
        void loopEl.play().catch(() => {
          /* ignore */
        })
      }

      void introEl
        .play()
        .then(() => {
          if (activeIntroEl === introEl) rampBgmVolume(targetVol, 420)
        })
        .catch(() => {
          /* ignore */
        })
    } else {
      const loopUrl = terraAudioUrl(loopEff)
      const loopEl = new Audio(loopUrl)
      loopEl.crossOrigin = 'anonymous'
      loopEl.preload = 'auto'
      loopEl.loop = true
      loopEl.volume = 0
      activeLoopEl = loopEl

      void loopEl
        .play()
        .then(() => {
          if (activeLoopEl === loopEl) rampBgmVolume(targetVol, 420)
        })
        .catch(() => {
          /* ignore */
        })
    }
  }

  function syncLoopChannels(loops: Record<string, [string, number]>): void {
    // 停止不再活跃或曲目已变更的循环环境通道
    for (const [ch, item] of Array.from(activeLoopChannels.entries())) {
      const desired = loops[ch]
      if (!desired || desired[0] !== item.path) {
        fadeOutAndDispose(item.el, 350)
        activeLoopChannels.delete(ch)
      } else {
        item.scriptVol = desired[1]
        item.el.volume = effectiveSfxVol(desired[1])
      }
    }

    // 启动新增的循环环境通道
    for (const [ch, [path, scriptVol]] of Object.entries(loops)) {
      if (activeLoopChannels.has(ch) || !path) continue
      const url = terraAudioUrl(path)
      if (!url) continue
      const el = new Audio(url)
      el.crossOrigin = 'anonymous'
      el.loop = true
      el.volume = effectiveSfxVol(scriptVol)
      activeLoopChannels.set(ch, { path, scriptVol, el })
      void el.play().catch(() => {
        /* ignore */
      })
    }
  }

  /** 按当前剧场状态同步 BGM 与循环环境音，并在必要时触发本句一次性音效 */
  function syncState(snapshot: TerraAudioSnapshot, lineOneShots?: TerraSfxCue[]): void {
    lastSnapshot = snapshot
    if (!enabled.value) return

    if (!snapshot.bgm) {
      if (currentBgmKey) stopBgm(450)
    } else {
      const [introP, loopP, vol] = snapshot.bgm
      startBgm(introP, loopP, vol)
    }

    syncLoopChannels(snapshot.loops)

    if (lineOneShots && lineOneShots.length) {
      for (const [path, vol, loopFlag] of lineOneShots) {
        if (loopFlag === 1 || !path) continue
        playOneShot(path, vol)
      }
    }
  }

  function playOneShot(path: string, scriptVol = 0.8): void {
    if (!enabled.value || sfxVolume.value <= 0.01) return
    const url = terraAudioUrl(path)
    if (!url) return
    const el = new Audio(url)
    el.crossOrigin = 'anonymous'
    el.volume = effectiveSfxVol(scriptVol)
    oneShotPool.add(el)
    const cleanup = () => {
      oneShotPool.delete(el)
      el.onended = null
      el.onerror = null
    }
    el.onended = cleanup
    el.onerror = cleanup
    void el.play().catch(cleanup)
  }

  function stopAll(fadeMs = 240): void {
    stopBgm(fadeMs)
    for (const [, item] of Array.from(activeLoopChannels.entries())) {
      fadeOutAndDispose(item.el, fadeMs)
    }
    activeLoopChannels.clear()
    for (const el of Array.from(oneShotPool)) {
      try {
        el.pause()
        el.src = ''
      } catch {
        /* ignore */
      }
    }
    oneShotPool.clear()
  }

  function toggleEnabled(): void {
    enabled.value = !enabled.value
    if (enabled.value) {
      syncState(lastSnapshot)
    } else {
      stopAll(200)
    }
  }

  watch(bgmVolume, () => {
    persistVolumes()
    if (enabled.value && currentBgmKey) {
      rampBgmVolume(effectiveBgmVol(), 100)
    }
  })

  watch(sfxVolume, () => {
    persistVolumes()
    for (const [, item] of activeLoopChannels) {
      item.el.volume = effectiveSfxVol(item.scriptVol)
    }
  })

  return {
    enabled,
    bgmVolume,
    sfxVolume,
    currentTrackLabel,
    toggleEnabled,
    syncState,
    stopAll,
    setDucked,
  }
}
