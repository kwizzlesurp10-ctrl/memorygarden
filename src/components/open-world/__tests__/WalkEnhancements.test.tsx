import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import type { ArtStyle, Memory, PlantStage, Season } from '@/lib/types'
import { PLANT_ART_STYLES } from '@/lib/garden/plant-art-style'
import { todPalette } from '@/lib/garden/day-night'
import { applyManualPlantStage, getPlantStageFromMetrics } from '@/lib/garden-helpers'
import {
  computeHybridDuskAtmosphere,
  getWalkStyleProfile,
} from '@/lib/open-world/walk-style'
import {
  countUnreadReflections,
  layoutGardenWorld,
  plantColliderRadius,
} from '@/lib/open-world/layout'
import {
  eyeOffset,
  findNearestCarePlant,
  smoothElevation,
  stepPlayer,
} from '@/lib/open-world/locomotion'
import { plantRecipe } from '@/lib/open-world/plant-visual'
import {
  buildMinecraftSteppedHills,
  createVoxelPlantGroup,
} from '@/components/open-world/minecraft-visual'
import {
  describePlantSpatialLocation,
  WalkPlantAccessibilityLayer,
} from '@/components/open-world/WalkPlantAccessibilityLayer'
import { OpenWorldHud } from '@/components/open-world/OpenWorldHud'

function makeMemory(id: string, overrides: Partial<Memory> = {}): Memory {
  return {
    id,
    photoUrl: '',
    text: `Quiet memory ${id}`,
    date: '2026-05-01',
    plantedAt: '2026-05-01T12:00:00.000Z',
    position: { x: 400, y: 450 },
    emotionalTone: 'peaceful',
    plantStage: 'bloom',
    plantVariety: 'tree',
    visitCount: 2,
    reflections: [],
    audioRecordings: [],
    ...overrides,
  }
}

describe('Walk Enhancements — Style profiles, seasonal dusk, and fog density', () => {
  it('provides cohesive style profiles for all six MemoryGarden plant art styles', () => {
    expect(PLANT_ART_STYLES).toHaveLength(6)
    for (const style of PLANT_ART_STYLES) {
      const profile = getWalkStyleProfile(style)
      expect(profile.style).toBe(style)
      expect(profile.isVoxel).toBe(style === 'pixel-art')
      expect(profile.fogDensityScale).toBeGreaterThan(0.7)
    }
  })

  it('modulates hybrid dusk tinting by season and scales fog gently with plant density', () => {
    const duskPal = todPalette(19.2, 'autumn')
    const seasons: Season[] = ['spring', 'summer', 'autumn', 'winter']
    const hues = new Set(
      seasons.map((s) => computeHybridDuskAtmosphere(todPalette(19.2, s), s, 'watercolor', 40).seasonalDuskHex),
    )
    expect(hues.size).toBe(4)

    const sparse = computeHybridDuskAtmosphere(duskPal, 'autumn', 'watercolor', 5)
    const dense = computeHybridDuskAtmosphere(duskPal, 'autumn', 'watercolor', 75)
    expect(dense.fogFar).toBeLessThan(sparse.fogFar)
    expect(dense.fogNear).toBeGreaterThanOrEqual(16)
    expect(dense.densityFactor).toBeGreaterThan(sparse.densityFactor)
  })
})

