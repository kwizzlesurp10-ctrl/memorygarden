import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { ArtStyle, GardenGiftType, GardenStreak, Memory, Season } from '@/lib/types'
import { todPalette, realClockTod, todToDayPeriod } from '@/lib/garden/day-night'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import type {
  PlayerState,
  WalkGazeTarget,
  WalkPerfStats,
  WorldPlant,
} from '@/lib/open-world/types'
import {
  loadWalkComfortPrefs,
  saveWalkComfortPrefs,
  type WalkComfortPrefs,
} from '@/lib/open-world/walk-style'
import { layoutGardenWorld } from '@/lib/open-world/layout'
import { createPlayer } from '@/lib/open-world/locomotion'
import {
  canQuickWater,
  computeCurrentMoisture,
  getHealthStatus,
  waterPlant,
  type WateringResult,
} from '@/lib/tending-logic'
import {
  canHarvestMorningDew,
  evaluateStreakTransition,
  isNearPond,
  loadDewCurrency,
  loadGardenStreak,
  loadLastDewHarvestDate,
  recordTendingAction,
  saveDewCurrency,
  saveGardenStreak,
  saveLastDewHarvestDate,
} from '@/lib/gentle-streaks'
import { toLocalISODate } from '@/lib/date-utils'
import {
  playDewHarvestSfx,
  playGiftChimeSfx,
  playHealingSeedSfx,
} from '@/lib/water-sound'
import { getLocalUser } from '@/lib/local-user'
import { recordReciprocalWatering, syncRemoteWatering } from '@/lib/social-tending'
import {
  GIFT_METADATA,
  incrementCommunityWaterings,
  openGardenGift,
  placeGardenGift,
} from '@/lib/garden-gifts'
import {
  isWalkCaptureSession,
  walkCaptureTod,
  isWalkHidePointerHint,
  registerWalkCaptureBridge,
} from '@/lib/open-world/walk-capture-bridge'
import { CC0_MODEL_BY_ID, type Cc0ModelId } from '@/lib/open-world/cc0-catalog'
import { CC0_WALK_CAPTURE_POSE, cc0ShowcaseCapturePose } from '@/lib/open-world/cc0-placement'
import {
  STAGE_ROW_CAMERA_POSE,
  TREE_YOUNG_ELDER_CAMERA_POSE,
} from '@/lib/open-world/stage-capture-layout'
import { OpenWorldEngine } from './engine'
import { OpenWorldHud, type ScenicBookmarkId } from './OpenWorldHud'
import { WalkPlantAccessibilityLayer } from './WalkPlantAccessibilityLayer'
import type { WalkWeatherMode } from './enhancements'
import { GardenAmbientEngine, ambientParamsFromGarden } from '@/lib/ambient-garden-engine'

const VesperWalkExperience = lazy(() =>
  import('./vesper/VesperWalkExperience').then((m) => ({ default: m.VesperWalkExperience })),
)

export interface OpenWorldGardenProps {
  memories: Memory[]
  season: Season
  highlightedMemoryIds?: Set<string> | null
  growingMemories?: Set<string>
  paused?: boolean
  onMemoryClick: (memory: Memory) => void
  onWaterMemory?: (memoryId: string, result: WateringResult) => void
  onExit: () => void
  plantArtStyle?: ArtStyle
}

