import * as THREE from 'three'
import type { ArtStyle, Season } from '@/lib/types'
import { gardenRng } from '@/lib/garden/prng'
import type { ScenePalette } from '@/lib/garden/palettes'
import type { GardenWorld } from '@/lib/open-world/types'
import { computeHybridDuskAtmosphere, getWalkStyleProfile } from '@/lib/open-world/walk-style'
import { isWalkCaptureSession } from '@/lib/open-world/walk-capture-bridge'
import {
  buildMinecraftSteppedHills,
  MINECRAFT_WALK_ROCK_CLUSTERS,
  minecraftAnalyticSurfaceY,
  minecraftGrassTexture,
  minecraftGrassTufts,
  minecraftPathTexture,
  minecraftPondShoreTexture,
  minecraftSkyTexture,
  minecraftWaterBlockTexture,
  voxelLogStump,
  voxelMaterial,
  voxelRockCluster,
} from './minecraft-visual'
import { GARDEN_AMBIENT_FENCE, GARDEN_AMBIENT_STUMP } from '@/lib/open-world/garden-scenery-capture'
import {
  createAtmosphericSkyMaterial,
  createAuroraShaderMaterial,
  createReflectiveWaterMaterial,
  createSoftGlowParticleMaterial,
  createStarfield,
  createStarlightBasinMaterial,
  updateAtmosphericSkyUniforms,
  updateReflectiveWaterUniforms,
} from './shaders'
import { createGlowHaloSprite } from './atmosphere'
import {
  buildCozyGardenShed,
  buildGrandfatherSakura,
  buildHorizonMountainRings,
  buildMeadowGrassAndWildflowers,
  buildOrnatePergola,
  buildPondEcosystem,
  buildSanctuaryArchway,
  type MeadowHandle,
} from './landmarks'
import {
  buildAnimatedKoiSchool,
  buildFairyLightGarlands,
  buildPondViewingDeck,
  buildWeatherRainSystem,
  buildWoodlandPerimeter,
  type WalkWeatherMode,
} from './enhancements'

export interface TerrainHandle {
  root: THREE.Group
  ground: THREE.Mesh
  water: THREE.Mesh
  sky: THREE.Mesh
  fogColor: THREE.Color
  surfaceY?: (x: number, z: number) => number
  tick?: (time: number, dt: number) => void
  setWeatherMode?: (mode: WalkWeatherMode) => void
  dispose: () => void
  recolor: (palette: ScenePalette, season?: Season, artStyle?: ArtStyle, plantCount?: number) => void
}

function hexColor(hex: string): THREE.Color {
  return new THREE.Color(hex)
}

function twilightSceneryColor(palette: ScenePalette, base: string, twilight: boolean): THREE.Color {
  const color = new THREE.Color(base)
  if (!twilight) return color
  color.lerp(new THREE.Color(palette.hills[0] ?? palette.silSoft), 0.62)
  color.lerp(new THREE.Color(palette.hills[1] ?? palette.silSoft), 0.28)
  return color
}

function twilightSceneryMat(
  palette: ScenePalette,
  base: string,
  twilight: boolean,
  starAlpha: number,
  roughness = 0.88,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: twilightSceneryColor(palette, base, twilight),
    roughness,
    emissive: twilight ? (palette.hills[0] ?? palette.glow ?? palette.silSoft) : '#000000',
    emissiveIntensity: twilight ? 0.22 + starAlpha * 0.24 : 0,
  })
}

function watercolorMeadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(c)
  const rng = gardenRng(311)

  // High-key neutral botanical base so material color cleanly tints across every time of day
  ctx.fillStyle = '#dde4d5'
  ctx.fillRect(0, 0, 512, 512)

  // Soft watercolor washes for organic sunlit & shaded meadow patches
  for (let p = 0; p < 110; p++) {
    const px = rng() * 512
    const py = rng() * 512
    const pr = 18 + rng() * 48
    const g = ctx.createRadialGradient(px, py, 0, px, py, pr)
    g.addColorStop(0, p % 3 === 0 ? '#eef4e4' : p % 3 === 1 ? '#b7c6ad' : '#cdd8c2')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.globalAlpha = 0.34
    ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2)
  }

  // Painterly grass blade texture strokes
  for (let i = 0; i < 4200; i++) {
    const x = rng() * 512
    const y = rng() * 512
    const band = i % 7
    ctx.fillStyle = band === 0 ? '#f4f8eb' : band <= 2 ? '#a9ba9f' : '#c9d5bf'
    ctx.globalAlpha = 0.18 + rng() * 0.24
    const h = 3 + rng() * (band < 2 ? 7 : 4)
    ctx.fillRect(x, y, 1.2 + rng() * 2.2, h)
  }

  // Subtle clover & earthy flecks
  for (let s = 0; s < 280; s++) {
    ctx.fillStyle = s % 3 === 0 ? '#c4bca6' : '#f2f6e8'
    ctx.globalAlpha = 0.14 + rng() * 0.14
    const w = 2.5 + rng() * 5.0
    ctx.fillRect(rng() * 512, rng() * 512, w, w * 0.65)
  }

  ctx.globalAlpha = 1
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(14, 14)
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

function grassTexture(palette: ScenePalette): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(c)
  const rng = gardenRng(311)
  const base = palette.hills[1] ?? '#2c163c'
  const light = palette.hills[0] ?? '#4e2749'
  const deep = palette.hills[2] ?? palette.silSoft ?? '#241536'
  const soil = palette.bank ?? light

  ctx.fillStyle = base
  ctx.fillRect(0, 0, 512, 512)

  // Soft watercolor washes for organic dappled meadow patches
  for (let p = 0; p < 95; p++) {
    const px = rng() * 512
    const py = rng() * 512
    const pr = 16 + rng() * 44
    const g = ctx.createRadialGradient(px, py, 0, px, py, pr)
    g.addColorStop(0, p % 3 === 0 ? light : p % 3 === 1 ? deep : base)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.globalAlpha = 0.24
    ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2)
  }

  // Painterly curved grass strokes
  for (let i = 0; i < 4200; i++) {
    const x = rng() * 512
    const y = rng() * 512
    const band = i % 7
    ctx.fillStyle = band === 0 ? light : band <= 2 ? deep : base
    ctx.globalAlpha = 0.14 + rng() * 0.24
    const h = 3 + rng() * (band < 2 ? 7 : 4)
    ctx.fillRect(x, y, 1.2 + rng() * 2.2, h)
  }

  // Subtle moss & earthy flecks
  for (let s = 0; s < 260; s++) {
    ctx.fillStyle = s % 3 === 0 ? soil : light
    ctx.globalAlpha = 0.08 + rng() * 0.12
    const w = 2.5 + rng() * 5.5
    ctx.fillRect(rng() * 512, rng() * 512, w, w * 0.65)
  }

  ctx.globalAlpha = 1
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(14, 14)
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

