import {
  EYE_HEIGHT,
  INTERACT_RADIUS,
  PITCH_MAX,
  PITCH_MIN,
  PLAYER_RADIUS,
  RUN_SPEED,
  TURN_SPEED,
  WALK_SPEED,
} from './constants'
import type { GardenWorld, LocomotionInput, PlayerState, WorldPlant } from './types'

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n))
}

export function createPlayer(world: GardenWorld): PlayerState {
  return {
    x: world.spawn.x,
    y: EYE_HEIGHT,
    z: world.spawn.z,
    yaw: world.spawn.yaw,
    pitch: -0.08,
    bob: 0,
  }
}

export function circleBlocked(
  x: number,
  z: number,
  radius: number,
  cx: number,
  cz: number,
  cr: number,
): boolean {
  const dx = x - cx
  const dz = z - cz
  const min = radius + cr
  return dx * dx + dz * dz < min * min
}

export function positionBlocked(
  x: number,
  z: number,
  world: GardenWorld,
  radius: number = PLAYER_RADIUS,
): boolean {
  const { bounds, pond, shed, plants } = world
  if (x - radius < bounds.minX + 0.35 || x + radius > bounds.maxX - 0.35) return true
  if (z - radius < bounds.minZ + 0.35 || z + radius > bounds.maxZ - 0.35) return true
  if (circleBlocked(x, z, radius, pond.x, pond.z, pond.radius * 0.92)) return true
  const shedR = Math.max(shed.width, shed.depth) * 0.55
  if (circleBlocked(x, z, radius, shed.x, shed.z, shedR)) return true
  for (const plant of plants) {
    const cr = plant.colliderRadius ?? plant.radius
    if (circleBlocked(x, z, radius, plant.x, plant.z, cr)) return true
  }
  return false
}

/**
 * Resolves any radial overlap between the player and nearby plant trunk colliders
 * (e.g., if a plant grows a stage in-place while the player stands beside it).
 */
export function resolveDepenetration(
  x: number,
  z: number,
  world: GardenWorld,
  radius: number = PLAYER_RADIUS,
): { x: number; z: number } {
  let outX = x
  let outZ = z
  for (const plant of world.plants) {
    const cr = plant.colliderRadius ?? plant.radius
    const min = radius + cr
    const dx = outX - plant.x
    const dz = outZ - plant.z
    const d = Math.hypot(dx, dz)
    if (d < min) {
      if (d < 1e-5) {
        outX = plant.x + min
      } else {
        const push = min - d + 0.01
        outX += (dx / d) * push
        outZ += (dz / d) * push
      }
    }
  }
  return { x: outX, z: outZ }
}

export interface StepPlayerOptions {
  /** Independently disable walking head-bob without requiring OS reduced-motion. */
  reduceHeadBob?: boolean
  /** Optional terrain height sampler (used on voxel hills for smooth elevation & cliff checks). */
  surfaceY?: (x: number, z: number) => number
  /** Maximum single-step upward rise allowed in meters (default 1.25m = 1 voxel step). */
  maxStepRise?: number
}

/**
 * Smoothly interpolates vertical camera elevation over stepped hills (instant under reducedMotion).
 */
export function smoothElevation(
  currentEyeY: number,
  targetEyeY: number,
  dt: number,
  reducedMotion = false,
): number {
  if (reducedMotion || Math.abs(targetEyeY - currentEyeY) < 0.002) {
    return targetEyeY
  }
  const alpha = 1 - Math.exp(-9.5 * Math.min(0.05, Math.max(0, dt)))
  return currentEyeY + (targetEyeY - currentEyeY) * alpha
}

