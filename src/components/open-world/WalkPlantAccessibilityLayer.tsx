import { useMemo } from 'react'
import type { Memory } from '@/lib/types'
import type { PlayerState, WorldPlant } from '@/lib/open-world/types'
import { memoryPlantA11yLabel } from '@/lib/garden-helpers'

export interface WalkPlantAccessibilityLayerProps {
  memories: Memory[]
  plants: WorldPlant[]
  player: PlayerState
  highlightedMemoryIds?: Set<string> | null
  liveAnnouncement?: string
  /** Smoothly turns & glides the player to face the selected plant. */
  onFocusPlant: (plantId: string) => void
  /** Opens the memory detail modal directly (keyboard fallback). */
  onOpenMemory: (memory: Memory) => void
}

/**
 * Computes a calm, screen-reader-friendly spatial bearing & distance description
 * relative to the player's current facing direction.
 */
export function describePlantSpatialLocation(
  plant: Pick<WorldPlant, 'x' | 'z' | 'stage' | 'variety' | 'needsWater' | 'hasPendingGift' | 'pendingGiftCount' | 'hasUnreadReflection' | 'unreadReflectionCount'>,
  player: Pick<PlayerState, 'x' | 'z' | 'yaw'>,
): string {
  const dx = plant.x - player.x
  const dz = plant.z - player.z
  const dist = Math.hypot(dx, dz)

  // Forward unit vector matches stepPlayer: (-sin(yaw), -cos(yaw))
  const fwdX = -Math.sin(player.yaw)
  const fwdZ = -Math.cos(player.yaw)
  const rightX = Math.cos(player.yaw)
  const rightZ = -Math.sin(player.yaw)

  let relativeDir = 'ahead'
  if (dist > 0.25) {
    const nx = dx / dist
    const nz = dz / dist
    const fwdDot = nx * fwdX + nz * fwdZ
    const rightDot = nx * rightX + nz * rightZ
    if (fwdDot >= 0.65) {
      relativeDir = 'ahead'
    } else if (fwdDot <= -0.65) {
      relativeDir = 'behind you'
    } else if (rightDot > 0) {
      relativeDir = fwdDot > 0.15 ? 'ahead to your right' : 'to your right'
    } else {
      relativeDir = fwdDot > 0.15 ? 'ahead to your left' : 'to your left'
    }
  }

  const distanceText =
    dist < 2.8 ? 'within reach' : `${Math.max(1, Math.round(dist))} paces ${relativeDir}`

  const cues: string[] = []
  if (plant.needsWater) cues.push('needs gentle water')
  if (plant.hasPendingGift) {
    const count = plant.pendingGiftCount ?? 1
    cues.push(count === 1 ? '1 unopened gift at its base' : `${count} unopened gifts at its base`)
  }
  if (plant.hasUnreadReflection) {
    const count = plant.unreadReflectionCount ?? 1
    cues.push(count === 1 ? '1 unread reflection' : `${count} unread reflections`)
  }

  return cues.length > 0 ? `${distanceText}; ${cues.join(', ')}` : distanceText
}

/**
 * Expands MemoryGarden's GardenPlantAccessibilityLayer into 3D Walk mode:
 * - Polite aria-live announcements for calm interaction feedback (visual/SR-only, never loud).
 * - Screen-reader & keyboard-navigable plant list sorted by distance with spatial descriptions,
 *   allowing keyboard-only visitors to move toward or open any memory plant.
 */
export function WalkPlantAccessibilityLayer({
  memories,
  plants,
  player,
  highlightedMemoryIds = null,
  liveAnnouncement = '',
  onFocusPlant,
  onOpenMemory,
}: WalkPlantAccessibilityLayerProps) {
  const memoryById = useMemo(() => {
    const map = new Map<string, Memory>()
    for (const m of memories) map.set(m.id, m)
    return map
  }, [memories])

  const sortedPlants = useMemo(() => {
    return [...plants].sort(
      (a, b) =>
        Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z),
    )
  }, [plants, player.x, player.z])

  return (
    <>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
        data-testid="walk-live-region"
      >
        {liveAnnouncement}
      </div>

      <nav
        aria-label="Walkable garden plants"
        data-testid="walk-plant-accessibility-layer"
        className="sr-only focus-within:not-sr-only focus-within:pointer-events-auto focus-within:absolute focus-within:left-3 focus-within:top-16 focus-within:z-30 focus-within:max-h-[52vh] focus-within:w-[min(90vw,22rem)] focus-within:overflow-y-auto focus-within:rounded-2xl focus-within:border focus-within:border-[#f0e7da]/30 focus-within:bg-[#0d0913]/92 focus-within:p-3 focus-within:text-xs focus-within:text-[#f0e7da] focus-within:shadow-2xl focus-within:backdrop-blur-md"
      >
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#f0e7da]/70">
          Garden Plants ({sortedPlants.length}) — Select to approach or read
        </p>
        <ul className="space-y-1.5">
          {sortedPlants.map((plant) => {
            const memory = memoryById.get(plant.id)
            const isDimmed = highlightedMemoryIds !== null && !highlightedMemoryIds.has(plant.id)
            const baseLabel = memory ? memoryPlantA11yLabel(memory) : `${plant.variety}, ${plant.stage} stage: ${plant.title}`
            const spatial = describePlantSpatialLocation(plant, player)
            const fullLabel = `${baseLabel} — ${spatial}${isDimmed ? ' (filtered)' : ''}`

            return (
              <li key={plant.id} aria-hidden={isDimmed} className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onFocusPlant(plant.id)}
                  className="flex-1 rounded-lg border border-[#f0e7da]/15 bg-white/5 px-2.5 py-1.5 text-left hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-[#f0e7da]/60"
                  aria-label={`Walk to ${fullLabel}`}
                >
                  <span className="block font-medium text-[#fff8ee] line-clamp-1">{plant.title}</span>
                  <span className="block text-[11px] text-[#f0e7da]/70">{spatial}</span>
                </button>
                {memory && !plant.isSleepingSeed ? (
                  <button
                    type="button"
                    onClick={() => onOpenMemory(memory)}
                    className="rounded-lg border border-[#f0e7da]/25 bg-[#f0e7da]/10 px-2 py-1.5 text-[11px] font-medium text-[#fff8ee] hover:bg-[#f0e7da]/20 focus:outline-none focus:ring-2 focus:ring-[#f0e7da]/60"
                    aria-label={`Read memory: ${baseLabel}`}
                  >
                    Read
                  </button>
                ) : null}
              </li>
            )
          })}
        </ul>
      </nav>
    </>
  )
}
