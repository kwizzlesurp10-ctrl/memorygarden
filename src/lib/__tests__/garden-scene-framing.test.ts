import { describe, expect, it } from 'vitest'
import {
  cottageFramingBounds,
  DEFAULT_SCENE_VIEWBOX,
  frameGardenSceneForViewport,
  GARDEN_SCENE_ASPECT,
  parseSceneViewBox,
  sceneMarginForViewport,
  visibleSceneBand,
} from '@/lib/garden/garden-scene-framing'
import { MOONLIT_WATER } from '@/lib/garden/palettes'
import { SCENE_H } from '@/lib/garden/scene-constants'
import { layoutMemoryPlantsForView } from '@/lib/garden/memory-scene-layout'
import type { Memory } from '@/lib/types'

const photo =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function edgeMemories(): Memory[] {
  return [
    {
      id: 'west',
      photoUrl: photo,
      text: 'West',
      date: '2025-06-01',
      plantedAt: '2025-06-01T12:00:00.000Z',
      position: { x: 148, y: 444 },
      emotionalTone: 'peaceful',
      plantStage: 'bloom',
      plantVariety: 'tree',
      visitCount: 1,
      reflections: [],
      audioRecordings: [],
    },
    {
      id: 'east',
      photoUrl: photo,
      text: 'East',
      date: '2025-06-01',
      plantedAt: '2025-06-01T12:00:00.000Z',
      position: { x: 1040, y: 442 },
      emotionalTone: 'peaceful',
      plantStage: 'elder',
      plantVariety: 'tree',
      visitCount: 1,
      reflections: [],
      audioRecordings: [],
    },
  ]
}

