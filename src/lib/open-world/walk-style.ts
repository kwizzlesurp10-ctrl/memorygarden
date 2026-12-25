import type { ArtStyle, Season } from '@/lib/types'
import type { ScenePalette } from '@/lib/garden/palettes'
import { resolvePlantArtStyle } from '@/lib/garden/plant-art-style'

/**
 * Style-parameterized Walk rendering profile.
 * Keeps all six MemoryGarden plant art styles visually cohesive in 3D Walk mode
 * while preserving the pixel-art -> voxel translation path.
 */
export interface WalkStyleProfile {
  style: ArtStyle
  isVoxel: boolean
  /** Additive roughness shift applied to botanical & terrain PBR materials. */
  roughnessBias: number
  /** Subtle color value/luminance multiplier for plant materials. */
  colorLift: number
  /** Multiplier for metallic sheen on organic surfaces (lower = more painterly). */
  metalnessScale: number
  /** Fog range multiplier (>1 = slightly softer/closer atmospheric veil). */
  fogDensityScale: number
  /** Post-processing UnrealBloom strength multiplier. */
  bloomScale: number
  /** Subtle exposure adjustment layered over time-of-day exposure. */
  exposureOffset: number
  /** Pond shader shoreline & ripple softness factor (0.2 = crisp voxel, 0.9 = silky). */
  waterSoftness: number
  /** Procedural rock normal/bump depth scale (higher = crisper stone grain). */
  rockBumpScale: number
  /** Multiplier for seasonal hybrid dusk tint blending. */
  duskTintStrength: number
  /** Flat shading hint for stylized botanical surfaces. */
  preferFlatShading: boolean
}

const WALK_STYLE_PROFILES: Record<ArtStyle, WalkStyleProfile> = {
  watercolor: {
    style: 'watercolor',
    isVoxel: false,
    roughnessBias: 0.12,
    colorLift: 1.04,
    metalnessScale: 0.35,
    fogDensityScale: 1.0,
    bloomScale: 1.0,
    exposureOffset: 0.0,
    waterSoftness: 0.78,
    rockBumpScale: 0.24,
    duskTintStrength: 1.0,
    preferFlatShading: false,
  },
  'botanical-illustration': {
    style: 'botanical-illustration',
    isVoxel: false,
    roughnessBias: 0.18,
    colorLift: 0.98,
    metalnessScale: 0.2,
    fogDensityScale: 0.86,
    bloomScale: 0.62,
    exposureOffset: 0.04,
    waterSoftness: 0.54,
    rockBumpScale: 0.34,
    duskTintStrength: 0.82,
    preferFlatShading: false,
  },
  'pixel-art': {
    style: 'pixel-art',
    isVoxel: true,
    roughnessBias: 0,
    colorLift: 1.0,
    metalnessScale: 0,
    fogDensityScale: 0.92,
    bloomScale: 0,
    exposureOffset: 0.0,
    waterSoftness: 0.2,
    rockBumpScale: 0,
    duskTintStrength: 1.0,
    preferFlatShading: true,
  },
  'oil-painting': {
    style: 'oil-painting',
    isVoxel: false,
    roughnessBias: -0.04,
    colorLift: 1.06,
    metalnessScale: 0.65,
    fogDensityScale: 1.08,
    bloomScale: 1.12,
    exposureOffset: -0.02,
    waterSoftness: 0.72,
    rockBumpScale: 0.42,
    duskTintStrength: 1.15,
    preferFlatShading: false,
  },
  'studio-ghibli': {
    style: 'studio-ghibli',
    isVoxel: false,
    roughnessBias: 0.06,
    colorLift: 1.08,
    metalnessScale: 0.3,
    fogDensityScale: 0.95,
    bloomScale: 1.16,
    exposureOffset: 0.05,
    waterSoftness: 0.84,
    rockBumpScale: 0.28,
    duskTintStrength: 1.08,
    preferFlatShading: false,
  },
  photorealistic: {
    style: 'photorealistic',
    isVoxel: false,
    roughnessBias: -0.08,
    colorLift: 1.0,
    metalnessScale: 1.0,
    fogDensityScale: 1.02,
    bloomScale: 0.72,
    exposureOffset: 0.0,
    waterSoftness: 0.9,
    rockBumpScale: 0.56,
    duskTintStrength: 0.92,
    preferFlatShading: false,
  },
}

export function getWalkStyleProfile(style?: ArtStyle): WalkStyleProfile {
  return WALK_STYLE_PROFILES[resolvePlantArtStyle(style)]
}

/** Seasonal twilight hue accents used to gently color hybrid dusk fog & rim light. */
const SEASONAL_DUSK_ACCENT: Record<Season, string> = {
  spring: '#d99bb8', // sakura rose-gold dusk
  summer: '#e5a468', // warm amber twilight
  autumn: '#d47c4c', // burnished copper dusk
  winter: '#7e9ec9', // glacial indigo-silver dusk
}

