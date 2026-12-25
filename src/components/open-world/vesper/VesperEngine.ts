import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import {
  EYE_HEIGHT,
  LOOK_SENSITIVITY,
  PITCH_MAX,
  PITCH_MIN,
  RUN_SPEED,
  TURN_SPEED,
  WALK_SPEED,
} from '@/lib/open-world/constants'
import { isTypingTarget, mergeMotion, motionFromKeys, type Stick } from '@/lib/open-world/input'
import { eyeOffset } from '@/lib/open-world/locomotion'
import type { PlayerState } from '@/lib/open-world/types'
import type { VesperTrack } from '@/lib/vesper/catalog'
import { getVesperPreset, type VesperPresetId } from '@/lib/vesper/presets'
import type { VesperAudioSample } from '@/lib/vesper/audio-engine'
import { VesperPresetStage } from './VesperPresetStage'
import { getSoftHaloTexture } from '../atmosphere'

export type VesperProximityTarget =
  | { kind: 'track'; track: VesperTrack }
  | { kind: 'radio' }
  | { kind: 'return' }
  | null

export interface VesperTrackNodeLayout {
  track: VesperTrack
  x: number
  z: number
  yaw: number
}

export interface VesperEngineHooks {
  onPlayer: (player: PlayerState, locked: boolean) => void
  onProximity: (target: VesperProximityTarget) => void
  onSelectTrack: (track: VesperTrack) => void
  onToggleRadio: () => void
  onReturnToGarden: () => void
  sampleAudio: (nowSec: number) => VesperAudioSample
}

export const VESPER_ARENA_RADIUS = 33.5
export const VESPER_MONOLITH_RING_RADIUS = 16.5
export const VESPER_RETURN_GATE_POS = { x: 0, z: 26.5 }

/**
 * Compute deterministic amphitheater coordinates for all VESPER tracks
 * around the central Radio Spire, keeping a south entrance corridor open
 * toward the Return to Garden archway.
 */
export function computeVesperTrackLayout(tracks: readonly VesperTrack[]): VesperTrackNodeLayout[] {
  const n = Math.max(1, tracks.length)
  // Arc from -142 deg to +142 deg centered around north (-Z)
  const startAngle = -Math.PI * 0.78
  const endAngle = Math.PI * 0.78
  return tracks.map((track, idx) => {
    const t = n === 1 ? 0.5 : idx / (n - 1)
    const ang = startAngle + (endAngle - startAngle) * t
    const x = Math.sin(ang) * VESPER_MONOLITH_RING_RADIUS
    const z = -Math.cos(ang) * VESPER_MONOLITH_RING_RADIUS
    const yaw = Math.atan2(-x, -z)
    return { track, x, z, yaw }
  })
}

