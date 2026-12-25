import {
  getVesperRelease,
  shuffleVesperTracks,
  vesperAllTracks,
  vesperReleases,
  type VesperTrack,
} from './catalog'

export type VesperPlaybackMode = 'album' | 'radio' | null

export interface VesperPlayerState {
  queue: readonly VesperTrack[]
  index: number
  mode: VesperPlaybackMode
  track: VesperTrack | null
  playing: boolean
  currentTime: number
  duration: number
  volume: number
  muted: boolean
  error: string | null
}

export interface VesperAudioSample {
  bass: number
  mid: number
  high: number
  level: number
  beat: boolean
  hasWave: boolean
  wave: Uint8Array
}

export interface VesperBandAnalyzerState {
  bass: number
  mid: number
  high: number
  level: number
  bassAvg: number
  lastBeatSec: number
  lastPhase: number
}

export function createBandAnalyzerState(): VesperBandAnalyzerState {
  return {
    bass: 0,
    mid: 0,
    high: 0,
    level: 0,
    bassAvg: 0.2,
    lastBeatSec: -10,
    lastPhase: 0,
  }
}

/**
 * Pure audio-band & onset beat extractor mirroring VESPER's `VisualEngine.readAudio()`,
 * with deterministic BPM-clock fallback when an AnalyserNode is unavailable or paused.
 */
export function computeAudioSample(
  freq: Uint8Array | null,
  wave: Uint8Array,
  state: VesperBandAnalyzerState,
  nowSec: number,
  bpm: number,
  playing: boolean,
): VesperAudioSample {
  let rawBass: number
  let rawMid: number
  let rawHigh: number
  let beat = false
  let hasWave: boolean

  if (freq && freq.length > 0 && playing) {
    const n = freq.length
    const avg = (lo: number, hi: number): number => {
      let sum = 0
      const end = Math.min(hi, n)
      for (let i = lo; i < end; i += 1) sum += freq[i]
      return sum / Math.max(1, end - lo) / 255
    }
    const scale = n / 512
    rawBass = avg(1, Math.max(2, Math.round(6 * scale)))
    rawMid = avg(Math.round(6 * scale), Math.round(60 * scale))
    rawHigh = avg(Math.round(60 * scale), Math.round(240 * scale))
    hasWave = true
    state.bassAvg = state.bassAvg * 0.94 + rawBass * 0.06
    if (
      rawBass > state.bassAvg * 1.18 + 0.03 &&
      rawBass > 0.32 &&
      nowSec - state.lastBeatSec > 0.24
    ) {
      beat = true
      state.lastBeatSec = nowSec
    }
  } else {
    const safeBpm = bpm > 20 ? bpm : 120
    const phase = (nowSec * safeBpm) / 60
    const frac = phase - Math.floor(phase)
    const kick = Math.exp(-frac * 7)
    const live = playing ? 1 : 0.45
    rawBass = (0.14 + 0.3 * kick) * live
    rawMid = (0.18 + 0.06 * Math.sin(nowSec * 1.7)) * live
    rawHigh = (0.1 + 0.05 * Math.sin(nowSec * 3.1)) * live
    hasWave = false
    if (Math.floor(phase) !== Math.floor(state.lastPhase)) {
      beat = true
      state.lastBeatSec = nowSec
    }
    state.lastPhase = phase
  }

  state.bass = state.bass * 0.55 + rawBass * 0.45
  state.mid = state.mid * 0.7 + rawMid * 0.3
  state.high = state.high * 0.7 + rawHigh * 0.3
  state.level = state.bass * 0.5 + state.mid * 0.35 + state.high * 0.15

  return {
    bass: state.bass,
    mid: state.mid,
    high: state.high,
    level: state.level,
    beat,
    hasWave,
    wave,
  }
}

export function formatVesperTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

type Listener = (state: VesperPlayerState) => void

/**
 * Self-contained VESPER audio playback + Web Audio FFT analyser controller.
 * Streams CORS-enabled MP3s from VESPER's Vercel host without requiring React context.
 */
export class VesperAudioController {
  private audio: HTMLAudioElement | null = null
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private sourceNode: MediaElementAudioSourceNode | null = null
  private freq = new Uint8Array(512)
  private wave = new Uint8Array(1024)
  private readonly analyzerState = createBandAnalyzerState()
  private readonly listeners = new Set<Listener>()
  private disposed = false

