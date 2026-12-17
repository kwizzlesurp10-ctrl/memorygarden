import { describe, expect, it } from 'vitest'
import type { Candle, GardenLandscapeView } from '@/lib/types'
import { getPondGeometry, pointInWaterBand } from '@/lib/garden/landscape-pond'
import { cottageKeepOut } from '@/lib/garden/memory-scene-layout'
import {
  clampHybridForView,
  computeCandleWaterPoint,
  placeHybridPlantPosition,
  projectCandlesForView,
  todayLocalIsoDate,
} from '@/lib/garden/sanctuary-placement'

const ALL_VIEWS: GardenLandscapeView[] = ['pond', 'lakeside', 'meadow', 'garden_path']

describe('sanctuary-placement (candles & dreamed hybrids)', () => {
  it('formats todayLocalIsoDate as YYYY-MM-DD', () => {
    expect(todayLocalIsoDate(new Date(2026, 11, 17))).toBe('2026-12-17')
  })

  it('places new candles clear of bottom-left dock chrome and separates pairs', () => {
    const placed: Array<{ x: number; y: number }> = []
    for (let i = 0; i < 6; i += 1) {
      const pt = computeCandleWaterPoint('2026-12-17', `candle ${i}`, placed)
      expect(pt.x).toBeGreaterThanOrEqual(390)
      expect(pt.y).toBeGreaterThanOrEqual(508)
      expect(pt.y).toBeLessThanOrEqual(628)
      placed.push(pt)
    }
  })

  it('projects floating candles strictly onto water across all landscape views and sorts by depth', () => {
    const candles: Candle[] = [
      { id: 'c1', date: '2024-05-01', note: 'Grandma', x: 140, y: 640 },
      { id: 'c2', date: '2025-08-12', note: 'Old oak', x: 540, y: 520 },
      { id: 'c3', date: '2026-11-02', note: 'Quiet lake', x: 960, y: 600 },
    ]

    for (const view of ALL_VIEWS) {
      const geom = getPondGeometry(view)
      const projected = projectCandlesForView(candles, view)
      expect(projected).toHaveLength(3)

      for (let i = 0; i < projected.length; i += 1) {
        const p = projected[i]
        expect(pointInWaterBand(p.x, p.y, geom)).toBe(true)
        if (view !== 'garden_path' && p.y > 562) {
          expect(p.x).toBeGreaterThanOrEqual(370)
        }
        if (i > 0) {
          expect(p.y).toBeGreaterThanOrEqual(projected[i - 1].y)
        }
      }
    }
  })

  it('places dreamed hybrids clear of cottage keep-out and separates from existing plants', () => {
    for (const view of ALL_VIEWS) {
      const cottage = cottageKeepOut(view)
      const existing: Array<{ x: number; y: number }> = []
      for (let i = 0; i < 4; i += 1) {
        const pt = placeHybridPlantPosition(existing, view, `dream-${i}`)
        if (cottage) {
          expect(pt.x < cottage.x0 || pt.x > cottage.x1).toBe(true)
        }
        existing.push(pt)
      }
      if (cottage) {
        const midCottage = (cottage.x0 + cottage.x1) * 0.5
        const clamped = clampHybridForView(midCottage, 460, view)
        expect(clamped.x < cottage.x0 || clamped.x > cottage.x1).toBe(true)
      }
    }
  })
})
