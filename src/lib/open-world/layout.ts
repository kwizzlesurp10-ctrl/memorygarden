import type { EmotionalTone, Memory, PlantStage, PlantVariety, Season } from '@/lib/types'
import { hashString } from '@/lib/garden/prng'
import {
  computeCurrentMoisture,
  computeWiltingFactor,
  getHealthStatus,
} from '@/lib/tending-logic'
import { hasActiveGardenBond } from '@/lib/social-tending'
import {
  computeGroveMilestone,
  getGiftsForMemory,
  loadCommunityWateringCount,
  loadGardenGifts,
} from '@/lib/garden-gifts'
import { generateBedFillerFlora } from '@/lib/privacy-engine'
import {
  PATH_WIDTH,
  PLAYER_RADIUS,
  SEPARATION_GAP,
  WORLD_HALF,
} from './constants'
import type { GardenWorld, Vec2, WorldBed, WorldPlant, WorldPortal } from './types'
import { memoryPrimaryLabel } from '@/lib/memory-display'
import {
  applyDualStageRowCapture,
  applyYoungElderTreePair,
  isStageRowCapture,
  isYoungElderTreeCapture,
} from './stage-capture-layout'
import { applyWalkCaptureFocus, isWalkPlantFocusCapture } from './walk-capture-layout'

const BEDS: WorldBed[] = [
  { tone: 'happy', x: -16, z: -15, radius: 10 },
  { tone: 'peaceful', x: 16, z: -15, radius: 10 },
  { tone: 'reflective', x: -17, z: 3, radius: 9.5 },
  { tone: 'nostalgic', x: 17, z: 3, radius: 9.5 },
  { tone: 'bittersweet', x: 0, z: 16, radius: 9 },
]

export const SANCTUARY_CIRCLE = { x: 0, z: -25, radius: 7.0 }

export const VESPER_PORTAL: WorldPortal = {
  x: 26.5,
  z: -22.5,
  yaw: 0.72,
  radius: 3.1,
}

const STAGE_RADIUS: Record<PlantStage, number> = {
  seed: 0.18,
  sprout: 0.24,
  seedling: 0.32,
  young: 0.4,
  bud: 0.48,
  bloom: 0.55,
  mature: 0.72,
  elder: 0.95,
}

const STAGE_HEIGHT: Record<PlantStage, number> = {
  seed: 0.12,
  sprout: 0.35,
  seedling: 0.55,
  young: 0.9,
  bud: 1.15,
  bloom: 1.35,
  mature: 1.85,
  elder: 2.4,
}

const TREE_VARIETIES = new Set<PlantVariety>(['tree', 'ancient_oak'])

function u01(salt: string): number {
  return hashString(salt) / 4294967296
}

const STAGE_COLLIDER_RADIUS: Record<PlantStage, number> = {
  seed: 0.08,
  sprout: 0.1,
  seedling: 0.14,
  young: 0.18,
  bud: 0.21,
  bloom: 0.24,
  mature: 0.3,
  elder: 0.38,
}

const TREE_TRUNK_COLLIDER_CAP = 0.22

export function plantColliderRadius(stage: PlantStage, variety: PlantVariety): number {
  const base = STAGE_COLLIDER_RADIUS[stage] ?? TREE_TRUNK_COLLIDER_CAP
  if (TREE_VARIETIES.has(variety)) {
    return Math.min(TREE_TRUNK_COLLIDER_CAP, base)
  }
  return base
}

/**
 * Counts reflections added after `memory.lastVisited` (or any reflections when never visited).
 * Used to drive soft proximity presence in 3D Walk without mutating persisted state.
 */
export function countUnreadReflections(memory: Memory): number {
  const reflections = memory.reflections ?? []
  if (reflections.length === 0) return 0
  if (!memory.lastVisited) return reflections.length
  const lastVisitMs = new Date(memory.lastVisited).getTime()
  if (!Number.isFinite(lastVisitMs)) return 0
  let unread = 0
  for (const r of reflections) {
    const t = new Date(r.createdAt).getTime()
    if (Number.isFinite(t) && t > lastVisitMs) unread += 1
  }
  return unread
}

export function plantRadius(stage: PlantStage, variety: PlantVariety): number {
  const base = STAGE_RADIUS[stage] ?? 0.45
  return TREE_VARIETIES.has(variety) ? base * 1.45 : base
}

export function plantHeight(stage: PlantStage, variety: PlantVariety): number {
  const base = STAGE_HEIGHT[stage] ?? 1.2
  if (TREE_VARIETIES.has(variety)) return base * 1.7
  if (variety === 'mushroom' || variety === 'succulent' || variety === 'starlight_succulent') {
    return base * 0.55
  }
  return base
}

function bedFor(tone: EmotionalTone): WorldBed {
  return BEDS.find((b) => b.tone === tone) ?? BEDS[2]
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n))
}