/** Shimmer bands + depth wash — aligned with 2D `bandWaterShimmerLinesD` palette. */
function watercolorWaterTexture(palette: ScenePalette): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const ctx = c.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(c)
  const shallow = palette.waterTint[0] ?? '#5ab8c8'
  const deep = palette.waterTint[1] ?? '#1a5870'
  const ripple = palette.ripple ?? palette.sky[2] ?? '#a8d8f0'
  const wash = ctx.createLinearGradient(0, 0, 0, 256)
  wash.addColorStop(0, shallow)
  wash.addColorStop(0.48, shallow)
  wash.addColorStop(1, deep)
  ctx.fillStyle = wash
  ctx.fillRect(0, 0, 256, 256)
  const depth = ctx.createRadialGradient(118, 138, 10, 128, 148, 150)
  depth.addColorStop(0, 'rgba(255,255,255,0.14)')
  depth.addColorStop(0.45, 'rgba(0,48,72,0.06)')
  depth.addColorStop(1, 'rgba(0,28,48,0.38)')
  ctx.fillStyle = depth
  ctx.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 11; i++) {
    const yBase = 18 + i * 22
    ctx.strokeStyle = ripple
    ctx.globalAlpha = 0.34 + (i % 2) * 0.16
    ctx.lineWidth = 2 + (i % 3 === 0 ? 1 : 0)
    ctx.beginPath()
    for (let x = 0; x <= 256; x += 5) {
      const y = yBase + Math.sin(x * 0.048 + i * 1.1) * (3 + (i % 2))
      if (x === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
    ctx.strokeStyle = 'rgba(248,252,255,0.55)'
    ctx.globalAlpha = 0.12 + (i % 2) * 0.06
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let x = 0; x <= 256; x += 5) {
      const y = yBase + 1.5 + Math.sin(x * 0.048 + i * 1.1 + 0.4) * (2.5 + (i % 2))
      if (x === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(2.2, 2.2)
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

/** Pixel day sky — smooth gradient (no banded arcs). */
function skyTexture(palette: ScenePalette): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 8
  c.height = 256
  const ctx = c.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(c)
  const g = ctx.createLinearGradient(0, 0, 0, 256)
  const sky = palette.sky
  const star = palette.starAlpha ?? 0
  const twilight = star > 0.22
  const top = sky[0] ?? '#070619'
  const upper = sky[1] ?? sky[0] ?? '#1d1748'
  const mid = twilight ? (sky[3] ?? sky[2] ?? '#8a4a7d') : (sky[2] ?? '#472a68')
  const lower = twilight ? (sky[4] ?? sky[3] ?? '#d97a4e') : (sky[3] ?? sky[2] ?? '#8a4a7d')
  const horizon = sky[sky.length - 1] ?? '#d98a86'
  g.addColorStop(0, top)
  g.addColorStop(0.32, upper)
  g.addColorStop(0.58, mid)
  g.addColorStop(0.82, lower)
  g.addColorStop(1, horizon)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 8, 256)
  const tex = new THREE.CanvasTexture(c)
  tex.needsUpdate = true
  return tex
}

/** Watercolor walk — violet/rose zenith with amber horizon and soft bloom (not flat fill). */
export function watercolorSkyTexture(palette: ScenePalette): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 256
  const ctx = c.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(c)
  const g = ctx.createLinearGradient(0, 0, 0, 256)
  const sky = palette.sky
  const star = palette.starAlpha ?? 0
  const twilight = star > 0.22
  const zenith = twilight ? '#4a3268' : (sky[0] ?? '#070619')
  const upper = twilight ? '#5a3e6a' : (sky[1] ?? '#2a2858')
  const roseBand = twilight ? '#7a4f72' : (sky[2] ?? '#8868a8')
  const amber = twilight ? '#e0a070' : (sky[3] ?? '#c89888')
  const horizon = twilight ? '#f0c090' : (sky[sky.length - 1] ?? '#e8b8a0')
  g.addColorStop(0, zenith)
  g.addColorStop(0.18, upper)
  g.addColorStop(0.42, roseBand)
  g.addColorStop(0.68, amber)
  g.addColorStop(0.88, horizon)
  g.addColorStop(1, twilight ? '#ffe8d0' : horizon)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 512, 256)
  if (twilight) {
    const bloom = ctx.createRadialGradient(256, 228, 12, 256, 238, 120)
    bloom.addColorStop(0, 'rgba(255, 235, 200, 0.72)')
    bloom.addColorStop(0.35, 'rgba(255, 200, 140, 0.38)')
    bloom.addColorStop(0.7, 'rgba(255, 168, 110, 0.12)')
    bloom.addColorStop(1, 'rgba(255, 140, 90, 0)')
    ctx.fillStyle = bloom
    ctx.fillRect(0, 170, 512, 86)
    for (let band = 0; band < 5; band++) {
      ctx.fillStyle = `rgba(255, 210, 170, ${0.03 + band * 0.01})`
      ctx.fillRect(0, 200 + band * 11, 512, 8)
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.needsUpdate = true
  return tex
}

function watercolorRockTexture(palette: ScenePalette, seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(c)
  const base = palette.bank ?? '#6b5d54'
  const shadow = palette.hills[1] ?? '#4a3838'
  const moss = palette.hills[0] ?? palette.silSoft ?? '#5a8a5a'
  const highlight = palette.hills[2] ?? '#a89888'
  const rng = gardenRng(seed + 880)
  const wash = ctx.createRadialGradient(64, 72, 8, 64, 64, 86)
  wash.addColorStop(0, highlight)
  wash.addColorStop(0.55, base)
  wash.addColorStop(1, shadow)
  ctx.fillStyle = wash
  ctx.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 48; i++) {
    const px = rng() * 128
    const py = rng() * 128
    ctx.fillStyle = i % 3 === 0 ? shadow : base
    ctx.globalAlpha = 0.08 + rng() * 0.14
    ctx.beginPath()
    ctx.ellipse(px, py, 4 + rng() * 10, 2 + rng() * 6, rng() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }
  for (let m = 0; m < 14; m++) {
    ctx.fillStyle = moss
    ctx.globalAlpha = 0.22 + rng() * 0.28
    const mx = rng() * 128
    const my = 70 + rng() * 50
    ctx.beginPath()
    ctx.ellipse(mx, my, 8 + rng() * 16, 4 + rng() * 8, rng() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

/** Procedural monochrome stone-grain bump map giving watercolor boulders tactile softness without extra geometry. */
function watercolorRockBumpTexture(seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(c)
  const rng = gardenRng(seed + 1441)
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 90; i++) {
    const px = rng() * 128
    const py = rng() * 128
    const shade = Math.round(92 + rng() * 78)
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`
    ctx.globalAlpha = 0.22 + rng() * 0.2
    ctx.beginPath()
    ctx.ellipse(px, py, 5 + rng() * 14, 3 + rng() * 9, rng() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

function watercolorWoodTexture(palette: ScenePalette): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(c)
  const grain = palette.bank ?? '#543825'
  const warm = palette.hills[2] ?? '#8a7058'
  ctx.fillStyle = grain
  ctx.fillRect(0, 0, 128, 128)
  for (let y = 0; y < 128; y += 3) {
    ctx.strokeStyle = y % 9 === 0 ? warm : grain
    ctx.globalAlpha = 0.35 + (y % 7) * 0.04
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(0, y + Math.sin(y * 0.2) * 2)
    ctx.lineTo(128, y + Math.cos(y * 0.15) * 2)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

function watercolorPathTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const ctx = c.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(c)
  const rng = gardenRng(612)
  ctx.fillStyle = '#756858'
  ctx.fillRect(0, 0, 256, 256)
  // Soft organic garden gravel & mossy stone speckles
  for (let i = 0; i < 650; i++) {
    const px = rng() * 256
    const py = rng() * 256
    const r = 1.5 + rng() * 5.5
    ctx.fillStyle =
      i % 5 === 0 ? '#556848' : i % 3 === 0 ? '#9c8f7d' : i % 2 === 0 ? '#625648' : '#857766'
    ctx.globalAlpha = 0.25 + rng() * 0.35
    ctx.beginPath()
    ctx.ellipse(px, py, r * 1.2, r * 0.85, rng() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(1.5, 16)
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

function pathRibbon(points: { x: number; z: number }[], width: number): THREE.BufferGeometry {
  const half = width / 2
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const dirs: { x: number; z: number }[] = []
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)]
    const next = points[Math.min(points.length - 1, i + 1)]
    let dx = next.x - prev.x
    let dz = next.z - prev.z
    const len = Math.hypot(dx, dz) || 1
    dx /= len
    dz /= len
    dirs.push({ x: -dz, z: dx })
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    const n = dirs[i]
    positions.push(p.x + n.x * half, 0.032, p.z + n.z * half)
    positions.push(p.x - n.x * half, 0.032, p.z - n.z * half)
    const v = i / (points.length - 1 || 1)
    uvs.push(0, v, 1, v)
    if (i < points.length - 1) {
      const b = i * 2
      // Upward (+Y) counter-clockwise winding so paths are properly visible from above
      indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

export function buildTerrain(
  world: GardenWorld,
  palette: ScenePalette,
  reducedMotion: boolean,
  minecraftMode = false,
  artStyle: ArtStyle = 'watercolor',
  season: Season = 'spring',
): TerrainHandle {
  const root = new THREE.Group()
  root.name = 'terrain'
  const disposables: { dispose: () => void }[] = []
  const track = <T extends { dispose: () => void }>(obj: T): T => {
    disposables.push(obj)
    return obj
  }

  const styleProfile = getWalkStyleProfile(minecraftMode ? 'pixel-art' : artStyle)
  const starAlpha = palette.starAlpha ?? 0
  const isNight = starAlpha > 0.45
  const twilight = starAlpha > 0.22

  // ── Ground Plane ────────────────────────────────────────────────────────
  const planeW = world.bounds.maxX - world.bounds.minX + 16
  const planeD = world.bounds.maxZ - world.bounds.minZ + 16
  const richWalkGround = !minecraftMode && !isWalkCaptureSession()
  const grassTex = track(
    minecraftMode
      ? minecraftGrassTexture(palette, planeW, planeD)
      : richWalkGround
        ? watercolorMeadowTexture()
        : grassTexture(palette),
  )
  const computeRichMeadowTint = (pal: ScenePalette): THREE.Color => {
    const s = pal.starAlpha ?? 0
    const deepNight = s >= 0.55
    const tw = s > 0.18 && !deepNight
    const isWinter = (pal.snowAlpha ?? 0) > 0.35
    const isAutumn = (pal.leafAlpha ?? 0) > 0.7 && (pal.petalAlpha ?? 0) < 0.2
    const c = new THREE.Color(isWinter ? '#7898ac' : isAutumn ? '#7d7344' : '#4a8552')
    if (deepNight) {
      c.lerp(new THREE.Color('#214554'), 0.56)
    } else if (tw) {
      c.lerp(new THREE.Color('#685c42'), 0.32)
    }
    return c
  }
  const groundTint = richWalkGround
    ? computeRichMeadowTint(palette)
    : new THREE.Color(palette.hills[1] ?? '#2c163c')
  if (!richWalkGround && !minecraftMode && twilight) {
    groundTint.lerp(new THREE.Color(palette.hills[0] ?? palette.silSoft), 0.48 + starAlpha * 0.2)
    groundTint.lerp(new THREE.Color(palette.hills[2] ?? palette.hills[1] ?? '#6a5a62'), 0.28)
    groundTint.lerp(new THREE.Color(palette.sky[4] ?? palette.glow ?? '#c8a898'), 0.08 + starAlpha * 0.06)
  } else if (minecraftMode && twilight) {
    groundTint.lerp(new THREE.Color(palette.hills[0] ?? palette.silSoft), 0.55 + starAlpha * 0.28)
  }
  const minecraftDayGrassEmissive = new THREE.Color('#5fa037')
  const minecraftNightGrassEmissive = new THREE.Color(palette.hills[1] ?? '#2a4a38').lerp(
    new THREE.Color(palette.sky[3] ?? palette.hills[0] ?? '#4a5a68'),
    0.38 + starAlpha * 0.22,
  )
  const groundMat = track(
    minecraftMode
      ? new THREE.MeshLambertMaterial({
          map: grassTex,
          color: new THREE.Color(twilight ? '#5a6e62' : '#ffffff'),
          emissive: twilight ? minecraftNightGrassEmissive : minecraftDayGrassEmissive,
          emissiveIntensity: twilight ? 0.05 + starAlpha * 0.09 : 0.32,
        })
      : richWalkGround
        ? new THREE.MeshStandardMaterial({
            map: grassTex,
            color: groundTint,
            roughness: 0.92,
            emissive: isNight ? '#112c3c' : twilight ? '#302518' : '#000000',
            emissiveIntensity: isNight ? 0.18 : twilight ? 0.14 : 0,
          })
        : new THREE.MeshStandardMaterial({
            map: grassTex,
            color: groundTint,
            roughness: twilight ? 0.84 : 0.95,
            emissive: twilight ? (palette.hills[0] ?? palette.glow ?? palette.silSoft) : '#000000',
            emissiveIntensity: twilight ? 0.22 + starAlpha * 0.22 : 0,
          }),
  )
  const ground = new THREE.Mesh(
    track(new THREE.PlaneGeometry(world.bounds.maxX - world.bounds.minX + 16, world.bounds.maxZ - world.bounds.minZ + 16)),
    groundMat,
  )
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  root.add(ground)
  const surfaceY = minecraftMode ? buildMinecraftSteppedHills(root, track, palette) : undefined
  const walkCapture = isWalkCaptureSession()
  if (minecraftMode) {
    const hillTop = (x: number, z: number) => minecraftAnalyticSurfaceY(Math.round(x), Math.round(z))
    minecraftGrassTufts(world, palette, root, track, hillTop)
  }

  // ── Gentle Flowerbed Soil Berms (legacy non-rich fallback only) ─────────
  const soilBermMat = track(
    new THREE.MeshStandardMaterial({ color: palette.hills[0] ?? '#3a1f33', roughness: 0.98 }),
  )
  if (!minecraftMode && !richWalkGround) {
    const bermGeo = track(new THREE.SphereGeometry(1, 10, 8))
    const bermPositions = [
      { x: -14, z: -10, sx: 8.5, sz: 6.5 },
      { x: 12, z: -16, sx: 9.0, sz: 7.0 },
      { x: -18, z: 12, sx: 7.5, sz: 8.0 },
      { x: 16, z: 8, sx: 8.0, sz: 7.5 },
      { x: 0, z: -22, sx: 10.0, sz: 6.0 },
    ]
    for (const berm of bermPositions) {
      const mesh = new THREE.Mesh(bermGeo, soilBermMat)
      mesh.scale.set(berm.sx, 0.4, berm.sz)
      mesh.position.set(berm.x, -0.15, berm.z)
      mesh.receiveShadow = true
      root.add(mesh)
    }
  }

  // ── Pathway Ribbon & Flagstone Stepping Stones ──────────────────────────
  const pathTex = minecraftMode ? track(minecraftPathTexture(palette, Math.max(planeW, planeD))) : null
  const wcPathTex = richWalkGround ? track(watercolorPathTexture()) : null
  const pathMat = track(
    minecraftMode && pathTex
      ? new THREE.MeshLambertMaterial({ map: pathTex, color: new THREE.Color('#ffffff') })
      : richWalkGround && wcPathTex
        ? new THREE.MeshStandardMaterial({
            map: wcPathTex,
            color: '#9b8d7a',
            roughness: 0.94,
            transparent: true,
            opacity: 0.72,
          })
        : new THREE.MeshStandardMaterial({ color: palette.bank, roughness: 1 }),
  )
  const steppingStoneMat = track(
    minecraftMode && pathTex
      ? new THREE.MeshLambertMaterial({ map: pathTex, color: new THREE.Color('#ffffff') })
      : richWalkGround
        ? new THREE.MeshStandardMaterial({ color: '#b2a490', roughness: 0.84, metalness: 0.04 })
        : new THREE.MeshStandardMaterial({ color: palette.bank, roughness: 0.85, metalness: 0.05 }),
  )
  const stoneGeo = track(new THREE.CylinderGeometry(0.42, 0.48, 0.045, 7))

  for (const path of world.paths) {
    if (path.points.length < 2) continue
    if (minecraftMode && walkCapture) continue
    const ribbon = new THREE.Mesh(track(pathRibbon(path.points, path.width * (richWalkGround ? 0.88 : 1))), pathMat)
    ribbon.receiveShadow = true
    root.add(ribbon)

    if (richWalkGround) {
      // Dense hand-laid flagstone stepping stones along every segment (avoiding pond interior)
      let stoneIdx = 0
      for (let i = 0; i < path.points.length - 1; i++) {
        const a = path.points[i]
        const b = path.points[i + 1]
        const segLen = Math.hypot(b.x - a.x, b.z - a.z)
        const steps = Math.max(1, Math.floor(segLen / 1.45))
        for (let s = 0; s < steps; s++) {
          const frac = s / steps
          const sx = a.x + (b.x - a.x) * frac + (((stoneIdx % 3) - 1) * 0.22)
          const sz = a.z + (b.z - a.z) * frac + ((((stoneIdx + 1) % 3) - 1) * 0.16)
          if (Math.hypot(sx - world.pond.x, sz - world.pond.z) < world.pond.radius + 0.55) {
            stoneIdx++
            continue
          }
          const stone = new THREE.Mesh(stoneGeo, steppingStoneMat)
          const sc = 0.78 + ((stoneIdx * 17) % 5) * 0.11
          stone.scale.set(sc * 1.12, 1, sc * 0.86)
          stone.position.set(sx, 0.044, sz)
          stone.rotation.y = (stoneIdx * 0.9) % Math.PI
          stone.receiveShadow = true
          root.add(stone)
          stoneIdx++
        }
      }
    } else {
      for (let i = 0; i < path.points.length; i += 2) {
        const pt = path.points[i]
        const stone = new THREE.Mesh(stoneGeo, steppingStoneMat)
        const s = 0.85 + ((i * 17) % 5) * 0.1
        stone.scale.set(s, 1, s * 0.9)
        stone.position.set(pt.x + ((i % 3) - 1) * 0.15, 0.045, pt.z + (((i + 1) % 3) - 1) * 0.15)
        stone.rotation.y = (i * 0.7) % Math.PI
        stone.receiveShadow = true
        root.add(stone)
      }
    }
  }

  // ── Pond & Bank ────────────────────────────────────────────────────────
  const waterShallow = palette.waterTint[0] ?? '#5ab8c8'
  const waterDeep = palette.waterTint[1] ?? '#1a5870'
  const skySheen = palette.sky[2] ?? palette.ripple ?? '#a8d8f0'
  const pixelWaterTex = minecraftMode ? track(minecraftWaterBlockTexture(palette)) : null
  const watercolorWaterTex = !minecraftMode ? track(watercolorWaterTexture(palette)) : null
  const useShaderWater = !minecraftMode && !walkCapture
  const shaderWaterMat = useShaderWater
    ? track(
        createReflectiveWaterMaterial(
          palette,
          world.pond,
          world.pond.radius,
          styleProfile.waterSoftness,
        ),
      )
    : null
  const waterMat = track(
    minecraftMode && pixelWaterTex
      ? new THREE.MeshLambertMaterial({
          map: pixelWaterTex,
          color: new THREE.Color(isNight ? '#3a6898' : twilight ? '#68b8e8' : '#88cce8'),
          transparent: true,
          opacity: 0.96,
          emissive: new THREE.Color(isNight ? '#5a88c0' : skySheen),
          emissiveIntensity: isNight ? 0.28 + starAlpha * 0.12 : twilight ? 0.16 : 0.22,
        })
      : new THREE.MeshStandardMaterial({
          map: watercolorWaterTex ?? undefined,
          color: new THREE.Color(waterShallow).lerp(new THREE.Color(waterDeep), 0.38),
          roughness: isNight ? 0.06 : 0.04,
          metalness: 0.48,
          transparent: true,
          opacity: isNight ? 0.82 : 0.86,
          emissive: new THREE.Color(skySheen),
          emissiveIntensity: isNight ? 0.22 + starAlpha * 0.1 : 0.2,
        }),
  )
  const water = new THREE.Mesh(
    track(
      new THREE.CircleGeometry(
        useShaderWater ? world.pond.radius * 1.04 : world.pond.radius,
        minecraftMode ? 48 : useShaderWater ? 64 : 40,
      ),
    ),
    shaderWaterMat ?? waterMat,
  )
  water.rotation.x = -Math.PI / 2
  water.position.set(world.pond.x, minecraftMode ? 0.085 : 0.056, world.pond.z)
  root.add(water)

  const depthMat = track(
    minecraftMode
      ? new THREE.MeshLambertMaterial({
          color: new THREE.Color('#1a5878'),
          transparent: true,
          opacity: 0.55,
        })
      : new THREE.MeshStandardMaterial({
          color: new THREE.Color(waterDeep),
          roughness: 0.2,
          metalness: 0.15,
          transparent: true,
          opacity: 0.72,
        }),
  )
  const waterDepth = new THREE.Mesh(
    track(new THREE.CircleGeometry(world.pond.radius * 0.88, 32)),
    depthMat,
  )
  waterDepth.rotation.x = -Math.PI / 2
  waterDepth.position.set(world.pond.x, minecraftMode ? 0.078 : 0.042, world.pond.z)
  root.add(waterDepth)

  const foamMat = track(
    minecraftMode
      ? new THREE.MeshLambertMaterial({
          color: new THREE.Color('#e8f8ff'),
          emissive: new THREE.Color('#f8ffff'),
          emissiveIntensity: isNight ? 0.15 : 0.35,
          transparent: true,
          opacity: 0.88,
        })
      : new THREE.MeshStandardMaterial({
          color: new THREE.Color('#e8f4f8'),
          roughness: 0.92,
          transparent: true,
          opacity: isNight ? 0.5 : 0.72,
          emissive: '#f0f8ff',
          emissiveIntensity: isNight ? 0.12 : 0.25,
        }),
  )
  const foam = new THREE.Mesh(
    track(new THREE.RingGeometry(world.pond.radius * 0.86, world.pond.radius * 0.98, 40)),
    foamMat,
  )
  foam.rotation.x = -Math.PI / 2
  foam.position.set(world.pond.x, 0.052, world.pond.z)
  foam.visible = !useShaderWater
  root.add(foam)

  const pixelShoreTex = minecraftMode ? track(minecraftPondShoreTexture(palette)) : null
  const shoreTintMat = track(
    minecraftMode && pixelShoreTex
      ? new THREE.MeshLambertMaterial({
          map: pixelShoreTex,
          color: new THREE.Color('#d0b898'),
          emissive: new THREE.Color('#a89070'),
          emissiveIntensity: 0.09,
        })
      : new THREE.MeshStandardMaterial({
          color: new THREE.Color(waterShallow).lerp(new THREE.Color('#d4c4b0'), 0.58),
          roughness: 0.94,
          transparent: true,
          opacity: 0.78,
        }),
  )
  const shoreInner = minecraftMode ? world.pond.radius * 1.002 : world.pond.radius * 0.98
  const shoreOuter = minecraftMode ? world.pond.radius + 0.48 : world.pond.radius + 0.65
  const bank = new THREE.Mesh(
    track(new THREE.RingGeometry(shoreInner, shoreOuter, 40)),
    shoreTintMat,
  )
  bank.rotation.x = -Math.PI / 2
  bank.position.set(world.pond.x, minecraftMode ? 0.091 : 0.036, world.pond.z)
  bank.receiveShadow = !minecraftMode
  bank.renderOrder = minecraftMode ? 2 : 0
  if (useShaderWater) {
    bank.visible = false
  }
  root.add(bank)

  if (!minecraftMode) {
    const shoreRng = gardenRng(519)
    const pebbleTone = new THREE.Color('#c8baa8').lerp(new THREE.Color(waterShallow), 0.18)
    const pebbleMat = track(
      new THREE.MeshStandardMaterial({
        color: pebbleTone,
        roughness: 0.94,
        metalness: 0.02,
      }),
    )
    const pebbleGeo = track(new THREE.SphereGeometry(1, 8, 6))
    const pebbleCount = 14
    for (let i = 0; i < pebbleCount; i++) {
      const a = (i / pebbleCount) * Math.PI * 2 + shoreRng() * 0.25
      const dist = world.pond.radius * 0.99 + 0.06 + shoreRng() * 0.32
      const pebble = new THREE.Mesh(pebbleGeo, pebbleMat)
      const s = 0.028 + shoreRng() * 0.032
      pebble.scale.set(s * 1.05, s * 0.72, s)
      pebble.position.set(
        world.pond.x + Math.cos(a) * dist,
        0.048 + shoreRng() * 0.01,
        world.pond.z + Math.sin(a) * dist,
      )
      pebble.receiveShadow = true
      root.add(pebble)
    }
  }

  // ── Floating Remembrance Candle Boats on Pond ───────────────────────────
  const candleFlameMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffcf8f',
      emissive: palette.glow ?? '#ffd700',
      emissiveIntensity: 1.25,
      roughness: 0.2,
    }),
  )
  const candleWaxMat = track(new THREE.MeshStandardMaterial({ color: '#f5ead0', roughness: 0.5 }))
  const boatDishMat = track(new THREE.MeshStandardMaterial({ color: palette.sil, roughness: 0.8 }))
  const rippleRingMat = track(
    new THREE.MeshBasicMaterial({ color: palette.ripple, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
  )

  const boatDishGeo = track(new THREE.ConeGeometry(0.24, 0.09, 4))
  const candleWaxGeo = track(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 8))
  const flameGeo = track(new THREE.ConeGeometry(0.025, 0.065, 6))
  const rippleGeo = track(new THREE.RingGeometry(0.25, 0.38, 16))

  interface CandleBoat {
    group: THREE.Group
    baseY: number
    phase: number
  }
  const candleBoats: CandleBoat[] = []

  const candleOffsets = [
    { r: world.pond.radius * 0.45, a: 0.5 },
    { r: world.pond.radius * 0.65, a: 2.1 },
    { r: world.pond.radius * 0.35, a: 3.7 },
    { r: world.pond.radius * 0.72, a: 4.9 },
  ]

  candleOffsets.forEach((cOff, idx) => {
    const bGroup = new THREE.Group()
    const dish = new THREE.Mesh(boatDishGeo, boatDishMat)
    dish.rotation.x = Math.PI
    dish.position.y = 0.045
    dish.castShadow = true
    bGroup.add(dish)

    const wax = new THREE.Mesh(candleWaxGeo, candleWaxMat)
    wax.position.y = 0.1
    bGroup.add(wax)

    const flame = new THREE.Mesh(flameGeo, candleFlameMat)
    flame.position.y = 0.19
    bGroup.add(flame)

    if (!minecraftMode) {
      const flameHalo = createGlowHaloSprite(palette.glow ?? '#ffd27d', 0.78, 0.82)
      flameHalo.position.y = 0.21
      bGroup.add(flameHalo)
    }

    const ripple = new THREE.Mesh(rippleGeo, rippleRingMat)
    ripple.rotation.x = -Math.PI / 2
    ripple.position.y = 0.005
    bGroup.add(ripple)

    const bx = world.pond.x + Math.cos(cOff.a) * cOff.r
    const bz = world.pond.z + Math.sin(cOff.a) * cOff.r
    bGroup.position.set(bx, 0.05, bz)
    root.add(bGroup)
    candleBoats.push({ group: bGroup, baseY: 0.05, phase: idx * 1.4 })
  })

  // ── Floating Water Lily Pads & Pond Ecosystem ───────────────────────────
  const lilyPadMat = track(new THREE.MeshStandardMaterial({ color: palette.silSoft, roughness: 0.7 }))
  const koiSchool =
    !minecraftMode && !walkCapture
      ? buildAnimatedKoiSchool(world, root, track)
      : null
  const pondEco =
    !minecraftMode && !walkCapture
      ? buildPondEcosystem(world, palette, root, track)
      : null
  if (!pondEco) {
    const lilyPadGeo = track(new THREE.CircleGeometry(0.36, 16))
    const lilyOffsets = [
      { r: world.pond.radius * 0.82, a: 1.1 },
      { r: world.pond.radius * 0.55, a: 2.8 },
      { r: world.pond.radius * 0.78, a: 4.2 },
      { r: world.pond.radius * 0.42, a: 5.6 },
    ]
    lilyOffsets.forEach((lOff) => {
      const pad = new THREE.Mesh(lilyPadGeo, lilyPadMat)
      pad.rotation.x = -Math.PI / 2
      pad.position.set(
        world.pond.x + Math.cos(lOff.a) * lOff.r,
        0.052,
        world.pond.z + Math.sin(lOff.a) * lOff.r,
      )
      pad.receiveShadow = true
      root.add(pad)
    })
  }

  // ── Mossy River Boulders & Garden Rocks (watercolor) ─────────────────────
  const rockMat = track(twilightSceneryMat(palette, palette.bank, twilight, starAlpha, 0.9))
  const rockGeoDodeca = track(new THREE.DodecahedronGeometry(1, 1))
  const rockGeoIcosa = track(new THREE.IcosahedronGeometry(1, 1))
  const rockGeoBlob = track(new THREE.SphereGeometry(1, 10, 8))
  const rockPositions = [
    { x: world.pond.x + world.pond.radius * 0.95, z: world.pond.z - 0.5, s: 0.65, kind: 0, seed: 41 },
    { x: -4.55, z: -4.15, s: 1.22, kind: 1, seed: 42 },
    { x: world.pond.x + 0.4, z: world.pond.z + world.pond.radius * 0.98, s: 0.55, kind: 2, seed: 43 },
    { x: -16, z: -14, s: 1.1, kind: 0, seed: 44 },
    { x: 18, z: -12, s: 0.9, kind: 1, seed: 45 },
    { x: -12, z: 18, s: 0.75, kind: 2, seed: 46 },
    { x: 14, z: 16, s: 0.85, kind: 0, seed: 47 },
  ]
  for (let ri = 0; ri < rockPositions.length; ri++) {
    const rp = rockPositions[ri]
    if (minecraftMode) {
      /* voxel clusters placed below */
    } else {
      const rockTex = track(watercolorRockTexture(palette, rp.seed))
      const rockBumpTex = track(watercolorRockBumpTexture(rp.seed))
      const boulderMat = track(
        new THREE.MeshStandardMaterial({
          map: rockTex,
          bumpMap: rockBumpTex,
          bumpScale: styleProfile.rockBumpScale,
          color: twilightSceneryColor(palette, '#ffffff', twilight),
          roughness: Math.max(0.55, Math.min(1, 0.9 + styleProfile.roughnessBias * 0.4)),
          metalness: 0,
          emissive: twilight ? (palette.hills[0] ?? palette.silSoft) : '#000000',
          emissiveIntensity: twilight ? 0.18 + starAlpha * 0.16 : 0.04,
        }),
      )
      const geo = rp.kind === 1 ? rockGeoIcosa : rp.kind === 2 ? rockGeoBlob : rockGeoDodeca
      const rMesh = new THREE.Mesh(geo, boulderMat)
      const flat = rp.kind === 2
      rMesh.scale.set(
        rp.s * (flat ? 1.35 : 1.15),
        rp.s * (flat ? 0.55 : 0.72),
        rp.s * (flat ? 1.1 : 0.95),
      )
      rMesh.position.set(rp.x, rp.s * 0.32, rp.z)
      rMesh.rotation.set(rp.s * 1.1, rp.s * 2.1, rp.seed * 0.3)
      rMesh.castShadow = true
      rMesh.receiveShadow = true
      root.add(rMesh)
      if (rp.s > 0.6 && !reducedMotion) {
        const mossMat = track(
          new THREE.MeshStandardMaterial({
            color: palette.hills[0] ?? palette.silSoft,
            roughness: 1,
            transparent: true,
            opacity: 0.88,
          }),
        )
        const moss = new THREE.Mesh(track(new THREE.SphereGeometry(rp.s * 0.35, 6, 5)), mossMat)
        moss.scale.set(1.2, 0.35, 1.1)
        moss.position.set(rp.x + rp.s * 0.2, rp.s * 0.28, rp.z - rp.s * 0.15)
        root.add(moss)
      }
    }
  }
  if (!minecraftMode && !reducedMotion) {
    const pebbleGeo = track(new THREE.DodecahedronGeometry(1, 0))
    const pebbleMat = track(
      twilightSceneryMat(palette, palette.bank ?? '#7a6a62', twilight, starAlpha, 0.95),
    )
    const pebbleCount = 48
    const pebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleCount)
    const pebRng = gardenRng(412)
    const dummy = new THREE.Object3D()
    let placed = 0
    while (placed < pebbleCount) {
      const cluster = placed < 22
      const x = cluster ? -4.55 + (pebRng() * 2 - 1) * 5.5 : (pebRng() * 2 - 1) * 28
      const z = cluster ? -4.15 + (pebRng() * 2 - 1) * 5.5 : (pebRng() * 2 - 1) * 28
      if (Math.hypot(x - world.pond.x, z - world.pond.z) < world.pond.radius + 0.35) continue
      const scale = 0.08 + pebRng() * 0.14
      dummy.position.set(x, scale * 0.35, z)
      dummy.rotation.set(pebRng(), pebRng(), pebRng())
      dummy.scale.setScalar(scale)
      dummy.updateMatrix()
      pebbles.setMatrixAt(placed, dummy.matrix)
      placed++
    }
    pebbles.instanceMatrix.needsUpdate = true
    pebbles.castShadow = true
    pebbles.receiveShadow = true
    root.add(pebbles)
  }

  if (minecraftMode) {
    const hillTop =
      surfaceY ??
      ((wx: number, wz: number) => minecraftAnalyticSurfaceY(Math.round(wx), Math.round(wz)))
    const clusters = walkCapture ? MINECRAFT_WALK_ROCK_CLUSTERS : MINECRAFT_WALK_ROCK_CLUSTERS.slice(0, 4)
    for (const c of clusters) {
      voxelRockCluster(c.x, c.z, c.seed, palette, root, track, (wx, wz) => hillTop(wx, wz))
    }
  }

  const ambientPropWoodMats: THREE.MeshStandardMaterial[] = []
  const registerWood = (m: THREE.MeshStandardMaterial) => {
    ambientPropWoodMats.push(m)
    return m
  }

  const wcWoodTex = minecraftMode ? null : track(watercolorWoodTexture(palette))
  const propFenceWood = registerWood(
    track(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: wcWoodTex ?? undefined,
        roughness: 0.84,
        emissive: twilight ? (palette.bank ?? '#3a2818') : '#000000',
        emissiveIntensity: twilight ? 0.14 + starAlpha * 0.1 : 0,
      }),
    ),
  )

  if (minecraftMode) {
    const hillTop =
      surfaceY ??
      ((wx: number, wz: number) => minecraftAnalyticSurfaceY(Math.round(wx), Math.round(wz)))
    const hillSampler = (wx: number, wz: number) => hillTop(wx, wz)
    voxelLogStump(
      GARDEN_AMBIENT_STUMP.x,
      GARDEN_AMBIENT_STUMP.z,
      611,
      palette,
      root,
      track,
      hillSampler,
    )
  } else {
    const postH = 1.08
    const postSpan = 0.48
    const fenceGrp = new THREE.Group()
    const postGeo = track(new THREE.BoxGeometry(0.12, postH, 0.12))
    for (const px of [-postSpan, postSpan]) {
      const post = new THREE.Mesh(postGeo, propFenceWood)
      post.position.set(px, postH * 0.5, 0)
      post.castShadow = true
      fenceGrp.add(post)
    }
    const railW = postSpan * 2 + 0.12
    const rail = new THREE.Mesh(track(new THREE.BoxGeometry(railW, 0.09, 0.11)), propFenceWood)
    rail.position.set(0, postH * 0.9, 0)
    fenceGrp.add(rail)
    fenceGrp.position.set(GARDEN_AMBIENT_FENCE.x, 0, GARDEN_AMBIENT_FENCE.z)
    fenceGrp.rotation.y = GARDEN_AMBIENT_FENCE.yaw
    root.add(fenceGrp)
  }

  const walkCaptureDecor = isWalkCaptureSession()
  const richWatercolor = !minecraftMode && !walkCaptureDecor
  // ── Wooden Garden Pergola / Trellis Arch near Gate ──────────────────────
  const wood = minecraftMode
    ? track(new THREE.MeshStandardMaterial({ color: '#543825', roughness: 0.82 }))
    : propFenceWood
  const ivyLeafMat = track(new THREE.MeshStandardMaterial({ color: palette.silSoft, roughness: 0.7 }))
  let pergolaHandle: ReturnType<typeof buildOrnatePergola> | null = null
  if (richWatercolor) {
    pergolaHandle = buildOrnatePergola(29.8, wood, rockMat, ivyLeafMat, palette, root, track)
  } else if (!walkCaptureDecor) {
    const archGroup = new THREE.Group()
    const archW = 3.6
    const archH = 2.85
    const archD = 1.2
    const postThickness = 0.18

    const archPostGeo = track(new THREE.BoxGeometry(postThickness, archH, postThickness))
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const aPost = new THREE.Mesh(archPostGeo, wood)
        aPost.position.set((sx * archW) / 2, archH / 2, (sz * archD) / 2)
        aPost.castShadow = true
        archGroup.add(aPost)

        for (let iv = 0; iv < 4; iv++) {
          const ivyCluster = new THREE.Mesh(track(new THREE.SphereGeometry(0.18, 6, 6)), ivyLeafMat)
          ivyCluster.position.set(
            (sx * archW) / 2 + sx * 0.08,
            0.6 + iv * 0.65,
            (sz * archD) / 2 + sz * 0.08,
          )
          ivyCluster.scale.set(1.2, 0.8, 1)
          archGroup.add(ivyCluster)
        }
      }
    }

    const beamGeo = track(new THREE.BoxGeometry(postThickness, 0.16, archD + 0.5))
    for (const sx of [-1, 1]) {
      const beam = new THREE.Mesh(beamGeo, wood)
      beam.position.set((sx * archW) / 2, archH, 0)
      beam.castShadow = true
      archGroup.add(beam)
    }

    const rafterGeo = track(new THREE.BoxGeometry(archW + 0.6, 0.12, 0.14))
    for (let r = -2; r <= 2; r++) {
      const rafter = new THREE.Mesh(rafterGeo, wood)
      rafter.position.set(0, archH + 0.12, (r * archD) / 4)
      rafter.castShadow = true
      archGroup.add(rafter)
    }

    archGroup.position.set(0, 0, world.gate.z - 2.8)
    root.add(archGroup)
  }

  // ── Crafted Wooden Garden Bench ─────────────────────────────────────────
  const benchGroup = new THREE.Group()
  const benchLegGeo = track(new THREE.BoxGeometry(0.1, 0.45, 0.5))
  for (const bx of [-0.75, 0.75]) {
    const bLeg = new THREE.Mesh(benchLegGeo, wood)
    bLeg.position.set(bx, 0.225, 0)
    bLeg.castShadow = true
    benchGroup.add(bLeg)
  }
  const seatSlatGeo = track(new THREE.BoxGeometry(1.8, 0.04, 0.12))
  for (let s = -1; s <= 1; s++) {
    const slat = new THREE.Mesh(seatSlatGeo, wood)
    slat.position.set(0, 0.45, s * 0.16)
    slat.castShadow = true
    benchGroup.add(slat)
  }
  const backSlatGeo = track(new THREE.BoxGeometry(1.8, 0.12, 0.04))
  for (let bs = 1; bs <= 2; bs++) {
    const backSlat = new THREE.Mesh(backSlatGeo, wood)
    backSlat.position.set(0, 0.55 + bs * 0.16, -0.22)
    backSlat.castShadow = true
    benchGroup.add(backSlat)
  }
  // Position bench looking toward the pond
  benchGroup.position.set(world.pond.x + world.pond.radius + 1.8, 0, world.pond.z - 0.8)
  benchGroup.rotation.y = -Math.PI * 0.65
  if (!walkCaptureDecor) root.add(benchGroup)

  // ── Classical Stone Birdbath ────────────────────────────────────────────
  const birdbathGroup = new THREE.Group()
  const bbBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.32, 0.38, 0.12, 12)), rockMat)
  bbBase.position.y = 0.06
  birdbathGroup.add(bbBase)

  const bbCol = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.15, 0.72, 12)), rockMat)
  bbCol.position.y = 0.46
  bbCol.castShadow = true
  birdbathGroup.add(bbCol)

  const bbBasin = new THREE.Mesh(track(new THREE.CylinderGeometry(0.55, 0.22, 0.18, 16)), rockMat)
  bbBasin.position.y = 0.88
  bbBasin.castShadow = true
  birdbathGroup.add(bbBasin)

  const bbWater = new THREE.Mesh(track(new THREE.CircleGeometry(0.48, 16)), waterMat)
  bbWater.rotation.x = -Math.PI / 2
  bbWater.position.y = 0.95
  birdbathGroup.add(bbWater)

  birdbathGroup.position.set(-8.5, 0, -4.5)
  if (!walkCaptureDecor) root.add(birdbathGroup)

  // ── Warm Garden Path Lanterns on Wooden Posts ───────────────────────────
  const lanternGlassMat = track(
    new THREE.MeshStandardMaterial({
      color: palette.glow,
      emissive: palette.glow,
      emissiveIntensity: isNight ? 1.4 : 0.4,
      roughness: 0.3,
    }),
  )
  const lanternPostGeo = track(new THREE.CylinderGeometry(0.06, 0.08, 1.8, 8))
  const lanternCapGeo = track(new THREE.ConeGeometry(0.18, 0.14, 4))
  const lanternCoreGeo = track(new THREE.CylinderGeometry(0.1, 0.1, 0.22, 8))

  const lanternCoords = [
    { x: -3.5, z: -6.0 },
    { x: 3.8, z: -12.5 },
    { x: -5.0, z: 8.5 },
    { x: 4.5, z: 12.0 },
  ]

  const lanternHalos: THREE.Sprite[] = []
  const lanternLights: THREE.PointLight[] = []
  if (!walkCaptureDecor) {
    lanternCoords.forEach((lc, idx) => {
      const lGroup = new THREE.Group()
      const lPost = new THREE.Mesh(lanternPostGeo, wood)
      lPost.position.y = 0.9
      lPost.castShadow = true
      lGroup.add(lPost)

      const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.35, 0.05, 0.05)), wood)
      arm.position.set(0.15, 1.75, 0)
      lGroup.add(arm)

      const glass = new THREE.Mesh(lanternCoreGeo, lanternGlassMat)
      glass.position.set(0.28, 1.58, 0)
      lGroup.add(glass)

      const cap = new THREE.Mesh(lanternCapGeo, wood)
      cap.position.set(0.28, 1.72, 0)
      lGroup.add(cap)

      if (!minecraftMode) {
        const halo = createGlowHaloSprite(palette.glow ?? '#ffcf70', 1.25, isNight ? 0.85 : twilight ? 0.68 : 0.22)
        halo.position.set(0.28, 1.58, 0)
        lGroup.add(halo)
        lanternHalos.push(halo)
        if (idx < 3) {
          const ptLight = new THREE.PointLight(palette.glow ?? '#ffc875', isNight ? 2.4 : twilight ? 1.5 : 0.25, 11, 1.6)
          ptLight.position.set(0.28, 1.52, 0)
          lGroup.add(ptLight)
          lanternLights.push(ptLight)
        }
      }

      lGroup.position.set(lc.x, 0, lc.z)
      root.add(lGroup)
    })
  }

  // ── The Sanctuary Circle (Collaborative Plot) ──────────────────────────
  const scCenter = world.sanctuaryCircle ?? { x: 0, z: -25, radius: 7.0 }
  const sanctuaryGroup = new THREE.Group()

  // Outer mossy stone border
  const stoneRingGeo = track(new THREE.RingGeometry(scCenter.radius * 0.95, scCenter.radius + 0.45, 36))
  const stoneRing = new THREE.Mesh(stoneRingGeo, steppingStoneMat)
  stoneRing.rotation.x = -Math.PI / 2
  stoneRing.position.set(scCenter.x, 0.04, scCenter.z)
  stoneRing.receiveShadow = true
  sanctuaryGroup.add(stoneRing)

  // Perimeter engraved contributor stones (12 stepping stones around border)
  const scStoneGeo = track(new THREE.CircleGeometry(0.48, 12))
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    const cStone = new THREE.Mesh(scStoneGeo, steppingStoneMat)
    cStone.rotation.x = -Math.PI / 2
    cStone.position.set(
      scCenter.x + Math.cos(a) * (scCenter.radius + 0.1),
      0.045,
      scCenter.z + Math.sin(a) * (scCenter.radius + 0.1),
    )
    cStone.receiveShadow = true
    sanctuaryGroup.add(cStone)
  }

  // Central Starlight Basin & Pool
  const basinLip = new THREE.Mesh(track(new THREE.CylinderGeometry(1.4, 1.6, 0.32, 24)), rockMat)
  basinLip.position.set(scCenter.x, 0.16, scCenter.z)
  basinLip.castShadow = true
  basinLip.receiveShadow = true
  sanctuaryGroup.add(basinLip)

  const starlightBasinShader = richWatercolor ? track(createStarlightBasinMaterial()) : null
  const basinPoolMat = track(
    new THREE.MeshStandardMaterial({
      color: '#1a1f3c',
      roughness: 0.15,
      metalness: 0.3,
      emissive: '#38bdf8',
      emissiveIntensity: 0.28,
    }),
  )
  const basinPool = new THREE.Mesh(
    track(new THREE.CircleGeometry(1.32, 32)),
    starlightBasinShader ?? basinPoolMat,
  )
  basinPool.rotation.x = -Math.PI / 2
  basinPool.position.set(scCenter.x, 0.31, scCenter.z)
  sanctuaryGroup.add(basinPool)

  let sanctuaryBasinLight: THREE.PointLight | null = null
  if (richWatercolor) {
    sanctuaryBasinLight = new THREE.PointLight('#7dd3fc', isNight ? 2.4 : twilight ? 1.5 : 0.4, 12, 1.6)
    sanctuaryBasinLight.position.set(scCenter.x, 1.1, scCenter.z)
    sanctuaryGroup.add(sanctuaryBasinLight)
  }

  // Rustic Timber Gateway at the South entrance of Sanctuary Circle
  let sanctuaryArchHandle: ReturnType<typeof buildSanctuaryArchway> | null = null
  if (richWatercolor) {
    sanctuaryArchHandle = buildSanctuaryArchway(
      scCenter.x,
      scCenter.z + scCenter.radius,
      wood,
      rockMat,
      palette,
      sanctuaryGroup,
      track,
    )
  } else {
    const scArch = new THREE.Group()
    for (const sx of [-1.8, 1.8]) {
      const post = new THREE.Mesh(track(new THREE.BoxGeometry(0.25, 2.5, 0.25)), wood)
      post.position.set(sx, 1.25, 0)
      post.castShadow = true
      scArch.add(post)
    }
    const scLintel = new THREE.Mesh(track(new THREE.BoxGeometry(4.2, 0.2, 0.3)), wood)
    scLintel.position.set(0, 2.45, 0)
    scLintel.castShadow = true
    scArch.add(scLintel)
    scArch.position.set(scCenter.x, 0, scCenter.z + scCenter.radius)
    sanctuaryGroup.add(scArch)
  }

  // ── "The Grove Project" Community Milestone 3D Unlocks ─────────────────
  const unlockedFeatures = new Set(world.groveMilestone?.unlockedFeatures ?? [])
  let sanctuaryFireflies: THREE.Points | null = null
  let sanctuaryFireflyPositions: Float32Array | null = null
  const auroraRibbons: THREE.Mesh[] = []

  // Tier 1 (25 waterings): Sanctuary Carved Birdbath & Songbirds
  if (unlockedFeatures.has('birdbath')) {
    const scBb = new THREE.Group()
    const scBbCol = new THREE.Mesh(track(new THREE.CylinderGeometry(0.12, 0.18, 0.78, 12)), rockMat)
    scBbCol.position.y = 0.39
    scBb.add(scBbCol)
    const scBbTop = new THREE.Mesh(track(new THREE.CylinderGeometry(0.52, 0.24, 0.16, 16)), rockMat)
    scBbTop.position.y = 0.82
    scBb.add(scBbTop)
    const birdMat = track(
      new THREE.MeshStandardMaterial({ color: '#7dd3fc', emissive: '#38bdf8', emissiveIntensity: 0.35 }),
    )
    const bird = new THREE.Mesh(track(new THREE.ConeGeometry(0.06, 0.14, 6)), birdMat)
    bird.position.set(0.32, 0.94, 0)
    bird.rotation.z = -0.35
    scBb.add(bird)
    scBb.position.set(scCenter.x - scCenter.radius - 1.2, 0, scCenter.z + 1.5)
    sanctuaryGroup.add(scBb)
  }

  // Tier 2 (75 waterings): 40 Bioluminescent Emerald Fireflies over Sanctuary Circle
  let sanctuaryFireflyShader: THREE.ShaderMaterial | null = null
  if (unlockedFeatures.has('fireflies')) {
    const ffCount = 48
    sanctuaryFireflyPositions = new Float32Array(ffCount * 3)
    const ffPhases = new Float32Array(ffCount)
    const ffScales = new Float32Array(ffCount)
    const ffRng = gardenRng(75)
    for (let i = 0; i < ffCount; i++) {
      const a = ffRng() * Math.PI * 2
      const r = ffRng() * (scCenter.radius * 0.92)
      sanctuaryFireflyPositions[i * 3] = scCenter.x + Math.cos(a) * r
      sanctuaryFireflyPositions[i * 3 + 1] = 0.45 + ffRng() * 2.5
      sanctuaryFireflyPositions[i * 3 + 2] = scCenter.z + Math.sin(a) * r
      ffPhases[i] = ffRng()
      ffScales[i] = 0.7 + ffRng() * 0.9
    }
    const ffGeo = track(new THREE.BufferGeometry())
    ffGeo.setAttribute('position', new THREE.BufferAttribute(sanctuaryFireflyPositions, 3))
    ffGeo.setAttribute('aPhase', new THREE.BufferAttribute(ffPhases, 1))
    ffGeo.setAttribute('aScale', new THREE.BufferAttribute(ffScales, 1))
    sanctuaryFireflyShader = track(
      createSoftGlowParticleMaterial('#5eead4', {
        size: 36.0,
        opacity: 0.94,
        pulseSpeed: 2.3,
      }),
    )
    sanctuaryFireflies = new THREE.Points(ffGeo, sanctuaryFireflyShader)
    sanctuaryGroup.add(sanctuaryFireflies)
  }

  // Tier 3 (150 waterings): Ancient Grandfather Sakura Tree at (0, -32.2)
  let sakuraHandle: ReturnType<typeof buildGrandfatherSakura> | null = null
  if (unlockedFeatures.has('sakura_tree')) {
    if (richWatercolor) {
      sakuraHandle = buildGrandfatherSakura(
        scCenter.x,
        scCenter.z - scCenter.radius - 1.2,
        palette,
        sanctuaryGroup,
        track,
      )
    } else {
      const sakuraGroup = new THREE.Group()
      sakuraGroup.name = 'grove:sakura_tree'
      const trunkMat = track(new THREE.MeshStandardMaterial({ color: '#432818', roughness: 0.88 }))
      const sakuraBlossomMat = track(
        new THREE.MeshStandardMaterial({
          color: '#fbcfe8',
          emissive: '#f472b6',
          emissiveIntensity: 0.48,
          roughness: 0.45,
        }),
      )
      const trunk = new THREE.Mesh(track(new THREE.CylinderGeometry(0.42, 0.72, 4.2, 10)), trunkMat)
      trunk.position.y = 2.1
      trunk.castShadow = true
      sakuraGroup.add(trunk)

      const canopyOffsets = [
        { x: 0, y: 4.8, z: 0, rx: 2.8, ry: 1.7, rz: 2.8 },
        { x: -1.6, y: 4.1, z: 0.8, rx: 1.9, ry: 1.3, rz: 1.9 },
        { x: 1.6, y: 4.2, z: 0.7, rx: 1.9, ry: 1.3, rz: 1.9 },
        { x: 0, y: 3.9, z: 1.6, rx: 2.0, ry: 1.2, rz: 1.8 },
        { x: 0, y: 5.7, z: -0.3, rx: 2.1, ry: 1.4, rz: 2.1 },
      ]
      const sakuraSphereGeo = track(new THREE.SphereGeometry(1, 12, 10))
      for (const co of canopyOffsets) {
        const lobe = new THREE.Mesh(sakuraSphereGeo, sakuraBlossomMat)
        lobe.scale.set(co.rx, co.ry, co.rz)
        lobe.position.set(co.x, co.y, co.z)
        lobe.castShadow = true
        sakuraGroup.add(lobe)
      }
      sakuraGroup.position.set(scCenter.x, 0, scCenter.z - scCenter.radius - 1.2)
      sanctuaryGroup.add(sakuraGroup)
    }
  }

  // Tier 4 (300 waterings): Illuminated Starlight Fountain Jets in Central Basin
  if (unlockedFeatures.has('starlight_fountain')) {
    const fountainJetMat = track(
      new THREE.MeshStandardMaterial({
        color: '#bae6fd',
        emissive: '#38bdf8',
        emissiveIntensity: 1.15,
        transparent: true,
        opacity: 0.85,
        roughness: 0.15,
      }),
    )
    const centerSpire = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.18, 0.36, 1.85, 16)),
      fountainJetMat,
    )
    centerSpire.position.set(scCenter.x, 1.15, scCenter.z)
    sanctuaryGroup.add(centerSpire)

    const upperBowl = new THREE.Mesh(track(new THREE.CylinderGeometry(0.68, 0.25, 0.18, 16)), rockMat)
    upperBowl.position.set(scCenter.x, 1.25, scCenter.z)
    sanctuaryGroup.add(upperBowl)
  }

  // Tier 5 (500 waterings) OR subtle celestial aurora at deep starlit night
  const auroraMats: THREE.ShaderMaterial[] = []
  const hasFullAurora = unlockedFeatures.has('aurora')
  if (hasFullAurora || richWatercolor) {
    const auroraDefs = [
      { a: '#34d399', b: '#818cf8', r: 78, y: 44, h: 18 },
      { a: '#2dd4bf', b: '#c084fc', r: 88, y: 50, h: 20 },
    ]
    auroraDefs.forEach((def) => {
      const aMat = track(createAuroraShaderMaterial(def.a, def.b))
      const nightStrength = Math.max(0, (starAlpha - 0.42) / 0.58)
      aMat.uniforms.uOpacity.value = nightStrength * (hasFullAurora ? 0.52 : 0.26)
      const aGeo = track(
        new THREE.CylinderGeometry(def.r, def.r + 5, def.h, 48, 4, true, Math.PI * 0.55, Math.PI * 0.9),
      )
      const ribbon = new THREE.Mesh(aGeo, aMat)
      ribbon.position.set(0, def.y, -15)
      ribbon.visible = nightStrength > 0.02
      root.add(ribbon)
      auroraRibbons.push(ribbon)
      auroraMats.push(aMat)
    })
  }

  root.add(sanctuaryGroup)

  // ── Negative-Space Masking: Bed Filler Flora (Wild Clover & Ferns) ──────
  let fillerMat: THREE.MeshStandardMaterial | null = null
  if (!minecraftMode && world.fillerFlora && world.fillerFlora.length > 0) {
    const fillerGeo = track(new THREE.IcosahedronGeometry(0.16, 1))
    fillerGeo.scale(1.25, 0.55, 1.25)
    fillerMat = track(twilightSceneryMat(palette, palette.silSoft ?? '#3e6b3f', twilight, starAlpha, 0.88))
    const fillerInst = new THREE.InstancedMesh(fillerGeo, fillerMat, world.fillerFlora.length)
    const fDummy = new THREE.Object3D()
    world.fillerFlora.forEach((fl, i) => {
      fDummy.position.set(fl.x, 0.07, fl.z)
      fDummy.rotation.y = (i * 1.618) % (Math.PI * 2)
      fDummy.scale.setScalar(fl.scale * 0.9)
      fDummy.updateMatrix()
      fillerInst.setMatrixAt(i, fDummy.matrix)
    })
    fillerInst.instanceMatrix.needsUpdate = true
    root.add(fillerInst)
  }

  // ── Garden Bonds: Twin Fireflies at Entrance Pergola ─────────────────
  let bondFireflies: THREE.Points | null = null
  let bondPositions: Float32Array | null = null
  let bondFireflyShader: THREE.ShaderMaterial | null = null
  if (world.hasGardenBonds) {
    const bCount = 2
    bondPositions = new Float32Array(bCount * 3)
    const bondGeo = track(new THREE.BufferGeometry())
    bondGeo.setAttribute('position', new THREE.BufferAttribute(bondPositions, 3))
    bondGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array([0, 0.5]), 1))
    bondGeo.setAttribute('aScale', new THREE.BufferAttribute(new Float32Array([1.2, 1.2]), 1))
    bondFireflyShader = track(
      createSoftGlowParticleMaterial('#fbbf24', {
        size: 46.0,
        opacity: 0.98,
        pulseSpeed: 2.6,
      }),
    )
    bondFireflies = new THREE.Points(bondGeo, bondFireflyShader)
    root.add(bondFireflies)
  }

  // ── Garden Shed ────────────────────────────────────────────────────────
  const roof = track(new THREE.MeshStandardMaterial({ color: palette.sil, roughness: 0.7 }))
  let shedHandle: ReturnType<typeof buildCozyGardenShed> | null = null
  if (richWatercolor) {
    shedHandle = buildCozyGardenShed(world.shed, wood, roof, rockMat, palette, root, track)
  } else if (!walkCaptureDecor) {
    const shed = new THREE.Group()
    const body = new THREE.Mesh(track(new THREE.BoxGeometry(world.shed.width, 2.4, world.shed.depth)), wood)
    body.position.y = 1.2
    body.castShadow = true
    shed.add(body)
    const roofMesh = new THREE.Mesh(
      track(new THREE.ConeGeometry(Math.max(world.shed.width, world.shed.depth) * 0.72, 1.1, 4)),
      roof,
    )
    roofMesh.position.y = 2.85
    roofMesh.rotation.y = Math.PI / 4
    shed.add(roofMesh)
    shed.position.set(world.shed.x, 0, world.shed.z)
    shed.rotation.y = world.shed.yaw
    root.add(shed)
  }

  // ── Perimeter Fence & Gate (or Living Woodland Sanctuary Border) ────────
  const hedgeMat = track(
    twilightSceneryMat(palette, palette.hills[2] ?? palette.silSoft ?? palette.sil, twilight, starAlpha, 0.9),
  )
  let woodlandBorder: ReturnType<typeof buildWoodlandPerimeter> | null = null
  let pondDeck: ReturnType<typeof buildPondViewingDeck> | null = null
  let fairyGarlands: ReturnType<typeof buildFairyLightGarlands> | null = null
  let weatherRain: ReturnType<typeof buildWeatherRainSystem> | null = null
  if (richWatercolor) {
    woodlandBorder = buildWoodlandPerimeter(world, palette, root, track)
    pondDeck = buildPondViewingDeck(world, wood, rockMat, palette, root, track)
    fairyGarlands = buildFairyLightGarlands(world, palette, root, track)
    weatherRain = buildWeatherRainSystem(root, track)
  } else if (!walkCaptureDecor) {
  const postGeo = track(
    new THREE.BoxGeometry(minecraftMode ? 0.34 : 0.28, minecraftMode ? 1.42 : 1.35, minecraftMode ? 0.34 : 0.28),
  )
  const railGeo = track(
    new THREE.BoxGeometry(1, minecraftMode ? 0.14 : 0.12, minecraftMode ? 0.14 : 0.1),
  )
  const voxelFenceWood = minecraftMode
    ? track(voxelMaterial('#4a3528', '#3f2817', 87, 'bark'))
    : null
  const fencePostMat = minecraftMode && voxelFenceWood ? voxelFenceWood : hedgeMat
  const fenceRailWood = minecraftMode && voxelFenceWood ? voxelFenceWood : wood
  const addFence = (ax: number, az: number, bx: number, bz: number) => {
    const dist = Math.hypot(bx - ax, bz - az)
    const posts = Math.max(2, Math.round(dist / 2.1))
    for (let i = 0; i <= posts; i++) {
      const t = i / posts
      const x = ax + (bx - ax) * t
      const z = az + (bz - az) * t
      const gateGap = Math.abs(x) < 2.4 && Math.abs(z - world.gate.z) < 1.2
      if (gateGap) continue
      const post = new THREE.Mesh(postGeo, fencePostMat)
      post.position.set(x, minecraftMode ? 0.7 : 0.67, z)
      if (minecraftMode) post.userData.voxel = true
      root.add(post)
      if (i < posts) {
        const rail = new THREE.Mesh(railGeo, fenceRailWood)
        rail.position.set(x + (bx - ax) / posts / 2, 0.85, z + (bz - az) / posts / 2)
        rail.scale.x = dist / posts
        rail.lookAt(bx, 0.85, bz)
        root.add(rail)
      }
    }
  }
  const b = world.bounds
  addFence(b.minX, b.minZ, b.maxX, b.minZ)
  addFence(b.maxX, b.minZ, b.maxX, b.maxZ)
  addFence(b.maxX, b.maxZ, b.minX, b.maxZ)
  addFence(b.minX, b.maxZ, b.minX, b.minZ)

  const gatePostL = new THREE.Mesh(track(new THREE.BoxGeometry(0.35, 2.2, 0.35)), wood)
  const gatePostR = gatePostL.clone()
  gatePostL.position.set(-2.2, 1.1, world.gate.z)
  gatePostR.position.set(2.2, 1.1, world.gate.z)
  root.add(gatePostL, gatePostR)
  const lintel = new THREE.Mesh(track(new THREE.BoxGeometry(4.8, 0.22, 0.3)), wood)
  lintel.position.set(0, 2.15, world.gate.z)
  root.add(lintel)
  }

  // ── Distant Hills & Layered Mountain Silhouettes ────────────────────────
  const hillColor = palette.hills[1] ?? palette.hills[0] ?? palette.silSoft
  const hillMat = track(
    new THREE.MeshStandardMaterial({
      color: hillColor,
      roughness: 0.94,
      emissive: twilight ? (palette.hills[0] ?? palette.silSoft) : '#000000',
      emissiveIntensity: twilight ? 0.24 + starAlpha * 0.14 : 0,
    }),
  )
  let mountainRings: ReturnType<typeof buildHorizonMountainRings> | null = null
  if (richWatercolor) {
    mountainRings = buildHorizonMountainRings(palette, root, track)
  } else if (!minecraftMode) {
    const hillGeo = track(new THREE.SphereGeometry(1, 10, 8))
    const hills = [
      { x: -32, z: -44, s: 18 },
      { x: 8, z: -48, s: 22 },
      { x: 36, z: -40, s: 16 },
      { x: -40, z: 12, s: 15 },
      { x: 42, z: 18, s: 17 },
    ]
    for (const h of hills) {
      const mesh = new THREE.Mesh(hillGeo, hillMat)
      mesh.scale.set(h.s, h.s * 0.42, h.s * 0.85)
      mesh.position.set(h.x, -1.2, h.z)
      root.add(mesh)
    }
  }

  // ── Grass Blades & Wildflower Carpet ────────────────────────────────────
  const fogColor = hexColor(palette.sky[2] ?? palette.bank)
  let meadowHandle: MeadowHandle | null = null
  if (richWatercolor) {
    meadowHandle = buildMeadowGrassAndWildflowers(
      world,
      palette,
      fogColor,
      root,
      track,
      reducedMotion,
    )
  } else if (!minecraftMode && !reducedMotion) {
    const tuftGeo = track(new THREE.ConeGeometry(0.07, 0.28, 5))
    const tuftMat = track(new THREE.MeshStandardMaterial({ color: palette.hills[0] ?? '#4e2749', roughness: 1 }))
    const tuftMatAlt = track(
      new THREE.MeshStandardMaterial({ color: palette.hills[2] ?? palette.hills[1] ?? '#3a5a38', roughness: 1 }),
    )
    const count = 520
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, count)
    const tuftsLow = new THREE.InstancedMesh(tuftGeo, tuftMatAlt, Math.floor(count * 0.35))
    const rng = gardenRng(7)
    const dummy = new THREE.Object3D()
    let placed = 0
    let placedAlt = 0
    while (placed < count) {
      const x = (rng() * 2 - 1) * (WORLD_SPAN(world) * 0.48)
      const z = (rng() * 2 - 1) * (WORLD_SPAN(world) * 0.48)
      const inPond = Math.hypot(x - world.pond.x, z - world.pond.z) < world.pond.radius + 0.4
      if (inPond) continue
      const scale = 0.65 + rng() * 1.25
      dummy.position.set(x, 0.08 + scale * 0.06, z)
      dummy.rotation.y = rng() * Math.PI
      dummy.scale.set(0.9 + rng() * 0.25, scale, 0.9 + rng() * 0.2)
      dummy.updateMatrix()
      tufts.setMatrixAt(placed, dummy.matrix)
      placed++
      if (placedAlt < tuftsLow.count && rng() > 0.55) {
        dummy.scale.y *= 0.55
        dummy.updateMatrix()
        tuftsLow.setMatrixAt(placedAlt, dummy.matrix)
        placedAlt++
      }
    }
    tufts.instanceMatrix.needsUpdate = true
    tuftsLow.instanceMatrix.needsUpdate = true
    root.add(tufts, tuftsLow)
  }

  // ── Celestial Sphere, Shader Sky Dome & Twinkling Starfield ─────────────
  const useShaderSky = richWatercolor
  const pixelSkyTex =
    minecraftMode && twilight ? minecraftSkyTexture(palette) : minecraftMode ? skyTexture(palette) : null
  const skyTex = track(minecraftMode ? pixelSkyTex! : watercolorSkyTexture(palette))
  const skyMat = track(
    new THREE.MeshBasicMaterial({
      map: skyTex,
      side: THREE.BackSide,
      depthWrite: false,
      fog: minecraftMode && !twilight,
      toneMapped: minecraftMode,
    }),
  )
  const shaderSkyMat = useShaderSky ? track(createAtmosphericSkyMaterial(palette)) : null
  const sky = new THREE.Mesh(
    track(new THREE.SphereGeometry(185, useShaderSky ? 32 : 16, useShaderSky ? 20 : 12)),
    shaderSkyMat ?? skyMat,
  )
  sky.frustumCulled = false
  sky.renderOrder = -1000
  root.add(sky)

  let starfield: ReturnType<typeof createStarfield> | null = null
  if (useShaderSky) {
    starfield = createStarfield(168, 900)
    track(starfield.geometry)
    track(starfield.material)
    starfield.material.uniforms.uAlpha.value = starAlpha
    root.add(starfield.points)
  }

  // Celestial Body (Sun or Moon)
  const celestialMat = track(
    new THREE.MeshBasicMaterial({
      color: isNight ? '#e2ecf8' : (palette.sun?.disk ?? '#ffe7a0'),
    }),
  )
  const celestialMesh = new THREE.Mesh(track(new THREE.SphereGeometry(isNight ? 3.8 : 4.6, 16, 16)), celestialMat)
  if (isNight) {
    celestialMesh.position.set(-18, 52, -75)
  } else {
    celestialMesh.position.set(24, 60, -78)
  }
  root.add(celestialMesh)

  const pixelDuskSky = (star: number) => minecraftMode && star > 0.18 && star < 0.72
  const applyPixelDuskSkyDecor = (star: number) => {
    const hide = useShaderSky || pixelDuskSky(star)
    celestialMesh.visible = !hide
    smoothCloudGroups.forEach((g) => {
      g.visible = !hide
    })
  }

  // Floating Low-Poly Clouds
  const clouds: { group: THREE.Group; speed: number; startX: number }[] = []
  const cloudTwilightWc = !minecraftMode && twilight
  const cloudMat = track(
    new THREE.MeshStandardMaterial({
      color: cloudTwilightWc
        ? (palette.sky[4] ?? '#ffc8a8')
        : isNight
          ? '#3a2d52'
          : '#f8f4f9',
      roughness: 0.9,
      transparent: true,
      opacity: cloudTwilightWc ? 0.62 : isNight ? 0.45 : 0.75,
      emissive: cloudTwilightWc ? (palette.sky[3] ?? '#c88898') : '#000000',
      emissiveIntensity: cloudTwilightWc ? 0.35 + starAlpha * 0.2 : 0,
    }),
  )
  const cloudSphereGeo = track(new THREE.SphereGeometry(1, 8, 8))

  const cloudConfigs = [
    { x: -50, y: 55, z: -60, s: 6, speed: 0.4 },
    { x: 10, y: 62, z: -70, s: 7.5, speed: 0.35 },
    { x: 55, y: 58, z: -55, s: 6.5, speed: 0.45 },
    { x: -25, y: 65, z: -45, s: 8, speed: 0.3 },
    { x: 35, y: 52, z: -65, s: 7, speed: 0.38 },
  ]

  const smoothCloudGroups: THREE.Group[] = []

  cloudConfigs.forEach((cfg) => {
    const cGroup = new THREE.Group()
    const puffs = [
      { x: 0, y: 0, z: 0, s: 1.0 },
      { x: -0.7, y: -0.15, z: 0.1, s: 0.75 },
      { x: 0.7, y: -0.12, z: -0.1, s: 0.8 },
      { x: -1.3, y: -0.3, z: 0, s: 0.55 },
      { x: 1.25, y: -0.28, z: 0, s: 0.6 },
    ]
    puffs.forEach((p) => {
      const puff = new THREE.Mesh(cloudSphereGeo, cloudMat)
      puff.scale.set(p.s * cfg.s * 1.4, p.s * cfg.s * 0.75, p.s * cfg.s * 1.1)
      puff.position.set(p.x * cfg.s, p.y * cfg.s, p.z * cfg.s)
      cGroup.add(puff)
    })
    cGroup.position.set(cfg.x, cfg.y, cfg.z)
    root.add(cGroup)
    smoothCloudGroups.push(cGroup)
    clouds.push({ group: cGroup, speed: cfg.speed, startX: cfg.x })
  })

  applyPixelDuskSkyDecor(starAlpha)

  return {
    root,
    ground,
    water,
    sky,
    fogColor,
    surfaceY,
    tick: (time: number, dt: number) => {
      const timeSec = time * 0.001
      // Respect reduced-motion: freeze continuous shader & scenic animations into a calm still frame.
      if (reducedMotion) return
      if (shaderSkyMat) shaderSkyMat.uniforms.uTime.value = timeSec
      if (starfield) starfield.material.uniforms.uTime.value = timeSec
      if (shaderWaterMat) shaderWaterMat.uniforms.uTime.value = timeSec
      if (starlightBasinShader) starlightBasinShader.uniforms.uTime.value = timeSec
      if (sanctuaryFireflyShader) sanctuaryFireflyShader.uniforms.uTime.value = timeSec
      if (bondFireflyShader) bondFireflyShader.uniforms.uTime.value = timeSec
      meadowHandle?.tick(timeSec)
      pondEco?.tick(timeSec)
      koiSchool?.tick(timeSec)
      fairyGarlands?.tick(timeSec)
      weatherRain?.tick(dt)
      for (const am of auroraMats) am.uniforms.uTime.value = timeSec

      // Floating candle boats bobbing & drifting on the water
      candleBoats.forEach((boat) => {
        const bob = Math.sin(time * 0.0022 + boat.phase) * 0.012
        boat.group.position.y = boat.baseY + bob
        boat.group.rotation.z = Math.sin(time * 0.0018 + boat.phase) * 0.035
        boat.group.rotation.x = Math.cos(time * 0.0015 + boat.phase) * 0.025
      })

      // Clouds gently drifting across the garden sky
      clouds.forEach((c) => {
        c.group.position.x += dt * c.speed
        if (c.group.position.x > 95) {
          c.group.position.x = -95
        }
      })

      // Twin Fireflies of Friendship orbiting near entrance pergola
      if (bondFireflies && bondPositions) {
        const t = time * 0.0024
        const gateZ = world.gate.z - 2.8
        // Firefly 1
        bondPositions[0] = Math.cos(t) * 0.48
        bondPositions[1] = 2.15 + Math.sin(t * 1.6) * 0.2
        bondPositions[2] = gateZ + Math.sin(t) * 0.48

        // Firefly 2 (intertwined harmonic orbit)
        bondPositions[3] = Math.cos(t + Math.PI) * 0.48
        bondPositions[4] = 2.15 + Math.sin((t + Math.PI) * 1.6) * 0.2
        bondPositions[5] = gateZ + Math.sin(t + Math.PI) * 0.48

        bondFireflies.geometry.attributes.position.needsUpdate = true
      }

      // Sanctuary Circle firefly swarm gentle vertical oscillation
      if (sanctuaryFireflies && sanctuaryFireflyPositions) {
        const sCount = sanctuaryFireflyPositions.length / 3
        for (let i = 0; i < sCount; i++) {
          sanctuaryFireflyPositions[i * 3 + 1] += Math.sin(time * 0.002 + i * 0.7) * 0.003
        }
        sanctuaryFireflies.geometry.attributes.position.needsUpdate = true
      }

      // Aurora Borealis slow celestial drift
      auroraRibbons.forEach((rib, idx) => {
        rib.rotation.y = Math.sin(time * 0.0004 + idx) * 0.12
      })

      if (pixelWaterTex) {
        const drift = time * 0.00006
        pixelWaterTex.offset.set(drift, drift * 0.65)
      }
      if (watercolorWaterTex) {
        const drift = time * 0.000035
        watercolorWaterTex.offset.set(drift, drift * 0.55)
      }
    },
    setWeatherMode: (mode: WalkWeatherMode) => {
      weatherRain?.setVisible(mode === 'rain')
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose())
    },
    recolor: (next, nextSeason = season, nextArtStyle = artStyle, plantCount = world.plants.length) => {
      const star = next.starAlpha ?? 0
      const nextNight = star > 0.45
      const twilight = star > 0.22
      const nextProfile = getWalkStyleProfile(minecraftMode ? 'pixel-art' : nextArtStyle)
      const hybridAtm = computeHybridDuskAtmosphere(
        next,
        nextSeason,
        minecraftMode ? 'pixel-art' : nextArtStyle,
        plantCount,
      )
      const ground = new THREE.Color(next.hills[1] ?? '#2c163c')
      if (twilight) {
        ground.lerp(new THREE.Color(next.hills[0] ?? next.silSoft), 0.55 + star * 0.28)
        ground.lerp(new THREE.Color(next.bank), 0.12)
      }
      if (minecraftMode && groundMat instanceof THREE.MeshLambertMaterial) {
        if (twilight) {
          groundMat.color.set('#5a6e62')
          const nightGrass = new THREE.Color(next.hills[1] ?? '#2a4a38')
          nightGrass.lerp(new THREE.Color(next.sky[3] ?? next.hills[0] ?? '#4a5a68'), 0.45 + star * 0.28)
          groundMat.emissive.copy(nightGrass)
          groundMat.emissiveIntensity = 0.05 + star * 0.09
        } else {
          groundMat.color.set('#ffffff')
          groundMat.emissive.set('#5fa037')
          groundMat.emissiveIntensity = 0.32
        }
      } else {
        groundMat.color.copy(richWalkGround ? computeRichMeadowTint(next) : ground)
        if (groundMat instanceof THREE.MeshStandardMaterial) {
          if (richWalkGround) {
            groundMat.emissive.set(nextNight ? '#0e2432' : twilight ? '#302418' : '#000000')
            groundMat.emissiveIntensity = nextNight ? 0.16 : twilight ? 0.12 : 0
            groundMat.roughness = 0.92
          } else if (twilight) {
            groundMat.emissive.set(next.hills[0] ?? next.glow ?? next.silSoft)
            groundMat.emissiveIntensity = 0.24 + star * 0.24
            groundMat.roughness = 0.86
          } else {
            groundMat.emissive.set('#000000')
            groundMat.emissiveIntensity = 0
            groundMat.roughness = 0.95
          }
        }
      }
      const nextShallow = next.waterTint[0] ?? '#5ab8c8'
      const nextDeep = next.waterTint[1] ?? '#1a5870'
      const nextSheen = next.sky[2] ?? next.ripple ?? '#a8d8f0'
      if (minecraftMode && waterMat instanceof THREE.MeshLambertMaterial) {
        if (nextNight) {
          waterMat.color.set('#2a5888')
          waterMat.emissive.set('#6a98d0')
          waterMat.emissiveIntensity = 0.32 + star * 0.14
        } else if (twilight) {
          waterMat.color.set('#78b8d8')
          waterMat.emissive.set(nextSheen)
          waterMat.emissiveIntensity = 0.14 + star * 0.06
        } else {
          waterMat.color.set('#68b8d8')
          waterMat.emissive.set(nextSheen)
          waterMat.emissiveIntensity = 0.22
        }
      } else if (waterMat instanceof THREE.MeshStandardMaterial) {
        waterMat.color.copy(new THREE.Color(nextShallow).lerp(new THREE.Color(nextDeep), 0.38))
        waterMat.emissive.set(nextSheen)
        waterMat.emissiveIntensity = nextNight ? 0.22 + star * 0.1 : 0.2
        waterMat.metalness = 0.48
        waterMat.roughness = nextNight ? 0.06 : 0.04
      }
      if (depthMat instanceof THREE.MeshLambertMaterial) {
        depthMat.color.set(nextNight ? '#0a3858' : '#1a5878')
      } else if (depthMat instanceof THREE.MeshStandardMaterial) {
        depthMat.color.set(nextDeep)
      }
      if (foamMat instanceof THREE.MeshLambertMaterial) {
        foamMat.emissiveIntensity = nextNight ? 0.14 : 0.35
      } else if (foamMat instanceof THREE.MeshStandardMaterial) {
        foamMat.emissiveIntensity = nextNight ? 0.12 : 0.25
      }
      const nextHill = next.hills[1] ?? next.hills[0] ?? next.silSoft
      hillMat.color.set(nextHill)
      if (twilight) {
        hillMat.emissive.set(next.hills[0] ?? next.silSoft)
        hillMat.emissiveIntensity = 0.12 + star * 0.1
      } else {
        hillMat.emissive.set('#000000')
        hillMat.emissiveIntensity = 0
      }
      if (!richWalkGround) {
        soilBermMat.color.set(next.hills[0] ?? '#3a1f33')
        steppingStoneMat.color.set(next.bank)
      } else {
        soilBermMat.color.copy(computeRichMeadowTint(next)).multiplyScalar(0.86)
        steppingStoneMat.color.set(nextNight ? '#4f5a6b' : twilight ? '#7f6e60' : '#9c8f7d')
        pathMat.color.set(nextNight ? '#283240' : twilight ? '#4d4138' : '#6c5f50')
      }
      const nextTwilight = star > 0.22
      const sceneryRock = twilightSceneryColor(next, next.bank, nextTwilight)
      rockMat.color.copy(sceneryRock)
      if (nextTwilight) {
        rockMat.emissive.set(next.hills[0] ?? next.glow ?? next.silSoft)
        rockMat.emissiveIntensity = 0.14 + star * 0.16
      } else {
        rockMat.emissive.set('#000000')
        rockMat.emissiveIntensity = 0
      }
      for (const w of ambientPropWoodMats) {
        if (nextTwilight) {
          w.emissive.set(next.hills[0] ?? next.glow ?? next.silSoft)
          w.emissiveIntensity = 0.08 + star * 0.1
        } else {
          w.emissive.set('#000000')
          w.emissiveIntensity = 0
        }
      }
      hedgeMat.color.copy(twilightSceneryColor(next, next.hills[2] ?? next.silSoft ?? next.sil, nextTwilight))
      if (nextTwilight) {
        hedgeMat.emissive.set(next.hills[0] ?? next.glow ?? next.silSoft)
        hedgeMat.emissiveIntensity = 0.14 + star * 0.16
      } else {
        hedgeMat.emissive.set('#000000')
        hedgeMat.emissiveIntensity = 0
      }
      if (fillerMat) {
        fillerMat.color.copy(twilightSceneryColor(next, next.silSoft ?? '#3e6b3f', nextTwilight))
        if (nextTwilight) {
          fillerMat.emissive.set(next.hills[0] ?? next.glow ?? next.silSoft)
          fillerMat.emissiveIntensity = 0.14 + star * 0.16
        } else {
          fillerMat.emissive.set('#000000')
          fillerMat.emissiveIntensity = 0
        }
      }
      ivyLeafMat.color.set(next.silSoft)
      lilyPadMat.color.set(next.silSoft)
      candleFlameMat.emissive.set(next.glow ?? '#ffd700')
      lanternGlassMat.color.set(next.glow)
      lanternGlassMat.emissive.set(next.glow)
      lanternGlassMat.emissiveIntensity = nextNight ? 1.4 : 0.4
      celestialMat.color.set(nextNight ? '#e2ecf8' : (next.sun?.disk ?? '#ffe7a0'))
      applyPixelDuskSkyDecor(star)
      if (!minecraftMode && twilight) {
        cloudMat.color.set(next.sky[4] ?? '#ffc8a8')
        cloudMat.emissive?.set(next.sky[3] ?? '#c88898')
        cloudMat.emissiveIntensity = 0.28 + star * 0.18
        cloudMat.opacity = 0.58
      } else {
        cloudMat.color.set(nextNight ? '#3a2d52' : '#f8f4f9')
        cloudMat.emissive?.set('#000000')
        cloudMat.emissiveIntensity = 0
        cloudMat.opacity = nextNight ? 0.45 : 0.75
      }
      const nextFogHorizon = new THREE.Color(next.sky[next.sky.length - 1] ?? next.sky[2] ?? next.bank)
      const nextFogMid = new THREE.Color(next.sky[2] ?? next.sky[1] ?? next.bank)
      fogColor.copy(nextFogHorizon).lerp(nextFogMid, nextNight ? 0.62 : nextTwilight ? 0.42 : 0.48)
      if (hybridAtm.seasonalTintMix > 0.01) {
        fogColor.lerp(new THREE.Color(hybridAtm.seasonalDuskHex), hybridAtm.seasonalTintMix)
      }
      if (shaderSkyMat) {
        updateAtmosphericSkyUniforms(shaderSkyMat, next)
      }
      if (starfield) {
        starfield.material.uniforms.uAlpha.value = star
      }
      if (shaderWaterMat) {
        updateReflectiveWaterUniforms(shaderWaterMat, next, undefined, nextProfile.waterSoftness)
      }
      meadowHandle?.recolor(next, fogColor, hybridAtm.fogNear, hybridAtm.fogFar)
      mountainRings?.recolor(next)
      pondEco?.recolor(next)
      pergolaHandle?.recolor(next)
      sanctuaryArchHandle?.recolor(next)
      sakuraHandle?.recolor(next)
      shedHandle?.recolor(next)
      woodlandBorder?.recolor(next)
      pondDeck?.recolor(next)
      fairyGarlands?.recolor(next)
      for (const h of lanternHalos) {
        ;(h.material as THREE.SpriteMaterial).color.set(next.glow ?? '#ffcf70')
        ;(h.material as THREE.SpriteMaterial).opacity = nextNight ? 0.88 : nextTwilight ? 0.68 : 0.22
      }
      for (const l of lanternLights) {
        l.color.set(next.glow ?? '#ffc875')
        l.intensity = nextNight ? 2.6 : nextTwilight ? 1.65 : 0.25
      }
      if (sanctuaryBasinLight) {
        sanctuaryBasinLight.intensity = nextNight ? 2.6 : nextTwilight ? 1.6 : 0.4
      }
      const auroraNight = Math.max(0, (star - 0.42) / 0.58)
      auroraMats.forEach((am, idx) => {
        am.uniforms.uOpacity.value = auroraNight * (hasFullAurora ? 0.52 : 0.26)
        if (auroraRibbons[idx]) auroraRibbons[idx].visible = auroraNight > 0.02
      })
      const nextPixelSky =
        minecraftMode && nextTwilight
          ? minecraftSkyTexture(next)
          : minecraftMode
            ? skyTexture(next)
            : null
      const newSky = track(minecraftMode ? nextPixelSky! : watercolorSkyTexture(next))
      skyMat.map?.dispose()
      skyMat.map = newSky
      skyMat.fog = minecraftMode && !nextTwilight
      skyMat.toneMapped = minecraftMode
      skyMat.needsUpdate = true
      disposables.push(newSky)
    },
  }
}

function WORLD_SPAN(world: GardenWorld): number {
  return world.bounds.maxX - world.bounds.minX
}
