import * as THREE from 'three'
import { gardenRng } from '@/lib/garden/prng'
import type { ScenePalette } from '@/lib/garden/palettes'
import type { GardenWorld } from '@/lib/open-world/types'
import {
  celestialDirections,
  createSoftGlowParticleMaterial,
  createSunbeamMaterial,
} from './shaders'

let cachedHaloTex: THREE.CanvasTexture | null = null

/** Reusable soft circular radial-glow sprite texture for lanterns, flames, and aura halos. */
export function getSoftHaloTexture(): THREE.CanvasTexture {
  if (cachedHaloTex) return cachedHaloTex
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'rgba(255, 252, 238, 1)')
    g.addColorStop(0.18, 'rgba(255, 236, 185, 0.82)')
    g.addColorStop(0.45, 'rgba(255, 200, 120, 0.28)')
    g.addColorStop(0.75, 'rgba(255, 170, 90, 0.06)')
    g.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
  }
  cachedHaloTex = new THREE.CanvasTexture(c)
  cachedHaloTex.colorSpace = THREE.SRGBColorSpace
  return cachedHaloTex
}

export function createGlowHaloSprite(
  color: string | THREE.Color,
  scale: number,
  opacity = 0.72,
): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: getSoftHaloTexture(),
    color: new THREE.Color(color),
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  })
  const sprite = new THREE.Sprite(mat)
  sprite.scale.set(scale, scale, 1)
  return sprite
}

interface ButterflyActor {
  group: THREE.Group
  leftWing: THREE.Mesh
  rightWing: THREE.Mesh
  cx: number
  cz: number
  baseY: number
  rx: number
  rz: number
  speed: number
  phase: number
  flapSpeed: number
}

interface BirdActor {
  group: THREE.Group
  leftWing: THREE.Mesh
  rightWing: THREE.Mesh
  radius: number
  height: number
  speed: number
  phase: number
}

interface PetalParticle {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  rotX: number
  rotY: number
  rotZ: number
  spin: number
  scale: number
}

export class GardenAtmosphereLayer {
  readonly root = new THREE.Group()
  private disposables: { dispose: () => void }[] = []

  // Soft bokeh fireflies & golden pollen
  private fireflyPoints: THREE.Points | null = null
  private fireflyMat: THREE.ShaderMaterial | null = null
  private fireflyBase: Float32Array = new Float32Array(0)

  private pollenPoints: THREE.Points | null = null
  private pollenMat: THREE.ShaderMaterial | null = null
  private pollenBase: Float32Array = new Float32Array(0)

  // Drifting cherry-blossom / seasonal petals
  private petalMesh: THREE.InstancedMesh | null = null
  private petalMat: THREE.MeshStandardMaterial | null = null
  private petals: PetalParticle[] = []
  private petalDummy = new THREE.Object3D()

  // Fluttering 3D butterflies
  private butterflies: ButterflyActor[] = []
  private butterflyGroup = new THREE.Group()

  // Distant soaring sky birds
  private birds: BirdActor[] = []
  private birdGroup = new THREE.Group()

  // Volumetric sunbeam shafts
  private sunbeams: THREE.Mesh[] = []
  private sunbeamMat: THREE.ShaderMaterial | null = null

  // Pond mist wisps
  private mistSprites: { sprite: THREE.Sprite; angle: number; radius: number; speed: number; baseY: number }[] = []
  private mistMats: THREE.SpriteMaterial[] = []

  private reducedMotion: boolean
  private world: GardenWorld

  constructor(
    scene: THREE.Scene,
    world: GardenWorld,
    palette: ScenePalette,
    reducedMotion: boolean,
  ) {
    this.root.name = 'garden-atmosphere'
    this.world = world
    this.reducedMotion = reducedMotion

    this.buildFireflies(palette)
    this.buildPollen(palette)
    this.buildSakuraPetals(palette)
    this.buildButterflies(palette)
    this.buildBirds(palette)
    this.buildSunbeams(palette)
    this.buildPondMist(palette)

    this.setPalette(palette)
    scene.add(this.root)
  }

  private track<T extends { dispose: () => void }>(obj: T): T {
    this.disposables.push(obj)
    return obj
  }

