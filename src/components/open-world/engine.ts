import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import type { ArtStyle, Memory, Season } from '@/lib/types'
import { resolvePlantArtStyle } from '@/lib/garden/plant-art-style'
import { isWalkCaptureSession, type WalkCapturePose } from '@/lib/open-world/walk-capture-bridge'
import type { ScenePalette } from '@/lib/garden/palettes'
import { EYE_HEIGHT, LOOK_SENSITIVITY } from '@/lib/open-world/constants'
import { isTypingTarget, mergeMotion, motionFromKeys, type Stick } from '@/lib/open-world/input'
import { layoutGardenWorld } from '@/lib/open-world/layout'
import {
  createPlayer,
  eyeOffset,
  findNearestCarePlant,
  findNearestPlant,
  stepPlayer,
} from '@/lib/open-world/locomotion'
import { plantRecipe } from '@/lib/open-world/plant-visual'
import {
  computeHybridDuskAtmosphere,
  getWalkStyleProfile,
  type WalkComfortPrefs,
} from '@/lib/open-world/walk-style'
import type {
  GardenWorld,
  PlayerState,
  WalkGazeTarget,
  WalkPerfStats,
  WorldPlant,
} from '@/lib/open-world/types'
import {
  applyVoxelPlantNightTint,
  softenWatercolorWalkCloseupTextures,
  setWalkSurfaceHeightSampler,
  snapPlantGroupToTerrain,
  walkCaptureGroundY,
} from './minecraft-visual'
import { createPlantGroup, disposePlantGroup } from './plant-mesh'
import { buildTerrain, type TerrainHandle, watercolorSkyTexture } from './terrain'
import { WALK_SYNTHETIC_POND } from '@/lib/open-world/walk-pond-capture'
import type { Cc0ModelId } from '@/lib/open-world/cc0-catalog'
import { Cc0SceneryLayer, defaultCc0GardenSeed } from './cc0-scenery'
import { GardenAtmosphereLayer, getSoftHaloTexture, guidedStrollPose } from './atmosphere'
import { VesperPortalLandmark } from './vesper/VesperPortalLandmark'
import type { WalkWeatherMode } from './enhancements'
import { playWaterSfx } from '@/lib/water-sound'
import {
  computeGardenSceneryCloseupPose,
  type GardenSceneryCloseupKind,
} from '@/lib/open-world/garden-scenery-capture'

export interface EngineHooks {
  onProximity: (plant: WorldPlant | null) => void
  onPlayer: (player: PlayerState, locked: boolean) => void
  onInteract: (plant: WorldPlant) => void
  onWater?: (plant: WorldPlant) => void
  onPondInteract?: () => void
  onVesperPortalProximity?: (near: boolean) => void
  onVesperPortalInteract?: () => void
  onGazeChange?: (target: WalkGazeTarget | null) => void
  onPerfStats?: (stats: WalkPerfStats) => void
}

interface WaterArc {
  points: THREE.Points
  positions: Float32Array
  startT: number
  duration: number
  from: THREE.Vector3
  to: THREE.Vector3
  plantId: string
}

export class OpenWorldEngine {
  failed = false
  private renderer: THREE.WebGLRenderer | null = null
  private readonly scene = new THREE.Scene()
  private readonly defaultCameraFov = 68
  private readonly camera = new THREE.PerspectiveCamera(68, 1, 0.08, 220)
  private readonly hemi = new THREE.HemisphereLight('#88aacc', '#2a1a18', 0.85)
  private readonly sun = new THREE.DirectionalLight('#fff4d8', 1.15)
  private readonly fill = new THREE.AmbientLight('#1a1220', 0.22)
  private readonly rim = new THREE.DirectionalLight('#ffcf9a', 0.35)
  private world: GardenWorld
  private player: PlayerState
  private terrain: TerrainHandle | null = null
  private readonly plantsRoot = new THREE.Group()
  private readonly plantGroups = new Map<string, THREE.Group>()
  private fireflies: THREE.Points | null = null
  private fireflyShift = 0
  private readonly keys = new Set<string>()
  private stick: Stick | null = null
  private yawAcc = 0
  private pitchAcc = 0
  private raf = 0
  private lastT = 0
  private paused = false
  private reducedMotion: boolean
  private palette: ScenePalette
  private highlighted: Set<string> | null = null
  private growing = new Set<string>()
  private nearby: WorldPlant | null = null
  private interactArmed = true
  private waterArmed = true
  private wateringArcs: WaterArc[] = []
  private playerNotifyAt = 0
  private readonly canvas: HTMLCanvasElement
  private readonly hooks: EngineHooks
  private readonly onKeyDown: (e: KeyboardEvent) => void
  private readonly onKeyUp: (e: KeyboardEvent) => void
  private readonly onMouseMove: (e: MouseEvent) => void
  private readonly onPointerLockChange: () => void
  private readonly onResize: () => void
  private resizeObserver: ResizeObserver | null = null

  private cc0Scenery: Cc0SceneryLayer | null = null
  private atmosphere: GardenAtmosphereLayer | null = null
  private vesperPortalLandmark: VesperPortalLandmark | null = null
  private nearVesperPortal = false
  private composer: EffectComposer | null = null
  private bloomPass: UnrealBloomPass | null = null
  private guidedStroll = false
  private guidedStrollSec = 0
  private glide: {
    startX: number
    startY: number
    startZ: number
    startYaw: number
    startPitch: number
    targetX: number
    targetY: number
    targetZ: number
    targetYaw: number
    targetPitch: number
    elapsed: number
    duration: number
  } | null = null
  private weatherMode: WalkWeatherMode = 'clear'
  private readonly raycaster = new THREE.Raycaster()
  private skyBackdropTex: THREE.CanvasTexture | null = null
  private captureBackdrop = false
  private soloCapturePlantId: string | null = null
  private plantArtStyle: ArtStyle
  private season: Season
  private reduceHeadBob = false
  private showTendingCue = true
  private showDebugOverlay = false
  private tendingCuePoints: THREE.Points | null = null
  private tendingCuePositions: Float32Array = new Float32Array(0)
  private gazeTarget: WalkGazeTarget | null = null
  private lastGazeCheckAt = 0
  private lastLodUpdateAt = 0
  private lodDetailCount = 0
  private perfWindowStart = 0
  private perfWindowFrames = 0
  private framesRendered = 0

