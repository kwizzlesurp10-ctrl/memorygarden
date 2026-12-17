import type { Candle, GardenLandscapeView } from '@/lib/types'
import { getPondGeometry, getViewPlantBand } from '@/lib/garden/landscape-view'
import { cottageKeepOut } from '@/lib/garden/memory-scene-layout'
import { hashString } from '@/lib/garden/prng'
import { SCENE_H, SCENE_W } from '@/lib/garden/scene-constants'

export interface ProjectedCandle {
  candle: Candle
  x: number
  y: number
  scale: number
}

const STORED_CANDLE_X_MIN = 60
const STORED_CANDLE_X_MAX = 1140
const STORED_CANDLE_Y_MIN = 505
const STORED_CANDLE_Y_MAX = 650

/** Bottom-left dock chrome keep-out zone in SVG coordinates. */
const DOCK_KEEP_OUT_X = 370
const DOCK_KEEP_OUT_Y = 562

const MIN_CANDLE_DX = 34
const MIN_CANDLE_DY = 14

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

/** Local calendar date in YYYY-MM-DD for sensible candle defaults. */
export function todayLocalIsoDate(now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Generates deterministic, non-overlapping water-band coordinates for a newly lit
 * memorial candle, keeping clear of the bottom-left dock and right action button.
 */
export function computeCandleWaterPoint(
  date: string,
  note: string,
  existingCandles: readonly Pick<Candle, 'x' | 'y'>[],
): { x: number; y: number } {
  const xMin = 390
  const xMax = 1040
  const yMin = 508
  const yMax = 628

  const baseHash = hashString(`${date}|${note}|${existingCandles.length}`)

  for (let attempt = 0; attempt < 24; attempt += 1) {
    const h = hashString(`${baseHash}:${attempt}`)
    const x = Math.round(xMin + ((h % 1000) / 1000) * (xMax - xMin))
    const y = Math.round(yMin + (((h >>> 10) % 1000) / 1000) * (yMax - yMin))
    const collides = existingCandles.some(
      (c) => Math.abs(c.x - x) < MIN_CANDLE_DX && Math.abs(c.y - y) < MIN_CANDLE_DY,
    )
    if (!collides) return { x, y }
  }

  return {
    x: Math.round(xMin + ((baseHash % 1000) / 1000) * (xMax - xMin)),
    y: Math.round(yMin + (((baseHash >>> 10) % 1000) / 1000) * (yMax - yMin)),
  }
}

/**
 * Projects stored candles onto the active landscape view's actual water surface,
 * keeping them off dry land, clear of the bottom-left tool dock, and depth-sorted.
 */
export function projectCandlesForView(
  candles: readonly Candle[],
  view: GardenLandscapeView,
): ProjectedCandle[] {
  if (candles.length === 0) return []
  const geom = getPondGeometry(view)

  const projected: ProjectedCandle[] = candles.map((candle) => {
    const nx = clamp(
      (candle.x - STORED_CANDLE_X_MIN) / (STORED_CANDLE_X_MAX - STORED_CANDLE_X_MIN),
      0,
      1,
    )
    const ny = clamp(
      (candle.y - STORED_CANDLE_Y_MIN) / (STORED_CANDLE_Y_MAX - STORED_CANDLE_Y_MIN),
      0,
      1,
    )

    let x: number
    let y: number
    let scale: number

    if (view === 'garden_path' || !geom.bandWater) {
      // Corner pool on bottom-left; float calmly inside pool shoreline.
      x = 68 + nx * 168
      y = 622 + ny * 54
      scale = 0.64 + ny * 0.2
    } else {
      const yMin = Math.max(geom.waterTopY + 14, 494)
      const yMax = Math.max(yMin + 12, SCENE_H - 22)
      y = yMin + ny * (yMax - yMin)

      // Keep clear of the bottom-left dock pills when candle sits in lower water band.
      const xMin = y > DOCK_KEEP_OUT_Y ? DOCK_KEEP_OUT_X : 170
      const xMax = SCENE_W - 130
      x = xMin + nx * (xMax - xMin)

      const depthT = clamp((y - geom.waterTopY) / Math.max(60, SCENE_H - geom.waterTopY), 0, 1)
      scale = 0.68 + depthT * 0.46
    }

    return { candle, x, y, scale }
  })

  // Gentle pairwise de-stacking within the water bounds.
  const bounds =
    view === 'garden_path' || !geom.bandWater
      ? { xMin: 64, xMax: 242, dx: 24, dy: 10 }
      : { xMin: DOCK_KEEP_OUT_X, xMax: SCENE_W - 125, dx: MIN_CANDLE_DX, dy: MIN_CANDLE_DY }

  for (let pass = 0; pass < 6; pass += 1) {
    let moved = false
    for (let i = 0; i < projected.length; i += 1) {
      for (let j = i + 1; j < projected.length; j += 1) {
        const a = projected[i]
        const b = projected[j]
        if (Math.abs(a.y - b.y) >= bounds.dy) continue
        const dx = Math.abs(b.x - a.x)
        if (dx >= bounds.dx) continue
        const push = (bounds.dx - dx) * 0.55 + 1
        const minLeft = a.y > DOCK_KEEP_OUT_Y || view === 'garden_path' ? bounds.xMin : 165
        if (a.x <= b.x) {
          a.x = clamp(a.x - push, minLeft, bounds.xMax)
          b.x = clamp(b.x + push, minLeft, bounds.xMax)
        } else {
          a.x = clamp(a.x + push, minLeft, bounds.xMax)
          b.x = clamp(b.x - push, minLeft, bounds.xMax)
        }
        moved = true
      }
    }
    if (!moved) break
  }

  return projected.sort((a, b) => a.y - b.y || a.x - b.x)
}

function openHorizontalSpan(
  bandLeft: number,
  bandRight: number,
  cottage: { x0: number; x1: number } | null,
  pad: number,
): { xMin: number; xMax: number } {
  if (!cottage) return { xMin: bandLeft, xMax: bandRight }
  const leftEnd = Math.min(bandRight, cottage.x0 - pad)
  const rightStart = Math.max(bandLeft, cottage.x1 + pad)
  const leftWidth = leftEnd - bandLeft
  const rightWidth = bandRight - rightStart
  if (rightWidth > leftWidth && rightWidth > 40) {
    return { xMin: rightStart, xMax: bandRight }
  }
  if (leftWidth > 40) {
    return { xMin: bandLeft, xMax: leftEnd }
  }
  return { xMin: bandLeft, xMax: bandRight }
}

/**
 * Computes a non-overlapping planting coordinate for a dreamed/shed hybrid plant,
 * respecting the active view's land band and the cottage/shed keep-out zone.
 */
export function placeHybridPlantPosition(
  existingPositions: readonly { x: number; y: number }[],
  view: GardenLandscapeView,
  seedHint: string | number,
): { x: number; y: number } {
  const band = getViewPlantBand(view)
  const cottage = cottageKeepOut(view)
  const bandLeft = Math.max(band.xMin + 24, 130)
  const bandRight = Math.min(band.xMax - 24, SCENE_W - 110)
  const { xMin, xMax } = openHorizontalSpan(bandLeft, bandRight, cottage, 36)
  const yMin = Math.min(band.landSurfaceY - 12, band.yMax)
  const yMax = Math.max(yMin + 2, band.landSurfaceY)

  const seedStr = `${seedHint}:${existingPositions.length}`
  let best = { x: Math.round((xMin + xMax) * 0.5), y: Math.round((yMin + yMax) * 0.5) }
  let bestMinDist = -1

  for (let i = 0; i < 20; i += 1) {
    const h = hashString(`${seedStr}:${i}`)
    const x = Math.round(xMin + ((h % 1000) / 1000) * (xMax - xMin))
    const y = Math.round(yMin + (((h >>> 10) % 1000) / 1000) * (yMax - yMin))
    const minDist =
      existingPositions.length === 0
        ? Infinity
        : Math.min(...existingPositions.map((p) => Math.hypot(p.x - x, (p.y - y) * 2)))
    if (minDist >= 58) return { x, y }
    if (minDist > bestMinDist) {
      bestMinDist = minDist
      best = { x, y }
    }
  }

  return best
}

/** Clamps a stored planted hybrid's scene coordinates clear of the cottage/shed keep-out. */
export function clampHybridForView(
  x: number,
  y: number,
  view: GardenLandscapeView,
): { x: number; y: number } {
  const band = getViewPlantBand(view)
  const cottage = cottageKeepOut(view)
  const bandLeft = Math.max(band.xMin, 110)
  const bandRight = Math.min(band.xMax, SCENE_W - 96)
  let clampedX = clamp(x, bandLeft, bandRight)

  if (cottage && clampedX >= cottage.x0 - 24 && clampedX <= cottage.x1 + 24) {
    const { xMin, xMax } = openHorizontalSpan(bandLeft, bandRight, cottage, 30)
    clampedX = clamp(clampedX, xMin, xMax)
  }

  const clampedY = clamp(y, band.yMin, band.landSurfaceY + 4)
  return { x: clampedX, y: clampedY }
}
