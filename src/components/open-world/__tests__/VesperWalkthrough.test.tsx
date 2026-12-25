import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { layoutGardenWorld, VESPER_PORTAL } from '@/lib/open-world/layout'
import { vesperAllTracks } from '@/lib/vesper/catalog'
import {
  computeVesperTrackLayout,
  VESPER_MONOLITH_RING_RADIUS,
  VESPER_RETURN_GATE_POS,
} from '@/components/open-world/vesper/VesperEngine'
import { VesperWalkHud } from '@/components/open-world/vesper/VesperWalkHud'
import type { Memory } from '@/lib/types'

function makeMemory(id: string, x: number, y: number): Memory {
  return {
    id,
    photoUrl: '',
    text: `Memory ${id}`,
    date: '2026-06-15',
    plantedAt: '2026-06-15T12:00:00.000Z',
    position: { x, y },
    emotionalTone: 'peaceful',
    plantVariety: 'flower',
    plantStage: 'bloom',
    visitCount: 2,
    reflections: [],
    audioRecordings: [],
  }
}

describe('VESPER 3D Walkthrough integration', () => {
  let mountNode: HTMLDivElement | undefined
  let root: Root | undefined

  afterEach(() => {
    act(() => {
      root?.unmount()
    })
    mountNode?.remove()
    document.body.innerHTML = ''
    root = undefined
    mountNode = undefined
  })

  it('places the VESPER Resonance Archway in the 3D garden layout and clears nearby plants', () => {
    const memories = Array.from({ length: 16 }, (_, i) => makeMemory(`m-${i}`, 600 + i * 35, 440))
    const world = layoutGardenWorld(memories, 'summer')

    expect(world.vesperPortal).toEqual(VESPER_PORTAL)
    for (const plant of world.plants) {
      const dist = Math.hypot(plant.x - VESPER_PORTAL.x, plant.z - VESPER_PORTAL.z)
      expect(dist).toBeGreaterThanOrEqual(VESPER_PORTAL.radius + plant.radius)
    }
  })

  it('lays out all 10 Nocturnal Transmissions monoliths evenly without overlap or blocking the Return Gate', () => {
    const layouts = computeVesperTrackLayout(vesperAllTracks)
    expect(layouts).toHaveLength(10)

    for (let i = 0; i < layouts.length; i++) {
      const a = layouts[i]
      expect(Math.hypot(a.x, a.z)).toBeCloseTo(VESPER_MONOLITH_RING_RADIUS, 3)
      const distToGate = Math.hypot(
        a.x - VESPER_RETURN_GATE_POS.x,
        a.z - VESPER_RETURN_GATE_POS.z,
      )
      expect(distToGate).toBeGreaterThan(10)

      for (let j = i + 1; j < layouts.length; j++) {
        const b = layouts[j]
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(6)
      }
    }
  })

  it('renders VesperWalkHud transport dock, proximity prompt, and viewport-safe track/preset drawer', () => {
    const onReturnToGarden = vi.fn()
    const onSelectTrack = vi.fn()
    const onStartRadio = vi.fn()
    const onSelectPresetOverride = vi.fn()
    const layouts = computeVesperTrackLayout(vesperAllTracks)

    mountNode = document.createElement('div')
    document.body.appendChild(mountNode)
    root = createRoot(mountNode)

    act(() => {
      root!.render(
        <VesperWalkHud
          player={{ x: 0, y: 1.62, z: 21, yaw: 0, pitch: 0, bob: 0 }}
          trackLayouts={layouts}
          audioState={{
            queue: vesperAllTracks,
            index: 0,
            mode: 'album',
            track: vesperAllTracks[0],
            playing: true,
            currentTime: 42,
            duration: 225,
            volume: 0.85,
            muted: false,
            error: null,
          }}
          nearby={{ kind: 'track', track: vesperAllTracks[1] }}
          locked={false}
          coarse={false}
          webglFailed={false}
          presetOverride={null}
          visualIntensity={1}
          onReturnToGarden={onReturnToGarden}
          onLock={() => undefined}
          onTogglePlay={() => undefined}
          onNext={() => undefined}
          onSeek={() => undefined}
          onVolumeChange={() => undefined}
          onToggleMute={() => undefined}
          onStartRadio={onStartRadio}
          onSelectTrack={onSelectTrack}
          onSelectPresetOverride={onSelectPresetOverride}
          onToggleVisualIntensity={() => undefined}
          onGlideToRadio={() => undefined}
          onGlideToReturnGate={() => undefined}
          onStick={() => undefined}
        />,
      )
    })

    // Proximity card shows nearby track (PULSE-LOCK)
    const prox = document.body.querySelector('[data-testid="vesper-proximity-card"]')
    expect(prox?.textContent).toContain('PULSE-LOCK')

    // Open viewport-bounded tracks & 3D visuals drawer
    const tracksBtn = document.body.querySelector(
      'button[aria-label="Open VESPER tracks and 3D visual presets"]',
    ) as HTMLButtonElement
    act(() => {
      tracksBtn.click()
    })
    const drawer = document.body.querySelector('[data-testid="vesper-tracks-drawer"]') as HTMLElement
    expect(drawer).toBeTruthy()
    expect(drawer.className).toContain('max-h-[min(60dvh,420px)]')
    expect(drawer.textContent).toContain('SIGNAL RELEASED')

    // Switch to 3D Visuals tab and pick a preset
    const visualsTab = Array.from(drawer.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('3D Visuals (11)'),
    ) as HTMLButtonElement
    act(() => {
      visualsTab.click()
    })
    const codeRainBtn = Array.from(drawer.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Code rain'),
    ) as HTMLButtonElement
    act(() => {
      codeRainBtn.click()
    })
    expect(onSelectPresetOverride).toHaveBeenCalledWith('code')

    // Return to Garden button fires cleanly
    const returnBtn = document.body.querySelector(
      '[data-testid="vesper-return-garden-btn"]',
    ) as HTMLButtonElement
    act(() => {
      returnBtn.click()
    })
    expect(onReturnToGarden).toHaveBeenCalledTimes(1)
  })
})