function createFallbackCoverTexture(track: VesperTrack): THREE.CanvasTexture {
  const preset = getVesperPreset(track.preset)
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')
  if (ctx) {
    const [r, g, b] = preset.bg
    ctx.fillStyle = `rgb(${r},${g},${b})`
    ctx.fillRect(0, 0, 512, 512)
    const grd = ctx.createRadialGradient(256, 230, 18, 256, 256, 260)
    grd.addColorStop(0, preset.palette[0])
    grd.addColorStop(0.55, preset.palette[1] ?? preset.palette[0])
    grd.addColorStop(1, 'rgba(6,6,12,0.92)')
    ctx.globalAlpha = 0.65
    ctx.fillStyle = grd
    ctx.fillRect(0, 0, 512, 512)
    ctx.globalAlpha = 1
    ctx.strokeStyle = preset.palette[0]
    ctx.lineWidth = 4
    ctx.strokeRect(20, 20, 472, 472)
    ctx.fillStyle = '#eef3ff'
    ctx.font = 'bold 26px ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.fillText(String(track.number).padStart(2, '0'), 44, 72)
    ctx.font = 'bold 34px "Space Grotesk", system-ui, sans-serif'
    ctx.fillText(track.title.slice(0, 20), 44, 392)
    ctx.fillStyle = preset.palette[2] ?? '#c6a0ff'
    ctx.font = '500 20px ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.fillText(`${track.bpm} BPM · ${preset.label.toUpperCase()}`, 44, 440)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function createNameplateTexture(track: VesperTrack): THREE.CanvasTexture {
  const preset = getVesperPreset(track.preset)
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 128
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = 'rgba(7,8,16,0.88)'
    ctx.fillRect(0, 0, 512, 128)
    ctx.strokeStyle = preset.palette[0]
    ctx.lineWidth = 3
    ctx.strokeRect(4, 4, 504, 120)
    ctx.fillStyle = preset.palette[0]
    ctx.font = 'bold 20px ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.fillText(`${String(track.number).padStart(2, '0')} · ${track.bpm} BPM · ${track.duration}`, 22, 42)
    ctx.fillStyle = '#f5f7ff'
    ctx.font = 'bold 30px "Space Grotesk", system-ui, sans-serif'
    ctx.fillText(track.title, 22, 92)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

interface MonolithActor {
  layout: VesperTrackNodeLayout
  group: THREE.Group
  frameGroup: THREE.Group
  rimMat: THREE.MeshBasicMaterial
  auraMat: THREE.MeshBasicMaterial
  coverMat: THREE.MeshBasicMaterial
}

/**
 * Dedicated Three.js 3D walkthrough engine for VESPER's Sonic Sanctuary.
 */
export class VesperEngine {
  failed = false
  readonly trackLayouts: readonly VesperTrackNodeLayout[]
  private renderer: THREE.WebGLRenderer | null = null
  private composer: EffectComposer | null = null
  private bloomPass: UnrealBloomPass | null = null
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(68, 1, 0.08, 220)
  private readonly raycaster = new THREE.Raycaster()
  private readonly stage: VesperPresetStage
  private readonly floorMat: THREE.ShaderMaterial
  private readonly monoliths: MonolithActor[] = []
  private readonly monolithRoot = new THREE.Group()
  private readonly radioGroup = new THREE.Group()
  private readonly radioRings: THREE.Mesh[] = []
  private readonly radioCoreMat: THREE.MeshStandardMaterial
  private readonly returnGroup = new THREE.Group()
  private readonly returnVeilMat: THREE.ShaderMaterial
  private readonly conduitGeo: THREE.BufferGeometry
  private readonly conduitMat: THREE.LineBasicMaterial
  private readonly conduitLine: THREE.Line
  private readonly disposables: { dispose: () => void }[] = []

  private player: PlayerState = {
    x: 0,
    y: EYE_HEIGHT,
    z: 21.5,
    yaw: 0,
    pitch: 0.04,
    bob: 0,
  }
  private readonly keys = new Set<string>()
  private stick: Stick | null = null
  private yawAcc = 0
  private pitchAcc = 0
  private activeTrackId: string | null = null
  private activeBpm = 120
  private isRadio = false
  private nearby: VesperProximityTarget = null
  private interactArmed = true
  private glide: {
    startX: number
    startZ: number
    startYaw: number
    startPitch: number
    targetX: number
    targetZ: number
    targetYaw: number
    targetPitch: number
    elapsed: number
    duration: number
  } | null = null

  private raf = 0
  private lastT = 0
  private dtAvg = 16
  private slowFrames = 0
  private quality = 1
  private playerNotifyAt = 0
  private readonly canvas: HTMLCanvasElement
  private readonly hooks: VesperEngineHooks
  private readonly reducedMotion: boolean
  private resizeObserver: ResizeObserver | null = null

  private readonly onKeyDown: (e: KeyboardEvent) => void
  private readonly onKeyUp: (e: KeyboardEvent) => void
  private readonly onMouseMove: (e: MouseEvent) => void
  private readonly onPointerLockChange: () => void
  private readonly onResize: () => void

  constructor(
    canvas: HTMLCanvasElement,
    tracks: readonly VesperTrack[],
    opts: { reducedMotion: boolean; hooks: VesperEngineHooks },
  ) {
    this.canvas = canvas
    this.hooks = opts.hooks
    this.reducedMotion = opts.reducedMotion
    this.trackLayouts = computeVesperTrackLayout(tracks)
    this.stage = new VesperPresetStage(opts.reducedMotion)

    // Placeholder materials initialized before WebGL try-block
    this.floorMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBass: { value: 0 },
        uPrimary: { value: new THREE.Color('#8ab4ff') },
        uSecondary: { value: new THREE.Color('#c6a0ff') },
        uBg: { value: new THREE.Color('#07080e') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uBass;
        uniform vec3 uPrimary;
        uniform vec3 uSecondary;
        uniform vec3 uBg;
        varying vec3 vWorldPos;
        void main() {
          float r = length(vWorldPos.xz);
          float angle = atan(vWorldPos.z, vWorldPos.x);
          float ringFreq = abs(fract(r * 0.25 - uTime * 0.08) - 0.5);
          float ringLine = smoothstep(0.035, 0.0, ringFreq);
          float spokeLine = smoothstep(0.03, 0.0, abs(fract(angle * 3.18309) - 0.5));
          float pulse = exp(-abs(r - mod(uTime * 7.5, 34.0)) * 0.85) * (0.25 + uBass * 0.85);
          float fade = smoothstep(38.0, 10.0, r);
          vec3 col = uBg * 0.9;
          col += uPrimary * ringLine * 0.22 * fade;
          col += uSecondary * spokeLine * 0.1 * fade;
          col += mix(uPrimary, uSecondary, 0.5) * pulse * 0.45 * fade;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
    this.radioCoreMat = new THREE.MeshStandardMaterial({
      color: '#c6a0ff',
      emissive: '#8ab4ff',
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.75,
    })
    this.returnVeilMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          float mask = smoothstep(1.0, 0.65, r);
          float w = sin(r * 10.0 - uTime * 2.0) * 0.5 + 0.5;
          vec3 col = mix(vec3(0.32, 0.82, 0.56), vec3(0.95, 0.84, 0.48), w * 0.55);
          gl_FragColor = vec4(col, mask * (0.32 + w * 0.28));
        }
      `,
    })
    this.conduitGeo = new THREE.BufferGeometry()
    this.conduitGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(24 * 3), 3),
    )
    this.conduitMat = new THREE.LineBasicMaterial({
      color: '#8ab4ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    this.conduitLine = new THREE.Line(this.conduitGeo, this.conduitMat)

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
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
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setClearColor('#07080e', 1)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.08

    this.scene.fog = new THREE.FogExp2('#07080e', 0.017)

    const hemi = new THREE.HemisphereLight('#8ab4ff', '#120d22', 0.85)
    const amb = new THREE.AmbientLight('#1a1630', 0.45)
    this.scene.add(hemi, amb, this.stage.root, this.monolithRoot, this.radioGroup, this.returnGroup, this.conduitLine)
    this.disposables.push(this.floorMat, this.radioCoreMat, this.returnVeilMat, this.conduitGeo, this.conduitMat)

    this.buildPavilionFloor()
    this.buildRadioSpire()
    this.buildTrackMonoliths()
    this.buildReturnGate()
    this.initPostProcessing()
    this.applyCamera()
    this.resize()

    this.onKeyDown = (e) => {
      if (isTypingTarget(e.target)) return
      this.keys.add(e.code)
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyE'].includes(e.code)) {
        e.preventDefault()
      }
    }
    this.onKeyUp = (e) => {
      this.keys.delete(e.code)
      if (e.code === 'KeyE' || e.code === 'Enter') this.interactArmed = true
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

  private track<T extends { dispose: () => void }>(obj: T): T {
    this.disposables.push(obj)
    return obj
  }

  private initPostProcessing(): void {
    if (!this.renderer) return
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth)
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight)
    const composer = new EffectComposer(this.renderer)
    composer.addPass(new RenderPass(this.scene, this.camera))
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      this.reducedMotion ? 0.28 : 0.62,
      0.55,
      0.42,
    )
    composer.addPass(bloom)
    composer.addPass(new OutputPass())
    this.composer = composer
    this.bloomPass = bloom
  }

  private buildPavilionFloor(): void {
    const floorGeo = this.track(new THREE.CircleGeometry(40, 72))
    const floor = new THREE.Mesh(floorGeo, this.floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.position.y = 0
    this.scene.add(floor)

    // Outer observatory perimeter ring & slim architectural columns
    const rimGeo = this.track(new THREE.TorusGeometry(35.2, 0.14, 10, 96))
    const rimMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#8ab4ff',
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    )
    const rim = new THREE.Mesh(rimGeo, rimMat)
    rim.rotation.x = Math.PI / 2
    rim.position.y = 0.08
    this.scene.add(rim)

    const colGeo = this.track(new THREE.BoxGeometry(0.45, 9.5, 0.45))
    const colMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#141524', roughness: 0.55, metalness: 0.5 }),
    )
    const colCount = 16
    const cols = new THREE.InstancedMesh(colGeo, colMat, colCount)
    const dummy = new THREE.Object3D()
    for (let i = 0; i < colCount; i++) {
      const a = (i / colCount) * Math.PI * 2
      dummy.position.set(Math.cos(a) * 35.2, 4.75, Math.sin(a) * 35.2)
      dummy.rotation.set(0, -a, 0)
      dummy.updateMatrix()
      cols.setMatrixAt(i, dummy.matrix)
    }
    cols.instanceMatrix.needsUpdate = true
    this.scene.add(cols)
  }

  private buildRadioSpire(): void {
    this.radioGroup.name = 'vesper-radio-spire'
    this.radioGroup.userData.vesperRadio = true

    const daisMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#18162a', roughness: 0.45, metalness: 0.55 }),
    )
    const daisGeo = this.track(new THREE.CylinderGeometry(2.8, 3.3, 0.45, 16))
    const dais = new THREE.Mesh(daisGeo, daisMat)
    dais.position.y = 0.225
    dais.userData.vesperRadio = true
    this.radioGroup.add(dais)

    const obeliskGeo = this.track(new THREE.OctahedronGeometry(1.15, 0))
    obeliskGeo.scale(0.85, 2.5, 0.85)
    const obelisk = new THREE.Mesh(obeliskGeo, this.radioCoreMat)
    obelisk.position.y = 3.8
    obelisk.userData.vesperRadio = true
    this.radioGroup.add(obelisk)

    const ringConfigs = [
      { r: 2.1, tube: 0.045, y: 3.8, color: '#8ab4ff' },
      { r: 2.7, tube: 0.038, y: 3.8, color: '#c6a0ff' },
      { r: 3.3, tube: 0.03, y: 3.8, color: '#7ee0c8' },
    ]
    for (const cfg of ringConfigs) {
      const rg = this.track(new THREE.TorusGeometry(cfg.r, cfg.tube, 10, 48))
      const rm = this.track(
        new THREE.MeshBasicMaterial({
          color: cfg.color,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      )
      const mesh = new THREE.Mesh(rg, rm)
      mesh.position.y = cfg.y
      mesh.userData.vesperRadio = true
      this.radioGroup.add(mesh)
      this.radioRings.push(mesh)
    }

    // Soft sky-beacon column
    const beamGeo = this.track(new THREE.CylinderGeometry(0.18, 0.65, 28, 16, 1, true))
    const beamMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#8ab4ff',
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    )
    const beam = new THREE.Mesh(beamGeo, beamMat)
    beam.position.y = 14.5
    this.radioGroup.add(beam)
  }

  private buildTrackMonoliths(): void {
    const loader = new THREE.TextureLoader()
    loader.setCrossOrigin('anonymous')

    const baseGeo = this.track(new THREE.CylinderGeometry(1.15, 1.32, 0.34, 8))
    const baseMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#161726', roughness: 0.52, metalness: 0.45 }),
    )
    const slabGeo = this.track(new THREE.BoxGeometry(2.1, 2.1, 0.14))
    const slabMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#0e101c', roughness: 0.38, metalness: 0.62 }),
    )
    const coverGeo = this.track(new THREE.PlaneGeometry(1.88, 1.88))
    const rimGeo = this.track(new THREE.PlaneGeometry(2.04, 2.04))
    const labelGeo = this.track(new THREE.PlaneGeometry(2.05, 0.52))
    const auraGeo = this.track(new THREE.RingGeometry(1.3, 1.56, 36))

    for (const layout of this.trackLayouts) {
      const preset = getVesperPreset(layout.track.preset)
      const group = new THREE.Group()
      group.position.set(layout.x, 0, layout.z)
      group.rotation.y = layout.yaw
      group.userData.vesperTrackId = layout.track.id

      const plinth = new THREE.Mesh(baseGeo, baseMat)
      plinth.position.y = 0.17
      plinth.userData.vesperTrackId = layout.track.id
      group.add(plinth)

      const auraMat = this.track(
        new THREE.MeshBasicMaterial({
          color: preset.palette[0],
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      )
      const aura = new THREE.Mesh(auraGeo, auraMat)
      aura.rotation.x = -Math.PI / 2
      aura.position.y = 0.03
      group.add(aura)

      const frameGroup = new THREE.Group()
      frameGroup.position.y = 2.05
      group.add(frameGroup)

      const slab = new THREE.Mesh(slabGeo, slabMat)
      slab.userData.vesperTrackId = layout.track.id
      frameGroup.add(slab)

      const rimMat = this.track(
        new THREE.MeshBasicMaterial({
          color: preset.palette[0],
          transparent: true,
          opacity: 0.62,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      )
      const rim = new THREE.Mesh(rimGeo, rimMat)
      rim.position.z = 0.075
      frameGroup.add(rim)

      const fallbackTex = this.track(createFallbackCoverTexture(layout.track))
      const coverMat = this.track(
        new THREE.MeshBasicMaterial({
          map: fallbackTex,
        }),
      )
      const coverMesh = new THREE.Mesh(coverGeo, coverMat)
      coverMesh.position.z = 0.085
      coverMesh.userData.vesperTrackId = layout.track.id
      frameGroup.add(coverMesh)

      // Attempt live CORS texture load from VESPER Vercel host
      loader.load(
        layout.track.cover,
        (loadedTex) => {
          loadedTex.colorSpace = THREE.SRGBColorSpace
          this.disposables.push(loadedTex)
          coverMat.map = loadedTex
          coverMat.needsUpdate = true
        },
        undefined,
        () => {
          // Keep clean procedural cover fallback if offline
        },
      )

      const labelTex = this.track(createNameplateTexture(layout.track))
      const labelMat = this.track(
        new THREE.MeshBasicMaterial({
          map: labelTex,
          transparent: true,
        }),
      )
      const label = new THREE.Mesh(labelGeo, labelMat)
      label.position.set(0, -1.42, 0.09)
      label.userData.vesperTrackId = layout.track.id
      frameGroup.add(label)

      this.monolithRoot.add(group)
      this.monoliths.push({
        layout,
        group,
        frameGroup,
        rimMat,
        auraMat,
        coverMat,
      })
    }
  }

  private buildReturnGate(): void {
    this.returnGroup.name = 'vesper-return-gate'
    this.returnGroup.position.set(VESPER_RETURN_GATE_POS.x, 0, VESPER_RETURN_GATE_POS.z)
    this.returnGroup.rotation.y = Math.PI
    this.returnGroup.userData.vesperReturn = true

    const stoneMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#2b392e', roughness: 0.85, metalness: 0.12 }),
    )
    const goldMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#a7f3d0',
        emissive: '#34d399',
        emissiveIntensity: 0.9,
        roughness: 0.35,
      }),
    )

    const pillarGeo = this.track(new THREE.CylinderGeometry(0.24, 0.3, 3.6, 10))
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(pillarGeo, stoneMat)
      p.position.set(side * 1.45, 1.8, 0)
      p.userData.vesperReturn = true
      this.returnGroup.add(p)
    }

    const archGeo = this.track(new THREE.TorusGeometry(1.45, 0.22, 10, 32, Math.PI))
    const arch = new THREE.Mesh(archGeo, stoneMat)
    arch.position.set(0, 3.55, 0)
    arch.userData.vesperReturn = true
    this.returnGroup.add(arch)

    const trimGeo = this.track(new THREE.TorusGeometry(1.26, 0.05, 8, 32, Math.PI))
    const trim = new THREE.Mesh(trimGeo, goldMat)
    trim.position.set(0, 3.55, 0)
    this.returnGroup.add(trim)

    const veilGeo = this.track(new THREE.CircleGeometry(1.25, 32))
    const veil = new THREE.Mesh(veilGeo, this.returnVeilMat)
    veil.position.set(0, 2.3, 0)
    veil.scale.set(1, 1.5, 1)
    veil.userData.vesperReturn = true
    this.returnGroup.add(veil)

    const halo = new THREE.Sprite(
      this.track(
        new THREE.SpriteMaterial({
          map: getSoftHaloTexture(),
          color: '#6ee7b7',
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
    )
    halo.position.set(0, 2.6, 0.2)
    halo.scale.set(5.5, 5.5, 1)
    this.returnGroup.add(halo)

    const returnLight = new THREE.PointLight('#6ee7b7', 1.7, 14, 1.7)
    returnLight.position.set(0, 2.5, 0.6)
    this.returnGroup.add(returnLight)
  }

  setActiveTrack(track: VesperTrack | null, isRadio: boolean, presetOverride?: VesperPresetId | null): void {
    this.activeTrackId = track?.id ?? null
    this.activeBpm = track?.bpm ?? 120
    this.isRadio = isRadio
    const nextPreset: VesperPresetId = presetOverride ?? track?.preset ?? 'vesper'
    this.stage.setPreset(nextPreset)
  }

  setVisualIntensity(intensity: number): void {
    this.stage.setIntensity(intensity)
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

  setStick(stick: Stick | null): void {
    this.stick = stick
  }

  addLook(dx: number, dy: number): void {
    this.yawAcc -= dx * LOOK_SENSITIVITY * 1.15
    this.pitchAcc -= dy * LOOK_SENSITIVITY * 1.15
  }

  glideToTrack(trackId: string): void {
    const found = this.trackLayouts.find((l) => l.track.id === trackId)
    if (!found) return
    const distFromCenter = Math.max(4, VESPER_MONOLITH_RING_RADIUS - 4.2)
    const ang = Math.atan2(found.x, -found.z)
    const tx = Math.sin(ang) * distFromCenter
    const tz = -Math.cos(ang) * distFromCenter
    const yaw = Math.atan2(tx - found.x, tz - found.z)
    this.startGlide(tx, tz, yaw, 0.04)
  }

  glideToRadio(): void {
    this.startGlide(0, 6.2, 0, 0.06)
  }

  glideToReturnGate(): void {
    this.startGlide(0, 21.8, Math.PI, 0.02)
  }

  private startGlide(targetX: number, targetZ: number, targetYaw: number, targetPitch: number): void {
    if (this.reducedMotion) {
      this.glide = null
      this.player = { ...this.player, x: targetX, z: targetZ, yaw: targetYaw, pitch: targetPitch, bob: 0 }
      this.applyCamera()
      return
    }
    this.glide = {
      startX: this.player.x,
      startZ: this.player.z,
      startYaw: this.player.yaw,
      startPitch: this.player.pitch,
      targetX,
      targetZ,
      targetYaw,
      targetPitch,
      elapsed: 0,
      duration: 1.15,
    }
  }

  handleCanvasClick(clientX: number, clientY: number): void {
    if (this.failed) return
    const rect = this.canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera)

    const trackHits = this.raycaster.intersectObjects(this.monolithRoot.children, true)
    if (trackHits.length > 0 && trackHits[0].distance < 26) {
      let node: THREE.Object3D | null = trackHits[0].object
      while (node && node !== this.monolithRoot) {
        const id = node.userData?.vesperTrackId as string | undefined
        if (id) {
          const found = this.trackLayouts.find((l) => l.track.id === id)
          if (found) {
            this.hooks.onSelectTrack(found.track)
            return
          }
        }
        node = node.parent
      }
    }

    const radioHits = this.raycaster.intersectObjects(this.radioGroup.children, true)
    if (radioHits.length > 0 && radioHits[0].distance < 22) {
      this.hooks.onToggleRadio()
      return
    }

    const returnHits = this.raycaster.intersectObjects(this.returnGroup.children, true)
    if (returnHits.length > 0 && returnHits[0].distance < 22) {
      this.hooks.onReturnToGarden()
    }
  }

  private stepLocomotion(dt: number, motion: ReturnType<typeof mergeMotion>): void {
    const yaw = this.player.yaw + this.yawAcc + motion.turn * TURN_SPEED * dt
    const pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, this.player.pitch + this.pitchAcc))
    const mag = Math.hypot(motion.forward, motion.strafe)
    const scale = mag > 1 ? 1 / mag : 1
    const speed = (motion.sprint ? RUN_SPEED : WALK_SPEED) * (this.reducedMotion ? 0.72 : 1)
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    const dx = (motion.forward * -sin + motion.strafe * cos) * scale * speed * dt
    const dz = (motion.forward * -cos + motion.strafe * -sin) * scale * speed * dt

    const isBlocked = (x: number, z: number): boolean => {
      if (Math.hypot(x, z) > VESPER_ARENA_RADIUS) return true
      if (Math.hypot(x, z) < 3.45) return true // central Radio Spire plinth
      for (const m of this.trackLayouts) {
        if (Math.hypot(x - m.x, z - m.z) < 1.75) return true
      }
      return false
    }

    let x = this.player.x
    let z = this.player.z
    if (!isBlocked(x + dx, z)) x += dx
    if (!isBlocked(x, z + dz)) z += dz

    const moving = mag > 0.08 && (x !== this.player.x || z !== this.player.z)
    const bob =
      this.reducedMotion || !moving
        ? this.player.bob * Math.exp(-8 * dt)
        : this.player.bob + dt * speed * 1.35

    this.player = { x, y: EYE_HEIGHT, z, yaw, pitch, bob }
  }

  private computeProximity(): VesperProximityTarget {
    if (
      Math.hypot(this.player.x - VESPER_RETURN_GATE_POS.x, this.player.z - VESPER_RETURN_GATE_POS.z) <=
      4.4
    ) {
      return { kind: 'return' }
    }
    if (Math.hypot(this.player.x, this.player.z) <= 5.2) {
      return { kind: 'radio' }
    }
    let best: VesperTrack | null = null
    let bestD = 4.6
    for (const l of this.trackLayouts) {
      const d = Math.hypot(this.player.x - l.x, this.player.z - l.z)
      if (d < bestD) {
        bestD = d
        best = l.track
      }
    }
    return best ? { kind: 'track', track: best } : null
  }

  private sameProximity(a: VesperProximityTarget, b: VesperProximityTarget): boolean {
    if (a === b) return true
    if (!a || !b || a.kind !== b.kind) return false
    if (a.kind === 'track' && b.kind === 'track') return a.track.id === b.track.id
    return true
  }

  private tick = (nowMs: number): void => {
    this.raf = requestAnimationFrame(this.tick)
    const renderer = this.renderer
    if (!renderer) return

    const rawDtMs = this.lastT ? nowMs - this.lastT : 16
    this.lastT = nowMs
    const dt = Math.min(0.05, Math.max(0.001, rawDtMs / 1000))
    const timeSec = nowMs * 0.001

    // Adaptive DPR throttling to hold smooth FPS on mobile/integrated GPUs
    this.dtAvg = this.dtAvg * 0.95 + Math.min(50, rawDtMs) * 0.05
    if (this.dtAvg > 25 && this.quality > 0.65) {
      this.slowFrames += 1
      if (this.slowFrames > 90) {
        this.quality = Math.max(0.65, this.quality - 0.15)
        this.slowFrames = 0
        this.dtAvg = 16
        this.resize()
      }
    } else {
      this.slowFrames = 0
    }

    const keys = motionFromKeys(this.keys)
    const motion = mergeMotion(keys, this.stick)
    if (Math.abs(motion.forward) > 0.05 || Math.abs(motion.strafe) > 0.05) {
      this.glide = null
    }

    if (this.glide) {
      this.glide.elapsed += dt
      const rawT = Math.min(1, this.glide.elapsed / this.glide.duration)
      const ease = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2
      let dYaw = this.glide.targetYaw - this.glide.startYaw
      while (dYaw > Math.PI) dYaw -= Math.PI * 2
      while (dYaw < -Math.PI) dYaw += Math.PI * 2
      this.player = {
        ...this.player,
        x: this.glide.startX + (this.glide.targetX - this.glide.startX) * ease,
        z: this.glide.startZ + (this.glide.targetZ - this.glide.startZ) * ease,
        yaw: this.glide.startYaw + dYaw * ease,
        pitch: this.glide.startPitch + (this.glide.targetPitch - this.glide.startPitch) * ease,
        bob: 0,
      }
      if (rawT >= 1) this.glide = null
    } else {
      this.stepLocomotion(dt, motion)
    }

    this.yawAcc = 0
    this.pitchAcc = 0
    this.applyCamera()

    const audio = this.hooks.sampleAudio(timeSec)
    this.stage.update(dt, timeSec, audio, this.player.x, this.player.z, this.activeBpm)
    const pal = this.stage.getPaletteColors()

    // Sync scene fog, floor shader, bloom, and Return Gate
    renderer.setClearColor(pal.bg, 1)
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(pal.bg)
    }
    this.floorMat.uniforms.uTime.value = this.reducedMotion ? 0 : timeSec
    this.floorMat.uniforms.uBass.value = audio.bass
    this.floorMat.uniforms.uPrimary.value.copy(pal.primary)
    this.floorMat.uniforms.uSecondary.value.copy(pal.secondary)
    this.floorMat.uniforms.uBg.value.copy(pal.bg)
    this.returnVeilMat.uniforms.uTime.value = this.reducedMotion ? 0 : timeSec

    if (this.bloomPass) {
      const baseStrength = this.reducedMotion ? 0.25 : 0.55
      this.bloomPass.strength = baseStrength + audio.bass * 0.42 + pal.strobe * 0.45
    }

    // Animate central Radio Spire
    this.radioCoreMat.color.copy(pal.secondary)
    this.radioCoreMat.emissive.copy(pal.primary)
    this.radioCoreMat.emissiveIntensity = 1.1 + audio.bass * 2.2 + (this.isRadio ? 0.6 : 0)
    if (!this.reducedMotion) {
      this.radioRings[0].rotation.x = timeSec * 0.55
      this.radioRings[0].rotation.y = timeSec * 0.35
      this.radioRings[1].rotation.y = -timeSec * 0.72
      this.radioRings[1].rotation.z = timeSec * 0.42
      this.radioRings[2].rotation.x = Math.sin(timeSec * 0.8) * 0.6
      this.radioRings[2].rotation.z = -timeSec * 0.48
    }

    // Animate track monoliths & active track energy conduit beam
    let activeActor: MonolithActor | null = null
    for (const m of this.monoliths) {
      const isActive = m.layout.track.id === this.activeTrackId
      if (isActive) activeActor = m
      const dist = Math.hypot(this.player.x - m.layout.x, this.player.z - m.layout.z)
      const prox = Math.max(0, Math.min(1, 1 - (dist - 3.5) / 10))
      const floatY =
        2.05 +
        (isActive ? 0.38 + audio.bass * 0.35 : prox * 0.16) +
        (this.reducedMotion ? 0 : Math.sin(timeSec * 1.4 + m.layout.track.number) * 0.08)
      m.frameGroup.position.y = floatY
      m.frameGroup.scale.setScalar(isActive ? 1.08 + audio.bass * 0.08 : 1 + prox * 0.04)
      m.rimMat.opacity = isActive ? 0.95 : 0.45 + prox * 0.4
      m.auraMat.opacity = isActive ? 0.85 + audio.bass * 0.15 : 0.25 + prox * 0.38
    }

    if (activeActor) {
      const attr = this.conduitGeo.getAttribute('position') as THREE.BufferAttribute
      const sx = activeActor.layout.x
      const sy = activeActor.frameGroup.position.y + 0.9
      const sz = activeActor.layout.z
      for (let i = 0; i < 24; i++) {
        const f = i / 23
        const arch = Math.sin(f * Math.PI) * (3.2 + audio.bass * 2.2)
        const wave = Math.sin(f * Math.PI * 4 + timeSec * 6) * audio.mid * 0.45 * Math.sin(f * Math.PI)
        attr.setXYZ(i, sx * (1 - f) + wave, sy * (1 - f) + 3.8 * f + arch, sz * (1 - f))
      }
      attr.needsUpdate = true
      this.conduitMat.color.copy(pal.primary)
      this.conduitMat.opacity = 0.72 + audio.bass * 0.28
    } else {
      this.conduitMat.opacity = 0
    }

    // Proximity & interact (`E`)
    const near = this.computeProximity()
    if (!this.sameProximity(near, this.nearby)) {
      this.nearby = near
      this.hooks.onProximity(near)
    }
    if (motion.interact && this.interactArmed && near) {
      this.interactArmed = false
      if (near.kind === 'track') this.hooks.onSelectTrack(near.track)
      else if (near.kind === 'radio') this.hooks.onToggleRadio()
      else if (near.kind === 'return') this.hooks.onReturnToGarden()
    }

    if (nowMs - this.playerNotifyAt > 80) {
      this.playerNotifyAt = nowMs
      this.hooks.onPlayer(this.player, this.isLocked())
    }

    if (this.composer) this.composer.render()
    else renderer.render(this.scene, this.camera)
  }

  private applyCamera(): void {
    const bob = eyeOffset(this.player.bob, this.reducedMotion)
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
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2) * this.quality)
    renderer.setPixelRatio(dpr)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    this.composer?.setSize(w, h)
    this.bloomPass?.resolution.set(w, h)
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
    this.stage.dispose()
    for (const d of this.disposables) d.dispose()
    this.disposables.length = 0
    this.bloomPass?.dispose()
    this.composer?.dispose()
    this.bloomPass = null
    this.composer = null
    this.renderer?.dispose()
    this.renderer = null
  }
}