function pushOutOfCircle(
  x: number,
  z: number,
  cx: number,
  cz: number,
  minDist: number,
): Vec2 {
  const dx = x - cx
  const dz = z - cz
  const d = Math.hypot(dx, dz)
  if (d >= minDist) return { x, z }
  if (d < 1e-6) return { x: cx + minDist, z: cz }
  const s = minDist / d
  return { x: cx + dx * s, z: cz + dz * s }
}

function separatePlants(plants: WorldPlant[]): void {
  const sorted = [...plants].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (let iter = 0; iter < 10; iter++) {
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i]
        const b = sorted[j]
        const dx = b.x - a.x
        const dz = b.z - a.z
        const min = a.radius + b.radius + SEPARATION_GAP
        const dist = Math.hypot(dx, dz)
        if (dist >= min) continue
        if (dist < 1e-6) {
          const ang = u01(`${a.id}:${b.id}:sep`) * Math.PI * 2
          b.x = a.x + Math.cos(ang) * min
          b.z = a.z + Math.sin(ang) * min
          continue
        }
        const push = (min - dist) * 0.5
        const nx = dx / dist
        const nz = dz / dist
        a.x -= nx * push
        a.z -= nz * push
        b.x += nx * push
        b.z += nz * push
      }
    }
  }
}

function clampPlant(p: WorldPlant, half: number): void {
  const m = p.radius + 1.2
  p.x = clamp(p.x, -half + m, half - m)
  p.z = clamp(p.z, -half + m, half - m)
}

function buildPaths(): GardenWorld['paths'] {
  const spine: Vec2[] = [
    { x: 0, z: 38 },
    { x: 0, z: 24 },
    { x: 0, z: 10 },
    { x: 0, z: -2 },
    { x: 0, z: -14 },
    { x: 0, z: -25 }, // reaches Sanctuary Circle
  ]
  const branches = BEDS.map((bed) => ({
    points: [
      { x: 0, z: bed.z > 0 ? 10 : -2 },
      { x: bed.x * 0.45, z: bed.z * 0.55 },
      { x: bed.x, z: bed.z },
    ],
    width: PATH_WIDTH * 0.78,
  }))

  // Sanctuary Circle perimeter ring path (radius 6.5)
  const ringPoints: Vec2[] = []
  const ringSteps = 16
  for (let s = 0; s <= ringSteps; s++) {
    const a = (s / ringSteps) * Math.PI * 2
    ringPoints.push({
      x: Math.cos(a) * 6.5,
      z: SANCTUARY_CIRCLE.z + Math.sin(a) * 6.5,
    })
  }
  const sanctuaryRing = { points: ringPoints, width: PATH_WIDTH * 0.7 }

  const vesperBranch = {
    points: [
      { x: 16, z: -15 },
      { x: 21.5, z: -18.5 },
      { x: VESPER_PORTAL.x, z: VESPER_PORTAL.z },
    ],
    width: PATH_WIDTH * 0.72,
  }

  return [{ points: spine, width: PATH_WIDTH }, ...branches, sanctuaryRing, vesperBranch]
}

/**
 * Stable walkable layout: emotional-tone beds + canvas X + id scatter + Sanctuary Circle.
 * Same memory set always yields the same world coordinates.
 */