export function stepPlayer(
  player: PlayerState,
  input: LocomotionInput,
  dt: number,
  world: GardenWorld,
  reducedMotion = false,
  opts?: StepPlayerOptions,
): PlayerState {
  const t = Math.min(0.05, Math.max(0, dt))
  const yaw = player.yaw + input.yawDelta + input.turn * TURN_SPEED * t
  const pitch = clamp(player.pitch + input.pitchDelta, PITCH_MIN, PITCH_MAX)

  const forward = clamp(input.forward, -1, 1)
  const strafe = clamp(input.strafe, -1, 1)
  const mag = Math.hypot(forward, strafe)
  const scale = mag > 1 ? 1 / mag : 1
  const speed = (input.sprint ? RUN_SPEED : WALK_SPEED) * (reducedMotion ? 0.72 : 1)
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  const dx = (forward * -sin + strafe * cos) * scale * speed * t
  const dz = (forward * -cos + strafe * -sin) * scale * speed * t

  const depen = resolveDepenetration(player.x, player.z, world)
  let x = depen.x
  let z = depen.z
  const surfaceY = opts?.surfaceY
  const maxStepRise = opts?.maxStepRise ?? 1.25
  const curGroundY = surfaceY ? surfaceY(x, z) : 0

  if (!positionBlocked(x + dx, z, world)) {
    const nextGroundX = surfaceY ? surfaceY(x + dx, z) : 0
    if (!surfaceY || nextGroundX - curGroundY <= maxStepRise) {
      x += dx
    }
  }
  if (!positionBlocked(x, z + dz, world)) {
    const baseGroundZ = surfaceY ? surfaceY(x, z) : 0
    const nextGroundZ = surfaceY ? surfaceY(x, z + dz) : 0
    if (!surfaceY || nextGroundZ - baseGroundZ <= maxStepRise) {
      z += dz
    }
  }

  const targetEyeY = (surfaceY ? surfaceY(x, z) : 0) + EYE_HEIGHT
  const y = surfaceY ? smoothElevation(player.y, targetEyeY, t, reducedMotion) : EYE_HEIGHT

  const suppressBob = reducedMotion || Boolean(opts?.reduceHeadBob)
  const moving = mag > 0.08 && (x !== player.x || z !== player.z)
  const bob = suppressBob || !moving
    ? player.bob * Math.exp(-8 * t)
    : player.bob + t * speed * 1.35

  return {
    x,
    y,
    z,
    yaw,
    pitch,
    bob,
  }
}

export function eyeOffset(bob: number, reducedMotion: boolean, reduceHeadBob = false): number {
  if (reducedMotion || reduceHeadBob) return 0
  return Math.sin(bob * 1.7) * 0.035
}

export function findNearestPlant(
  x: number,
  z: number,
  plants: WorldPlant[],
  maxDist: number = INTERACT_RADIUS,
): WorldPlant | null {
  let best: WorldPlant | null = null
  let bestD = maxDist
  for (const plant of plants) {
    const d = Math.hypot(x - plant.x, z - plant.z) - plant.radius * 0.35
    if (d < bestD) {
      bestD = d
      best = plant
    }
  }
  return best
}

/**
 * Finds the closest plant needing gentle care (thirsty/wilting/dormant or awaiting an unopened gift).
 * Used for the optional calm ground-light spatial cue and accessibility announcements.
 */
export function findNearestCarePlant(
  x: number,
  z: number,
  plants: WorldPlant[],
): { plant: WorldPlant; distance: number; reason: 'gift' | 'water' } | null {
  let best: { plant: WorldPlant; distance: number; reason: 'gift' | 'water' } | null = null
  for (const plant of plants) {
    const hasGift = Boolean(plant.hasPendingGift || (plant.activeGifts && plant.activeGifts.length > 0))
    const needsWater = Boolean(
      plant.needsWater ||
        plant.healthStatus === 'thirsty' ||
        plant.healthStatus === 'wilting' ||
        plant.healthStatus === 'dormant' ||
        (plant.moistureLevel !== undefined && plant.moistureLevel < 30),
    )
    if (!hasGift && !needsWater) continue
    const distance = Math.hypot(x - plant.x, z - plant.z)
    if (!best || distance < best.distance) {
      best = { plant, distance, reason: needsWater ? 'water' : 'gift' }
    }
  }
  return best
}