export function OpenWorldGarden({
  memories,
  season,
  highlightedMemoryIds = null,
  growingMemories = new Set(),
  paused = false,
  onMemoryClick,
  onWaterMemory,
  onExit,
  plantArtStyle,
}: OpenWorldGardenProps) {
  const reducedMotion = useReducedMotion()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<OpenWorldEngine | null>(null)
  const lookPointer = useRef<number | null>(null)
  const lastLook = useRef({ x: 0, y: 0 })
  const pointerDragged = useRef(false)
  const memoriesRef = useRef(memories)
  const onWaterMemoryRef = useRef(onWaterMemory)

  const [world, setWorld] = useState(() => layoutGardenWorld(memories, season))
  const [player, setPlayer] = useState(() => createPlayer(world))
  const [nearby, setNearby] = useState<WorldPlant | null>(null)
  const [locked, setLocked] = useState(false)
  const [failed, setFailed] = useState(false)
  const [todOverride, setTodOverride] = useState<number | null>(null)
  const [guidedStroll, setGuidedStroll] = useState(false)
  const [weatherMode, setWeatherMode] = useState<WalkWeatherMode>('clear')
  const [soundEnabled, setSoundEnabled] = useState(false)
  const [vesperOpen, setVesperOpen] = useState(false)
  const [nearVesperPortal, setNearVesperPortal] = useState(false)
  const [gazeTarget, setGazeTarget] = useState<WalkGazeTarget | null>(null)
  const [perfStats, setPerfStats] = useState<WalkPerfStats | null>(null)
  const [comfortPrefs, setComfortPrefs] = useState<WalkComfortPrefs>(() => loadWalkComfortPrefs())
  const [liveAnnouncement, setLiveAnnouncement] = useState('')
  const savedGardenPoseRef = useRef<{ x: number; z: number; yaw: number; pitch: number } | null>(null)
  const soundBeforeVesperRef = useRef(false)
  const currentTodRef = useRef<number>(walkCaptureTod() ?? realClockTod())
  const ambientEngineRef = useRef<GardenAmbientEngine | null>(null)
  const [coarse, setCoarse] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
  )
  const captureMode = isWalkCaptureSession()
  const hidePointerHint = isWalkHidePointerHint()

  // Gentle Streaks & Dew Currency
  const [streak, setStreak] = useState<GardenStreak>(() => loadGardenStreak())
  const bootStreakEvaluated = useRef(false)
  const [dew, setDew] = useState<number>(() => loadDewCurrency())
  const [lastDewHarvestDate, setLastDewHarvestDate] = useState<string>(() => loadLastDewHarvestDate())

  useEffect(() => {
    if (bootStreakEvaluated.current) return
    bootStreakEvaluated.current = true
    const res = evaluateStreakTransition(streak)
    if (res.shieldConsumed) {
      toast.info('A Dewdrop of Grace protected your unbroken streak while you were away!')
    }
    if (res.isNewDay) {
      queueMicrotask(() => {
        setStreak(res.streak)
        saveGardenStreak(res.streak)
      })
    }
  }, [streak])

  const onProximity = useCallback((plant: WorldPlant | null) => {
    setNearby(plant)
    if (!plant) return
    const extra: string[] = []
    if (plant.hasPendingGift) extra.push('an unopened gift awaits at its base')
    if (plant.hasUnreadReflection) extra.push('an unread reflection rests here')
    if (plant.needsWater) extra.push('soil feels dry')
    const detail = extra.length > 0 ? ` — ${extra.join(', ')}.` : '.'
    setLiveAnnouncement(`Approaching ${plant.title}, ${plant.stage} ${plant.variety}${detail}`)
  }, [])

  const onPlayer = useCallback((next: PlayerState, isLocked: boolean) => {
    setPlayer(next)
    setLocked(isLocked)
  }, [])

  const onInteractPlant = useCallback((plant: WorldPlant) => {
    const memory = memoriesRef.current.find((m) => m.id === plant.id)
    if (memory) onMemoryClick(memory)
  }, [onMemoryClick])

  const onWaterPlant = useCallback((plant: WorldPlant) => {
    if (!engineRef.current) return
    const mem = memoriesRef.current.find((m) => m.id === plant.id)
    if (!mem) return

    const initM = mem.growthMetrics?.vitality ?? 80.0
    const lastW = mem.growthMetrics?.lastInteractionAt
    const curM = computeCurrentMoisture(initM, lastW, mem.plantVariety, season)

    if (!canQuickWater(curM)) return

    const result = waterPlant(curM, 'quick')
    if (result.success) {
      if (plant.isSleepingSeed) {
        playHealingSeedSfx()
      }
      engineRef.current.waterPlantAnimation(plant)
      setLiveAnnouncement(`Watered ${plant.title}. Soil refreshed.`)
      onWaterMemoryRef.current?.(mem.id, result)
      incrementCommunityWaterings(1, memoriesRef.current)

      // Advance daily gentle streak & award +2 Dew Currency
      setStreak((prev) => {
        const streakRes = recordTendingAction(prev)
        saveGardenStreak(streakRes.streak)
        return streakRes.streak
      })
      setDew((prev) => {
        const nextDew = prev + 2
        saveDewCurrency(nextDew)
        return nextDew
      })

      // Reciprocal Social Tending: if watering another gardener's planted memory
      const localUser = getLocalUser()
      const isOtherPlanter = Boolean(mem.plantedBy && mem.plantedBy.id !== localUser.id)
      if (isOtherPlanter) {
        const recip = recordReciprocalWatering(mem, localUser)
        void syncRemoteWatering(mem.id, localUser)
        toast.success(recip.notificationMessage, {
          description: `Garden Bond with ${mem.plantedBy?.login ?? 'host'} strengthened (Level ${recip.bond.bondLevel})!`,
        })
      }
    }
  }, [season])

  const onWaterPlantRef = useRef(onWaterPlant)
  useEffect(() => {
    onWaterPlantRef.current = onWaterPlant
    onWaterMemoryRef.current = onWaterMemory
  }, [onWaterPlant, onWaterMemory])

  const handleHarvestDew = useCallback(() => {
    playDewHarvestSfx()
    const todayStr = toLocalISODate(new Date())
    setLastDewHarvestDate(todayStr)
    saveLastDewHarvestDate(todayStr)

    setDew((prev) => {
      const nextDew = prev + 3
      saveDewCurrency(nextDew)
      return nextDew
    })

    setStreak((prev) => {
      const streakRes = recordTendingAction(prev)
      saveGardenStreak(streakRes.streak)
      return streakRes.streak
    })

    toast.success('Morning Dew collected! +3 Dew Currency gathered.')
  }, [])

  const handleHarvestDewRef = useRef(handleHarvestDew)
  useEffect(() => {
    handleHarvestDewRef.current = handleHarvestDew
  }, [handleHarvestDew])

  useEffect(() => {
    memoriesRef.current = memories
  }, [memories])

  const lastDewHarvestDateRef = useRef(lastDewHarvestDate)
  useEffect(() => {
    lastDewHarvestDateRef.current = lastDewHarvestDate
  }, [lastDewHarvestDate])

  const playerRef = useRef(player)
  useEffect(() => {
    playerRef.current = player
  }, [player])

  const handleEnterVesper = useCallback(() => {
    const curPlayer = engineRef.current?.getPlayer() ?? playerRef.current
    savedGardenPoseRef.current = {
      x: curPlayer.x,
      z: curPlayer.z,
      yaw: curPlayer.yaw,
      pitch: curPlayer.pitch,
    }
    soundBeforeVesperRef.current = soundEnabled
    if (soundEnabled) {
      ambientEngineRef.current?.stop()
    }
    setNearVesperPortal(false)
    setNearby(null)
    setVesperOpen(true)
  }, [soundEnabled])

  const handleReturnFromVesper = useCallback(() => {
    setVesperOpen(false)
    if (soundBeforeVesperRef.current) {
      setSoundEnabled(true)
    }
  }, [])

  const handleEnterVesperRef = useRef(handleEnterVesper)
  useEffect(() => {
    handleEnterVesperRef.current = handleEnterVesper
  }, [handleEnterVesper])

  useEffect(() => {
    if (vesperOpen) return
    const canvas = canvasRef.current
    if (!canvas) return
    const palette = todPalette(walkCaptureTod() ?? realClockTod(), season)
    const engine = new OpenWorldEngine(canvas, memories, palette, {
      reducedMotion,
      coarsePointer: coarse,
      plantArtStyle,
      season,
      comfortPrefs,
      hooks: {
        onProximity,
        onPlayer,
        onInteract: onInteractPlant,
        onWater: (plant) => onWaterPlantRef.current(plant),
        onPondInteract: () => {
          const p = playerRef.current
          if (isNearPond(p.x, p.z) && canHarvestMorningDew(lastDewHarvestDateRef.current)) {
            handleHarvestDewRef.current()
          }
        },
        onVesperPortalProximity: (near) => setNearVesperPortal(near),
        onVesperPortalInteract: () => handleEnterVesperRef.current(),
        onGazeChange: (target) => setGazeTarget(target),
        onPerfStats: (stats) => setPerfStats(stats),
      },
    })
    engineRef.current = engine
    setFailed(engine.failed)
    setWorld(engine.getWorld())
    if (savedGardenPoseRef.current && !captureMode) {
      const saved = savedGardenPoseRef.current
      engine.setPlayerPose(saved.x, saved.z, saved.yaw, saved.pitch)
    }
    const win = window as Window & {
      __mgWalkSceneReady?: () => boolean
      __mgWalkNudgePose?: (pose: {
        x: number
        z: number
        yaw: number
        pitch: number
        eyeY?: number
      }) => void
      __mgWalkFootAt?: (x: number, z: number) => number
      __mgWalkFacePlant?: (plantId: string, mode?: 'closeup' | 'approach') => boolean
    }
    win.__mgWalkSceneReady = () => engine.sceneReady()
    win.__mgWalkNudgePose = (pose) =>
      engine.setPlayerPose(pose.x, pose.z, pose.yaw, pose.pitch, pose.eyeY)
    win.__mgWalkFootAt = (x: number, z: number) => engine.getTerrainFootY(x, z)
    win.__mgWalkFacePlant = (plantId: string, mode: 'closeup' | 'approach' = 'closeup') => {
      const pose =
        mode === 'approach'
          ? engine.plantApproachPose(plantId, 11)
          : (engine.elderDeterministicCapturePose(plantId) ??
            engine.deterministicPlantCapturePose(plantId))
      if (!pose) return false
      engine.setPlayerPose(pose.x, pose.z, pose.yaw, pose.pitch, pose.eyeY)
      return true
    }
    requestAnimationFrame(() => engine.refreshCanvasSize())
    if (captureMode) {
      engine.setPaused(true)
      registerWalkCaptureBridge({
        setPose: (pose) => {
          engine.setPlayerPose(pose.x, pose.z, pose.yaw, pose.pitch, pose.eyeY)
          engine.applyCaptureFov(pose.captureFov)
          engine.renderOnce()
        },
        setPalette: (palette) => engine.setPalette(palette),
        setTodHour: (hour) => engine.setPalette(todPalette(hour, season)),
        setPlantArtStyle: (style) => engine.setPlantArtStyle(style),
        showcaseModel: (id: Cc0ModelId | null) => engine.setCc0Showcase(id),
        showcasePoseFor: (id: Cc0ModelId) =>
          cc0ShowcaseCapturePose(CC0_MODEL_BY_ID[id].targetHeight),
        ready: () => engine.failed === false,
        worldPlants: () =>
          engine.getWorld().plants.map((p) => ({
            id: p.id,
            x: p.x,
            z: p.z,
            variety: p.variety,
            stage: p.stage,
            height: p.height,
          })),
        voxelMeshCount: () => engine.countVoxelMeshes(),
        isPixelTerrain: () => engine.isPixelArtTerrain(),
        voxelPlantGroupCount: () => engine.countVoxelPlantGroups(),
        plantCount: () => engine.getWorld().plants.length,
        plantCapturePose: (plantId) => engine.deterministicPlantCapturePose(plantId),
        deterministicPlantPose: (plantId) => engine.deterministicPlantCapturePose(plantId),
        clusterOverviewPose: () => engine.captureClusterOverviewPose(),
        waitCaptureReady: () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          }),
        plantScreenCoverage: (plantId, pose) => engine.plantScreenCoverage(plantId, pose),
        plantCaptureFitAt: (plantId, pose) => engine.plantCaptureFitAt(plantId, pose),
        plantCaptureFitNow: (plantId) => engine.plantCaptureFitNow(plantId),
        hasPlantGroup: (plantId) => engine.hasPlantGroup(plantId),
        plantBoxSize: (plantId) => engine.plantBoxSize(plantId),
        setSoloPlantFocus: (plantId) => engine.setSoloPlantFocus(plantId),
        cameraDebug: () => {
          const p = engine.getPlayer()
          return { y: p.y, pitch: p.pitch }
        },
        footAt: (x, z) => engine.getTerrainFootY(x, z),
        plantWorldAabb: (plantId) => engine.plantWorldAabb(plantId),
        captureCameraFov: () => engine.getCaptureCameraFov(),
        captureCameraAspect: () => engine.getCaptureCameraAspect(),
        setCaptureFov: (fov) => engine.applyCaptureFov(fov),
        elderCloseupPose: (plantId) => engine.elderDeterministicCapturePose(plantId),
        mushroomCloseupPose: (plantId) => engine.mushroomDeterministicCapturePose(plantId),
        sproutWalkCloseupPose: (plantId) => engine.sproutWalkCloseupPose(plantId),
        youngCloseupPose: (plantId) => engine.youngDeterministicCapturePose(plantId),
        flowerCloseupPose: (plantId, poseSeed) =>
          engine.flowerDeterministicCapturePose(plantId, poseSeed ?? 0),
        plantProjectedAabbScreen: (plantId) => engine.plantProjectedAabbScreen(plantId),
        plantProjectedBoxScreenY: (plantId) => engine.plantProjectedBoxScreenY(plantId),
        pondCloseupPose: () => engine.pondCapturePose(),
        gardenSceneryCloseupPose: (kind, pullBack) => engine.gardenSceneryCloseupPose(kind, pullBack),
      })
      if (sessionStorage.getItem('mg:tree-young-elder-capture') === '1') {
        engine.setPlayerPose(
          TREE_YOUNG_ELDER_CAMERA_POSE.x,
          TREE_YOUNG_ELDER_CAMERA_POSE.z,
          TREE_YOUNG_ELDER_CAMERA_POSE.yaw,
          TREE_YOUNG_ELDER_CAMERA_POSE.pitch,
        )
      } else if (sessionStorage.getItem('mg:stage-row-capture') !== '1') {
        engine.setPlayerPose(
          CC0_WALK_CAPTURE_POSE.x,
          CC0_WALK_CAPTURE_POSE.z,
          CC0_WALK_CAPTURE_POSE.yaw,
          0.2,
        )
      } else {
        engine.setPlayerPose(
          STAGE_ROW_CAMERA_POSE.x,
          STAGE_ROW_CAMERA_POSE.z,
          STAGE_ROW_CAMERA_POSE.yaw,
          STAGE_ROW_CAMERA_POSE.pitch,
        )
      }
    }
    return () => {
      delete win.__mgWalkSceneReady
      delete win.__mgWalkNudgePose
      delete win.__mgWalkFacePlant
      registerWalkCaptureBridge(null)
      engine.dispose()
      engineRef.current = null
    }
    // Mount once per garden-realm session; memories/palette stream in via setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vesperOpen])

  useEffect(() => {
    engineRef.current?.setMemories(memories, season)
    const w = engineRef.current?.getWorld()
    if (w) setWorld(w)
  }, [memories, season])

  useEffect(() => {
    engineRef.current?.setSeason(season)
  }, [season])

  useEffect(() => {
    engineRef.current?.setComfortPrefs(comfortPrefs)
    saveWalkComfortPrefs(comfortPrefs)
  }, [comfortPrefs])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.code === 'KeyD') {
        e.preventDefault()
        setComfortPrefs((prev) => ({ ...prev, showDebugOverlay: !prev.showDebugOverlay }))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    engineRef.current?.setHighlighted(highlightedMemoryIds)
  }, [highlightedMemoryIds])

  useEffect(() => {
    engineRef.current?.setGrowing(growingMemories)
  }, [growingMemories])

  useEffect(() => {
    engineRef.current?.setPaused(paused)
  }, [paused])

  useEffect(() => {
    engineRef.current?.setPlantArtStyle(plantArtStyle ?? 'watercolor')
  }, [plantArtStyle])

  useEffect(() => {
    const targetHour = todOverride ?? walkCaptureTod() ?? realClockTod()
    // Smoothly crossfade time-of-day when user selects a mood preset
    if (todOverride !== null && !reducedMotion) {
      const startHour = currentTodRef.current
      let delta = targetHour - startHour
      if (delta > 12) delta -= 24
      if (delta < -12) delta += 24
      const durationMs = 1100
      const startTs = performance.now()
      let rafId = 0
      const step = (now: number) => {
        const t = Math.min(1, (now - startTs) / durationMs)
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
        const h = ((startHour + delta * ease) % 24 + 24) % 24
        currentTodRef.current = h
        engineRef.current?.setPalette(todPalette(h, season))
        if (t < 1) {
          rafId = requestAnimationFrame(step)
        }
      }
      rafId = requestAnimationFrame(step)
      return () => cancelAnimationFrame(rafId)
    }

    const syncPalette = () => {
      const hour = todOverride ?? walkCaptureTod() ?? realClockTod()
      currentTodRef.current = hour
      engineRef.current?.setPalette(todPalette(hour, season))
    }
    syncPalette()
    if (todOverride !== null) return
    const id = window.setInterval(syncPalette, 4000)
    return () => window.clearInterval(id)
  }, [season, todOverride, reducedMotion])

  useEffect(() => {
    engineRef.current?.setWeatherMode(weatherMode)
  }, [weatherMode])

  useEffect(() => {
    if (!soundEnabled || vesperOpen) {
      ambientEngineRef.current?.stop()
      return
    }
    if (!ambientEngineRef.current) {
      ambientEngineRef.current = new GardenAmbientEngine()
    }
    const hour = todOverride ?? realClockTod()
    const period = todToDayPeriod(hour)
    const params = ambientParamsFromGarden(
      season,
      period,
      weatherMode === 'rain' ? 'rain' : 'sunny',
      memories.length,
    )
    void ambientEngineRef.current.start(params)
  }, [soundEnabled, vesperOpen, season, todOverride, weatherMode, memories.length])

  useEffect(() => {
    return () => {
      ambientEngineRef.current?.dispose()
      ambientEngineRef.current = null
    }
  }, [])

  const handleToggleGuidedStroll = useCallback(() => {
    setGuidedStroll((prev) => {
      const next = !prev
      engineRef.current?.setGuidedStroll(next)
      return next
    })
  }, [])

  const handleSelectBookmark = useCallback((id: ScenicBookmarkId) => {
    setGuidedStroll(false)
    if (id === 'pergola') {
      engineRef.current?.glideToPose({ x: 0.4, z: 34.8, yaw: 0.04, pitch: -0.04 })
    } else if (id === 'pond') {
      engineRef.current?.glideToPose({ x: 5.8, z: 3.4, yaw: 0.64, pitch: -0.14 })
    } else if (id === 'vesper') {
      engineRef.current?.glideToPose({ x: 23.6, z: -19.8, yaw: -0.82, pitch: 0.02 })
    } else {
      engineRef.current?.glideToPose({ x: 0.0, z: -13.4, yaw: 0.0, pitch: 0.02 })
    }
  }, [])

  const handleCycleWeather = useCallback(() => {
    setWeatherMode((prev) => (prev === 'clear' ? 'rain' : 'clear'))
  }, [])

  const handleToggleHeadBob = useCallback(() => {
    setComfortPrefs((prev) => {
      const next = !prev.reduceHeadBob
      setLiveAnnouncement(next ? 'Steady camera enabled. Head-bob reduced.' : 'Gentle walking sway restored.')
      return { ...prev, reduceHeadBob: next }
    })
  }, [])

  const handleToggleTendingCue = useCallback(() => {
    setComfortPrefs((prev) => {
      const next = !prev.showTendingCue
      setLiveAnnouncement(
        next ? 'Gentle tending light path enabled.' : 'Gentle tending light path hidden.',
      )
      return { ...prev, showTendingCue: next }
    })
  }, [])

  const handleToggleDebugOverlay = useCallback(() => {
    setComfortPrefs((prev) => ({ ...prev, showDebugOverlay: !prev.showDebugOverlay }))
  }, [])

  const handleFocusAccessiblePlant = useCallback((plantId: string) => {
    const plant = world.plants.find((p) => p.id === plantId)
    if (engineRef.current?.focusPlantById(plantId) && plant) {
      setLiveAnnouncement(`Moving calmly toward ${plant.title}.`)
    }
  }, [world.plants])

  const handleCapturePostcard = useCallback(() => {
    const dataUrl = engineRef.current?.capturePostcardDataUrl()
    if (!dataUrl) {
      toast.error('Could not capture garden postcard right now.')
      return
    }
    const link = document.createElement('a')
    link.href = dataUrl
    link.download = `memorygarden-vista-${Date.now()}.png`
    link.click()
    toast.success('Garden postcard saved!')
  }, [])

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)')
    const onChange = () => setCoarse(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const interactNearby = useCallback(() => {
    if (!nearby || nearby.isSleepingSeed) return
    onInteractPlant(nearby)
  }, [nearby, onInteractPlant])

  const handleLeaveGift = useCallback(
    (giftType: GardenGiftType) => {
      if (!nearby) return
      const mem = memoriesRef.current.find((m) => m.id === nearby.id)
      if (!mem) return
      const localUser = getLocalUser()
      const { gift } = placeGardenGift(mem, localUser, giftType)
      playGiftChimeSfx()
      setLiveAnnouncement(
        `Left a ${GIFT_METADATA[gift.giftType].label} beside ${nearby.title}.`,
      )
      engineRef.current?.setMemories(memoriesRef.current, season)
      const w = engineRef.current?.getWorld()
      if (w) {
        setWorld(w)
        const updatedNearby = w.plants.find((p) => p.id === nearby.id) ?? null
        setNearby(updatedNearby)
      }
      toast.success(
        `${GIFT_METADATA[gift.giftType].icon} Left a ${GIFT_METADATA[gift.giftType].label} beside this plant!`,
      )
    },
    [nearby, season],
  )

  const handleOpenGift = useCallback(
    (giftId: string) => {
      if (!nearby) return
      const mem = memoriesRef.current.find((m) => m.id === nearby.id)
      if (!mem) return
      const { gift, vitalityAdded } = openGardenGift(mem, giftId)
      if (!gift) return
      playGiftChimeSfx()
      setLiveAnnouncement(
        `Opened ${GIFT_METADATA[gift.giftType].label} from ${gift.senderLogin}${vitalityAdded > 0 ? `, restoring ${vitalityAdded}% vitality` : ''}.`,
      )
      if (vitalityAdded > 0) {
        const initM = mem.growthMetrics?.vitality ?? 80
        const waterRes = waterPlant(initM, 'quick')
        onWaterMemoryRef.current?.(mem.id, waterRes)
      }
      engineRef.current?.setMemories(memoriesRef.current, season)
      const w = engineRef.current?.getWorld()
      if (w) {
        setWorld(w)
        const updatedNearby = w.plants.find((p) => p.id === nearby.id) ?? null
        setNearby(updatedNearby)
      }
      toast.success(
        `${GIFT_METADATA[gift.giftType].icon} Opened ${GIFT_METADATA[gift.giftType].label} from ${gift.senderLogin}`,
        {
          description:
            vitalityAdded > 0
              ? `${gift.message} (+${vitalityAdded}% Pure Dew vitality boost!)`
              : gift.message,
        },
      )
    },
    [nearby, season],
  )

  const targetMemory = nearby ? memories.find((m) => m.id === nearby.id) : null
  const initialMoisture = targetMemory?.growthMetrics?.vitality ?? 80.0
  const lastWateredAt = targetMemory?.growthMetrics?.lastInteractionAt
  const currentMoisture = targetMemory
    ? computeCurrentMoisture(initialMoisture, lastWateredAt, targetMemory.plantVariety, season)
    : 100.0
  const canWater = targetMemory ? canQuickWater(currentMoisture) : false
  const healthStatus = targetMemory ? getHealthStatus(currentMoisture) : undefined

  const canHarvestDew = isNearPond(player.x, player.z) && canHarvestMorningDew(lastDewHarvestDate)

  if (vesperOpen) {
    return (
      <Suspense
        fallback={
          <div className="flex h-full w-full items-center justify-center bg-[#07080e] text-sm text-[#c6a0ff]">
            Tuning into VESPER Sonic Sanctuary…
          </div>
        }
      >
        <VesperWalkExperience onReturnToGarden={handleReturnFromVesper} />
      </Suspense>
    )
  }

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#0d0913]"
      data-testid="open-world-garden"
      aria-label="Walkable garden"
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none cursor-grab active:cursor-grabbing"
        tabIndex={0}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('[data-testid="open-world-joystick"]')) return
          if (e.button !== 0 && !coarse) return
          lookPointer.current = e.pointerId
          pointerDragged.current = false
          lastLook.current = { x: e.clientX, y: e.clientY }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (lookPointer.current !== e.pointerId) return
          const dx = e.clientX - lastLook.current.x
          const dy = e.clientY - lastLook.current.y
          if (Math.hypot(dx, dy) > 2) pointerDragged.current = true
          lastLook.current = { x: e.clientX, y: e.clientY }
          engineRef.current?.addLook(dx, dy)
        }}
        onPointerUp={(e) => {
          if (lookPointer.current === e.pointerId) {
            lookPointer.current = null
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId)
            }
            if (!pointerDragged.current && !locked) {
              engineRef.current?.handleCanvasClick(e.clientX, e.clientY)
            }
          }
        }}
        onPointerCancel={() => {
          lookPointer.current = null
        }}
        onDoubleClick={() => {
          if (!coarse) engineRef.current?.requestLock()
        }}
      />
      <WalkPlantAccessibilityLayer
        memories={memories}
        plants={world.plants}
        player={player}
        highlightedMemoryIds={highlightedMemoryIds}
        liveAnnouncement={liveAnnouncement}
        onFocusPlant={handleFocusAccessiblePlant}
        onOpenMemory={onMemoryClick}
      />
      <OpenWorldHud
        world={world}
        player={player}
        nearby={nearby}
        locked={locked}
        coarse={coarse}
        webglFailed={failed}
        onExit={onExit}
        onLock={() => engineRef.current?.requestLock()}
        onInteract={interactNearby}
        onWater={() => nearby && onWaterPlant(nearby)}
        canWater={canWater}
        moistureLevel={targetMemory ? currentMoisture : undefined}
        healthStatus={healthStatus}
        onStick={(stick) => engineRef.current?.setStick(stick)}
        streak={streak}
        dewCurrency={dew}
        canHarvestDew={canHarvestDew}
        onHarvestDew={handleHarvestDew}
        bondPartnerName={world.bondPartnerName}
        onLeaveGift={handleLeaveGift}
        onOpenGift={handleOpenGift}
        captureMode={captureMode}
        hidePointerHint={hidePointerHint || captureMode}
        todOverride={todOverride}
        onTodChange={setTodOverride}
        guidedStroll={guidedStroll}
        onToggleGuidedStroll={handleToggleGuidedStroll}
        onCapturePostcard={handleCapturePostcard}
        onSelectBookmark={handleSelectBookmark}
        weatherMode={weatherMode}
        onCycleWeather={handleCycleWeather}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((s) => !s)}
        nearVesperPortal={nearVesperPortal}
        onEnterVesper={handleEnterVesper}
        gazeTarget={gazeTarget}
        comfortPrefs={comfortPrefs}
        onToggleHeadBob={handleToggleHeadBob}
        onToggleTendingCue={handleToggleTendingCue}
        onToggleDebugOverlay={handleToggleDebugOverlay}
        perfStats={comfortPrefs.showDebugOverlay ? perfStats : null}
        reducedMotion={reducedMotion}
      />
    </div>
  )
}