  private state: VesperPlayerState = {
    queue: vesperReleases[0]?.tracks ?? vesperAllTracks,
    index: 0,
    mode: 'album',
    track: vesperReleases[0]?.tracks[0] ?? vesperAllTracks[0] ?? null,
    playing: false,
    currentTime: 0,
    duration: 0,
    volume: 0.85,
    muted: false,
    error: null,
  }

  private readonly onPlay = () => {
    this.updateState({ playing: true, error: null })
  }
  private readonly onPause = () => {
    this.updateState({ playing: false })
  }
  private readonly onTimeUpdate = () => {
    if (!this.audio) return
    this.updateState({ currentTime: this.audio.currentTime || 0 })
  }
  private readonly onMetadata = () => {
    if (!this.audio) return
    this.updateState({
      duration: Number.isFinite(this.audio.duration) ? this.audio.duration : 0,
    })
  }
  private readonly onEnded = () => {
    this.next(1)
  }
  private readonly onError = () => {
    const title = this.state.track?.title ?? 'track'
    this.updateState({
      playing: false,
      error: `Could not stream ${title}. Check your connection or VESPER media host.`,
    })
  }

  constructor() {
    if (typeof document !== 'undefined') {
      const audio = document.createElement('audio')
      audio.preload = 'metadata'
      audio.crossOrigin = 'anonymous'
      audio.setAttribute('playsinline', '')
      audio.volume = this.state.volume
      audio.addEventListener('play', this.onPlay)
      audio.addEventListener('pause', this.onPause)
      audio.addEventListener('timeupdate', this.onTimeUpdate)
      audio.addEventListener('loadedmetadata', this.onMetadata)
      audio.addEventListener('durationchange', this.onMetadata)
      audio.addEventListener('ended', this.onEnded)
      audio.addEventListener('error', this.onError)
      this.audio = audio
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    listener(this.state)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState(): VesperPlayerState {
    return this.state
  }

  private updateState(patch: Partial<VesperPlayerState>): void {
    if (this.disposed) return
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l(this.state)
  }

  private ensureGraph(): void {
    if (this.disposed || !this.audio) return
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return
      try {
        const ctx = new AudioCtx()
        const source = ctx.createMediaElementSource(this.audio)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 1024
        analyser.smoothingTimeConstant = 0.8
        source.connect(analyser)
        analyser.connect(ctx.destination)
        this.ctx = ctx
        this.sourceNode = source
        this.analyser = analyser
        this.freq = new Uint8Array(analyser.frequencyBinCount)
        this.wave = new Uint8Array(analyser.fftSize)
      } catch {
        this.ctx = null
        this.analyser = null
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined)
    }
  }

  private syncMediaSession(track: VesperTrack): void {
    const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined
    if (!ms || typeof window === 'undefined' || !('MediaMetadata' in window)) return
    try {
      ms.metadata = new window.MediaMetadata({
        title: track.title,
        artist: track.artistName,
        album: track.releaseTitle,
        artwork: [{ src: track.cover, sizes: '512x512', type: 'image/jpeg' }],
      })
      ms.setActionHandler('play', () => this.toggle())
      ms.setActionHandler('pause', () => this.toggle())
      ms.setActionHandler('nexttrack', () => this.next(1))
      ms.setActionHandler('previoustrack', () => this.next(-1))
    } catch {
      // ignore unsupported MediaSession operations
    }
  }

  private playAt(queue: readonly VesperTrack[], index: number, mode: VesperPlaybackMode): void {
    const track = queue[index] ?? null
    if (!track) return
    this.updateState({
      queue,
      index,
      mode,
      track,
      currentTime: 0,
      duration: 0,
      error: null,
    })
    this.syncMediaSession(track)
    if (!this.audio) return
    this.audio.src = track.src
    this.ensureGraph()
    const playPromise = this.audio.play()
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        this.updateState({ playing: false })
      })
    }
  }

  playTrackById(trackId: string): void {
    const release = vesperReleases.find((r) => r.tracks.some((t) => t.id === trackId))
    if (!release) return
    const idx = release.tracks.findIndex((t) => t.id === trackId)
    if (idx < 0) return
    this.playAt(release.tracks, idx, 'album')
  }

  playRelease(slug: string, index = 0, opts?: { shuffle?: boolean }): void {
    const release = getVesperRelease(slug) ?? vesperReleases[0]
    if (!release || release.tracks.length === 0) return
    const list = opts?.shuffle ? shuffleVesperTracks(release.tracks) : release.tracks
    const safeIdx = opts?.shuffle ? 0 : Math.max(0, Math.min(index, list.length - 1))
    this.playAt(list, safeIdx, 'album')
  }

  startRadio(): void {
    const { queue, index, mode, track } = this.state
    if (mode === 'radio' && track) {
      if (this.audio?.paused) this.toggle()
      return
    }
    if (track && this.audio && !this.audio.paused) {
      const rest = shuffleVesperTracks(vesperAllTracks.filter((t) => t.id !== track.id))
      this.updateState({
        queue: [track, ...rest],
        index: 0,
        mode: 'radio',
      })
      return
    }
    this.playAt(shuffleVesperTracks(vesperAllTracks, queue[index]?.id), 0, 'radio')
  }

  toggle(): void {
    if (!this.audio) return
    if (!this.state.track) {
      if (vesperReleases[0]) this.playRelease(vesperReleases[0].slug, 0)
      return
    }
    if (!this.audio.src) {
      this.playAt(this.state.queue, this.state.index, this.state.mode ?? 'album')
      return
    }
    if (this.audio.paused) {
      this.ensureGraph()
      void this.audio.play().catch(() => this.updateState({ playing: false }))
    } else {
      this.audio.pause()
    }
  }

  next(dir: 1 | -1 = 1): void {
    const { queue, index, mode } = this.state
    if (!queue.length) return
    if (dir < 0 && this.audio && this.audio.currentTime > 3) {
      this.audio.currentTime = 0
      this.updateState({ currentTime: 0 })
      return
    }
    if (mode === 'radio') {
      if (dir < 0) {
        if (index > 0) this.playAt(queue, index - 1, mode)
        else if (this.audio) {
          this.audio.currentTime = 0
          this.updateState({ currentTime: 0 })
        }
        return
      }
      let nextQueue: readonly VesperTrack[] = queue
      if (index + 1 >= queue.length) {
        nextQueue = queue
          .slice(-20)
          .concat(shuffleVesperTracks(vesperAllTracks, queue[queue.length - 1]?.id))
      }
      const nextIndex = nextQueue === queue ? index + 1 : Math.min(20, queue.length)
      this.playAt(nextQueue, nextIndex, mode)
      return
    }
    this.playAt(queue, (index + dir + queue.length) % queue.length, mode ?? 'album')
  }

  seek(fraction: number): void {
    if (!this.audio || !Number.isFinite(this.audio.duration)) return
    const clamped = Math.max(0, Math.min(1, fraction))
    this.audio.currentTime = clamped * this.audio.duration
    this.updateState({ currentTime: this.audio.currentTime })
  }

  setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol))
    if (this.audio) {
      this.audio.volume = clamped
      if (clamped > 0 && this.audio.muted) this.audio.muted = false
    }
    this.updateState({ volume: clamped, muted: clamped === 0 })
  }

  toggleMute(): void {
    const nextMuted = !this.state.muted
    if (this.audio) this.audio.muted = nextMuted
    this.updateState({ muted: nextMuted })
  }

  stop(): void {
    if (this.audio) {
      this.audio.pause()
    }
    this.updateState({ playing: false })
  }

  sampleAudio(nowSec: number): VesperAudioSample {
    const bpm = this.state.track?.bpm ?? 120
    if (this.analyser && this.state.playing) {
      this.analyser.getByteFrequencyData(this.freq)
      this.analyser.getByteTimeDomainData(this.wave)
      return computeAudioSample(this.freq, this.wave, this.analyzerState, nowSec, bpm, true)
    }
    return computeAudioSample(null, this.wave, this.analyzerState, nowSec, bpm, this.state.playing)
  }

  dispose(): void {
    this.disposed = true
    this.listeners.clear()
    if (this.audio) {
      this.audio.pause()
      this.audio.removeEventListener('play', this.onPlay)
      this.audio.removeEventListener('pause', this.onPause)
      this.audio.removeEventListener('timeupdate', this.onTimeUpdate)
      this.audio.removeEventListener('loadedmetadata', this.onMetadata)
      this.audio.removeEventListener('durationchange', this.onMetadata)
      this.audio.removeEventListener('ended', this.onEnded)
      this.audio.removeEventListener('error', this.onError)
      this.audio.removeAttribute('src')
      this.audio.load()
      this.audio = null
    }
    try {
      this.sourceNode?.disconnect()
      this.analyser?.disconnect()
    } catch {
      // ignore audio node disconnect errors
    }
    this.sourceNode = null
    this.analyser = null
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined)
      this.ctx = null
    }
  }
}
