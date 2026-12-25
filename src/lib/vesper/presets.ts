export type VesperVisualMode =
  | 'drift'
  | 'breath'
  | 'pulse'
  | 'smolder'
  | 'rain'
  | 'stutter'
  | 'bloom'
  | 'static'
  | 'code'
  | 'fade'
  | 'signal'

export type VesperPresetId =
  | 'vesper'
  | 'awakening'
  | 'club'
  | 'smolder'
  | 'rain'
  | 'stutter'
  | 'bloom'
  | 'static'
  | 'code'
  | 'fade'
  | 'signal'

export interface VesperPreset {
  id: VesperPresetId
  label: string
  mode: VesperVisualMode
  palette: readonly string[]
  bg: readonly [number, number, number]
  trail: number
  speed: number
}

/**
 * 1:1 mirror of VESPER's 11 audio-reactive visual presets (`vesper-player/src/visuals/presets.js`),
 * adapted for 3D Three.js translation in MemoryGarden's Sonic Sanctuary.
 */
export const VESPER_PRESETS: Record<VesperPresetId, VesperPreset> = {
  vesper: {
    id: 'vesper',
    label: 'Drift',
    mode: 'drift',
    palette: ['#8ab4ff', '#c6a0ff', '#7ee0c8', '#f0c36e', '#9ad0ff'],
    bg: [7, 8, 14],
    trail: 0.28,
    speed: 1,
  },
  awakening: {
    id: 'awakening',
    label: 'Awakening',
    mode: 'breath',
    palette: ['#b79cff', '#7fb8ff', '#9ff0ff', '#e6dcff'],
    bg: [7, 6, 16],
    trail: 0.24,
    speed: 0.7,
  },
  club: {
    id: 'club',
    label: 'Pulse / strobe',
    mode: 'pulse',
    palette: ['#b6ff3b', '#ff3bd4', '#3bf0ff', '#ffffff'],
    bg: [6, 4, 10],
    trail: 0.3,
    speed: 1.4,
  },
  smolder: {
    id: 'smolder',
    label: 'Smolder',
    mode: 'smolder',
    palette: ['#ff4a3d', '#b3262a', '#8c98a8', '#ff9a5c'],
    bg: [9, 5, 6],
    trail: 0.2,
    speed: 0.55,
  },
  rain: {
    id: 'rain',
    label: 'Spectral rain',
    mode: 'rain',
    palette: ['#8fe9ff', '#5fb8ff', '#c9f6ff', '#7ef0d0'],
    bg: [4, 9, 14],
    trail: 0.36,
    speed: 1,
  },
  stutter: {
    id: 'stutter',
    label: 'Stutter',
    mode: 'stutter',
    palette: ['#ffc65c', '#ffffff', '#5ce1ff', '#ff7a5c'],
    bg: [10, 8, 6],
    trail: 0.42,
    speed: 1.1,
  },
  bloom: {
    id: 'bloom',
    label: 'Bloom',
    mode: 'bloom',
    palette: ['#ff4fa3', '#ff9a3c', '#ffd65c', '#b05cff'],
    bg: [12, 4, 10],
    trail: 0.11,
    speed: 1.15,
  },
  static: {
    id: 'static',
    label: 'Static / glitch',
    mode: 'static',
    palette: ['#dfe8ff', '#9fb2d6', '#f3e6d0', '#7d8db0'],
    bg: [8, 9, 12],
    trail: 0.3,
    speed: 0.45,
  },
  code: {
    id: 'code',
    label: 'Code rain',
    mode: 'code',
    palette: ['#3dff9a', '#3df0ff', '#c8ffe4', '#ff3dc8'],
    bg: [2, 8, 6],
    trail: 0.14,
    speed: 1.2,
  },
  fade: {
    id: 'fade',
    label: 'Fading memory',
    mode: 'fade',
    palette: ['#b9a8e8', '#8a9ad8', '#e8b9d0', '#6a78a8'],
    bg: [6, 6, 12],
    trail: 0.06,
    speed: 0.4,
  },
  signal: {
    id: 'signal',
    label: 'Signal / waveform',
    mode: 'signal',
    palette: ['#fff4d6', '#ffd27a', '#bfefff', '#ffffff'],
    bg: [7, 7, 10],
    trail: 0.22,
    speed: 0.6,
  },
}

export const VESPER_PRESET_LIST: readonly VesperPreset[] = Object.values(VESPER_PRESETS)

export function getVesperPreset(id: string | undefined | null): VesperPreset {
  if (id && id in VESPER_PRESETS) {
    return VESPER_PRESETS[id as VesperPresetId]
  }
  return VESPER_PRESETS.vesper
}