  constructor(
    canvas: HTMLCanvasElement,
    memories: Memory[],
    palette: ScenePalette,
    opts: {
      reducedMotion: boolean
      coarsePointer?: boolean
      hooks: EngineHooks
      plantArtStyle?: ArtStyle
      season?: Season
      comfortPrefs?: Partial<WalkComfortPrefs>
    },
  ) {
    this.canvas = canvas
    this.hooks = opts.hooks
    this.reducedMotion = opts.reducedMotion
    this.plantArtStyle = resolvePlantArtStyle(opts.plantArtStyle)
    this.season = opts.season ?? 'spring'
    this.reduceHeadBob = Boolean(opts.comfortPrefs?.reduceHeadBob)
    this.showTendingCue = opts.comfortPrefs?.showTendingCue ?? true
    this.showDebugOverlay = Boolean(opts.comfortPrefs?.showDebugOverlay)
    this.palette = palette
    this.world = layoutGardenWorld(memories, this.season)
    this.player = createPlayer(this.world)

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: this.plantArtStyle !== 'pixel-art',
        alpha: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: isWalkCaptureSession(),
      })
    } catch {
      this.failed = true
      this.onKeyDown = () => undefined
      this.onKeyUp = () => undefined
      this.onMouseMove = () => undefined
      this.onPointerLockChange = () => undefined
      this.onResize = () => undefined
      return
    }

    const renderer = this.renderer
    const richWatercolor = this.plantArtStyle !== 'pixel-art' && !isWalkCaptureSession()
    renderer.setPixelRatio(
      this.plantArtStyle === 'pixel-art' ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    )
    renderer.setClearColor(palette.sky[2] ?? '#20123a', 1)
    renderer.shadowMap.enabled = !opts.reducedMotion
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.outputColorSpace = THREE.SRGBColorSpace
    if (richWatercolor) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.08
    }

    this.scene.fog = new THREE.Fog(
      palette.sky[palette.sky.length - 1] ?? palette.sky[2] ?? '#20123a',
      24,
      94,
    )
    this.sun.castShadow = !opts.reducedMotion
    this.sun.shadow.mapSize.set(richWatercolor ? 2048 : 1024, richWatercolor ? 2048 : 1024)
    this.sun.shadow.bias = -0.0005
    this.sun.shadow.normalBias = 0.025
    this.sun.shadow.camera.near = 1
    this.sun.shadow.camera.far = 96
    this.sun.shadow.camera.left = -42
    this.sun.shadow.camera.right = 42
    this.sun.shadow.camera.top = 42
    this.sun.shadow.camera.bottom = -42
    this.rim.castShadow = false
    this.scene.add(this.hemi, this.sun, this.fill, this.rim, this.plantsRoot)

    this.rebuildTerrain()
    this.rebuildPlants()
    if (!isWalkCaptureSession()) {
      this.initTendingCue()
    }
    if (richWatercolor) {
      this.atmosphere = new GardenAtmosphereLayer(this.scene, this.world, this.palette, opts.reducedMotion)
      this.initPostProcessing()
    }
    if (!isWalkCaptureSession() && this.world.vesperPortal) {
      this.vesperPortalLandmark = new VesperPortalLandmark(
        this.world.vesperPortal,
        opts.reducedMotion,
      )
      this.scene.add(this.vesperPortalLandmark.root)
    }
    const skipCc0 =
      typeof window !== 'undefined' &&
      (isWalkCaptureSession() ||
        sessionStorage.getItem('mg:walk-capture-baseline') === '1' ||
        sessionStorage.getItem('mg:stage-row-capture') === '1' ||
        sessionStorage.getItem('mg:walk-plant-focus') === '1' ||
        this.plantArtStyle === 'pixel-art')
    if (!this.failed && !skipCc0) {
      this.cc0Scenery = new Cc0SceneryLayer(this.scene, this.world, this.palette, {
        reducedMotion: opts.reducedMotion,
        coarsePointer: opts.coarsePointer ?? false,
        gardenSeed: defaultCc0GardenSeed(memories),
        onReady: () => {
          if (typeof window !== 'undefined') {
            ;(window as unknown as { __cc0SceneryReady?: boolean }).__cc0SceneryReady = true
          }
        },
      })
    }
    this.applyLighting()
    this.applyRendererExposure()
    if (!richWatercolor) {
      this.spawnFireflies()
    }
    this.applyCamera()
    this.resize()

    this.onKeyDown = (e) => {
      if (this.paused || isTypingTarget(e.target)) return
      this.keys.add(e.code)
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyE', 'KeyQ'].includes(e.code)) {
        e.preventDefault()
      }
      if (e.code === 'KeyQ' && this.waterArmed && this.nearby) {
        this.waterArmed = false
        this.hooks.onWater?.(this.nearby)
      }
    }
    this.onKeyUp = (e) => {
      this.keys.delete(e.code)
      if (e.code === 'KeyE' || e.code === 'Enter') this.interactArmed = true
      if (e.code === 'KeyQ') this.waterArmed = true
    }
    this.onMouseMove = (e) => {
      if (document.pointerLockElement !== this.canvas) return
      this.yawAcc -= e.movementX * LOOK_SENSITIVITY
      this.pitchAcc -= e.movementY * LOOK_SENSITIVITY
    }
    this.onPointerLockChange = () => {
      this.hooks.onPlayer(this.player, this.isLocked())
    }
    this.onResize = () => this.resize()

    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('mousemove', this.onMouseMove)
    document.addEventListener('pointerlockchange', this.onPointerLockChange)
    window.addEventListener('resize', this.onResize)
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas.parentElement ?? canvas)

    this.raf = requestAnimationFrame(this.tick)
  }

  isLocked(): boolean {
    return document.pointerLockElement === this.canvas
  }

  requestLock(): void {
    if (this.failed) return
    void this.canvas.requestPointerLock()
  }

  exitLock(): void {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock()
  }

  setPaused(paused: boolean): void {
    this.paused = paused
    if (paused) this.exitLock()
  }

  setStick(stick: Stick | null): void {
    this.stick = stick
  }

  addLook(dx: number, dy: number): void {
    this.yawAcc -= dx * LOOK_SENSITIVITY * 1.15
    this.pitchAcc -= dy * LOOK_SENSITIVITY * 1.15
  }

  setHighlighted(ids: Set<string> | null): void {
    this.highlighted = ids
    this.applyHighlight()
  }

  setGrowing(ids: Set<string>): void {
    this.growing = ids
  }

  setGuidedStroll(active: boolean): void {
    this.guidedStroll = active
    if (active) {
      this.glide = null
      this.exitLock()
    }
  }

  isGuidedStroll(): boolean {
    return this.guidedStroll
  }

  glideToPose(
    target: { x: number; z: number; yaw: number; pitch: number; y?: number },
    durationSec = 1.35,
  ): void {
    this.guidedStroll = false
    if (this.reducedMotion || durationSec <= 0.05) {
      this.glide = null
      this.setPlayerPose(target.x, target.z, target.yaw, target.pitch, target.y ?? EYE_HEIGHT)
      return
    }
    this.glide = {
      startX: this.player.x,
      startY: this.player.y,
      startZ: this.player.z,
      startYaw: this.player.yaw,
      startPitch: this.player.pitch,
      targetX: target.x,
      targetY: target.y ?? EYE_HEIGHT,
      targetZ: target.z,
      targetYaw: target.yaw,
      targetPitch: target.pitch,
      elapsed: 0,
      duration: durationSec,
    }
  }

  setWeatherMode(mode: WalkWeatherMode): void {
    this.weatherMode = mode
    this.terrain?.setWeatherMode?.(mode)
  }

  setComfortPrefs(prefs: Partial<WalkComfortPrefs>): void {
    if (prefs.reduceHeadBob !== undefined) this.reduceHeadBob = prefs.reduceHeadBob
    if (prefs.showTendingCue !== undefined) {
      this.showTendingCue = prefs.showTendingCue
      if (this.tendingCuePoints && !this.showTendingCue) {
        this.tendingCuePoints.visible = false
      }
    }
    if (prefs.showDebugOverlay !== undefined) {
      this.showDebugOverlay = prefs.showDebugOverlay
      this.perfWindowStart = performance.now()
      this.perfWindowFrames = 0
    }
  }

  setSeason(season: Season): void {
    if (season === this.season) return
    this.season = season
    this.setPalette(this.palette)
  }

  /**
   * Smoothly guides the camera to a calm vantage facing a specific memory plant.
   * Used by the Walk keyboard/screen-reader accessibility layer.
   */
  focusPlantById(plantId: string): boolean {
    const plant = this.world.plants.find((p) => p.id === plantId)
    if (!plant) return false
    const dx = this.player.x - plant.x
    const dz = this.player.z - plant.z
    const dist = Math.hypot(dx, dz)
    const dirX = dist > 0.01 ? dx / dist : 0
    const dirZ = dist > 0.01 ? dz / dist : 1
    const standOff = Math.max(1.8, Math.min(2.6, plant.radius + 1.45))
    const tx = Math.max(
      this.world.bounds.minX + 1.2,
      Math.min(this.world.bounds.maxX - 1.2, plant.x + dirX * standOff),
    )
    const tz = Math.max(
      this.world.bounds.minZ + 1.2,
      Math.min(this.world.bounds.maxZ - 1.2, plant.z + dirZ * standOff),
    )
    const groundY = this.plantArtStyle === 'pixel-art' ? walkCaptureGroundY(tx, tz) : 0
    const eyeY = groundY + EYE_HEIGHT
    const lookDx = plant.x - tx
    const lookDz = plant.z - tz
    const yaw = Math.atan2(-lookDx, -lookDz)
    const plantMidY = groundY + Math.min(1.5, Math.max(0.35, plant.height * 0.5))
    const pitch = THREE.MathUtils.clamp(
      Math.atan2(plantMidY - eyeY, Math.max(0.5, Math.hypot(lookDx, lookDz))),
      -0.45,
      0.28,
    )
    this.glideToPose({ x: tx, z: tz, y: eyeY, yaw, pitch }, 1.05)
    return true
  }

  handleCanvasClick(clientX: number, clientY: number): void {
    if (this.failed || this.paused) return
    const rect = this.canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera)

    // 1. Check direct click on a 3D memory plant
    const plantHits = this.raycaster.intersectObjects(this.plantsRoot.children, true)
    if (plantHits.length > 0 && plantHits[0].distance < 18) {
      let node: THREE.Object3D | null = plantHits[0].object
      while (node && node !== this.plantsRoot) {
        const memId = node.userData?.memoryId as string | undefined
        if (memId) {
          const wp = this.world.plants.find((p) => p.id === memId)
          if (wp && !wp.isSleepingSeed) {
            this.hooks.onInteract(wp)
            return
          }
        }
        node = node.parent
      }
    }

    // 2. Check click on the VESPER Resonance Archway portal
    if (this.vesperPortalLandmark && this.hooks.onVesperPortalInteract) {
      const portalHits = this.raycaster.intersectObject(this.vesperPortalLandmark.root, true)
      if (portalHits.length > 0 && portalHits[0].distance < 24) {
        this.hooks.onVesperPortalInteract()
        return
      }
    }

    // 3. Check click on the koi pond for a gentle chime
    if (this.terrain?.water) {
      const waterHits = this.raycaster.intersectObject(this.terrain.water, false)
      if (waterHits.length > 0 && waterHits[0].distance < 22) {
        playWaterSfx({ pitch: 1.28, volume: 0.24 })
      }
    }
  }

  capturePostcardDataUrl(): string | null {
    const renderer = this.renderer
    if (!renderer) return null
    this.renderFrame()
    try {
      return this.canvas.toDataURL('image/png')
    } catch {
      return null
    }
  }

  private initPostProcessing(): void {
    if (!this.renderer || this.composer) return
    try {
      const parent = this.canvas.parentElement
      const w = Math.max(1, parent?.clientWidth ?? this.canvas.clientWidth ?? 1280)
      const h = Math.max(1, parent?.clientHeight ?? this.canvas.clientHeight ?? 720)
      const composer = new EffectComposer(this.renderer)
      const renderPass = new RenderPass(this.scene, this.camera)
      const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.36, 0.62, 0.72)
      const outputPass = new OutputPass()
      composer.addPass(renderPass)
      composer.addPass(bloomPass)
      composer.addPass(outputPass)
      composer.setSize(w, h)
      this.composer = composer
      this.bloomPass = bloomPass
      this.updateBloomForPalette()
    } catch {
      this.composer = null
      this.bloomPass = null
    }
  }

  private disposePostProcessing(): void {
    if (this.composer) {
      this.composer.dispose()
      this.composer = null
    }
    this.bloomPass = null
  }

  private updateBloomForPalette(): void {
    if (!this.bloomPass) return
    const star = this.palette.starAlpha ?? 0
    const profile = getWalkStyleProfile(this.plantArtStyle)
    if (star >= 0.58) {
      this.bloomPass.threshold = 0.66
      this.bloomPass.strength = 0.46 * profile.bloomScale
      this.bloomPass.radius = 0.68
    } else if (star > 0.18) {
      this.bloomPass.threshold = 0.78
      this.bloomPass.strength = 0.34 * profile.bloomScale
      this.bloomPass.radius = 0.6
    } else {
      this.bloomPass.threshold = 0.94
      this.bloomPass.strength = 0.16 * profile.bloomScale
      this.bloomPass.radius = 0.46
    }
  }

  private renderFrame(): void {
    const renderer = this.renderer
    if (!renderer) return
    if (this.composer && this.plantArtStyle !== 'pixel-art' && !isWalkCaptureSession()) {
      this.composer.render()
    } else {
      renderer.render(this.scene, this.camera)
    }
  }

  setPlantArtStyle(style: ArtStyle | undefined): void {
    const next = resolvePlantArtStyle(style)
    if (next === this.plantArtStyle) return
    this.plantArtStyle = next
    this.applyLighting()
    if (next === 'pixel-art') {
      if (this.cc0Scenery) {
        this.cc0Scenery.dispose()
        this.cc0Scenery = null
      }
      if (this.atmosphere) {
        this.atmosphere.dispose()
        this.atmosphere = null
      }
      this.disposePostProcessing()
      if (this.renderer) {
        this.renderer.toneMapping = THREE.NoToneMapping
      }
    } else if (!isWalkCaptureSession()) {
      if (this.renderer) {
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping
      }
      if (!this.atmosphere) {
        this.atmosphere = new GardenAtmosphereLayer(this.scene, this.world, this.palette, this.reducedMotion)
      }
      this.initPostProcessing()
    }
    this.rebuildTerrain()
    this.rebuildPlants()
  }

  setPalette(palette: ScenePalette): void {
    this.palette = palette
    const plantCount = this.world.plants.length
    const hybridAtm = computeHybridDuskAtmosphere(
      palette,
      this.season,
      this.plantArtStyle,
      plantCount,
    )
    this.terrain?.recolor(palette, this.season, this.plantArtStyle, plantCount)
    if (this.plantArtStyle === 'pixel-art' && this.terrain) {
      applyVoxelPlantNightTint(this.terrain.root, palette, this.season)
    }
    this.cc0Scenery?.setPalette(palette)
    this.atmosphere?.setPalette(palette)
    this.applyLighting()
    this.updateBloomForPalette()
    const star = palette.starAlpha ?? 0
    const pixelDusk = this.plantArtStyle === 'pixel-art' && star > 0.18 && star < 0.72
    const watercolorDusk = this.plantArtStyle === 'watercolor' && star > 0.18 && star < 0.72
    const richWatercolor = this.plantArtStyle !== 'pixel-art' && !isWalkCaptureSession()
    if (richWatercolor) {
      const horizonCol = new THREE.Color(palette.sky[palette.sky.length - 1] ?? palette.sky[2] ?? '#20123a')
      const midSky = new THREE.Color(palette.sky[2] ?? palette.sky[1] ?? '#20123a')
      const fogCol = horizonCol.clone().lerp(midSky, star > 0.45 ? 0.62 : star > 0.18 ? 0.42 : 0.48)
      if (hybridAtm.seasonalTintMix > 0.01) {
        fogCol.lerp(new THREE.Color(hybridAtm.seasonalDuskHex), hybridAtm.seasonalTintMix)
      }
      this.renderer?.setClearColor(fogCol, 1)
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.copy(fogCol)
        this.scene.fog.near = hybridAtm.fogNear
        this.scene.fog.far = hybridAtm.fogFar
      }
    } else if (pixelDusk) {
      const tw = Math.min(1, (star - 0.18) / 0.5)
      const horizonAmber = new THREE.Color('#ffb86b')
      const skyViolet = new THREE.Color(palette.sky[3] ?? palette.sky[2] ?? '#9a78c8')
      const duskSky = skyViolet.clone().lerp(horizonAmber, 0.34 + tw * 0.28)
      if (hybridAtm.seasonalTintMix > 0.01) {
        duskSky.lerp(new THREE.Color(hybridAtm.seasonalDuskHex), hybridAtm.seasonalTintMix * 0.55)
      }
      this.renderer?.setClearColor(duskSky, 1)
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.copy(duskSky)
        this.scene.fog.near = hybridAtm.fogNear
        this.scene.fog.far = hybridAtm.fogFar
      }
    } else if (watercolorDusk) {
      const tw = Math.min(1, (star - 0.18) / 0.5)
      const skyUpper = new THREE.Color('#4a3268')
      skyUpper.lerp(new THREE.Color('#5a3e6a'), 0.5)
      const fogColor = new THREE.Color('#7a4f72')
      fogColor.lerp(new THREE.Color('#e0a070'), 0.28 + tw * 0.22)
      if (hybridAtm.seasonalTintMix > 0.01) {
        fogColor.lerp(new THREE.Color(hybridAtm.seasonalDuskHex), hybridAtm.seasonalTintMix * 0.65)
      }
      this.renderer?.setClearColor(skyUpper, 1)
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.copy(fogColor)
        this.scene.fog.near = Math.min(24, hybridAtm.fogNear)
        this.scene.fog.far = Math.min(96, hybridAtm.fogFar)
      }
    } else {
      this.renderer?.setClearColor(palette.sky[2] ?? '#20123a', 1)
      if (this.scene.fog instanceof THREE.Fog) {
        const fogColor = new THREE.Color(palette.sky[2] ?? '#20123a')
        if (star > 0.22) fogColor.lerp(new THREE.Color(palette.hills[1] ?? palette.bank), 0.28)
        if (hybridAtm.seasonalTintMix > 0.01) {
          fogColor.lerp(new THREE.Color(hybridAtm.seasonalDuskHex), hybridAtm.seasonalTintMix * 0.45)
        }
        this.scene.fog.color.copy(fogColor)
        if (star > 0.35 && !this.captureBackdrop) {
          fogColor.lerp(new THREE.Color(palette.sky[3] ?? palette.hills[1] ?? palette.bank), 0.42)
          this.scene.fog.near = Math.max(16, hybridAtm.fogNear * 0.6)
          this.scene.fog.far = Math.min(92, hybridAtm.fogFar)
        } else if (!this.captureBackdrop) {
          this.scene.fog.near = hybridAtm.fogNear
          this.scene.fog.far = hybridAtm.fogFar
        }
      }
    }
    if (this.captureBackdrop) this.applyCaptureFog()
    this.applyWatercolorSkyBackdrop(watercolorDusk && !richWatercolor, palette)
    this.applyRendererExposure()
    this.rebuildPlants()
  }

  private applyWatercolorSkyBackdrop(active: boolean, palette: ScenePalette): void {
    const useBackdrop = active && this.plantArtStyle === 'watercolor'
    if (useBackdrop) {
      if (this.skyBackdropTex) this.skyBackdropTex.dispose()
      const tex = watercolorSkyTexture(palette)
      tex.mapping = THREE.EquirectangularReflectionMapping
      tex.colorSpace = THREE.SRGBColorSpace
      this.skyBackdropTex = tex
      this.scene.background = tex
      if (this.terrain?.sky) this.terrain.sky.visible = false
      return
    }
    if (this.skyBackdropTex) {
      this.skyBackdropTex.dispose()
      this.skyBackdropTex = null
    }
    if (this.scene.background instanceof THREE.Texture) this.scene.background = null
    if (this.terrain?.sky) this.terrain.sky.visible = true
  }

  private applyRendererExposure(): void {
    if (!this.renderer) return
    const star = this.palette.starAlpha ?? 0
    const profile = getWalkStyleProfile(this.plantArtStyle)
    const watercolorDusk =
      this.plantArtStyle === 'watercolor' && star > 0.18 && star < 0.72
    let base: number
    if (watercolorDusk) {
      base = 1.02 + star * 0.22
    } else if (star > 0.22) {
      base = 1.18 + star * 0.42
    } else {
      base = 1.02
    }
    this.renderer.toneMappingExposure = Math.max(0.85, base + profile.exposureOffset)
  }

  setMemories(memories: Memory[], season?: Season): void {
    if (season) this.season = season
    const next = layoutGardenWorld(memories, this.season)
    this.world = next
    this.rebuildPlants()
    this.cc0Scenery?.setWorld(next)
    if (positionNeedsReset(this.player, next) && !isWalkCaptureSession()) {
      this.player = createPlayer(next)
    }
  }

  getWorld(): GardenWorld {
    return this.world
  }

  countVoxelMeshes(): number {
    let n = 0
    this.plantsRoot.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.userData.voxel) n++
    })
    return n
  }

  isPixelArtTerrain(): boolean {
    return this.plantArtStyle === 'pixel-art'
  }

  countVoxelPlantGroups(): number {
    let n = 0
    for (const group of this.plantGroups.values()) {
      if (group.userData.voxelPlant) n++
    }
    return n
  }

  getPlayer(): PlayerState {
    return this.player
  }

  setPlayerPose(x: number, z: number, yaw: number, pitch: number, eyeY?: number): void {
    this.player.x = x
    this.player.z = z
    this.player.yaw = yaw
    this.player.pitch = pitch
    if (eyeY !== undefined) this.player.y = eyeY
    this.applyCamera()
    if (isWalkCaptureSession()) {
      this.renderOnce()
    }
  }

  private findPlantGroup(plantId: string): THREE.Group | null {
    const direct = this.plantGroups.get(plantId)
    if (direct) return direct
    for (const group of this.plantGroups.values()) {
      if (group.userData.memoryId === plantId || group.name === `plant:${plantId}`) {
        return group
      }
    }
    let found: THREE.Group | null = null
    this.plantsRoot.traverse((obj) => {
      if (found) return
      if (obj instanceof THREE.Group && (obj.userData.memoryId === plantId || obj.name === `plant:${plantId}`)) {
        found = obj
      }
    })
    return found
  }

  private plantWorldBox(plantId: string): THREE.Box3 | null {
    const group = this.findPlantGroup(plantId)
    if (!group) return null
    group.updateWorldMatrix(true, true)
    const box = new THREE.Box3().setFromObject(group)
    return box.isEmpty() ? null : box
  }

  gardenSceneryCloseupPose(kind: GardenSceneryCloseupKind, pullBack = 1): WalkCapturePose {
    this.resetCaptureFov()
    const pose = computeGardenSceneryCloseupPose(kind, (x, z) => this.terrainFootY(x, z), pullBack)
    this.setPlayerPose(pose.x, pose.z, pose.yaw, pose.pitch, pose.eyeY)
    this.renderOnce()
    return pose
  }

  hasPlantGroup(plantId: string): boolean {
    return this.findPlantGroup(plantId) !== null
  }

  setSoloPlantFocus(plantId: string | null): void {
    this.soloCapturePlantId = plantId
    this.rebuildPlants()
    this.renderOnce()
  }

  /** Enlarges tiny seed/sprout meshes when a walk close-up isolates one plant (not camera-only framing). */
  private walkEarlyCloseupDisplayScale(plant: WorldPlant, style: ArtStyle): number {
    if (this.soloCapturePlantId !== plant.id) return 1
    const early =
      plant.stage === 'seed' || plant.stage === 'sprout' || plant.stage === 'seedling' || plant.id === 'sprout-walk'
    if (!early) return 1
    if (plant.id === 'sprout-walk' && style === 'watercolor' && isWalkCaptureSession()) {
      return 5
    }
    return style === 'watercolor' ? 11 : 2.75
  }

  plantBoxSize(plantId: string): { x: number; y: number; z: number } | null {
    const box = this.plantWorldBox(plantId)
    if (!box) return null
    const size = box.getSize(new THREE.Vector3())
    return { x: size.x, y: size.y, z: size.z }
  }

  plantCaptureFitAt(
    plantId: string,
    pose: WalkCapturePose,
  ): { frac: number; centerX: number; centerY: number } | null {
    const box = this.plantWorldBox(plantId)
    if (!box) return null
    const saved = { ...this.player }
    this.setPlayerPose(pose.x, pose.z, pose.yaw, pose.pitch, pose.eyeY)
    this.renderOnce()
    const fit = this.plantCaptureFit(box)
    this.player.x = saved.x
    this.player.z = saved.z
    this.player.y = saved.y
    this.player.yaw = saved.yaw
    this.player.pitch = saved.pitch
    this.applyCamera()
    return fit
  }

  plantCaptureFitNow(plantId: string): { frac: number; centerX: number; centerY: number } | null {
    const box = this.plantWorldBox(plantId)
    if (!box) return null
    this.renderOnce()
    return this.plantCaptureFit(box)
  }

  plantScreenCoverage(plantId: string, pose?: WalkCapturePose): number {
    const box = this.plantWorldBox(plantId)
    if (!box) return 0
    if (pose) {
      return this.withCapturePose(pose, () => this.screenHeightFraction(box))
    }
    this.renderOnce()
    return this.screenHeightFraction(box)
  }

  private projectBoxCenter(box: THREE.Box3): THREE.Vector3 {
    const center = box.getCenter(new THREE.Vector3())
    return center.clone().project(this.camera)
  }

  private screenHeightFraction(box: THREE.Box3): number {
    const { min, max } = box
    const cx = (min.x + max.x) / 2
    const cz = (min.z + max.z) / 2
    const samples = [
      [cx, min.y, cz],
      [cx, max.y, cz],
      [min.x, min.y, min.z],
      [max.x, max.y, max.z],
      [min.x, max.y, max.z],
      [max.x, min.y, min.z],
    ]
    let minNdcY = Infinity
    let maxNdcY = -Infinity
    for (const [x, y, z] of samples) {
      const p = new THREE.Vector3(x, y, z).project(this.camera)
      if (p.z < -1 || p.z > 1) continue
      minNdcY = Math.min(minNdcY, p.y)
      maxNdcY = Math.max(maxNdcY, p.y)
    }
    if (!Number.isFinite(minNdcY)) return 0
    return Math.min(0.92, (maxNdcY - minNdcY) / 2)
  }

  plantWorldAabb(
    plantId: string,
  ): {
    minX: number
    minY: number
    minZ: number
    maxX: number
    maxY: number
    maxZ: number
  } | null {
    const box = this.plantWorldBox(plantId)
    if (!box) return null
    return {
      minX: box.min.x,
      minY: box.min.y,
      minZ: box.min.z,
      maxX: box.max.x,
      maxY: box.max.y,
      maxZ: box.max.z,
    }
  }

  getCaptureCameraFov(): number {
    return this.camera.fov
  }

  applyCaptureFov(fov?: number): void {
    if (fov !== undefined) this.setCaptureFov(fov)
    else this.resetCaptureFov()
    this.renderOnce()
  }

  private resetCaptureFov(): void {
    if (this.camera.fov !== this.defaultCameraFov) {
      this.camera.fov = this.defaultCameraFov
      this.camera.updateProjectionMatrix()
    }
  }

  private setCaptureFov(fov: number): void {
    this.camera.fov = THREE.MathUtils.clamp(fov, 14, this.defaultCameraFov)
    this.camera.updateProjectionMatrix()
  }

  getCaptureCameraAspect(): number {
    return this.camera.aspect
  }

  plantProjectedBoxScreenY(plantId: string): { top: number; bottom: number } | null {
    const box = this.plantWorldBox(plantId)
    if (!box) return null
    this.renderOnce()
    const cx = (box.min.x + box.max.x) / 2
    const cz = (box.min.z + box.max.z) / 2
    let minTopScreen = Infinity
    let maxBotScreen = -Infinity
    const { min, max } = box
    const corners: Array<[number, number, number]> = [
      [cx, max.y, cz],
      [min.x, max.y, min.z],
      [max.x, max.y, min.z],
      [min.x, max.y, max.z],
      [max.x, max.y, max.z],
      [cx, min.y, cz],
    ]
    for (const [x, y, z] of corners) {
      const p = new THREE.Vector3(x, y, z).project(this.camera)
      if (p.z < -1 || p.z > 1) continue
      const screenY = (1 - p.y) / 2
      if (y >= max.y - 0.001) minTopScreen = Math.min(minTopScreen, screenY)
      if (y <= min.y + 0.001) maxBotScreen = Math.max(maxBotScreen, screenY)
    }
    if (!Number.isFinite(minTopScreen)) return null
    return {
      top: minTopScreen,
      bottom: Math.min(1, maxBotScreen),
    }
  }

  plantProjectedAabbScreen(
    plantId: string,
  ): { left: number; right: number; top: number; bottom: number } | null {
    const box = this.plantWorldBox(plantId)
    if (!box) return null
    this.renderOnce()
    return this.plantProjectedAabbScreenFromBox(box)
  }

  mushroomDeterministicCapturePose(plantId: string): WalkCapturePose | null {
    const box = this.plantWorldBox(plantId)
    const wp = this.world.plants.find((p) => p.id === plantId)
    if (!box || !wp) return null
    const ground = box.min.y
    const H = box.max.y - ground
    const cx = (box.min.x + box.max.x) / 2
    const cz = (box.min.z + box.max.z) / 2
    const legacyCross = H < 1.25
    const aimY = ground + (legacyCross ? H * 0.5 : H * 0.42)
    const aim = new THREE.Vector3(cx, aimY, cz)
    const targetSpan = legacyCross ? 0.22 : 0.48
    const margin = 0.1
    let bestPose: WalkCapturePose | null = null
    let bestScore = Infinity
    const distMin = legacyCross ? 2.2 : 2.45
    const distMax = legacyCross ? 4.2 : 3.25
    for (let pass = 0; pass < 48; pass++) {
      const dist = distMin + (pass / 47) * (distMax - distMin)
      const yaw = 0.48 + (pass % 8) * 0.12
      const camX = cx + Math.sin(yaw) * dist
      const camZ = cz + Math.cos(yaw) * dist
      const foot = this.terrainFootY(camX, camZ)
      const eyeY = foot + 1.58 + (pass % 4) * 0.03
      const pose = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
      if (pose.pitch > -0.04) continue
      this.setPlayerPose(camX, camZ, pose.yaw, pose.pitch, eyeY)
      this.renderOnce()
      const proj = this.plantProjectedAabbScreenFromBox(box)
      if (!proj || !Number.isFinite(proj.top) || proj.bottom > 0.92) continue
      const spanPx = proj.bottom - proj.top
      const inFrame =
        proj.left >= margin &&
        proj.right <= 1 - margin &&
        proj.top >= margin &&
        proj.bottom <= 1 - margin
      const fit = this.plantCaptureFit(box)
      const centerPen = Math.abs(fit.centerX) + Math.abs(fit.centerY)
      const score =
        Math.abs(spanPx - targetSpan) +
        centerPen * 0.3 +
        (inFrame ? 0 : 3) +
        (pose.pitch > -0.06 ? 0.8 : 0)
      if (inFrame && spanPx >= targetSpan - 0.14 && spanPx <= targetSpan + 0.18 && centerPen < 0.32) {
        return { ...pose, x: camX, z: camZ, eyeY }
      }
      if (score < bestScore) {
        bestScore = score
        bestPose = { ...pose, x: camX, z: camZ, eyeY }
      }
    }
    if (bestPose) return bestPose
    const dist = legacyCross ? 3.0 : 2.75
    const yaw = 0.55
    const camX = cx + Math.sin(yaw) * dist
    const camZ = cz + Math.cos(yaw) * dist
    const foot = this.terrainFootY(camX, camZ)
    const eyeY = foot + 1.58
    const pose = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
    const pitch = Math.min(pose.pitch, -0.1)
    this.setPlayerPose(camX, camZ, pose.yaw, pitch, eyeY)
    return { ...pose, pitch, x: camX, z: camZ, eyeY }
  }

  sproutWalkCloseupPose(plantId: string): WalkCapturePose | null {
    if (this.soloCapturePlantId !== plantId) {
      this.soloCapturePlantId = plantId
      this.rebuildPlants()
    }
    this.resetCaptureFov()
    const box = this.plantWorldBox(plantId)
    if (!box) return null
    const ground = box.min.y
    const H = box.max.y - ground
    const cx = (box.min.x + box.max.x) / 2
    const cz = (box.min.z + box.max.z) / 2
    const aim = new THREE.Vector3(cx, ground + H * 0.52, cz)
    const watercolorSprout =
      this.plantArtStyle === 'watercolor' && isWalkCaptureSession()
    const targetSpan = watercolorSprout ? 0.17 : 0.34
    const margin = watercolorSprout ? 0.1 : 0.085
    let bestPose: WalkCapturePose | null = null
    let bestScore = Infinity
    const passCount = watercolorSprout ? 72 : 56
    for (let pass = 0; pass < passCount; pass++) {
      const dist = watercolorSprout
        ? 1.75 + (pass / (passCount - 1)) * 7.25
        : 0.85 + (pass / (passCount - 1)) * 2.85
      const yaw = -0.55 + (pass % 9) * 0.11
      const camX = cx + Math.sin(yaw) * dist
      const camZ = cz + Math.cos(yaw) * dist
      const eyeY = this.eyeHeightAt(camX, camZ, Math.min(H * 0.38, 2.35))
      const pose = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
      this.setPlayerPose(camX, camZ, pose.yaw, pose.pitch, eyeY)
      this.renderOnce()
      const proj = this.plantProjectedAabbScreenFromBox(box)
      if (!proj || !Number.isFinite(proj.top)) continue
      const spanPx = proj.bottom - proj.top
      const centerPen =
        Math.abs((proj.left + proj.right) / 2 - 0.5) + Math.abs((proj.top + proj.bottom) / 2 - 0.5)
      const inFrame =
        proj.left >= margin &&
        proj.right <= 1 - margin &&
        proj.top >= margin &&
        proj.bottom <= 1 - margin
      const score =
        Math.abs(spanPx - targetSpan) +
        centerPen * 0.35 +
        (inFrame ? 0 : 2.5) +
        (watercolorSprout && spanPx > 0.25 ? (spanPx - 0.25) * 6 : 0)
      const earlyExit =
        watercolorSprout
          ? spanPx >= targetSpan - 0.05 && spanPx <= targetSpan + 0.08 && centerPen < 0.28
          : spanPx >= targetSpan - 0.08 && spanPx <= targetSpan + 0.14 && centerPen < 0.24
      if (earlyExit) {
        return { ...pose, x: camX, z: camZ, eyeY }
      }
      if (score < bestScore) {
        bestScore = score
        bestPose = { ...pose, x: camX, z: camZ, eyeY }
      }
    }
    if (bestPose) {
      this.setPlayerPose(bestPose.x, bestPose.z, bestPose.yaw, bestPose.pitch, bestPose.eyeY)
      this.renderOnce()
      let proj = this.plantProjectedAabbScreenFromBox(box)
      let span = proj && Number.isFinite(proj.bottom) ? proj.bottom - proj.top : 0
      if (watercolorSprout && span > targetSpan + 0.06) {
        const pull = span / targetSpan
        const dx = bestPose.x - cx
        const dz = bestPose.z - cz
        const camX = cx + dx * pull
        const camZ = cz + dz * pull
        const eyeY = this.eyeHeightAt(camX, camZ, Math.min(H * 0.38, 2.35))
        const pulled = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
        bestPose = { ...pulled, x: camX, z: camZ, eyeY }
        this.setPlayerPose(camX, camZ, pulled.yaw, pulled.pitch, eyeY)
        this.renderOnce()
        proj = this.plantProjectedAabbScreenFromBox(box)
        span = proj && Number.isFinite(proj.bottom) ? proj.bottom - proj.top : 0
      }
      if (watercolorSprout && (span < 0.1 || span > 0.26)) return null
      if (!watercolorSprout && span < 0.18) return null
    }
    return bestPose
  }

  private elderCapturePoseAtSlack(
    box: THREE.Box3,
    slack: number,
    elderPitch: number,
  ): WalkCapturePose & { screenSpan: number; screenTop: number } | null {
    const groundY = box.min.y
    const H = box.max.y - groundY
    const cx = (box.min.x + box.max.x) / 2
    const cz = (box.min.z + box.max.z) / 2
    const size = box.getSize(new THREE.Vector3())
    const R = Math.max(size.x, size.z) * 0.5
    const fovRad = (this.camera.fov * Math.PI) / 180
    const halfFovTan = Math.tan(fovRad / 2)
    const D_v = (((H * 1.18) / 2) / halfFovTan) * slack
    const D_h = ((R * 1.22) / (halfFovTan * this.camera.aspect)) * 1.34
    const D = Math.max(R * 0.95, D_v, D_h) * 1.04
    const yaw = -0.52
    const camX = cx + Math.sin(yaw) * D
    const camZ = cz + Math.cos(yaw) * D
    const foot = this.terrainFootY(camX, camZ)
    const aimY = groundY + H * 0.42
    const eyeY = Math.max(foot + 0.12, aimY + 0.35)
    const aim = new THREE.Vector3(cx, aimY, cz)
    const pose = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
    this.setPlayerPose(camX, camZ, pose.yaw, elderPitch, eyeY)
    this.camera.rotation.x = elderPitch
    this.camera.updateProjectionMatrix()
    this.renderOnce()
    const frac = this.screenHeightFraction(box)
    const canopy = this.plantProjectedBoxScreenYFromBox(box)
    return {
      ...pose,
      pitch: elderPitch,
      x: camX,
      z: camZ,
      eyeY,
      screenSpan: frac,
      screenTop: canopy?.top ?? 0.5,
    }
  }

  private plantProjectedBoxScreenYFromBox(box: THREE.Box3): { top: number; bottom: number } | null {
    const cx = (box.min.x + box.max.x) / 2
    const cz = (box.min.z + box.max.z) / 2
    let minTopScreen = Infinity
    let maxBotScreen = -Infinity
    const { min, max } = box
    const corners: Array<[number, number, number]> = [
      [cx, max.y, cz],
      [min.x, max.y, min.z],
      [max.x, max.y, min.z],
      [min.x, max.y, max.z],
      [max.x, max.y, max.z],
      [cx, min.y, cz],
    ]
    for (const [x, y, z] of corners) {
      const p = new THREE.Vector3(x, y, z).project(this.camera)
      if (p.z < -1 || p.z > 1) continue
      const screenY = (1 - p.y) / 2
      if (y >= max.y - 0.001) minTopScreen = Math.min(minTopScreen, screenY)
      if (y <= min.y + 0.001) maxBotScreen = Math.max(maxBotScreen, screenY)
    }
    if (!Number.isFinite(minTopScreen)) return null
    return { top: minTopScreen, bottom: Math.min(1, maxBotScreen) }
  }

  private plantProjectedAabbScreenFromBox(
    box: THREE.Box3,
  ): { left: number; right: number; top: number; bottom: number } | null {
    const { min, max } = box
    const corners: Array<[number, number, number]> = [
      [min.x, min.y, min.z],
      [max.x, min.y, min.z],
      [min.x, min.y, max.z],
      [max.x, min.y, max.z],
      [min.x, max.y, min.z],
      [max.x, max.y, min.z],
      [min.x, max.y, max.z],
      [max.x, max.y, max.z],
    ]
    let left = Infinity
    let right = -Infinity
    let top = Infinity
    let bottom = -Infinity
    for (const [x, y, z] of corners) {
      const p = new THREE.Vector3(x, y, z).project(this.camera)
      if (p.z < -1 || p.z > 1 || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
      const screenX = (p.x + 1) / 2
      const screenY = (1 - p.y) / 2
      left = Math.min(left, screenX)
      right = Math.max(right, screenX)
      top = Math.min(top, screenY)
      bottom = Math.max(bottom, screenY)
    }
    if (!Number.isFinite(left)) return null
    return { left, right, top, bottom }
  }

  private elderDeterministicCapturePoseLegacy(plantId: string): WalkCapturePose | null {
    const box = this.plantWorldBox(plantId)
    const wp = this.world.plants.find((p) => p.id === plantId)
    if (!box || !wp) return null
    const ground = box.min.y
    const H = box.max.y - ground
    const cx = (box.min.x + box.max.x) / 2
    const cz = (box.min.z + box.max.z) / 2
    const aimY = ground + H * 0.48
    const aim = new THREE.Vector3(cx, aimY, cz)
    let bestPose: WalkCapturePose | null = null
    let bestScore = Infinity
    const yaws = [-Math.PI / 2, Math.PI / 2, -Math.PI / 4, Math.PI / 4]
    for (let pass = 0; pass < 64; pass++) {
      const dist = 11.25 + (pass / 63) * 3.95
      const yaw = yaws[pass % yaws.length]!
      const camX = cx + Math.sin(yaw) * dist
      const camZ = cz + Math.cos(yaw) * dist
      const foot = this.terrainFootY(camX, camZ)
      const eyeY = foot + 1.82 + (pass % 5) * 0.04
      const pose = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
      const pitch = Math.min(pose.pitch, -0.035)
      if (pitch > 0.12) continue
      this.setPlayerPose(camX, camZ, pose.yaw, pitch, eyeY)
      this.camera.rotation.x = pitch
      this.camera.updateProjectionMatrix()
      this.renderOnce()
      const span = this.screenHeightFraction(box)
      const canopy = this.plantProjectedBoxScreenYFromBox(box)
      const top = canopy?.top ?? 0.5
      const proj = this.plantProjectedAabbScreenFromBox(box)
      const widthSpan = proj ? proj.right - proj.left : 0
      if (
        top >= 0.04 &&
        top <= 0.2 &&
        span >= 0.67 &&
        span <= 0.79 &&
        widthSpan >= 0.38
      ) {
        return { ...pose, pitch, x: camX, z: camZ, eyeY }
      }
      const clipPen =
        top < 0.02 ? 20 + Math.abs(top) * 16 : span > 0.88 ? 18 : span > 0.8 ? 8 : 0
      const topPen = top < 0.06 ? 6 + Math.abs(0.06 - top) * 6 : top > 0.22 ? (top - 0.22) * 8 : 0
      const widthPen = widthSpan < 0.34 ? (0.34 - widthSpan) * 5 : 0
      const score = Math.abs(span - 0.7) + Math.abs(top - 0.1) * 2.5 + topPen + widthPen + clipPen
      if (span > 0.85 || top < 0.03) continue
      if (score < bestScore) {
        bestScore = score
        bestPose = { ...pose, pitch, x: camX, z: camZ, eyeY }
      }
    }
    if (bestPose) {
      this.setPlayerPose(bestPose.x, bestPose.z, bestPose.yaw, bestPose.pitch, bestPose.eyeY)
      this.camera.rotation.x = bestPose.pitch
      this.renderOnce()
      const span = this.screenHeightFraction(box)
      const canopy = this.plantProjectedBoxScreenYFromBox(box)
      const top = canopy?.top ?? 0.5
      if (span <= 0.85 && top >= 0.04) return bestPose
    }
    const slack = this.elderCapturePoseAtSlack(box, 1.04, -0.045)
    if (slack && slack.screenSpan <= 0.85 && slack.screenTop >= 0.04) {
      const { screenSpan: _s, screenTop: _t, ...pose } = slack
      return pose
    }
    return bestPose
  }

  elderDeterministicCapturePose(plantId: string): WalkCapturePose | null {
    this.resetCaptureFov()
    return this.elderDeterministicCapturePoseLegacy(plantId)
  }

  flowerDeterministicCapturePose(plantId: string, poseSeed = 0): WalkCapturePose | null {
    const box = this.plantWorldBox(plantId)
    const wp = this.world.plants.find((p) => p.id === plantId)
    if (!box || !wp) return null
    const ground = box.min.y
    const H = box.max.y - ground
    const cx = (box.min.x + box.max.x) / 2
    const cz = (box.min.z + box.max.z) / 2
    const aimY = ground + H * 0.55
    const aim = new THREE.Vector3(cx, aimY, cz)
    const targetSpan = 0.26
    const margin = 0.08
    let bestPose: WalkCapturePose | null = null
    let bestScore = Infinity
    for (let pass = 0; pass < 44; pass++) {
      const dist = 0.85 + (pass / 43) * 1.65
      const yaw = 0.55 + ((pass + poseSeed * 3) % 5) * 0.11
      const camX = cx + Math.sin(yaw) * dist
      const camZ = cz + Math.cos(yaw) * dist
      const eyeY = this.eyeHeightAt(camX, camZ, 0.95)
      const pose = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
      const pitch = Math.min(pose.pitch, -0.24)
      this.setPlayerPose(camX, camZ, pose.yaw, pitch, eyeY)
      this.renderOnce()
      const proj = this.plantProjectedAabbScreenFromBox(box)
      if (!proj) continue
      const span = proj.bottom - proj.top
      const inFrame =
        proj.left >= margin &&
        proj.right <= 1 - margin &&
        proj.top >= margin &&
        proj.bottom <= 1 - margin
      const centerPen =
        Math.abs((proj.left + proj.right) / 2 - 0.5) +
        Math.abs((proj.top + proj.bottom) / 2 - 0.5)
      if (inFrame && span >= targetSpan - 0.05 && span <= targetSpan + 0.14 && centerPen < 0.28) {
        return { ...pose, pitch, x: camX, z: camZ, eyeY }
      }
      const score = Math.abs(span - targetSpan) + centerPen * 0.4 + (inFrame ? 0 : 2)
      if (score < bestScore) {
        bestScore = score
        bestPose = { ...pose, pitch, x: camX, z: camZ, eyeY }
      }
    }
    if (bestPose) {
      bestPose.pitch = Math.min(bestPose.pitch, -0.2)
      return bestPose
    }
    const dist = 1.15
    const yaw = 0.62
    const camX = cx + Math.sin(yaw) * dist
    const camZ = cz + Math.cos(yaw) * dist
    const eyeY = this.eyeHeightAt(camX, camZ, 0.92)
    const pose = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
    const pitch = Math.min(pose.pitch, -0.24)
    return { ...pose, pitch, x: camX, z: camZ, eyeY }
  }

  youngDeterministicCapturePose(plantId: string): WalkCapturePose | null {
    const box = this.plantWorldBox(plantId)
    const wp = this.world.plants.find((p) => p.id === plantId)
    if (!box || !wp) return null
    const ground = box.min.y
    const H = box.max.y - ground
    const cx = (box.min.x + box.max.x) / 2
    const cz = (box.min.z + box.max.z) / 2
    const aimY = ground + H * 0.52
    const aim = new THREE.Vector3(cx, aimY, cz)
    const targetSpan = 0.36
    const margin = 0.06
    let bestPose: WalkCapturePose | null = null
    let bestScore = Infinity
    const distMin = 1.15
    const distMax = 3.35
    for (let pass = 0; pass < 56; pass++) {
      const dist = distMin + (pass / 55) * (distMax - distMin)
      const yaw = -0.55 + (pass % 7) * 0.14
      const camX = cx + Math.sin(yaw) * dist
      const camZ = cz + Math.cos(yaw) * dist
      const foot = this.terrainFootY(camX, camZ)
      const eyeY = foot + 1.22 + (pass % 4) * 0.02
      const pose = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
      const pitch = Math.min(pose.pitch, -0.14)
      this.setPlayerPose(camX, camZ, pose.yaw, pitch, eyeY)
      this.renderOnce()
      const proj = this.plantProjectedAabbScreenFromBox(box)
      if (!proj || !Number.isFinite(proj.top)) continue
      const span = proj.bottom - proj.top
      const inFrame =
        proj.left >= margin &&
        proj.right <= 1 - margin &&
        proj.top >= margin &&
        proj.bottom <= 1 - margin
      const centerPen =
        Math.abs((proj.left + proj.right) / 2 - 0.5) +
        Math.abs((proj.top + proj.bottom) / 2 - 0.5)
      if (inFrame && span >= targetSpan - 0.04 && span <= targetSpan + 0.12 && centerPen < 0.22) {
        return { ...pose, pitch, x: camX, z: camZ, eyeY }
      }
      const score =
        Math.abs(span - targetSpan) +
        centerPen * 0.35 +
        (inFrame ? 0 : 2.5) +
        (pitch > -0.08 ? 1.2 : 0)
      if (score < bestScore) {
        bestScore = score
        bestPose = { ...pose, pitch, x: camX, z: camZ, eyeY }
      }
    }
    if (bestPose) {
      bestPose.pitch = Math.min(bestPose.pitch, -0.12)
      this.setPlayerPose(bestPose.x, bestPose.z, bestPose.yaw, bestPose.pitch, bestPose.eyeY)
      this.renderOnce()
      const proj = this.plantProjectedAabbScreenFromBox(box)
      const span = proj ? proj.bottom - proj.top : 0
      if (span >= 0.28) return bestPose
    }
    const dist = 2.05
    const yaw = -0.48
    const camX = cx + Math.sin(yaw) * dist
    const camZ = cz + Math.cos(yaw) * dist
    const eyeY = this.eyeHeightAt(camX, camZ, 1.05)
    const pose = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
    const pitch = Math.min(pose.pitch, -0.16)
    return { ...pose, pitch, x: camX, z: camZ, eyeY }
  }

  private projectBoxVerticalInView(box: THREE.Box3): { minNdcY: number; maxNdcY: number } | null {
    const { min, max } = box
    const corners: Array<[number, number, number]> = [
      [min.x, min.y, min.z],
      [max.x, min.y, min.z],
      [min.x, min.y, max.z],
      [max.x, min.y, max.z],
      [min.x, max.y, min.z],
      [max.x, max.y, min.z],
      [min.x, max.y, max.z],
      [max.x, max.y, max.z],
    ]
    let minNdcY = Infinity
    let maxNdcY = -Infinity
    for (const [x, y, z] of corners) {
      const p = new THREE.Vector3(x, y, z).project(this.camera)
      if (p.z < -1 || p.z > 1) continue
      minNdcY = Math.min(minNdcY, p.y)
      maxNdcY = Math.max(maxNdcY, p.y)
    }
    if (!Number.isFinite(minNdcY)) return null
    return { minNdcY, maxNdcY }
  }

  private plantCaptureFit(box: THREE.Box3): { frac: number; centerX: number; centerY: number } {
    const centerNdc = this.projectBoxCenter(box)
    if (centerNdc.z < -1 || centerNdc.z > 1) {
      return { frac: 0, centerX: centerNdc.x, centerY: centerNdc.y }
    }
    if (Math.abs(centerNdc.x) > 0.92 || Math.abs(centerNdc.y) > 0.92) {
      return { frac: 0, centerX: centerNdc.x, centerY: centerNdc.y }
    }
    const frac = this.screenHeightFraction(box)
    return { frac, centerX: centerNdc.x, centerY: centerNdc.y }
  }

  private withCapturePose(pose: WalkCapturePose, fn: () => number): number {
    const saved = { ...this.player }
    this.setPlayerPose(pose.x, pose.z, pose.yaw, pose.pitch, pose.eyeY)
    this.renderOnce()
    const frac = fn()
    this.player.x = saved.x
    this.player.z = saved.z
    this.player.y = saved.y
    this.player.yaw = saved.yaw
    this.player.pitch = saved.pitch
    this.applyCamera()
    return frac
  }

  private isDescendantOf(obj: THREE.Object3D, ancestor: THREE.Object3D): boolean {
    let o: THREE.Object3D | null = obj
    while (o) {
      if (o === ancestor) return true
      o = o.parent
    }
    return false
  }

  private isTerrainHit(obj: THREE.Object3D): boolean {
    const root = this.terrain?.root
    return root ? this.isDescendantOf(obj, root) : false
  }

  private plantOccludedFrom(cam: THREE.Vector3, plantId: string, target: THREE.Vector3): boolean {
    const group = this.findPlantGroup(plantId)
    if (!group) return true
    const dir = target.clone().sub(cam)
    const dist = dir.length()
    if (dist < 0.01) return false
    dir.normalize()
    const ray = new THREE.Raycaster(cam, dir, 0.05, dist - 0.08)
    const hits = ray.intersectObjects(this.scene.children, true)
    for (const hit of hits) {
      if (this.isDescendantOf(hit.object, group)) return false
      if (this.isTerrainHit(hit.object)) continue
      return true
    }
    return false
  }

  getTerrainFootY(x: number, z: number): number {
    return this.terrainFootY(x, z)
  }

  private terrainFootY(x: number, z: number): number {
    if (this.plantArtStyle === 'pixel-art') return walkCaptureGroundY(x, z)
    return 0
  }

  private eyeHeightAt(x: number, z: number, clearance: number): number {
    return this.terrainFootY(x, z) + clearance
  }

  private poseLookAt(aim: THREE.Vector3, camPos: THREE.Vector3, eyeY: number): WalkCapturePose {
    this.camera.position.set(camPos.x, eyeY, camPos.z)
    this.camera.lookAt(aim)
    this.camera.rotation.order = 'YXZ'
    this.camera.updateMatrixWorld(true)
    this.camera.updateProjectionMatrix()
    return {
      x: camPos.x,
      z: camPos.z,
      yaw: this.camera.rotation.y,
      pitch: this.camera.rotation.x,
      eyeY,
    }
  }

  deterministicPlantCapturePose(plantId: string): WalkCapturePose | null {
    const wpEarly = this.world.plants.find((p) => p.id === plantId)
    const wantsEarlyCloseupBoost =
      isWalkCaptureSession() &&
      wpEarly &&
      (wpEarly.id === 'sprout-walk' ||
        wpEarly.stage === 'seed' ||
        wpEarly.stage === 'sprout' ||
        wpEarly.stage === 'seedling')
    const prevSolo = this.soloCapturePlantId
    let boostedSolo = false
    if (wantsEarlyCloseupBoost && prevSolo !== plantId) {
      this.soloCapturePlantId = plantId
      this.rebuildPlants()
      boostedSolo = true
    }
    try {
      return this.deterministicPlantCapturePoseWithBox(plantId)
    } finally {
      if (boostedSolo) {
        this.soloCapturePlantId = prevSolo
        this.rebuildPlants()
      }
    }
  }

  private deterministicPlantCapturePoseWithBox(plantId: string): WalkCapturePose | null {
    const box = this.plantWorldBox(plantId)
    const group = this.findPlantGroup(plantId)
    if (!box || !group) return null

  if (isWalkCaptureSession() && plantId.endsWith('-walk')) {
      const wp = this.world.plants.find((p) => p.id === plantId)
      const size = box.getSize(new THREE.Vector3())
      if (plantId.includes('tree')) {
        if (!wp) return null
        const elder = plantId.includes('elder')
        const ground = box.min.y
        const yaw = elder ? -0.68 : 2.05
        if (elder) {
          return this.elderDeterministicCapturePose(plantId)
        }
        if (plantId.includes('young')) {
          return this.youngDeterministicCapturePose(plantId)
        }
        const aimY = ground + size.y * 0.68
        const aim = new THREE.Vector3(wp.x, aimY, wp.z)
        const dist = 10.75
        const camX = wp.x + Math.sin(yaw) * dist
        const camZ = wp.z + Math.cos(yaw) * dist
        const clearance = Math.min(size.y * 0.48, 4.5)
        const eyeY = this.eyeHeightAt(camX, camZ, clearance)
        return this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
      }
      if (wp) {
        const ground = box.min.y
        if (plantId === 'sprout-walk' && this.soloCapturePlantId !== plantId) {
          const aim = new THREE.Vector3(wp.x, ground + size.y * 0.5, wp.z)
          const yaw = Math.PI / 4
          const targetFrac = 0.25
          let bestPose: WalkCapturePose | null = null
          let bestDelta = Infinity
          for (let pass = 0; pass < 18; pass++) {
            const dist = 0.55 + (pass / 17) * 2.4
            const camX = wp.x + Math.sin(yaw) * dist
            const camZ = wp.z + Math.cos(yaw) * dist
            const eyeY = this.eyeHeightAt(camX, camZ, 0.92)
            const pose = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
            const fit = this.plantCaptureFitAt(plantId, pose)
            const frac = fit?.frac ?? 0
            const centerPen =
              fit ? Math.abs(fit.centerX) + Math.abs(fit.centerY) : 2
            const delta = Math.abs(frac - targetFrac) + centerPen * 0.12
            if (Math.abs(frac - targetFrac) < 0.05 && centerPen < 0.35) return pose
            if (delta < bestDelta) {
              bestDelta = delta
              bestPose = pose
            }
          }
          return bestPose
        }
        if (wp.variety === 'mushroom') {
          return this.mushroomDeterministicCapturePose(plantId)
        }
        if (wp.variety === 'flower' && plantId !== 'sprout-walk') {
          return this.flowerDeterministicCapturePose(plantId)
        }
        if (plantId === 'sprout-walk' && this.soloCapturePlantId === plantId) {
          // Boosted mesh close-up: fall through to bounding-sphere camera fit below.
        } else {
          const aimY = ground + 0.42
          const aim = new THREE.Vector3(wp.x, aimY, wp.z)
          const yaw = -0.45
          const dist = 2.05
          const camX = wp.x + Math.sin(yaw) * dist
          const camZ = wp.z + Math.cos(yaw) * dist
          const eyeY = this.eyeHeightAt(camX, camZ, 1.05)
          return this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
        }
      }
    }

    const sphere = box.getBoundingSphere(new THREE.Sphere())
    const c = sphere.center.clone()
    const size = box.getSize(new THREE.Vector3())
    const wp = this.world.plants.find((p) => p.id === plantId)
    const aim = c.clone()
    if (wp?.variety === 'tree') {
      aim.y = box.min.y + size.y * 0.62
    } else if (wp?.variety === 'mushroom') {
      aim.y = box.min.y + size.y * 0.48
    } else if (wp?.variety === 'flower') {
      aim.y = box.min.y + size.y * 0.55
    }
    let r = sphere.radius
    if (plantId.includes('sprout')) {
      r = Math.max(r, 0.25)
    }

    const fovRad = (this.camera.fov * Math.PI) / 180
    let standoff = (r / Math.sin(fovRad / 2)) * 1.15
    if (wp?.variety === 'tree') {
      standoff *= plantId.includes('elder') ? 1.3 : 1.15
    }
    const terrainY = box.min.y
    const baseDir = (() => {
      if (wp?.variety === 'flower') return new THREE.Vector3(-1, 0.4, 1)
      if (wp?.variety === 'mushroom') return new THREE.Vector3(0.85, 0.35, -1)
      if (wp?.variety === 'tree' && plantId.includes('elder')) return new THREE.Vector3(1, 0.35, 0.75)
      if (wp?.variety === 'tree') return new THREE.Vector3(0.7, 0.35, 1)
      return new THREE.Vector3(1, 0.35, 1)
    })().normalize()

    let best: (WalkCapturePose & { screenFrac?: number }) | null = null
    let bestFrac = -1
    let fallback: (WalkCapturePose & { screenFrac?: number }) | null = null
    let fallbackFrac = -1

    for (let step = 0; step < 8; step++) {
      const ang = step * (Math.PI / 4)
      const cos = Math.cos(ang)
      const sin = Math.sin(ang)
      const dir = new THREE.Vector3(
        baseDir.x * cos - baseDir.z * sin,
        baseDir.y,
        baseDir.x * sin + baseDir.z * cos,
      ).normalize()

      const camPos = c.clone().add(dir.multiplyScalar(standoff))
      const foot = this.terrainFootY(camPos.x, camPos.z)
      camPos.y = Math.max(camPos.y, foot + 0.5, terrainY + 0.5)

      const pose = this.poseLookAt(aim, camPos, camPos.y)
      const fit = this.plantCaptureFitAt(plantId, pose)
      const frac = fit?.frac ?? 0
      const centerPen = fit ? Math.min(1, Math.abs(fit.centerX) + Math.abs(fit.centerY)) : 1
      const score = frac * (1.15 - 0.35 * centerPen)
      const labeled = { ...pose, screenFrac: frac }

      if (score > fallbackFrac) {
        fallbackFrac = score
        fallback = labeled
      }

      if (this.plantOccludedFrom(camPos, plantId, aim)) continue
      if (score > bestFrac) {
        bestFrac = score
        best = labeled
      }
    }

    return best ?? fallback
  }

  capturePoseForPlant(plantId: string): WalkCapturePose | null {
    return this.deterministicPlantCapturePose(plantId)
  }


  pondCapturePose(): WalkCapturePose {
    const camX = WALK_SYNTHETIC_POND.x + 0.85
    const camZ = WALK_SYNTHETIC_POND.z + WALK_SYNTHETIC_POND.radius + 1.85
    const foot = this.terrainFootY(camX, camZ)
    const eyeY = foot + 1.55
    const aim = new THREE.Vector3(WALK_SYNTHETIC_POND.x, foot + 0.1, WALK_SYNTHETIC_POND.z)
    const pose = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
    const pitch = Math.min(pose.pitch, -0.38)
    const framed = { ...pose, pitch, x: camX, z: camZ, eyeY }
    this.setPlayerPose(camX, camZ, pose.yaw, pitch, eyeY)
    this.camera.rotation.x = pitch
    this.renderOnce()
    return framed
  }

  plantApproachPose(plantId: string, standoff = 10): WalkCapturePose | null {
    const box = this.plantWorldBox(plantId)
    if (!box) return null
    const cx = (box.min.x + box.max.x) / 2
    const cz = (box.min.z + box.max.z) / 2
    const ground = box.min.y
    const h = box.max.y - ground
    const camX = cx - standoff * 0.48
    const camZ = cz - standoff * 0.82
    const foot = this.terrainFootY(camX, camZ)
    const eyeY = foot + 1.62
    const aim = new THREE.Vector3(cx, ground + h * 0.55, cz)
    const pose = this.poseLookAt(aim, new THREE.Vector3(camX, eyeY, camZ), eyeY)
    const pitch = Math.min(pose.pitch, -0.05)
    this.setPlayerPose(camX, camZ, pose.yaw, pitch, eyeY)
    this.camera.rotation.x = pitch
    this.renderOnce()
    return { ...pose, pitch, x: camX, z: camZ, eyeY }
  }

  captureClusterOverviewPose(): WalkCapturePose {
    const walkPlants = this.world.plants.filter(
      (p) => p.id.endsWith('-walk') || p.id.includes('walk-'),
    )
    const plants = walkPlants.length > 0 ? walkPlants : this.world.plants
    const cx = plants.reduce((s, p) => s + p.x, 0) / Math.max(1, plants.length)
    const cz = plants.reduce((s, p) => s + p.z, 0) / Math.max(1, plants.length)
    const aim = new THREE.Vector3(cx, 2.4, cz)
    const camX = cx + 11
    const camZ = cz + 15
    const eyeY = this.eyeHeightAt(camX, camZ, 5.2)
    const camPos = new THREE.Vector3(camX, eyeY, camZ)
    const aimY = this.terrainFootY(cx, cz) + 2.4
    return this.poseLookAt(new THREE.Vector3(cx, aimY, cz), camPos, eyeY)
  }

  setWalkCaptureBackdrop(active: boolean): void {
    if (this.captureBackdrop === active) return
    this.captureBackdrop = active
    this.plantsRoot.visible = !active
    if (this.terrain) {
      const children = this.terrain.root.children
      for (let i = 0; i < children.length; i++) {
        children[i].visible = !active || i === 0
      }
    }
    if (this.fireflies) this.fireflies.visible = !active && !this.reducedMotion
    if (active) this.applyCaptureFog()
    else if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = 18
      this.scene.fog.far = 78
    }
  }

  private applyCaptureFog(): void {
    if (!(this.scene.fog instanceof THREE.Fog)) return
    this.scene.fog.near = 8
    this.scene.fog.far = 52
  }

  async setCc0Showcase(modelId: Cc0ModelId | null): Promise<void> {
    this.setWalkCaptureBackdrop(modelId !== null)
    await this.cc0Scenery?.setShowcase(modelId)
    this.applyCamera()
  }

  renderOnce(): void {
    const renderer = this.renderer
    if (!renderer) return
    this.applyCamera()
    this.renderFrame()
  }

  dispose(): void {
    cancelAnimationFrame(this.raf)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('mousemove', this.onMouseMove)
    document.removeEventListener('pointerlockchange', this.onPointerLockChange)
    window.removeEventListener('resize', this.onResize)
    this.resizeObserver?.disconnect()
    this.exitLock()
    this.clearPlants()
    if (this.skyBackdropTex) {
      this.skyBackdropTex.dispose()
      this.skyBackdropTex = null
    }
    this.terrain?.dispose()
    this.atmosphere?.dispose()
    this.atmosphere = null
    if (this.vesperPortalLandmark) {
      this.scene.remove(this.vesperPortalLandmark.root)
      this.vesperPortalLandmark.dispose()
      this.vesperPortalLandmark = null
    }
    this.disposePostProcessing()
    this.cc0Scenery?.dispose()
    this.cc0Scenery = null
    for (const arc of this.wateringArcs) {
      this.scene.remove(arc.points)
      arc.points.geometry.dispose()
      if (arc.points.material instanceof THREE.Material) arc.points.material.dispose()
    }
    this.wateringArcs = []
    this.fireflies?.geometry.dispose()
    if (this.fireflies?.material instanceof THREE.Material) this.fireflies.material.dispose()
    if (this.tendingCuePoints) {
      this.scene.remove(this.tendingCuePoints)
      this.tendingCuePoints.geometry.dispose()
      if (this.tendingCuePoints.material instanceof THREE.Material) {
        this.tendingCuePoints.material.dispose()
      }
      this.tendingCuePoints = null
    }
    this.renderer?.dispose()
    this.renderer = null
  }

  private tick = (time: number): void => {
    this.raf = requestAnimationFrame(this.tick)
    const renderer = this.renderer
    if (!renderer) return
    const dt = Math.min(0.05, (time - this.lastT) / 1000 || 0.016)
    this.lastT = time
    if (!this.paused) {
      const keys = motionFromKeys(this.keys)
      const motion = mergeMotion(keys, this.stick)
      const userMoved =
        Math.abs(motion.forward) > 0.05 ||
        Math.abs(motion.strafe) > 0.05 ||
        Math.abs(motion.turn) > 0.05
      if (userMoved) {
        this.guidedStroll = false
        this.glide = null
      }
      if (this.glide) {
        this.glide.elapsed += dt
        const rawT = Math.min(1, this.glide.elapsed / Math.max(0.01, this.glide.duration))
        // Smooth cubic ease-in-out
        const ease = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2
        let dYaw = this.glide.targetYaw - this.glide.startYaw
        while (dYaw > Math.PI) dYaw -= Math.PI * 2
        while (dYaw < -Math.PI) dYaw += Math.PI * 2
        this.player = {
          ...this.player,
          x: this.glide.startX + (this.glide.targetX - this.glide.startX) * ease,
          y: this.glide.startY + (this.glide.targetY - this.glide.startY) * ease,
          z: this.glide.startZ + (this.glide.targetZ - this.glide.startZ) * ease,
          yaw: this.glide.startYaw + dYaw * ease,
          pitch: this.glide.startPitch + (this.glide.targetPitch - this.glide.startPitch) * ease,
          bob: 0,
        }
        if (rawT >= 1) this.glide = null
      } else if (this.guidedStroll && !this.reducedMotion) {
        this.guidedStrollSec += dt
        const pose = guidedStrollPose(this.guidedStrollSec, this.world)
        this.player = {
          ...this.player,
          x: pose.x,
          y: pose.y,
          z: pose.z,
          yaw: pose.yaw,
          pitch: pose.pitch,
          bob: 0,
        }
      } else {
        const voxelSurface =
          this.plantArtStyle === 'pixel-art'
            ? (wx: number, wz: number) => walkCaptureGroundY(wx, wz)
            : undefined
        this.player = stepPlayer(
          this.player,
          {
            forward: motion.forward,
            strafe: motion.strafe,
            yawDelta: this.yawAcc,
            pitchDelta: this.pitchAcc,
            turn: motion.turn,
            sprint: motion.sprint,
          },
          dt,
          this.world,
          this.reducedMotion,
          {
            reduceHeadBob: this.reduceHeadBob,
            surfaceY: voxelSurface,
          },
        )
      }
      this.yawAcc = 0
      this.pitchAcc = 0
      this.applyCamera()
      this.pulseGrowing(time)
      this.swayPlants(time)
      this.updatePlantPresenceAndLod(time)
      this.updateTendingCue(time)
      this.terrain?.tick?.(time, dt)
      this.atmosphere?.tick(time, dt)
      this.vesperPortalLandmark?.tick(time, this.player.x, this.player.z)
      this.updateWateringArcs(time)
      this.driftFireflies(dt)
      const near = findNearestPlant(this.player.x, this.player.z, this.world.plants)
      if (near?.id !== this.nearby?.id) {
        this.nearby = near
        this.hooks.onProximity(near)
      }
      const nearPortal = Boolean(
        this.world.vesperPortal &&
          !isWalkCaptureSession() &&
          Math.hypot(
            this.player.x - this.world.vesperPortal.x,
            this.player.z - this.world.vesperPortal.z,
          ) <= 4.6,
      )
      if (nearPortal !== this.nearVesperPortal) {
        this.nearVesperPortal = nearPortal
        this.hooks.onVesperPortalProximity?.(nearPortal)
      }
      if (time - this.lastGazeCheckAt > 120) {
        this.lastGazeCheckAt = time
        this.updateGazeTarget()
      }
      if (motion.interact && this.interactArmed) {
        if (near) {
          this.interactArmed = false
          this.hooks.onInteract(near)
        } else if (nearPortal && this.hooks.onVesperPortalInteract) {
          this.interactArmed = false
          this.hooks.onVesperPortalInteract()
        } else if (
          this.hooks.onPondInteract &&
          Math.hypot(this.player.x - this.world.pond.x, this.player.z - this.world.pond.z) <= 4.2
        ) {
          this.interactArmed = false
          this.hooks.onPondInteract()
        }
      }
      if (time - this.playerNotifyAt > 80) {
        this.playerNotifyAt = time
        this.hooks.onPlayer(this.player, this.isLocked())
      }
    }
    this.renderFrame()
    this.framesRendered++
    if (this.showDebugOverlay && this.hooks.onPerfStats) {
      this.recordPerfTelemetry(time)
    }
  }

  sceneReady(): boolean {
    return !this.failed && this.framesRendered >= 4
  }

  refreshCanvasSize(): void {
    this.resize()
  }

  private applyCamera(): void {
    const bob = eyeOffset(this.player.bob, this.reducedMotion, this.reduceHeadBob)
    this.camera.position.set(this.player.x, this.player.y + bob, this.player.z)
    this.camera.rotation.order = 'YXZ'
    this.camera.rotation.y = this.player.yaw
    this.camera.rotation.x = this.player.pitch
    this.camera.updateMatrixWorld(true)
    this.camera.updateProjectionMatrix()
  }

  private resize(): void {
    const renderer = this.renderer
    if (!renderer) return
    const parent = this.canvas.parentElement
    const w = Math.max(1, parent?.clientWidth ?? this.canvas.clientWidth)
    const h = Math.max(1, parent?.clientHeight ?? this.canvas.clientHeight)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    if (this.composer) {
      this.composer.setSize(w, h)
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(w, h)
    }
  }

  private rebuildTerrain(): void {
    if (this.terrain) {
      this.scene.remove(this.terrain.root)
      this.terrain.dispose()
    }
    const minecraftMode = this.plantArtStyle === 'pixel-art'
    this.terrain = buildTerrain(
      this.world,
      this.palette,
      this.reducedMotion,
      minecraftMode,
      this.plantArtStyle,
      this.season,
    )
    this.terrain.setWeatherMode?.(this.weatherMode)
    this.scene.add(this.terrain.root)
    if (minecraftMode && this.terrain.surfaceY) {
      setWalkSurfaceHeightSampler(this.terrain.surfaceY)
      applyVoxelPlantNightTint(this.terrain.root, this.palette, this.season)
    } else {
      setWalkSurfaceHeightSampler(null)
    }
  }

  private rebuildPlants(): void {
    this.clearPlants()
    const style = this.plantArtStyle
    for (const plant of this.world.plants) {
      if (this.soloCapturePlantId && plant.id !== this.soloCapturePlantId) continue
      const recipe = plantRecipe(
        plant.variety,
        plant.stage,
        plant.tone,
        this.palette,
        plant.height,
        plant.isHybrid,
      )
      const group = createPlantGroup(plant, recipe, style)
      const closeupBoost = this.walkEarlyCloseupDisplayScale(plant, style)
      if (closeupBoost > 1) {
        group.userData.walkVoxelScale = closeupBoost
        group.scale.setScalar(closeupBoost)
        if (style === 'watercolor') {
          softenWatercolorWalkCloseupTextures(group)
        }
      }
      if (style === 'watercolor' && isWalkCaptureSession()) {
        snapPlantGroupToTerrain(group, walkCaptureGroundY(plant.x, plant.z))
      }
      if (style === 'pixel-art') {
        snapPlantGroupToTerrain(group, walkCaptureGroundY(plant.x, plant.z))
        applyVoxelPlantNightTint(group, this.palette, this.season)
      }
      this.plantsRoot.add(group)
      this.plantGroups.set(plant.id, group)
    }
    this.applyHighlight()
    this.lastLodUpdateAt = 0
  }

  private clearPlants(): void {
    for (const group of this.plantGroups.values()) {
      this.plantsRoot.remove(group)
      disposePlantGroup(group)
    }
    this.plantGroups.clear()
  }

  private applyHighlight(): void {
    const ids = this.highlighted
    for (const [id, group] of this.plantGroups) {
      const dim = ids !== null && !ids.has(id)
      group.traverse((obj: THREE.Object3D) => {
        if (
          obj instanceof THREE.Mesh &&
          (obj.material instanceof THREE.MeshStandardMaterial ||
            obj.material instanceof THREE.MeshLambertMaterial)
        ) {
          obj.material.opacity = dim ? 0.22 : 1
          obj.material.transparent = dim
        }
      })
    }
  }

  private pulseGrowing(time: number): void {
    const s = 1 + Math.sin(time / 280) * 0.06
    for (const [id, group] of this.plantGroups) {
      let scale = this.growing.has(id) && !this.reducedMotion ? s : 1
      if (group.userData.bounceUntil && group.userData.bounceUntil > time) {
        const remain = (group.userData.bounceUntil - time) / 450
        const bounce = Math.sin(remain * Math.PI * 3) * 0.14 * remain
        scale *= 1 + bounce
      }
      const baseScale =
        typeof group.userData.walkVoxelScale === 'number' ? (group.userData.walkVoxelScale as number) : 1
      group.scale.setScalar(baseScale * scale)
    }
  }

  waterPlantAnimation(plant: WorldPlant): void {
    playWaterSfx()
    const from = new THREE.Vector3(this.camera.position.x, this.camera.position.y - 0.2, this.camera.position.z)
    const to = new THREE.Vector3(plant.x, 0.05, plant.z)
    const count = 36
    const positions = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      positions[i * 3] = from.x
      positions[i * 3 + 1] = from.y
      positions[i * 3 + 2] = from.z
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const mat = new THREE.PointsMaterial({
      color: '#7dd3fc',
      map: getSoftHaloTexture(),
      size: 0.24,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const points = new THREE.Points(geo, mat)
    this.scene.add(points)
    this.wateringArcs.push({
      points,
      positions,
      startT: performance.now(),
      duration: 0.55,
      from,
      to,
      plantId: plant.id,
    })

    // Soil mound darkens to moist earth
    const group = this.plantGroups.get(plant.id)
    if (group) {
      group.traverse((obj: THREE.Object3D) => {
        if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.ConeGeometry && obj.position.y <= 0.05) {
          if (obj.material instanceof THREE.MeshStandardMaterial) {
            obj.material.color.set('#160e0a')
            obj.material.roughness = 0.4
          }
        }
      })
    }
  }

  private updateWateringArcs(time: number): void {
    for (let i = this.wateringArcs.length - 1; i >= 0; i--) {
      const arc = this.wateringArcs[i]
      const elapsed = (time - arc.startT) / 1000
      const t = Math.min(1, elapsed / arc.duration)
      const count = arc.positions.length / 3

      for (let p = 0; p < count; p++) {
        const pT = Math.max(0, Math.min(1, t - (p / count) * 0.28))
        const x = arc.from.x + (arc.to.x - arc.from.x) * pT + Math.sin(p * 2.1) * (1 - pT) * 0.18
        const z = arc.from.z + (arc.to.z - arc.from.z) * pT + Math.cos(p * 2.7) * (1 - pT) * 0.18
        const y = arc.from.y + (arc.to.y - arc.from.y) * pT + Math.sin(pT * Math.PI) * 1.35
        arc.positions[p * 3] = x
        arc.positions[p * 3 + 1] = y
        arc.positions[p * 3 + 2] = z
      }
      arc.points.geometry.attributes.position.needsUpdate = true

      if (t >= 1) {
        // Turgor bounce on the plant
        const grp = this.plantGroups.get(arc.plantId)
        if (grp) {
          grp.userData.bounceUntil = time + 450
        }
        // Cleanup arc
        this.scene.remove(arc.points)
        arc.points.geometry.dispose()
        if (arc.points.material instanceof THREE.Material) arc.points.material.dispose()
        this.wateringArcs.splice(i, 1)
      }
    }
  }

  private swayPlants(time: number): void {
    if (this.reducedMotion) return
    const t = time * 0.0016
    for (const group of this.plantGroups.values()) {
      const phase = group.position.x * 0.4 + group.position.z * 0.3
      const swayZ = Math.sin(t * 1.6 + phase) * 0.035
      const swayX = Math.cos(t * 1.2 + phase * 0.8) * 0.025
      group.rotation.z = swayZ
      group.rotation.x = swayX
    }
  }

  private applyLighting(): void {
    if (this.plantArtStyle === 'pixel-art') {
      const p = this.palette
      const star = p.starAlpha ?? 0
      const dusk = star > 0.18 && star < 0.72
      const deepNight = star >= 0.72
      if (!dusk && !deepNight) {
        this.hemi.color.set('#c8e8ff')
        this.hemi.groundColor.set('#6b9a48')
        this.hemi.intensity = 1.12
        this.fill.color.set('#e8f0ff')
        this.fill.intensity = 0.48
        this.sun.color.set('#fff8e8')
        this.sun.intensity = 0.92
        this.sun.position.set(18, 38, -14)
        this.rim.color.set('#ffd8a8')
        this.rim.position.set(-12, 22, 18)
        this.rim.intensity = 0.06
      } else if (dusk) {
        const tw = Math.min(1, (star - 0.18) / 0.5)
        const horizonAmber = new THREE.Color('#ffb86b')
        const skyViolet = new THREE.Color(p.sky[3] ?? p.sky[2] ?? '#9a78c8')
        this.hemi.color.set('#c8e8ff').lerp(skyViolet, 0.55 + tw * 0.25)
        this.hemi.groundColor.set('#6b9a48').lerp(horizonAmber, 0.22 + tw * 0.18)
        this.hemi.intensity = 1.08 + tw * 0.12
        this.fill.color.set('#ffe8c8').lerp(horizonAmber, 0.35 + tw * 0.35)
        this.fill.intensity = 0.52 + tw * 0.22
        this.sun.color.set('#fff0d8').lerp(horizonAmber, 0.5 + tw * 0.35)
        this.sun.intensity = 0.78 + tw * 0.16
        if (p.sun) {
          const u = p.sun.x / 1200 - 0.5
          const v = (470 - p.sun.y) / 400
          this.sun.position.set(u * 38, 10 + v * 22, -16)
        } else {
          this.sun.position.set(8, 16, -16)
        }
        this.rim.color.set('#ffba6a')
        this.rim.position.set(-14, 14, 22)
        this.rim.intensity = 0.48 + tw * 0.42
        const duskSky = skyViolet.clone().lerp(horizonAmber, 0.38 + tw * 0.32)
        this.renderer?.setClearColor(duskSky, 1)
        if (this.scene.fog instanceof THREE.Fog) {
          this.scene.fog.color.copy(duskSky)
          this.scene.fog.near = 22
          this.scene.fog.far = 76
        }
      } else {
        const skyWash = new THREE.Color(p.sky[3] ?? p.sky[2] ?? '#88aacc')
        this.hemi.color.set(p.sky[1] ?? '#88aacc').lerp(skyWash, 0.35)
        const groundColor = new THREE.Color(p.hills[1] ?? p.bank)
        groundColor.lerp(new THREE.Color(p.hills[0] ?? p.silSoft), 0.55 + star * 0.2)
        this.hemi.groundColor.copy(groundColor)
        this.hemi.intensity = 1.02 + star * 0.14
        this.fill.color.set(p.glow ?? '#c8b8e8')
        this.fill.intensity = 0.62 + star * 0.18
        this.sun.color.set(p.sun?.disk ?? p.glow ?? '#fff4d8')
        this.sun.intensity = 0.62 + star * 0.24
        this.rim.intensity = 0.28 + star * 0.2
        if (p.moon) {
          this.sun.position.set((p.moon.x / 1200 - 0.5) * 40, 18, -12)
          this.sun.color.set('#c9d8ea')
        }
      }
      return
    }
    const p = this.palette
    const star = p.starAlpha ?? 0
    const twilight = star > 0.22
    const deepNight = star > 0.45
    const skyWash = new THREE.Color(p.sky[3] ?? p.sky[2] ?? '#88aacc')
    this.hemi.color.set(p.sky[1] ?? '#88aacc').lerp(skyWash, twilight ? 0.35 : 0)
    const groundColor = new THREE.Color(p.hills[1] ?? p.bank)
    if (twilight) {
      groundColor.lerp(new THREE.Color(p.hills[0] ?? p.silSoft), 0.55 + star * 0.2)
    } else {
      groundColor.lerp(new THREE.Color(p.bank), 0.35)
    }
    this.hemi.groundColor.copy(groundColor)
    this.hemi.intensity = deepNight ? 1.05 : twilight ? 1.12 : 0.92
    this.fill.color.set(p.glow ?? p.silSoft)
    if (twilight) this.fill.color.lerp(new THREE.Color(p.sky[4] ?? p.sky[3] ?? p.glow), 0.28)
    const watercolorTwilight = twilight && this.plantArtStyle === 'watercolor'
    this.fill.intensity = deepNight ? 0.62 : watercolorTwilight ? 0.72 : twilight ? 0.58 : 0.24
    if (watercolorTwilight) {
      this.fill.color.lerp(new THREE.Color('#ffd8b0'), 0.35)
    }
    this.sun.color.set(p.sun?.disk ?? p.glow)
    if (watercolorTwilight) {
      this.sun.color.lerp(new THREE.Color('#ffb86b'), 0.4)
    }
    this.sun.intensity = deepNight ? 0.58 : watercolorTwilight ? 1.08 : twilight ? 0.95 : 1.18
    if (p.sun) {
      const u = p.sun.x / 1200 - 0.5
      const v = (470 - p.sun.y) / 400
      this.sun.position.set(u * 55, 8 + v * 36, -18)
      this.rim.position.set(-u * 42, 6 + v * 22, 24)
      this.rim.color.set(p.glow ?? '#ffd9a0')
      this.rim.intensity = watercolorTwilight ? 0.55 + star * 0.32 : twilight ? 0.42 + star * 0.25 : 0.18
    } else if (p.moon) {
      this.sun.position.set((p.moon.x / 1200 - 0.5) * 40, 18, -12)
      this.sun.color.set('#c9d8ea')
      this.rim.position.set(8, 14, 20)
      this.rim.intensity = 0.35
    } else {
      this.sun.position.set(12, 28, -10)
      this.rim.position.set(-10, 18, 22)
      this.rim.intensity = 0.2
    }
    if (this.fireflies) {
      this.fireflies.visible = !this.reducedMotion
      if (this.fireflies.material instanceof THREE.PointsMaterial) {
        this.fireflies.material.color.set(deepNight ? p.fire : (p.glow ?? '#ffdf9e'))
        this.fireflies.material.opacity = deepNight ? 0.85 : 0.45
      }
    }
  }

  private spawnFireflies(): void {
    const count = 72
    const positions = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() * 2 - 1) * 32
      positions[i * 3 + 1] = 0.35 + Math.random() * 2.6
      positions[i * 3 + 2] = (Math.random() * 2 - 1) * 32
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const isNight = (this.palette.starAlpha ?? 0) > 0.45
    const mat = new THREE.PointsMaterial({
      color: isNight ? this.palette.fire : (this.palette.glow ?? '#ffdf9e'),
      size: 0.11,
      transparent: true,
      opacity: isNight ? 0.85 : 0.45,
      depthWrite: false,
    })
    this.fireflies = new THREE.Points(geo, mat)
    this.scene.add(this.fireflies)
  }

  private driftFireflies(dt: number): void {
    if (!this.fireflies || !this.fireflies.visible) return
    this.fireflyShift += dt
    const pos = this.fireflies.geometry.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const y = 0.6 + Math.sin(this.fireflyShift * 0.7 + i) * 0.35 + (i % 5) * 0.15
      pos.setY(i, y)
    }
    pos.needsUpdate = true
  }

  /**
   * 2-tier distance LOD for plant micro-details + proximity emissive presence for unread reflections/gifts.
   * Uses indexed handle arrays from plant-mesh.ts so tick() never traverses full subtrees.
   */
  private updatePlantPresenceAndLod(time: number): void {
    const px = this.player.x
    const pz = this.player.z
    const doLod = time - this.lastLodUpdateAt > 180
    if (doLod) {
      this.lastLodUpdateAt = time
      this.lodDetailCount = 0
    }
    const lodDistSq = 24 * 24
    const proximityRadius = 8.5
    const tSec = time * 0.001

    for (const group of this.plantGroups.values()) {
      const dx = group.position.x - px
      const dz = group.position.z - pz
      const distSq = dx * dx + dz * dz

      if (doLod) {
        const high = distSq <= lodDistSq
        if (high) this.lodDetailCount++
        if (group.userData.lodHigh !== high) {
          group.userData.lodHigh = high
          const details = group.userData.lodDetails as THREE.Object3D[] | undefined
          if (details) {
            for (const detail of details) {
              detail.visible = high
            }
          }
        }
      }

      if (distSq > 110) continue

      const dist = Math.sqrt(distSq)
      const prox = Math.max(0, 1 - dist / proximityRadius)
      const breath = this.reducedMotion ? 0.85 : 0.72 + 0.28 * Math.sin(tSec * 2.1 + group.position.x * 0.4)

      const rings = group.userData.presenceRings as THREE.Mesh[] | undefined
      if (rings && rings.length > 0) {
        for (const ring of rings) {
          const m = ring.material as THREE.MeshStandardMaterial
          const baseOp = (ring.userData.baseOpacity as number | undefined) ?? 0.2
          m.opacity = Math.min(0.75, baseOp + prox * 0.42 * breath)
          m.emissiveIntensity = 0.65 + prox * 0.7 * breath
        }
      }

      const halos = group.userData.presenceHalos as THREE.Sprite[] | undefined
      if (halos && halos.length > 0) {
        for (const halo of halos) {
          const sm = halo.material as THREE.SpriteMaterial
          const baseOp = (halo.userData.baseOpacity as number | undefined) ?? 0.22
          sm.opacity = Math.min(0.78, baseOp + prox * 0.44 * breath)
        }
      }

      if (!this.reducedMotion) {
        const gifts = group.userData.giftGroups as THREE.Group[] | undefined
        if (gifts && gifts.length > 0) {
          for (const gg of gifts) {
            const phase = (gg.userData.giftPhase as number | undefined) ?? 0
            gg.position.y = Math.sin(tSec * 1.9 + phase) * 0.012 * (0.4 + prox * 0.6)
          }
        }
      }
    }
  }

  private initTendingCue(): void {
    const count = 12
    this.tendingCuePositions = new Float32Array(count * 3)
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(this.tendingCuePositions, 3))
    const mat = new THREE.PointsMaterial({
      color: '#fde68a',
      map: getSoftHaloTexture(),
      size: 0.34,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const pts = new THREE.Points(geo, mat)
    pts.frustumCulled = false
    pts.visible = false
    pts.renderOrder = 6
    this.scene.add(pts)
    this.tendingCuePoints = pts
  }

  private updateTendingCue(time: number): void {
    const pts = this.tendingCuePoints
    if (!pts) return
    if (!this.showTendingCue || isWalkCaptureSession()) {
      pts.visible = false
      return
    }
    const care = findNearestCarePlant(this.player.x, this.player.z, this.world.plants)
    if (!care || care.distance < 3.2) {
      pts.visible = false
      return
    }
    pts.visible = true
    const mat = pts.material as THREE.PointsMaterial
    mat.color.set(care.reason === 'gift' ? '#fcd34d' : '#7dd3fc')
    const count = this.tendingCuePositions.length / 3
    const startX = this.player.x
    const startZ = this.player.z
    const dx = care.plant.x - startX
    const dz = care.plant.z - startZ
    const dist = Math.max(0.01, care.distance)
    const maxSpan = Math.min(dist - 0.9, 14)
    const nx = dx / dist
    const nz = dz / dist
    const perpX = -nz
    const perpZ = nx
    const flow = this.reducedMotion ? 0 : (time * 0.00028) % 1
    const isVoxel = this.plantArtStyle === 'pixel-art'

    for (let i = 0; i < count; i++) {
      const frac = ((i / count) + flow) % 1
      const along = 1.55 + frac * Math.max(1.2, maxSpan - 1.55)
      const sway = this.reducedMotion ? 0 : Math.sin(frac * Math.PI * 2 + time * 0.0014) * 0.16
      const wx = startX + nx * along + perpX * sway
      const wz = startZ + nz * along + perpZ * sway
      const baseY = isVoxel ? walkCaptureGroundY(wx, wz) : 0
      const wy = baseY + 0.16 + Math.sin(frac * Math.PI) * 0.14
      this.tendingCuePositions[i * 3] = wx
      this.tendingCuePositions[i * 3 + 1] = wy
      this.tendingCuePositions[i * 3 + 2] = wz
    }
    pts.geometry.attributes.position.needsUpdate = true
  }

  private updateGazeTarget(): void {
    if (!this.hooks.onGazeChange) return
    let next: WalkGazeTarget | null = null

    if (this.nearby) {
      if (this.nearby.hasPendingGift) {
        next = { kind: 'gift', label: `Open gift beside ${this.nearby.title}`, plantId: this.nearby.id }
      } else {
        next = { kind: 'plant', label: this.nearby.title, plantId: this.nearby.id }
      }
    } else if (this.nearVesperPortal) {
      next = { kind: 'vesper', label: 'Enter VESPER Sonic Sanctuary' }
    } else if (
      Math.hypot(this.player.x - this.world.pond.x, this.player.z - this.world.pond.z) <= 4.2
    ) {
      next = { kind: 'pond', label: 'Koi Pond' }
    } else if (this.isLocked()) {
      // Subtle center-screen gaze check when pointer is locked so reticle appears only over interactables
      this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera)
      const hits = this.raycaster.intersectObjects(this.plantsRoot.children, true)
      const firstHit = hits[0]
      if (firstHit && firstHit.distance < 10) {
        let node: THREE.Object3D | null = firstHit.object
        while (node && node !== this.plantsRoot) {
          const memId = node.userData?.memoryId as string | undefined
          if (memId) {
            const wp = this.world.plants.find((p) => p.id === memId)
            if (wp && !wp.isSleepingSeed) {
              next = {
                kind: wp.hasPendingGift ? 'gift' : 'plant',
                label: wp.title,
                plantId: wp.id,
              }
            }
            break
          }
          node = node.parent
        }
      }
    }

    const changed =
      next?.kind !== this.gazeTarget?.kind ||
      next?.plantId !== this.gazeTarget?.plantId ||
      next?.label !== this.gazeTarget?.label
    if (changed) {
      this.gazeTarget = next
      this.hooks.onGazeChange(next)
    }
  }

  private recordPerfTelemetry(time: number): void {
    const renderer = this.renderer
    if (!renderer || !this.hooks.onPerfStats) return
    if (this.perfWindowStart === 0) {
      this.perfWindowStart = time
      this.perfWindowFrames = 0
      return
    }
    this.perfWindowFrames++
    const elapsed = time - this.perfWindowStart
    if (elapsed < 500) return
    const fps = Math.round((this.perfWindowFrames * 1000) / Math.max(1, elapsed))
    this.perfWindowStart = time
    this.perfWindowFrames = 0

    let instancedMeshes = 0
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh && obj.visible) instancedMeshes++
    })

    this.hooks.onPerfStats({
      fps,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      activePlants: this.plantGroups.size,
      lodDetailPlants: this.lodDetailCount,
      instancedMeshes,
      artStyle: this.plantArtStyle,
      season: this.season,
    })
  }
}

function positionNeedsReset(player: PlayerState, world: GardenWorld): boolean {
  return (
    player.x < world.bounds.minX ||
    player.x > world.bounds.maxX ||
    player.z < world.bounds.minZ ||
    player.z > world.bounds.maxZ
  )
}
