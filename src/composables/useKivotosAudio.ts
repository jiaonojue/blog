/**
 * 蔚蓝档案剧场三轨音频引擎：BGM 循环淡入淡出 + 剧情/气泡音效 + 日配角色语音。
 *
 * 【合规红线】
 *   · 永不自动播音：默认静音待机（enabled = false），必须由用户主动点击开启（或按 M 键）。
 *   · 翻句时自动停止上一句未播完的语音，离开剧场或组件卸载立即释放全部音频通道。
 */
import { ref, watch } from 'vue'
import { kivotosShardUrl } from '@/composables/useKivotosLibrary'

const KIVOTOS_AUDIO_KEY = 'site:kivotos:audio:v1'

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0))
}

function readableBgmName(path: string): string {
  if (!path) return ''
  const file = path.split('/').pop() || path
  return file.replace(/\.(mp3|ogg|wav)$/i, '')
}

export function useKivotosAudio() {
  const enabled = ref(false)
  const bgmVolume = ref(0.5)
  const sfxVolume = ref(0.72)
  const voiceVolume = ref(0.85)
  const currentBgmLabel = ref('')

  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(KIVOTOS_AUDIO_KEY)
      if (raw) {
        const p = JSON.parse(raw) as {
          bgmVolume?: number
          sfxVolume?: number
          voiceVolume?: number
        }
        if (typeof p.bgmVolume === 'number') bgmVolume.value = clamp01(p.bgmVolume)
        if (typeof p.sfxVolume === 'number') sfxVolume.value = clamp01(p.sfxVolume)
        if (typeof p.voiceVolume === 'number') voiceVolume.value = clamp01(p.voiceVolume)
      }
    } catch {
      /* ignore */
    }
  }

  let currentBgmPath = ''
  let currentBgmScale = 0.8
  let duckFactor = 1
  let bgmEl: HTMLAudioElement | null = null
  let voiceEl: HTMLAudioElement | null = null
  let bgmFadeTimer = 0
  let lastDesiredBgm: { path: string; scale: number } | null = null
  const sfxPool = new Set<HTMLAudioElement>()

  function persist(): void {
    if (typeof localStorage === 'undefined') return
    try {
      localStorage.setItem(
        KIVOTOS_AUDIO_KEY,
        JSON.stringify({
          bgmVolume: bgmVolume.value,
          sfxVolume: sfxVolume.value,
          voiceVolume: voiceVolume.value,
        }),
      )
    } catch {
      /* ignore */
    }
  }

  function fadeDispose(el: HTMLAudioElement | null, ms = 380): void {
    if (!el) return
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
    const steps = Math.max(4, Math.round(ms / 35))
    let step = 0
    const timer = window.setInterval(() => {
      step += 1
      try {
        el.volume = clamp01(startVol * (1 - step / steps))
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

  function rampBgm(target: number, ms = 360): void {
    window.clearInterval(bgmFadeTimer)
    bgmFadeTimer = 0
    if (!bgmEl) return
    const t = clamp01(target)
    const start = bgmEl.volume
    if (Math.abs(start - t) < 0.015) {
      bgmEl.volume = t
      return
    }
    const steps = Math.max(4, Math.round(ms / 35))
    let step = 0
    bgmFadeTimer = window.setInterval(() => {
      step += 1
      if (bgmEl) bgmEl.volume = clamp01(start + ((t - start) * step) / steps)
      if (step >= steps) {
        window.clearInterval(bgmFadeTimer)
        bgmFadeTimer = 0
      }
    }, 35)
  }

  function stopBgm(fadeMs = 400): void {
    window.clearInterval(bgmFadeTimer)
    bgmFadeTimer = 0
    fadeDispose(bgmEl, fadeMs)
    bgmEl = null
    currentBgmPath = ''
    currentBgmLabel.value = ''
  }

  function stopVoice(): void {
    if (!voiceEl) return
    try {
      voiceEl.pause()
      voiceEl.src = ''
    } catch {
      /* ignore */
    }
    voiceEl = null
  }

  function playBgm(path: string, scale = 0.8): void {
    if (!path) {
      stopBgm(400)
      return
    }
    currentBgmScale = scale
    if (path === currentBgmPath && bgmEl) {
      rampBgm(clamp01(scale * bgmVolume.value * duckFactor), 260)
      return
    }
    stopBgm(360)
    const url = kivotosShardUrl(path)
    if (!url) return
    currentBgmPath = path
    currentBgmLabel.value = readableBgmName(path)
    const el = new Audio(url)
    el.crossOrigin = 'anonymous'
    el.loop = true
    el.volume = 0
    bgmEl = el
    void el
      .play()
      .then(() => {
        if (bgmEl === el) rampBgm(clamp01(scale * bgmVolume.value * duckFactor), 420)
      })
      .catch(() => {
        /* ignore */
      })
  }

  function playSfx(path: string): void {
    if (!enabled.value || !path || sfxVolume.value <= 0.01) return
    const url = kivotosShardUrl(path)
    if (!url) return
    const el = new Audio(url)
    el.crossOrigin = 'anonymous'
    el.volume = clamp01(sfxVolume.value)
    sfxPool.add(el)
    const clean = () => {
      sfxPool.delete(el)
      el.onended = null
      el.onerror = null
    }
    el.onended = clean
    el.onerror = clean
    void el.play().catch(clean)
  }

  function playVoice(path: string): void {
    stopVoice()
    if (!enabled.value || !path || voiceVolume.value <= 0.01) return
    const url = kivotosShardUrl(path)
    if (!url) return
    const el = new Audio(url)
    el.crossOrigin = 'anonymous'
    el.volume = clamp01(voiceVolume.value)
    voiceEl = el
    el.onended = () => {
      if (voiceEl === el) voiceEl = null
    }
    el.onerror = () => {
      if (voiceEl === el) voiceEl = null
    }
    void el.play().catch(() => {
      if (voiceEl === el) voiceEl = null
    })
  }

  function syncStep(
    desiredBgm: { path: string; scale: number } | null,
    cues?: { se?: string; vo?: string },
  ): void {
    lastDesiredBgm = desiredBgm
    if (!enabled.value) return
    if (!desiredBgm) stopBgm(400)
    else playBgm(desiredBgm.path, desiredBgm.scale)

    if (cues?.se) playSfx(cues.se)
    if (cues?.vo) playVoice(cues.vo)
    else if (cues) stopVoice()
  }

  function stopAll(fadeMs = 200): void {
    stopBgm(fadeMs)
    stopVoice()
    for (const el of Array.from(sfxPool)) {
      try {
        el.pause()
        el.src = ''
      } catch {
        /* ignore */
      }
    }
    sfxPool.clear()
  }

  function toggleEnabled(currentDesiredBgm?: { path: string; scale: number } | null): void {
    if (currentDesiredBgm !== undefined) lastDesiredBgm = currentDesiredBgm
    enabled.value = !enabled.value
    if (enabled.value) {
      if (lastDesiredBgm) playBgm(lastDesiredBgm.path, lastDesiredBgm.scale)
    } else {
      stopAll(180)
    }
  }

  function setDucked(ducked: boolean): void {
    const next = ducked ? 0.25 : 1
    if (Math.abs(duckFactor - next) < 0.01) return
    duckFactor = next
    if (enabled.value && bgmEl) {
      rampBgm(clamp01(currentBgmScale * bgmVolume.value * duckFactor), ducked ? 160 : 320)
    }
  }

  watch(bgmVolume, () => {
    persist()
    if (enabled.value && bgmEl)
      rampBgm(clamp01(currentBgmScale * bgmVolume.value * duckFactor), 100)
  })

  watch(sfxVolume, () => {
    persist()
  })

  watch(voiceVolume, () => {
    persist()
    if (voiceEl) voiceEl.volume = clamp01(voiceVolume.value)
  })

  return {
    enabled,
    bgmVolume,
    sfxVolume,
    voiceVolume,
    currentBgmLabel,
    toggleEnabled,
    syncStep,
    stopAll,
    setDucked,
  }
}
