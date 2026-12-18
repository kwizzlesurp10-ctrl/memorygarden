import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { todPalette } from '@/lib/garden/day-night'
import { layoutGardenWorld } from '@/lib/open-world/layout'
import {
  celestialDirections,
  createAtmosphericSkyMaterial,
  createAuroraShaderMaterial,
  createReflectiveWaterMaterial,
  createSoftGlowParticleMaterial,
  createStarfield,
  createStarlightBasinMaterial,
  createWindGrassMaterial,
  updateAtmosphericSkyUniforms,
  updateReflectiveWaterUniforms,
  updateWindGrassUniforms,
} from '@/components/open-world/shaders'
import { guidedStrollPose } from '@/components/open-world/atmosphere'
import {
  buildAnimatedKoiSchool,
  buildFairyLightGarlands,
  buildPondViewingDeck,
  buildWeatherRainSystem,
  buildWoodlandPerimeter,
} from '@/components/open-world/enhancements'
import { buildSeededPlant } from '@/components/plants/seeded-builders'
import { gardenRng } from '@/lib/garden/prng'

describe('open-world atmospheric shaders & guided stroll', () => {
  it('computes normalized sun/moon directions across day, golden hour, and night', () => {
    const day = celestialDirections(todPalette(13, 'summer'))
    const dusk = celestialDirections(todPalette(18.3, 'summer'))
    const night = celestialDirections(todPalette(22.5, 'summer'))

    expect(day.sunDir.length()).toBeCloseTo(1, 4)
    expect(day.sunIntensity).toBeGreaterThan(0.8)
    expect(dusk.sunIntensity).toBeGreaterThan(0.2)
    expect(night.moonIntensity).toBeGreaterThan(0.7)
    expect(night.sunIntensity).toBeLessThan(0.05)
  })

  it('builds and updates custom GLSL sky, starfield, water, grass, aurora, and bokeh shaders', () => {
    const dayPal = todPalette(13, 'summer')
    const nightPal = todPalette(22.2, 'summer')

    const skyMat = createAtmosphericSkyMaterial(dayPal)
    updateAtmosphericSkyUniforms(skyMat, nightPal, 12.5)
    expect(skyMat.uniforms.uTime.value).toBe(12.5)
    expect(skyMat.uniforms.uMoonIntensity.value).toBeGreaterThan(0.5)

    const stars = createStarfield(160, 120)
    expect(stars.geometry.getAttribute('position').count).toBe(120)
    expect(stars.geometry.getAttribute('aPhase').count).toBe(120)

    const waterMat = createReflectiveWaterMaterial(dayPal, { x: 0, z: -5.5 }, 5.4)
    updateReflectiveWaterUniforms(waterMat, nightPal, 4.2)
    expect(waterMat.uniforms.uTime.value).toBe(4.2)

    const grassMat = createWindGrassMaterial(dayPal, new THREE.Color('#4a7080'))
    updateWindGrassUniforms(grassMat, nightPal, new THREE.Color('#102030'), 30, 120)
    expect(grassMat.uniforms.uFogFar.value).toBe(120)

    const glowMat = createSoftGlowParticleMaterial('#ffd76a', { size: 32 })
    expect(glowMat.blending).toBe(THREE.AdditiveBlending)

    const auroraMat = createAuroraShaderMaterial()
    expect(auroraMat.uniforms.uOpacity.value).toBeGreaterThan(0)

    const basinMat = createStarlightBasinMaterial()
    expect(basinMat.uniforms.uTime.value).toBe(0)

    skyMat.dispose()
    stars.geometry.dispose()
    stars.material.dispose()
    waterMat.dispose()
    grassMat.dispose()
    glowMat.dispose()
    auroraMat.dispose()
    basinMat.dispose()
  })

  it('produces smooth bounded guided stroll camera poses looping through the sanctuary', () => {
    const world = layoutGardenWorld([])
    const p0 = guidedStrollPose(0, world)
    const p1 = guidedStrollPose(17, world)
    const p2 = guidedStrollPose(34, world)
    const pLoop = guidedStrollPose(68, world)

    for (const p of [p0, p1, p2]) {
      expect(Number.isFinite(p.x)).toBe(true)
      expect(Number.isFinite(p.y)).toBe(true)
      expect(Number.isFinite(p.z)).toBe(true)
      expect(p.x).toBeGreaterThan(world.bounds.minX)
      expect(p.x).toBeLessThan(world.bounds.maxX)
      expect(p.z).toBeGreaterThan(world.bounds.minZ)
      expect(p.z).toBeLessThan(world.bounds.maxZ)
      expect(p.pitch).toBeGreaterThanOrEqual(-0.35)
      expect(p.pitch).toBeLessThanOrEqual(0.3)
    }
    expect(pLoop.x).toBeCloseTo(p0.x, 3)
    expect(pLoop.z).toBeCloseTo(p0.z, 3)
  })

  it('safely falls back in 2D seeded plant builders for rare varieties like eternal_rose', () => {
    const pal = todPalette(18.2, 'summer')
    for (const rare of ['eternal_rose', 'ancient_oak', 'starlight_succulent', 'fern', 'bush'] as const) {
      const nodes = buildSeededPlant(rare as never, {
        stageIndex: 6,
        rng: gardenRng(42),
        palette: pal,
        rimStrength: 0.66,
        motion: false,
      })
      expect(Array.isArray(nodes)).toBe(true)
      expect(nodes.length).toBeGreaterThan(0)
    }
  })

  it('builds and animates Wave 2 woodland perimeter, koi school, viewing deck, fairy garlands & rain', () => {
    const world = layoutGardenWorld([])
    const dayPal = todPalette(17.6, 'summer')
    const nightPal = todPalette(22.4, 'summer')
    const root = new THREE.Group()
    const disposables: { dispose: () => void }[] = []
    const track = <T extends { dispose: () => void }>(obj: T): T => {
      disposables.push(obj)
      return obj
    }
    const woodMat = track(new THREE.MeshStandardMaterial({ color: '#6b4f3a' }))
    const stoneMat = track(new THREE.MeshStandardMaterial({ color: '#8a8278' }))

    const woodland = buildWoodlandPerimeter(world, dayPal, root, track)
    const koi = buildAnimatedKoiSchool(world, root, track)
    const deck = buildPondViewingDeck(world, woodMat, stoneMat, dayPal, root, track)
    const garlands = buildFairyLightGarlands(world, dayPal, root, track)
    const rain = buildWeatherRainSystem(root, track)

    expect(root.children.length).toBeGreaterThan(10)

    // Exercise animation ticks & palette recoloring without throwing
    koi.tick(2.4)
    garlands.tick(2.4)
    rain.setVisible(true)
    rain.tick(0.016)
    rain.setVisible(false)

    woodland.recolor(nightPal)
    deck.recolor(nightPal)
    garlands.recolor(nightPal)

    disposables.forEach((d) => d.dispose())
  })
})