describe('frameGardenSceneForViewport', () => {
  it('desktop pond uses full height viewBox and only narrows width when slice band requires', () => {
    const memories = edgeMemories()
    const layout = layoutMemoryPlantsForView(memories, 'pond')
    const vp = { w: 1440, h: 900 }
    const framed = frameGardenSceneForViewport(layout, memories, vp, 'pond')
    expect(framed.preserveAspectRatio).toBe(GARDEN_SCENE_ASPECT)
    expect(framed.layout).toBe(layout)
    const vb = parseSceneViewBox(framed.viewBox)
    const mainW = parseSceneViewBox(DEFAULT_SCENE_VIEWBOX).w
    const heightLimVisW = (vp.w * SCENE_H) / vp.h
    expect(vb.w).toBeGreaterThanOrEqual(Math.min(mainW, heightLimVisW) - 1)
    expect(vb.w).toBeLessThanOrEqual(mainW + 1)
    expect(vb.h).toBe(700)
  })

  it('keeps pond reference zoom width on every landscape tab (desktop)', () => {
    const memories = edgeMemories()
    const vp = { w: 1920, h: 1080 }
    const pondW = parseSceneViewBox(
      frameGardenSceneForViewport(
        layoutMemoryPlantsForView(memories, 'pond'),
        memories,
        vp,
        'pond',
      ).viewBox,
    ).w
    for (const view of ['lakeside', 'meadow', 'garden_path'] as const) {
      const otherW = parseSceneViewBox(
        frameGardenSceneForViewport(
          layoutMemoryPlantsForView(memories, view),
          memories,
          vp,
          view,
        ).viewBox,
      ).w
      expect(otherW).toBe(pondW)
    }
  })

  it('keeps meadow cottage inside mobile viewBox horizontally', () => {
    const memories = edgeMemories()
    const layout = layoutMemoryPlantsForView(memories, 'meadow')
    const framed = frameGardenSceneForViewport(layout, memories, { w: 390, h: 844 }, 'meadow')
    const vb = parseSceneViewBox(framed.viewBox)
    const margin = sceneMarginForViewport({ w: 390, h: 844 })
    const cottage = cottageFramingBounds('meadow')
    expect(cottage.minX).toBeGreaterThanOrEqual(vb.x + margin - 1)
    expect(cottage.maxX).toBeLessThanOrEqual(vb.x + vb.w - margin + 1)
  })

  const captureMemories = (): Memory[] => [
    {
      id: 'far-west',
      photoUrl: photo,
      text: 'Far west elder',
      date: '2025-06-01',
      plantedAt: '2025-06-01T12:00:00.000Z',
      position: { x: 108, y: 444 },
      emotionalTone: 'peaceful',
      plantStage: 'elder',
      plantVariety: 'tree',
      visitCount: 4,
      reflections: [],
      audioRecordings: [],
    },
    {
      id: 'west-bloom',
      photoUrl: photo,
      text: 'West bloom',
      date: '2025-06-01',
      plantedAt: '2025-06-01T12:00:00.000Z',
      position: { x: 168, y: 446 },
      emotionalTone: 'peaceful',
      plantStage: 'bloom',
      plantVariety: 'tree',
      visitCount: 2,
      reflections: [],
      audioRecordings: [],
    },
    {
      id: 'center',
      photoUrl: photo,
      text: 'Center memory',
      date: '2025-06-02',
      plantedAt: '2025-06-02T12:00:00.000Z',
      position: { x: 600, y: 450 },
      emotionalTone: 'happy',
      plantStage: 'mature',
      plantVariety: 'flower',
      visitCount: 3,
      reflections: [],
      audioRecordings: [],
    },
    {
      id: 'east-bloom',
      photoUrl: photo,
      text: 'East bloom',
      date: '2025-06-03',
      plantedAt: '2025-06-03T12:00:00.000Z',
      position: { x: 1020, y: 442 },
      emotionalTone: 'nostalgic',
      plantStage: 'bloom',
      plantVariety: 'tree',
      visitCount: 2,
      reflections: [],
      audioRecordings: [],
    },
    {
      id: 'far-east-elder',
      photoUrl: photo,
      text: 'Far east elder',
      date: '2025-06-04',
      plantedAt: '2025-06-04T12:00:00.000Z',
      position: { x: 1090, y: 444 },
      emotionalTone: 'nostalgic',
      plantStage: 'elder',
      plantVariety: 'tree',
      visitCount: 5,
      reflections: [],
      audioRecordings: [],
    },
  ]

  const proofViewports = [
    { w: 1920, h: 1080 },
    { w: 1366, h: 650 },
    { w: 1440, h: 900 },
    { w: 390, h: 844 },
    { w: 360, h: 780 },
  ] as const

  it('keeps cottage and moon inside visible slice band (capture garden)', () => {
    const memories = captureMemories()
    const moon = MOONLIT_WATER.moon!
    const moonPad = moon.r * 2.4 + 14

    for (const vp of proofViewports) {
      for (const view of ['pond', 'lakeside', 'meadow', 'garden_path'] as const) {
        if (vp.w < 640 && view === 'pond') continue
        const layout = layoutMemoryPlantsForView(memories, view)
        const framed = frameGardenSceneForViewport(layout, memories, vp, view)
        const vb = parseSceneViewBox(framed.viewBox)
        const band = visibleSceneBand(vb, vp)
        const margin = sceneMarginForViewport(vp)
        const cottage = cottageFramingBounds(view)
        expect(cottage.minX, `${view}@${vp.w}x${vp.h} cottage left`).toBeGreaterThanOrEqual(
          band.minX + margin - 1,
        )
        expect(cottage.maxX, `${view}@${vp.w}x${vp.h} cottage right`).toBeLessThanOrEqual(
          band.maxX - margin + 1,
        )
        expect(cottage.minY, `${view}@${vp.w}x${vp.h} cottage top`).toBeGreaterThanOrEqual(
          band.minY + margin - 1,
        )
        if (vp.w >= 640) {
          expect(moon.x + moonPad, `${view}@${vp.w}x${vp.h} moon right`).toBeLessThanOrEqual(
            band.maxX - margin + 1,
          )
          expect(moon.x - moonPad, `${view}@${vp.w}x${vp.h} moon left`).toBeGreaterThanOrEqual(
            band.minX + margin - 1,
          )
          expect(moon.y - moonPad, `${view}@${vp.w}x${vp.h} moon top`).toBeGreaterThanOrEqual(
            band.minY + margin - 1,
          )
        }
      }
    }
  })

  it('fills mobile with full scene height (no vertical letterbox window)', () => {
    const memories = edgeMemories()
    const layout = layoutMemoryPlantsForView(memories, 'lakeside')
    const framed = frameGardenSceneForViewport(layout, memories, { w: 390, h: 844 }, 'lakeside')
    const vb = parseSceneViewBox(framed.viewBox)
    expect(vb.y).toBe(0)
    expect(vb.h).toBe(700)
  })
})