describe('Walk Enhancements — Voxel instancing & growth stage readability', () => {
  it('batches voxel stepped hills into 2 InstancedMeshes instead of thousands of individual meshes', () => {
    const root = new THREE.Group()
    const disposables: { dispose: () => void }[] = []
    const sampler = buildMinecraftSteppedHills(
      root,
      (o) => {
        disposables.push(o)
        return o
      },
      todPalette(13, 'spring'),
    )

    const hillGroup = root.getObjectByName('minecraft-hills')
    expect(hillGroup).toBeDefined()
    const instanced: THREE.InstancedMesh[] = []
    let plainMeshes = 0
    hillGroup?.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) instanced.push(obj)
      else if (obj instanceof THREE.Mesh) plainMeshes++
    })
    expect(instanced.length).toBeGreaterThanOrEqual(1)
    expect(instanced.length).toBeLessThanOrEqual(2)
    expect(plainMeshes).toBe(0)
    expect(instanced[0]!.count).toBeGreaterThan(100)
    expect(sampler(0, -22)).toBeGreaterThanOrEqual(1)
    disposables.forEach((d) => d.dispose())
  })

  it('produces distinct voxel oak silhouettes across growth stages through elder', () => {
    const palette = todPalette(13, 'spring')
    const stages: PlantStage[] = ['seed', 'sprout', 'seedling', 'young', 'bud', 'bloom', 'mature', 'elder']
    const counts = stages.map((stage) => {
      const mem = makeMemory(`oak-${stage}`, { plantVariety: 'tree', plantStage: stage })
      const world = layoutGardenWorld([mem], 'spring')
      const wp = world.plants[0]!
      const recipe = plantRecipe(wp.variety, wp.stage, wp.tone, palette, wp.height, wp.isHybrid)
      const group = createVoxelPlantGroup(wp, recipe)
      return group.children.length
    })
    // Progressive complexity: seed/sprout < seedling < young < bud < bloom < mature < elder
    expect(counts[2]!).toBeGreaterThan(counts[1]!)
    expect(counts[3]!).toBeGreaterThan(counts[2]!)
    expect(counts[4]!).toBeGreaterThan(counts[3]!)
    expect(counts[5]!).toBeGreaterThan(counts[4]!)
    expect(counts[6]!).toBeGreaterThan(counts[5]!)
    expect(counts[7]!).toBeGreaterThan(counts[6]!)
  })

  it('keeps elder plant growth synced between shared metrics and 3D world layout', () => {
    const grown = applyManualPlantStage(makeMemory('elder-sync', { plantStage: 'seed' }), 'elder')
    expect(grown.plantStage).toBe('elder')
    expect(getPlantStageFromMetrics(grown.growthMetrics!)).toBe('elder')
    const world = layoutGardenWorld([grown], 'spring')
    expect(world.plants[0]!.stage).toBe('elder')
    expect(plantColliderRadius('elder', 'tree')).toBeGreaterThan(plantColliderRadius('seed', 'tree'))
  })
})

describe('Walk Enhancements — Unread reflections, comfort locomotion, and care cues', () => {
  it('flags unread reflections newer than lastVisited and selects nearest care plant', () => {
    const unreadMem = makeMemory('unread', {
      lastVisited: '2026-05-02T10:00:00.000Z',
      reflections: [
        { id: 'r1', text: 'Old thought', createdAt: '2026-05-01T10:00:00.000Z' },
        { id: 'r2', text: 'Fresh reflection', createdAt: '2026-05-03T10:00:00.000Z' },
      ],
      growthMetrics: {
        vitality: 18,
        height: 50,
        width: 40,
        bloomCount: 2,
        foliageDensity: 50,
        rarityScore: 20,
        lastInteractionAt: Date.now() - 86400_000 * 4,
      },
    })
    expect(countUnreadReflections(unreadMem)).toBe(1)
    const world = layoutGardenWorld([unreadMem], 'spring')
    expect(world.plants[0]!.hasUnreadReflection).toBe(true)
    expect(world.plants[0]!.unreadReflectionCount).toBe(1)

    const care = findNearestCarePlant(0, 0, world.plants)
    expect(care?.plant.id).toBe('unread')
    expect(care?.reason).toBe('water')
  })

  it('suppresses head-bob via comfort toggle and smoothly elevates across voxel hills', () => {
    expect(eyeOffset(1.0, false, false)).not.toBe(0)
    expect(eyeOffset(1.0, false, true)).toBe(0)
    expect(eyeOffset(1.0, true, false)).toBe(0)

    const smoothY = smoothElevation(1.62, 2.62, 0.032, false)
    expect(smoothY).toBeGreaterThan(1.62)
    expect(smoothY).toBeLessThan(2.62)
    expect(smoothElevation(1.62, 2.62, 0.032, true)).toBe(2.62)

    const world = layoutGardenWorld([])
    const stepped = stepPlayer(
      { x: 0, y: 1.62, z: 10, yaw: 0, pitch: 0, bob: 0 },
      { forward: 1, strafe: 0, yawDelta: 0, pitchDelta: 0, turn: 0, sprint: false },
      0.032,
      world,
      false,
      { reduceHeadBob: true, surfaceY: () => 1 },
    )
    expect(stepped.bob).toBe(0)
    expect(stepped.y).toBeGreaterThan(1.62)
  })
})