  private buildFireflies(palette: ScenePalette): void {
    const count = 135
    const positions = new Float32Array(count * 3)
    const phases = new Float32Array(count)
    const scales = new Float32Array(count)
    this.fireflyBase = new Float32Array(count * 3)
    const rng = gardenRng(8821)

    for (let i = 0; i < count; i++) {
      let x: number
      let z: number
      if (i < 42) {
        // Cluster gracefully around pond & shoreline
        const a = rng() * Math.PI * 2
        const r = this.world.pond.radius * (0.4 + rng() * 1.35)
        x = this.world.pond.x + Math.cos(a) * r
        z = this.world.pond.z + Math.sin(a) * r
      } else if (i < 74) {
        // Cluster around the Sanctuary Circle & entry path
        const scCenter = this.world.sanctuaryCircle ?? { x: 0, z: -25, radius: 7 }
        const a = rng() * Math.PI * 2
        const r = rng() * 8.5
        x = (i % 2 === 0 ? scCenter.x : (rng() - 0.5) * 10) + Math.cos(a) * r * 0.6
        z = i % 2 === 0 ? scCenter.z + Math.sin(a) * r : 8 + rng() * 26
      } else {
        x = (rng() * 2 - 1) * 34
        z = (rng() * 2 - 1) * 34
      }
      const y = 0.45 + rng() * 3.2
      positions[i * 3] = x
      positions[i * 3 + 1] = y
      positions[i * 3 + 2] = z
      this.fireflyBase[i * 3] = x
      this.fireflyBase[i * 3 + 1] = y
      this.fireflyBase[i * 3 + 2] = z
      phases[i] = rng()
      scales[i] = 0.65 + rng() * 1.1
    }

    const geo = this.track(new THREE.BufferGeometry())
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))
    geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1))

    this.fireflyMat = this.track(
      createSoftGlowParticleMaterial(palette.fire ?? '#ffd76a', {
        size: 38.0,
        opacity: 0.92,
        pulseSpeed: 2.1,
      }),
    )
    this.fireflyPoints = new THREE.Points(geo, this.fireflyMat)
    this.fireflyPoints.frustumCulled = false
    this.root.add(this.fireflyPoints)
  }

  private buildPollen(palette: ScenePalette): void {
    const count = 160
    const positions = new Float32Array(count * 3)
    const phases = new Float32Array(count)
    const scales = new Float32Array(count)
    this.pollenBase = new Float32Array(count * 3)
    const rng = gardenRng(4419)

    for (let i = 0; i < count; i++) {
      const x = (rng() * 2 - 1) * 32
      const y = 0.5 + rng() * 6.5
      const z = (rng() * 2 - 1) * 34
      positions[i * 3] = x
      positions[i * 3 + 1] = y
      positions[i * 3 + 2] = z
      this.pollenBase[i * 3] = x
      this.pollenBase[i * 3 + 1] = y
      this.pollenBase[i * 3 + 2] = z
      phases[i] = rng()
      scales[i] = 0.45 + rng() * 0.75
    }

    const geo = this.track(new THREE.BufferGeometry())
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))
    geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1))

    this.pollenMat = this.track(
      createSoftGlowParticleMaterial(palette.glow ?? '#fff3c4', {
        size: 18.0,
        opacity: 0.48,
        pulseSpeed: 1.1,
      }),
    )
    this.pollenPoints = new THREE.Points(geo, this.pollenMat)
    this.pollenPoints.frustumCulled = false
    this.root.add(this.pollenPoints)
  }

  private buildSakuraPetals(palette: ScenePalette): void {
    const count = 95
    const shape = new THREE.Shape()
    shape.moveTo(0, -0.05)
    shape.bezierCurveTo(0.045, -0.02, 0.05, 0.035, 0, 0.065)
    shape.bezierCurveTo(-0.05, 0.035, -0.045, -0.02, 0, -0.05)
    const petalGeo = this.track(new THREE.ShapeGeometry(shape, 5))

    this.petalMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#ffd6e7',
        emissive: '#f9a8d4',
        emissiveIntensity: 0.25,
        roughness: 0.55,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
      }),
    )

    const mesh = new THREE.InstancedMesh(petalGeo, this.petalMat, count)
    mesh.frustumCulled = false
    const rng = gardenRng(7321)
    const sc = this.world.sanctuaryCircle ?? { x: 0, z: -25, radius: 7 }

    for (let i = 0; i < count; i++) {
      const nearSakura = i < 55
      const x = nearSakura ? sc.x + (rng() - 0.5) * 18 : (rng() - 0.5) * 44
      const z = nearSakura ? sc.z - 5 + (rng() - 0.5) * 18 : (rng() - 0.5) * 48
      const y = 0.4 + rng() * 8.5
      this.petals.push({
        x,
        y,
        z,
        vx: 0.22 + rng() * 0.32,
        vy: -(0.22 + rng() * 0.25),
        vz: (rng() - 0.5) * 0.24,
        rotX: rng() * Math.PI * 2,
        rotY: rng() * Math.PI * 2,
        rotZ: rng() * Math.PI * 2,
        spin: 0.9 + rng() * 1.4,
        scale: 0.75 + rng() * 0.85,
      })
      this.petalDummy.position.set(x, y, z)
      this.petalDummy.rotation.set(this.petals[i].rotX, this.petals[i].rotY, this.petals[i].rotZ)
      this.petalDummy.scale.setScalar(this.petals[i].scale)
      this.petalDummy.updateMatrix()
      mesh.setMatrixAt(i, this.petalDummy.matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
    this.petalMesh = mesh
    this.root.add(mesh)
    this.updatePetalColors(palette)
  }

  private updatePetalColors(palette: ScenePalette): void {
    if (!this.petalMat) return
    if ((palette.snowAlpha ?? 0) > 0.35) {
      this.petalMat.color.set('#f4f9ff')
      this.petalMat.emissive.set('#dbeafe')
      this.petalMat.emissiveIntensity = 0.35
    } else if ((palette.leafAlpha ?? 0) > 0.65 && (palette.petalAlpha ?? 0) < 0.2) {
      this.petalMat.color.set('#f59e0b')
      this.petalMat.emissive.set('#d97706')
      this.petalMat.emissiveIntensity = 0.22
    } else {
      this.petalMat.color.set('#ffd6e8')
      this.petalMat.emissive.set('#f472b6')
      this.petalMat.emissiveIntensity = 0.24
    }
  }

  private buildButterflies(palette: ScenePalette): void {
    const wingShape = new THREE.Shape()
    wingShape.moveTo(0, 0)
    wingShape.bezierCurveTo(0.06, 0.08, 0.14, 0.06, 0.12, -0.01)
    wingShape.bezierCurveTo(0.11, -0.06, 0.05, -0.08, 0, -0.02)
    const wingGeo = this.track(new THREE.ShapeGeometry(wingShape, 6))

    const paletteColors = [
      palette.accent ?? '#f59e0b',
      '#fde047',
      '#f9a8d4',
      '#93c5fd',
      '#fff1c1',
    ]
    const rng = gardenRng(5190)

    for (let i = 0; i < 12; i++) {
      const col = paletteColors[i % paletteColors.length]
      const wingMat = this.track(
        new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.32,
          roughness: 0.45,
          side: THREE.DoubleSide,
        }),
      )
      const group = new THREE.Group()
      const rightWing = new THREE.Mesh(wingGeo, wingMat)
      const leftWing = new THREE.Mesh(wingGeo, wingMat)
      leftWing.scale.x = -1
      group.add(leftWing, rightWing)
      group.scale.setScalar(0.85 + rng() * 0.45)

      const cx = (rng() - 0.5) * 26
      const cz = -12 + rng() * 38
      const baseY = 0.9 + rng() * 1.4
      group.position.set(cx, baseY, cz)
      this.butterflyGroup.add(group)
      this.butterflies.push({
        group,
        leftWing,
        rightWing,
        cx,
        cz,
        baseY,
        rx: 1.8 + rng() * 3.2,
        rz: 1.8 + rng() * 3.2,
        speed: 0.45 + rng() * 0.45,
        phase: rng() * Math.PI * 2,
        flapSpeed: 9 + rng() * 5,
      })
    }
    this.root.add(this.butterflyGroup)
  }

  private buildBirds(palette: ScenePalette): void {
    const wingGeo = this.track(new THREE.PlaneGeometry(0.62, 0.16))
    wingGeo.translate(0.31, 0, 0)
    const birdMat = this.track(
      new THREE.MeshBasicMaterial({
        color: palette.birds ?? '#1f2937',
        side: THREE.DoubleSide,
      }),
    )
    const rng = gardenRng(9931)
    for (let i = 0; i < 7; i++) {
      const group = new THREE.Group()
      const rightWing = new THREE.Mesh(wingGeo, birdMat)
      const leftWing = new THREE.Mesh(wingGeo, birdMat)
      leftWing.scale.x = -1
      group.add(leftWing, rightWing)
      const radius = 24 + rng() * 22
      const height = 22 + rng() * 14
      this.birdGroup.add(group)
      this.birds.push({
        group,
        leftWing,
        rightWing,
        radius,
        height,
        speed: 0.11 + rng() * 0.06,
        phase: rng() * Math.PI * 2,
      })
    }
    this.root.add(this.birdGroup)
  }

  private buildSunbeams(palette: ScenePalette): void {
    this.sunbeamMat = this.track(createSunbeamMaterial(palette))
    const beamGeo = this.track(new THREE.CylinderGeometry(1.1, 3.8, 28, 12, 1, true))
    const placements = [
      { x: -7, z: 16 },
      { x: 6, z: 8 },
      { x: -2, z: -6 },
      { x: 9, z: -15 },
      { x: -11, z: -18 },
    ]
    for (const p of placements) {
      const mesh = new THREE.Mesh(beamGeo, this.sunbeamMat)
      mesh.position.set(p.x, 12, p.z)
      mesh.rotation.z = -0.26
      mesh.rotation.x = 0.18
      mesh.renderOrder = 4
      this.root.add(mesh)
      this.sunbeams.push(mesh)
    }
  }

  private buildPondMist(palette: ScenePalette): void {
    const tex = getSoftHaloTexture()
    for (let i = 0; i < 6; i++) {
      const mat = this.track(
        new THREE.SpriteMaterial({
          map: tex,
          color: new THREE.Color(palette.glow ?? '#e0f2fe'),
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      )
      const sp = new THREE.Sprite(mat)
      const ang = (i / 6) * Math.PI * 2
      const r = this.world.pond.radius * (0.28 + (i % 3) * 0.22)
      const baseY = 0.28 + (i % 2) * 0.14
      sp.position.set(
        this.world.pond.x + Math.cos(ang) * r,
        baseY,
        this.world.pond.z + Math.sin(ang) * r,
      )
      sp.scale.set(4.6 + (i % 3) * 1.2, 1.35, 1)
      this.root.add(sp)
      this.mistMats.push(mat)
      this.mistSprites.push({ sprite: sp, angle: ang, radius: r, speed: 0.08 + i * 0.015, baseY })
    }
  }

  setPalette(palette: ScenePalette): void {
    const star = palette.starAlpha ?? 0
    const { sunDir, sunIntensity } = celestialDirections(palette)
    const twilight = star > 0.16 && star < 0.72
    const deepNight = star >= 0.62

    if (this.fireflyMat) {
      const ffColor = deepNight
        ? (palette.fire ?? '#bfe3ff')
        : twilight
          ? '#ffd76a'
          : (palette.glow ?? '#ffe8a0')
      ;(this.fireflyMat.uniforms.uColor.value as THREE.Color).set(ffColor)
      this.fireflyMat.uniforms.uOpacity.value = deepNight ? 1.0 : twilight ? 0.92 : 0.32
      this.fireflyMat.uniforms.uSize.value = deepNight ? 46.0 : twilight ? 42.0 : 24.0
    }

    if (this.pollenMat) {
      ;(this.pollenMat.uniforms.uColor.value as THREE.Color).set(
        deepNight ? '#cde6ff' : (palette.rim ?? palette.glow ?? '#fff3c4'),
      )
      this.pollenMat.uniforms.uOpacity.value = deepNight ? 0.26 : twilight ? 0.52 : 0.45
    }

    if (this.sunbeamMat) {
      ;(this.sunbeamMat.uniforms.uColor.value as THREE.Color).set(
        palette.sun?.glow ?? palette.glow ?? '#ffd9a0',
      )
      // Golden hour & dawn get soft poetic god-rays; midday stays crystal-clear
      const goldenBoost = twilight ? 1.25 : 0.42
      const opacity = sunIntensity * 0.058 * goldenBoost
      this.sunbeamMat.uniforms.uOpacity.value = opacity
      const beamTiltZ = -sunDir.x * 0.45
      const beamTiltX = -sunDir.z * 0.24
      for (const b of this.sunbeams) {
        b.visible = opacity > 0.008
        b.rotation.z = beamTiltZ
        b.rotation.x = beamTiltX
      }
    }

    const mistAlpha = Math.max(palette.mistAlpha ?? 0, twilight ? 0.55 : deepNight ? 0.42 : 0.16)
    for (const m of this.mistMats) {
      m.color.set(deepNight ? '#93c5fd' : twilight ? (palette.glow ?? '#ffd9b0') : '#f0f9ff')
      m.opacity = 0.15 * mistAlpha
    }

    this.butterflyGroup.visible = (palette.buttAlpha ?? (1 - star)) > 0.15 && !deepNight
    this.birdGroup.visible = (palette.birdAlpha ?? (1 - star)) > 0.15
    this.updatePetalColors(palette)
  }

  tick(timeMs: number, dt: number): void {
    const t = timeMs * 0.001
    if (this.fireflyMat) this.fireflyMat.uniforms.uTime.value = t
    if (this.pollenMat) this.pollenMat.uniforms.uTime.value = t
    if (this.sunbeamMat) this.sunbeamMat.uniforms.uTime.value = t

    if (this.reducedMotion) return

    // Organic 3D wandering fireflies
    if (this.fireflyPoints) {
      const pos = this.fireflyPoints.geometry.getAttribute('position') as THREE.BufferAttribute
      const count = pos.count
      for (let i = 0; i < count; i++) {
        const bx = this.fireflyBase[i * 3]
        const by = this.fireflyBase[i * 3 + 1]
        const bz = this.fireflyBase[i * 3 + 2]
        const f = i * 0.73
        pos.setXYZ(
          i,
          bx + Math.sin(t * 0.55 + f) * 0.85 + Math.cos(t * 0.28 + f * 1.4) * 0.45,
          Math.max(0.28, by + Math.sin(t * 0.85 + f * 1.2) * 0.42),
          bz + Math.cos(t * 0.5 + f * 0.9) * 0.85,
        )
      }
      pos.needsUpdate = true
    }

    // Gentle upward-drifting golden pollen motes
    if (this.pollenPoints) {
      const pos = this.pollenPoints.geometry.getAttribute('position') as THREE.BufferAttribute
      const count = pos.count
      for (let i = 0; i < count; i++) {
        const bx = this.pollenBase[i * 3]
        const by = this.pollenBase[i * 3 + 1]
        const bz = this.pollenBase[i * 3 + 2]
        const y = ((by + t * 0.14 + i * 0.07) % 6.5) + 0.35
        pos.setXYZ(i, bx + Math.sin(t * 0.3 + i) * 0.6, y, bz + Math.cos(t * 0.25 + i) * 0.6)
      }
      pos.needsUpdate = true
    }

    // Fluttering sakura petals / seasonal leaves
    if (this.petalMesh) {
      const sc = this.world.sanctuaryCircle ?? { x: 0, z: -25, radius: 7 }
      for (let i = 0; i < this.petals.length; i++) {
        const p = this.petals[i]
        p.x += (p.vx + Math.sin(t * 1.2 + i) * 0.18) * dt
        p.y += p.vy * dt
        p.z += (p.vz + Math.cos(t * 0.9 + i) * 0.16) * dt
        p.rotX += p.spin * dt
        p.rotY += p.spin * 0.7 * dt
        p.rotZ += p.spin * 0.5 * dt
        if (p.y < 0.06) {
          p.y = 6.2 + (i % 5) * 0.7
          if (i < 55) {
            p.x = sc.x + Math.sin(i * 2.4 + t) * 7.5
            p.z = sc.z - 5 + Math.cos(i * 1.7 + t) * 7.5
          } else {
            p.x = ((p.x + 22) % 44) - 22
            p.z = ((p.z + 24) % 48) - 24
          }
        }
        this.petalDummy.position.set(p.x, p.y, p.z)
        this.petalDummy.rotation.set(p.rotX, p.rotY, p.rotZ)
        this.petalDummy.scale.setScalar(p.scale)
        this.petalDummy.updateMatrix()
        this.petalMesh.setMatrixAt(i, this.petalDummy.matrix)
      }
      this.petalMesh.instanceMatrix.needsUpdate = true
    }

    // Butterflies gliding & flapping
    if (this.butterflyGroup.visible) {
      for (const b of this.butterflies) {
        const ang = t * b.speed + b.phase
        const nx = b.cx + Math.cos(ang) * b.rx
        const nz = b.cz + Math.sin(ang * 1.3) * b.rz
        const ny = b.baseY + Math.sin(t * 2.2 + b.phase) * 0.35
        const dx = nx - b.group.position.x
        const dz = nz - b.group.position.z
        b.group.position.set(nx, ny, nz)
        if (Math.hypot(dx, dz) > 0.0001) {
          b.group.rotation.y = Math.atan2(dx, dz)
        }
        const flap = Math.sin(t * b.flapSpeed + b.phase) * 0.95
        b.leftWing.rotation.z = flap
        b.rightWing.rotation.z = -flap
      }
    }

    // Distant soaring birds
    if (this.birdGroup.visible) {
      for (const bd of this.birds) {
        const ang = t * bd.speed + bd.phase
        const x = Math.cos(ang) * bd.radius
        const z = Math.sin(ang) * bd.radius - 8
        const y = bd.height + Math.sin(ang * 2.0) * 1.4
        bd.group.position.set(x, y, z)
        bd.group.rotation.y = -ang
        const flap = Math.sin(t * 3.8 + bd.phase * 4) * 0.42
        bd.leftWing.rotation.z = flap
        bd.rightWing.rotation.z = -flap
      }
    }

    // Drifting pond mist
    for (const m of this.mistSprites) {
      const a = m.angle + t * m.speed
      m.sprite.position.set(
        this.world.pond.x + Math.cos(a) * m.radius,
        m.baseY + Math.sin(t * 0.6 + m.angle) * 0.08,
        this.world.pond.z + Math.sin(a) * m.radius,
      )
    }
  }

  dispose(): void {
    this.root.parent?.remove(this.root)
    for (const d of this.disposables) {
      d.dispose()
    }
    this.disposables = []
  }
}

/**
 * Smooth cinematic guided stroll spline sweeping from the rose pergola entrance,
 * past the glowing memory flowerbeds, around the reflective pond & candle boats,
 * and into the Sanctuary Circle beneath the Grandfather Sakura.
 */
export function guidedStrollPose(
  elapsedSec: number,
  world: GardenWorld,
): { x: number; y: number; z: number; yaw: number; pitch: number } {
  const waypoints = [
    new THREE.Vector3(0.4, 1.72, 34.5),
    new THREE.Vector3(1.2, 1.72, 23.0),
    new THREE.Vector3(4.5, 1.78, 12.0),
    new THREE.Vector3(7.2, 1.82, 1.5),
    new THREE.Vector3(6.8, 1.76, -8.5),
    new THREE.Vector3(2.2, 1.78, -16.5),
    new THREE.Vector3(-4.2, 1.85, -22.5),
    new THREE.Vector3(-7.4, 1.8, -12.0),
    new THREE.Vector3(-7.0, 1.76, 1.0),
    new THREE.Vector3(-3.5, 1.72, 18.0),
  ]
  const curve = new THREE.CatmullRomCurve3(waypoints, true, 'catmullrom', 0.5)
  const loopDuration = 68 // calm, unhurried 68-second sanctuary stroll
  const u = ((elapsedSec / loopDuration) % 1 + 1) % 1
  const lookAheadU = (u + 0.045) % 1
  const pos = curve.getPointAt(u)
  const ahead = curve.getPointAt(lookAheadU)

  // Gently bias gaze toward the pond or sanctuary centerpiece when nearby for poetic framing
  const pondPos = new THREE.Vector3(world.pond.x, 0.9, world.pond.z)
  const scCenter = world.sanctuaryCircle ?? { x: 0, z: -25, radius: 7 }
  const scPos = new THREE.Vector3(scCenter.x, 2.2, scCenter.z - 3.0)
  const pondDist = pos.distanceTo(pondPos)
  const scDist = pos.distanceTo(scPos)
  const lookTarget = ahead.clone()
  if (pondDist < 13) {
    const w = (1 - pondDist / 13) * 0.52
    lookTarget.lerp(pondPos, w)
  } else if (scDist < 14) {
    const w = (1 - scDist / 14) * 0.45
    lookTarget.lerp(scPos, w)
  }

  const dx = lookTarget.x - pos.x
  const dy = lookTarget.y - pos.y
  const dz = lookTarget.z - pos.z
  const horiz = Math.max(0.001, Math.hypot(dx, dz))
  const yaw = Math.atan2(-dx, -dz)
  const pitch = THREE.MathUtils.clamp(Math.atan2(dy, horiz), -0.32, 0.25)

  return {
    x: pos.x,
    y: pos.y + Math.sin(elapsedSec * 1.4) * 0.025,
    z: pos.z,
    yaw,
    pitch,
  }
}