const SEASONAL_FOG_BIAS: Record<Season, number> = {
  spring: 1.02,
  summer: 0.94,
  autumn: 1.06,
  winter: 1.12,
}

export interface HybridDuskAtmosphere {
  /** Smooth 0..1 dusk/twilight bell weight (peaks around starAlpha ~0.42). */
  duskWeight: number
  /** Smooth 0..1 deep-night weight. */
  nightWeight: number
  /** Seasonal dusk tint hex blended softly into fog & lights. */
  seasonalDuskHex: string
  /** Blend factor (0..0.38) for seasonal dusk tinting. */
  seasonalTintMix: number
  /** Computed fog near distance in meters. */
  fogNear: number
  /** Computed fog far distance in meters. */
  fogFar: number
  /** Normalized garden density (0..1 across 0..80 plants). */
  densityFactor: number
}

/**
 * Computes continuous, style-aware atmospheric perspective & seasonal hybrid dusk
 * parameters based on time-of-day palette, season, active art style, and plant density.
 */
export function computeHybridDuskAtmosphere(
  palette: ScenePalette,
  season: Season,
  style: ArtStyle | undefined,
  plantCount: number,
): HybridDuskAtmosphere {
  const profile = getWalkStyleProfile(style)
  const star = Math.max(0, Math.min(1, palette.starAlpha ?? 0))
  const mist = Math.max(0, Math.min(1, palette.mistAlpha ?? 0))

  // Smooth bell curve peaking at dusk/golden-hour twilight (starAlpha ~0.40)
  const duskRaw = Math.exp(-Math.pow((star - 0.4) / 0.24, 2))
  const duskWeight = star > 0.08 && star < 0.85 ? duskRaw : 0
  const nightWeight = Math.max(0, Math.min(1, (star - 0.48) / 0.42))

  // Gentle density scaling: lush 50-80 plant gardens gain subtle atmospheric depth
  const densityFactor = Math.max(0, Math.min(1, plantCount / 80))
  const seasonalBias = SEASONAL_FOG_BIAS[season] ?? 1.0

  // Keep nearby memories crystal-clear while softening the far woodland horizon
  const baseNear = profile.isVoxel
    ? 22 - nightWeight * 3
    : 40 - duskWeight * 6 - nightWeight * 9 - mist * 5
  const baseFar = profile.isVoxel
    ? 82 - nightWeight * 10
    : 142 - duskWeight * 14 - nightWeight * 22 - mist * 14

  const densityScale = 1 - densityFactor * 0.14
  const combinedScale = densityScale / Math.max(0.75, profile.fogDensityScale * seasonalBias)

  const fogNear = Math.max(16, Math.round(baseNear * combinedScale * 10) / 10)
  const fogFar = Math.max(fogNear + 34, Math.round(baseFar * combinedScale * 10) / 10)

  const seasonalTintMix = Math.min(
    0.38,
    (duskWeight * 0.26 + nightWeight * 0.12 + mist * 0.08) * profile.duskTintStrength,
  )

  return {
    duskWeight,
    nightWeight,
    seasonalDuskHex: SEASONAL_DUSK_ACCENT[season] ?? '#d99bb8',
    seasonalTintMix,
    fogNear,
    fogFar,
    densityFactor,
  }
}

export interface WalkComfortPrefs {
  /** Reduce/disable walking head-bob independently of OS prefers-reduced-motion. */
  reduceHeadBob: boolean
  /** Show gentle ground light trail toward the nearest plant needing tending or gift opening. */
  showTendingCue: boolean
  /** Show lightweight Three.js performance & draw-call debug overlay. */
  showDebugOverlay: boolean
}

export const WALK_COMFORT_PREFS_KEY = 'memorygarden:walk-comfort-prefs'

export const DEFAULT_WALK_COMFORT_PREFS: WalkComfortPrefs = {
  reduceHeadBob: false,
  showTendingCue: true,
  showDebugOverlay: false,
}

export function loadWalkComfortPrefs(): WalkComfortPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_WALK_COMFORT_PREFS }
  try {
    const raw = window.localStorage.getItem(WALK_COMFORT_PREFS_KEY)
    if (!raw) return { ...DEFAULT_WALK_COMFORT_PREFS }
    const parsed = JSON.parse(raw) as Partial<WalkComfortPrefs>
    return {
      reduceHeadBob: Boolean(parsed.reduceHeadBob),
      showTendingCue:
        parsed.showTendingCue === undefined
          ? DEFAULT_WALK_COMFORT_PREFS.showTendingCue
          : Boolean(parsed.showTendingCue),
      showDebugOverlay: Boolean(parsed.showDebugOverlay),
    }
  } catch {
    return { ...DEFAULT_WALK_COMFORT_PREFS }
  }
}

export function saveWalkComfortPrefs(prefs: WalkComfortPrefs): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(WALK_COMFORT_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore localStorage quota errors
  }
}