export function layoutGardenWorld(memories: Memory[], season: Season = 'spring'): GardenWorld {
  const half = WORLD_HALF
  const pond = { x: 0, z: -5.5, radius: 5.4 }
  const shed = { x: -30, z: 20, width: 4.2, depth: 3.2, yaw: 0.2 }
  const gate = { x: 0, z: 38 }
  const sanctuaryCircle = { ...SANCTUARY_CIRCLE }
  const vesperPortal = { ...VESPER_PORTAL }

  const storedGifts = loadGardenGifts()

  const plants: WorldPlant[] = memories.map((memory) => {
    const isCollaborative = Boolean(memory.isSharedPlot || memory.visibility === 'circle')
    const radius = plantRadius(memory.plantStage, memory.plantVariety)
    const colliderRadius = plantColliderRadius(memory.plantStage, memory.plantVariety)
    const height = plantHeight(memory.plantStage, memory.plantVariety)

    let x: number
    let z: number

    if (isCollaborative) {
      // Position inside the Sanctuary Circle collaborative meadow
      const ang = u01(`${memory.id}:sc:a`) * Math.PI * 2
      const dist = 2.0 + u01(`${memory.id}:sc:r`) * 4.4
      x = sanctuaryCircle.x + Math.cos(ang) * dist
      z = sanctuaryCircle.z + Math.sin(ang) * dist
    } else {
      const bed = bedFor(memory.emotionalTone)
      const canvasX = ((memory.position.x % 1200) / 1200 - 0.5) * 28
      const jx = (u01(`${memory.id}:x`) - 0.5) * 8.5
      const jz = (u01(`${memory.id}:z`) - 0.5) * 8.5
      x = bed.x * 0.62 + canvasX * 0.38 + jx
      z = bed.z + jz

      // Clear from central pond, shed, and sanctuary circle
      const pondClear = pushOutOfCircle(x, z, pond.x, pond.z, pond.radius + radius + 0.8)
      x = pondClear.x
      z = pondClear.z
      const shedClear = pushOutOfCircle(
        x,
        z,
        shed.x,
        shed.z,
        Math.max(shed.width, shed.depth) * 0.7 + radius + 0.6,
      )
      x = shedClear.x
      z = shedClear.z
      const scClear = pushOutOfCircle(
        x,
        z,
        sanctuaryCircle.x,
        sanctuaryCircle.z,
        sanctuaryCircle.radius + radius + 0.8,
      )
      x = scClear.x
      z = scClear.z
      const portalClear = pushOutOfCircle(
        x,
        z,
        vesperPortal.x,
        vesperPortal.z,
        vesperPortal.radius + radius + 0.8,
      )
      x = portalClear.x
      z = portalClear.z
    }

    const initM = memory.growthMetrics?.vitality ?? 80.0
    const lastW = memory.growthMetrics?.lastInteractionAt
    const moistureLevel = computeCurrentMoisture(initM, lastW, memory.plantVariety, season)
    const healthStatus = getHealthStatus(moistureLevel)
    const wiltingFactor = computeWiltingFactor(moistureLevel)
    const needsWater = moistureLevel < 30.0
    const isEternal = memory.plantVariety === 'eternal_rose' || (memory.visitCount || 0) >= 100

    const allMemGifts = memory.gifts ?? getGiftsForMemory(memory.id, storedGifts)
    const activeGifts = allMemGifts.filter((g) => !g.openedAt)
    const unreadReflectionCount = countUnreadReflections(memory)

    return {
      id: memory.id,
      x,
      z,
      radius,
      colliderRadius,
      height,
      variety: memory.plantVariety,
      stage: memory.plantStage,
      tone: memory.emotionalTone,
      title: memoryPrimaryLabel(memory),
      photoUrl: memory.photoUrl,
      isHybrid: Boolean(memory.isHybrid),
      geneticsSeed: memory.geneticsSeed ?? memory.id,
      moistureLevel,
      healthStatus,
      wiltingFactor,
      needsWater,
      isEternal,
      plantedBy: memory.plantedBy,
      isSanctuaryCircle: isCollaborative,
      visibility: memory.visibility ?? 'public',
      activeGifts,
      hasPendingGift: activeGifts.length > 0,
      pendingGiftCount: activeGifts.length,
      hasUnreadReflection: unreadReflectionCount > 0,
      unreadReflectionCount,
    }
  })

  separatePlants(plants)
  for (const p of plants) {
    if (!p.isSanctuaryCircle) {
      const pondClear = pushOutOfCircle(p.x, p.z, pond.x, pond.z, pond.radius + p.radius + 0.8)
      p.x = pondClear.x
      p.z = pondClear.z
      const scClear = pushOutOfCircle(p.x, p.z, sanctuaryCircle.x, sanctuaryCircle.z, sanctuaryCircle.radius + p.radius + 0.8)
      p.x = scClear.x
      p.z = scClear.z
      const portalClear = pushOutOfCircle(p.x, p.z, vesperPortal.x, vesperPortal.z, vesperPortal.radius + p.radius + 0.8)
      p.x = portalClear.x
      p.z = portalClear.z
    }
    clampPlant(p, half)
  }
  if (isWalkPlantFocusCapture() && !isStageRowCapture() && !isYoungElderTreeCapture()) {
    applyWalkCaptureFocus(plants)
  }
  if (isYoungElderTreeCapture()) {
    applyYoungElderTreePair(plants)
  } else if (isStageRowCapture()) {
    applyDualStageRowCapture(plants)
  }

  const spawnX = gate.x
  let spawnZ = gate.z - 1.2
  for (const p of plants) {
    const d = Math.hypot(spawnX - p.x, spawnZ - p.z)
    const min = p.radius + PLAYER_RADIUS + 0.6
    if (d < min) {
      spawnZ = Math.min(half - 2, spawnZ + (min - d) + 0.4)
    }
  }

  const bondCheck = hasActiveGardenBond()
  const groveMilestone = computeGroveMilestone(loadCommunityWateringCount(memories))
  const fillerFlora =
    isStageRowCapture() || isYoungElderTreeCapture() ? [] : generateBedFillerFlora(BEDS, plants)

  return {
    bounds: { minX: -half, maxX: half, minZ: -half, maxZ: half },
    spawn: { x: spawnX + 0.35, z: spawnZ - 0.65, yaw: 0.38 },
    plants,
    paths: buildPaths(),
    pond,
    shed,
    gate,
    beds: BEDS,
    sanctuaryCircle,
    vesperPortal,
    hasGardenBonds: bondCheck.active,
    bondPartnerName: bondCheck.partnerName,
    groveMilestone,
    fillerFlora,
  }
}

export function worldToMinimap(
  x: number,
  z: number,
  bounds: GardenWorld['bounds'],
  size: number,
): { x: number; y: number } {
  const u = (x - bounds.minX) / (bounds.maxX - bounds.minX || 1)
  const v = (z - bounds.minZ) / (bounds.maxZ - bounds.minZ || 1)
  return { x: u * size, y: v * size }
}