describe('Walk Enhancements — Accessibility layer, reticle, and debug overlay', () => {
  it('describes spatial bearing/distance and supports keyboard walk-to & read fallbacks', () => {
    const mem = makeMemory('m-north', {
      text: 'Morning tea under the cherry tree',
      plantVariety: 'tree',
      plantStage: 'elder',
    })
    const world = layoutGardenWorld([mem], 'spring')
    const plant = { ...world.plants[0]!, x: 0, z: -6, needsWater: true, hasUnreadReflection: true, unreadReflectionCount: 1 }
    const player = { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, bob: 0 }

    const spatial = describePlantSpatialLocation(plant, player)
    expect(spatial).toContain('6 paces ahead')
    expect(spatial).toContain('needs gentle water')
    expect(spatial).toContain('1 unread reflection')

    const onFocusPlant = vi.fn()
    const onOpenMemory = vi.fn()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <WalkPlantAccessibilityLayer
          memories={[mem]}
          plants={[plant]}
          player={player}
          liveAnnouncement="Approaching Morning tea under the cherry tree."
          onFocusPlant={onFocusPlant}
          onOpenMemory={onOpenMemory}
        />,
      )
    })

    const liveRegion = container.querySelector('[data-testid="walk-live-region"]')
    expect(liveRegion?.textContent).toContain('Morning tea')
    const walkBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      /Walk to/i.test(b.getAttribute('aria-label') ?? ''),
    )
    const readBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      /Read memory/i.test(b.getAttribute('aria-label') ?? ''),
    )
    expect(walkBtn).toBeDefined()
    expect(readBtn).toBeDefined()
    act(() => {
      walkBtn?.click()
      readBtn?.click()
    })
    expect(onFocusPlant).toHaveBeenCalledWith('m-north')
    expect(onOpenMemory).toHaveBeenCalledWith(mem)
    act(() => root.unmount())
    container.remove()
  })

  it('renders gaze reticle only when a target is active and shows debug stats when enabled', () => {
    const world = layoutGardenWorld([])
    const player = { x: 0, y: 1.62, z: 30, yaw: 0, pitch: 0, bob: 0 }
    const baseProps = {
      world,
      player,
      nearby: null,
      locked: false,
      coarse: false,
      webglFailed: false,
      onExit: vi.fn(),
      onLock: vi.fn(),
      onInteract: vi.fn(),
      onStick: vi.fn(),
    }

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(<OpenWorldHud {...baseProps} gazeTarget={null} />)
    })
    expect(container.querySelector('[data-testid="walk-gaze-reticle"]')).toBeNull()
    expect(container.querySelector('[data-testid="walk-debug-overlay"]')).toBeNull()

    act(() => {
      root.render(
        <OpenWorldHud
          {...baseProps}
          gazeTarget={{ kind: 'gift', label: 'Open gift beside Rose', plantId: 'p1' }}
          comfortPrefs={{ reduceHeadBob: true, showTendingCue: true, showDebugOverlay: true }}
          perfStats={{
            fps: 60,
            drawCalls: 42,
            triangles: 18500,
            activePlants: 64,
            lodDetailPlants: 18,
            instancedMeshes: 7,
            artStyle: 'studio-ghibli' as ArtStyle,
            season: 'spring',
          }}
        />,
      )
    })
    expect(container.querySelector('[data-testid="walk-gaze-reticle"]')).not.toBeNull()
    const debug = container.querySelector('[data-testid="walk-debug-overlay"]')
    expect(debug?.textContent).toContain('60 fps')
    expect(debug?.textContent).toContain('42 calls')
    expect(debug?.textContent).toContain('studio-ghibli')
    act(() => root.unmount())
    container.remove()
  })
})
