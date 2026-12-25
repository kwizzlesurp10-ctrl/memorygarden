import type {
  ArtStyle,
  EmotionalTone,
  GardenGift,
  GroveProjectMilestone,
  PlantHealthStatus,
  PlantStage,
  PlantVariety,
  Season,
} from '@/lib/types'

export interface Vec2 {
  x: number
  z: number
}

export interface WorldBounds {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export interface WorldPlant {
  id: string
  x: number
  z: number
  radius: number
  colliderRadius?: number
  height: number
  variety: PlantVariety
  stage: PlantStage
  tone: EmotionalTone
  title: string
  photoUrl: string
  isHybrid: boolean
  moistureLevel?: number
  healthStatus?: PlantHealthStatus
  wiltingFactor?: number
  needsWater?: boolean
  isEternal?: boolean
  plantedBy?: {
    id: string
    login: string
    avatarUrl?: string
  }
  isSanctuaryCircle?: boolean
  isSleepingSeed?: boolean
  visibility?: 'public' | 'circle' | 'private'
  activeGifts?: GardenGift[]
  /** True when at least one unopened 3D gift awaits at this plant's base. */
  hasPendingGift?: boolean
  pendingGiftCount?: number
  /** True when a reflection was added after the memory's last visit. */
  hasUnreadReflection?: boolean
  unreadReflectionCount?: number
  /** Mirrors memory genetics seed for deterministic plant shape (runtime only). */
  geneticsSeed?: string
}

export interface WorldFillerFlora {
  x: number
  z: number
  scale: number
  tone: EmotionalTone
}

export interface WorldPath {
  points: Vec2[]
  width: number
}

export interface WorldCircle {
  x: number
  z: number
  radius: number
}

export interface WorldShed {
  x: number
  z: number
  width: number
  depth: number
  yaw: number
}

export interface WorldBed {
  tone: EmotionalTone
  x: number
  z: number
  radius: number
}

export interface WorldPortal {
  x: number
  z: number
  yaw: number
  radius: number
}

export interface GardenWorld {
  bounds: WorldBounds
  spawn: { x: number; z: number; yaw: number }
  plants: WorldPlant[]
  paths: WorldPath[]
  pond: WorldCircle
  shed: WorldShed
  gate: Vec2
  beds: WorldBed[]
  sanctuaryCircle?: WorldCircle
  vesperPortal?: WorldPortal
  hasGardenBonds?: boolean
  bondPartnerName?: string
  groveMilestone?: GroveProjectMilestone
  fillerFlora?: WorldFillerFlora[]
}

export interface PlayerState {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  bob: number
}

export interface LocomotionInput {
  /** +1 walk forward (look direction), -1 back */
  forward: number
  /** +1 strafe right */
  strafe: number
  /** yaw radians to apply this frame (mouse) */
  yawDelta: number
  /** pitch radians to apply this frame (mouse) */
  pitchDelta: number
  /** yaw radians/sec from keys (arrow turn when unlocked) */
  turn: number
  sprint: boolean
}

export type WalkGazeTargetKind = 'plant' | 'gift' | 'pond' | 'vesper'

export interface WalkGazeTarget {
  kind: WalkGazeTargetKind
  label: string
  plantId?: string
}

export interface WalkPerfStats {
  fps: number
  drawCalls: number
  triangles: number
  activePlants: number
  lodDetailPlants: number
  instancedMeshes: number
  artStyle: ArtStyle
  season: Season
}
