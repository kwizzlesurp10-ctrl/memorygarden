import * as THREE from 'three'
import { getVesperPreset, type VesperPreset, type VesperPresetId } from '@/lib/vesper/presets'
import type { VesperAudioSample } from '@/lib/vesper/audio-engine'
import { getSoftHaloTexture } from '../atmosphere'

const TAU = Math.PI * 2
const rand = (a: number, b: number) => a + Math.random() * (b - a)
const smoothstep = (x: number) => x * x * (3 - 2 * x)
const GLYPHS = '01<>/{}[]=+*#$%&ABCDEF0123456789'

interface PresetLayerHandle {
  preset: VesperPreset
  group: THREE.Group
  update: (
    dt: number,
    timeSec: number,
    weight: number,
    audio: VesperAudioSample,
    playerX: number,
    playerZ: number,
    bpm: number,
  ) => void
  dispose: () => void
}

function createCodeGlyphTexture(palette: readonly string[]): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0)'
    ctx.clearRect(0, 0, 512, 512)
    const cols = 24
    const rows = 24
    const cw = 512 / cols
    const ch = 512 / rows
    ctx.font = 'bold 16px ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (let x = 0; x < cols; x++) {
      const colAlpha = 0.25 + ((x * 7) % 10) * 0.07
      for (let y = 0; y < rows; y++) {
        if ((x * 13 + y * 5) % 4 === 0) continue
        const head = y % 9 === 0
        ctx.fillStyle = head ? palette[2] ?? '#c8ffe4' : palette[0] ?? '#3dff9a'
        ctx.globalAlpha = head ? 0.95 : colAlpha * (0.4 + ((rows - y) / rows) * 0.6)
        const chGlyph = GLYPHS[(x * 19 + y * 11) % GLYPHS.length]
        ctx.fillText(chGlyph, (x + 0.5) * cw, (y + 0.5) * ch)
      }
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Translates all 11 VESPER visual presets into distinct, audio-reactive 3D Three.js
 * spatial layers with smooth 2.4s crossfades, dynamic sky/fog tinting, and bloom drive.
 */
export class VesperPresetStage {
  readonly root = new THREE.Group()
  private readonly disposables: { dispose: () => void }[] = []
  private readonly skyMat: THREE.ShaderMaterial
  private readonly accentLightA: THREE.PointLight
  private readonly accentLightB: THREE.PointLight
  private readonly reducedMotion: boolean
  private readonly dummy = new THREE.Object3D()

  private curId: VesperPresetId = 'vesper'
  private prevId: VesperPresetId | null = null
  private mix = 1
  private intensity = 1
  private strobeFlash = 0
  private readonly layers = new Map<VesperPresetId, PresetLayerHandle>()

  private readonly curBg = new THREE.Color('#07080e')
  private readonly curPrimary = new THREE.Color('#8ab4ff')
  private readonly curSecondary = new THREE.Color('#c6a0ff')
  private readonly curTertiary = new THREE.Color('#7ee0c8')

  constructor(reducedMotion: boolean) {
    this.reducedMotion = reducedMotion
    this.root.name = 'vesper-preset-stage'

    // Nocturnal reactive sky dome
    const skyGeo = new THREE.SphereGeometry(110, 32, 20)
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uBg: { value: this.curBg.clone() },
        uPrimary: { value: this.curPrimary.clone() },
        uSecondary: { value: this.curSecondary.clone() },
        uTime: { value: 0 },
        uEnergy: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uBg;
        uniform vec3 uPrimary;
        uniform vec3 uSecondary;
        uniform float uTime;
        uniform float uEnergy;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
          float horizon = exp(-abs(vDir.y) * 5.2);
          float aurora = sin(vDir.x * 5.0 + uTime * 0.35) * cos(vDir.z * 4.0 - uTime * 0.25) * 0.5 + 0.5;
          vec3 col = mix(uBg * 0.65, uBg * 1.45, smoothstep(0.0, 0.7, h));
          col += uPrimary * horizon * (0.14 + uEnergy * 0.16);
          col += uSecondary * smoothstep(0.55, 0.95, h) * aurora * (0.08 + uEnergy * 0.12);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
    const skyMesh = new THREE.Mesh(skyGeo, this.skyMat)
    this.root.add(skyMesh)
    this.disposables.push(skyGeo, this.skyMat)

    // Orbiting dynamic accent lights
    this.accentLightA = new THREE.PointLight('#8ab4ff', 2.6, 56, 1.5)
    this.accentLightA.position.set(16, 11, -12)
    this.accentLightB = new THREE.PointLight('#c6a0ff', 2.4, 56, 1.5)
    this.accentLightB.position.set(-16, 10, 12)
    this.root.add(this.accentLightA, this.accentLightB)

    this.ensureLayer('vesper')
  }

  setIntensity(value: number): void {
    this.intensity = Math.max(0.25, Math.min(1.25, value))
  }

  setPreset(id: VesperPresetId): void {
    if (id === this.curId) return
    this.prevId = this.mix < 0.5 && this.prevId ? this.prevId : this.curId
    this.curId = id
    this.mix = 0
    this.ensureLayer(id)
    for (const [key, layer] of this.layers) {
      if (key !== this.prevId && key !== this.curId) {
        this.root.remove(layer.group)
        layer.dispose()
        this.layers.delete(key)
      }
    }
  }

  getPaletteColors(): {
    bg: THREE.Color
    primary: THREE.Color
    secondary: THREE.Color
    tertiary: THREE.Color
    strobe: number
  } {
    return {
      bg: this.curBg,
      primary: this.curPrimary,
      secondary: this.curSecondary,
      tertiary: this.curTertiary,
      strobe: this.strobeFlash,
    }
  }

  update(
    dt: number,
    timeSec: number,
    audio: VesperAudioSample,
    playerX: number,
    playerZ: number,
    bpm: number,
  ): void {
    const fadeDur = this.reducedMotion ? 1.2 : 2.4
    this.mix = Math.min(1, this.mix + dt / fadeDur)
    const e = smoothstep(this.mix)

    const pc = getVesperPreset(this.curId)
    const pp = this.prevId ? getVesperPreset(this.prevId) : null

    const bgTarget = new THREE.Color(pc.bg[0] / 255, pc.bg[1] / 255, pc.bg[2] / 255)
    const primTarget = new THREE.Color(pc.palette[0])
    const secTarget = new THREE.Color(pc.palette[1] ?? pc.palette[0])
    const tertTarget = new THREE.Color(pc.palette[2] ?? pc.palette[0])

    if (pp && this.mix < 1) {
      const bgPrev = new THREE.Color(pp.bg[0] / 255, pp.bg[1] / 255, pp.bg[2] / 255)
      this.curBg.copy(bgPrev).lerp(bgTarget, e)
      this.curPrimary.set(pp.palette[0]).lerp(primTarget, e)
      this.curSecondary.set(pp.palette[1] ?? pp.palette[0]).lerp(secTarget, e)
      this.curTertiary.set(pp.palette[2] ?? pp.palette[0]).lerp(tertTarget, e)
    } else {
      this.curBg.copy(bgTarget)
      this.curPrimary.copy(primTarget)
      this.curSecondary.copy(secTarget)
      this.curTertiary.copy(tertTarget)
    }

    this.skyMat.uniforms.uBg.value.copy(this.curBg)
    this.skyMat.uniforms.uPrimary.value.copy(this.curPrimary)
    this.skyMat.uniforms.uSecondary.value.copy(this.curSecondary)
    this.skyMat.uniforms.uTime.value = this.reducedMotion ? 0 : timeSec
    this.skyMat.uniforms.uEnergy.value = audio.level * this.intensity

    // Orbiting accent lights react to bass & mids
    const orbit = this.reducedMotion ? 0.4 : timeSec * 0.25
    this.accentLightA.position.set(Math.cos(orbit) * 18, 10 + audio.bass * 4, Math.sin(orbit) * 18)
    this.accentLightA.color.copy(this.curPrimary)
    this.accentLightA.intensity = (2.1 + audio.bass * 3.0) * this.intensity
    this.accentLightB.position.set(
      Math.cos(orbit + Math.PI) * 18,
      9 + audio.mid * 3.5,
      Math.sin(orbit + Math.PI) * 18,
    )
    this.accentLightB.color.copy(this.curSecondary)
    this.accentLightB.intensity = (1.9 + audio.mid * 2.5) * this.intensity

    if (this.strobeFlash > 0) {
      this.strobeFlash = Math.max(0, this.strobeFlash - dt * 4.5)
    }

    if (pp && this.prevId && this.mix < 1) {
      const prevLayer = this.layers.get(this.prevId)
      if (prevLayer) {
        prevLayer.update(
          dt * prevLayer.preset.speed,
          timeSec,
          (1 - e) * this.intensity,
          audio,
          playerX,
          playerZ,
          bpm,
        )
      }
    }

    const curLayer = this.ensureLayer(this.curId)
    curLayer.update(
      dt * curLayer.preset.speed,
      timeSec,
      e * this.intensity,
      audio,
      playerX,
      playerZ,
      bpm,
    )

    if (this.mix >= 1 && this.prevId) {
      const old = this.layers.get(this.prevId)
      if (old) {
        this.root.remove(old.group)
        old.dispose()
        this.layers.delete(this.prevId)
      }
      this.prevId = null
    }
  }

  private ensureLayer(id: VesperPresetId): PresetLayerHandle {
    const existing = this.layers.get(id)
    if (existing) return existing
    const preset = getVesperPreset(id)
    const built = this.buildModeLayer(preset)
    this.root.add(built.group)
    this.layers.set(id, built)
    return built
  }

  private buildModeLayer(preset: VesperPreset): PresetLayerHandle {
    switch (preset.mode) {
      case 'drift':
        return this.buildDriftLayer(preset)
      case 'breath':
        return this.buildBreathLayer(preset)
      case 'pulse':
        return this.buildPulseLayer(preset)
      case 'smolder':
        return this.buildSmolderLayer(preset)
      case 'rain':
        return this.buildRainLayer(preset)
      case 'stutter':
        return this.buildStutterLayer(preset)
      case 'bloom':
        return this.buildBloomLayer(preset)
      case 'static':
        return this.buildStaticLayer(preset)
      case 'code':
        return this.buildCodeLayer(preset)
      case 'fade':
        return this.buildFadeLayer(preset)
      case 'signal':
        return this.buildSignalLayer(preset)
    }
  }

  // 1. DRIFT (`vesper`): Luminous drifting polyhedra + soft bokeh orbs repelled by player
  private buildDriftLayer(preset: VesperPreset): PresetLayerHandle {
    const group = new THREE.Group()
    const count = this.reducedMotion ? 48 : 108
    const geo = new THREE.OctahedronGeometry(0.28, 0)
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const inst = new THREE.InstancedMesh(geo, mat, count)
    const col = new THREE.Color()
    const particles = Array.from({ length: count }, (_, i) => {
      const a = rand(0, TAU)
      const r = rand(4, 31)
      col.set(preset.palette[i % preset.palette.length])
      inst.setColorAt(i, col)
      return {
        x: Math.cos(a) * r,
        y: rand(0.6, 18),
        z: Math.sin(a) * r,
        vy: rand(0.35, 1.15),
        vx: rand(-0.2, 0.2),
        vz: rand(-0.2, 0.2),
        rot: rand(0, TAU),
        vr: rand(-0.7, 0.7),
        s: rand(0.55, 1.6),
      }
    })
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true
    group.add(inst)

    // Bokeh dust points
    const pCount = this.reducedMotion ? 60 : 160
    const pPos = new Float32Array(pCount * 3)
    for (let i = 0; i < pCount; i++) {
      const a = rand(0, TAU)
      const r = rand(3, 33)
      pPos[i * 3] = Math.cos(a) * r
      pPos[i * 3 + 1] = rand(0.5, 20)
      pPos[i * 3 + 2] = Math.sin(a) * r
    }
    const pGeo = new THREE.BufferGeometry()
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3))
    const pMat = new THREE.PointsMaterial({
      color: preset.palette[1],
      map: getSoftHaloTexture(),
      size: 0.9,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const pts = new THREE.Points(pGeo, pMat)
    group.add(pts)

    return {
      preset,
      group,
      update: (dt, _t, w, audio, px, pz) => {
        const boost = (1 + audio.level * 1.8) * (this.reducedMotion ? 0.3 : 1)
        mat.opacity = 0.68 * w
        pMat.opacity = 0.58 * w
        pMat.size = 0.78 + audio.bass * 0.75
        for (let i = 0; i < count; i++) {
          const p = particles[i]
          const dx = p.x - px
          const dz = p.z - pz
          const d2 = dx * dx + dz * dz
          if (d2 < 25 && d2 > 0.01) {
            const d = Math.sqrt(d2)
            const push = ((5 - d) / 5) * 1.6 * dt
            p.vx += (dx / d) * push
            p.vz += (dz / d) * push
          }
          p.vx *= 0.96
          p.vz *= 0.96
          p.x += p.vx * dt
          p.z += p.vz * dt
          p.y += p.vy * dt * boost
          p.rot += p.vr * dt
          if (p.y > 20) {
            const a = rand(0, TAU)
            const r = rand(4, 31)
            p.x = Math.cos(a) * r
            p.y = 0.4
            p.z = Math.sin(a) * r
          }
          const scale = p.s * (1 + audio.bass * 0.55)
          this.dummy.position.set(p.x, p.y, p.z)
          this.dummy.rotation.set(p.rot, p.rot * 0.7, 0)
          this.dummy.scale.setScalar(scale)
          this.dummy.updateMatrix()
          inst.setMatrixAt(i, this.dummy.matrix)
        }
        inst.instanceMatrix.needsUpdate = true

        const pos = pGeo.getAttribute('position') as THREE.BufferAttribute
        for (let i = 0; i < pCount; i++) {
          let y = pos.getY(i) + (0.25 + (i % 4) * 0.12) * dt * boost
          if (y > 21) y = 0.4
          pos.setY(i, y)
        }
        pos.needsUpdate = true
      },
      dispose: () => {
        geo.dispose()
        mat.dispose()
        pGeo.dispose()
        pMat.dispose()
      },
    }
  }

  // 2. BREATH (`awakening`): Expansive breathing concentric light-halo rings + vertical drops
  private buildBreathLayer(preset: VesperPreset): PresetLayerHandle {
    const group = new THREE.Group()
    const disposables: { dispose: () => void }[] = []
    const rings: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; baseR: number; y: number }[] = []
    for (let i = 0; i < 6; i++) {
      const baseR = 4.5 + i * 3.4
      const geo = new THREE.TorusGeometry(baseR, 0.055 + i * 0.008, 10, 64)
      const mat = new THREE.MeshBasicMaterial({
        color: preset.palette[i % preset.palette.length],
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.rotation.x = Math.PI / 2
      const y = 3.2 + i * 2.1
      mesh.position.y = y
      group.add(mesh)
      disposables.push(geo, mat)
      rings.push({ mesh, mat, baseR, y })
    }

    // Fine vertical light-drop filaments
    const dropCount = this.reducedMotion ? 20 : 48
    const dropGeo = new THREE.BoxGeometry(0.035, 1.35, 0.035)
    const dropMat = new THREE.MeshBasicMaterial({
      color: preset.palette[1],
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const drops = new THREE.InstancedMesh(dropGeo, dropMat, dropCount)
    const dropData = Array.from({ length: dropCount }, () => {
      const a = rand(0, TAU)
      const r = rand(4, 28)
      return { x: Math.cos(a) * r, y: rand(2, 22), z: Math.sin(a) * r, v: rand(3.5, 7.5) }
    })
    group.add(drops)
    disposables.push(dropGeo, dropMat)

    return {
      preset,
      group,
      update: (dt, t, w, audio) => {
        const breath = 1 + audio.bass * 0.24 + Math.sin(t * 0.95) * 0.06
        for (let i = 0; i < rings.length; i++) {
          const r = rings[i]
          const s = breath + Math.sin(t * 0.7 + i * 0.7) * 0.04
          r.mesh.scale.set(s, s, 1)
          r.mesh.position.y = r.y + Math.sin(t * 0.8 + i) * 0.45
          r.mat.opacity = (0.34 + audio.bass * 0.45) * w
        }
        dropMat.opacity = (0.28 + audio.high * 0.35) * w
        for (let i = 0; i < dropCount; i++) {
          const d = dropData[i]
          d.y -= d.v * dt * (this.reducedMotion ? 0.3 : 1)
          if (d.y < 0.6) d.y = 22
          this.dummy.position.set(d.x, d.y, d.z)
          this.dummy.rotation.set(0, 0, 0)
          this.dummy.scale.set(1, 0.8 + audio.level * 0.8, 1)
          this.dummy.updateMatrix()
          drops.setMatrixAt(i, this.dummy.matrix)
        }
        drops.instanceMatrix.needsUpdate = true
      },
      dispose: () => disposables.forEach((d) => d.dispose()),
    }
  }

  // 3. PULSE (`club`): Expanding beat shockwave tori, radial spark bursts, sweeping lasers
  private buildPulseLayer(preset: VesperPreset): PresetLayerHandle {
    const group = new THREE.Group()
    const disposables: { dispose: () => void }[] = []

    const ringPoolSize = 8
    const ringGeo = new THREE.TorusGeometry(1, 0.055, 8, 56)
    disposables.push(ringGeo)
    const shockRings = Array.from({ length: ringPoolSize }, (_, i) => {
      const mat = new THREE.MeshBasicMaterial({
        color: preset.palette[i % 3],
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      disposables.push(mat)
      const mesh = new THREE.Mesh(ringGeo, mat)
      mesh.rotation.x = Math.PI / 2
      mesh.position.y = 2.6
      group.add(mesh)
      return { mesh, mat, r: 0, life: 0 }
    })
    let nextRing = 0
    let beats = 0

    // Radial sparks
    const sparkMax = this.reducedMotion ? 60 : 180
    const sparkPos = new Float32Array(sparkMax * 3)
    const sparkVel = new Float32Array(sparkMax * 3)
    const sparkLife = new Float32Array(sparkMax)
    const sparkGeo = new THREE.BufferGeometry()
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3))
    const sparkMat = new THREE.PointsMaterial({
      color: preset.palette[0],
      map: getSoftHaloTexture(),
      size: 0.72,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const sparkPts = new THREE.Points(sparkGeo, sparkMat)
    group.add(sparkPts)
    disposables.push(sparkGeo, sparkMat)
    let sparkCursor = 0

    // Two sweeping laser planes
    const laserGeo = new THREE.PlaneGeometry(58, 0.16)
    const laserMat = new THREE.MeshBasicMaterial({
      color: preset.palette[2],
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const laserA = new THREE.Mesh(laserGeo, laserMat)
    const laserB = new THREE.Mesh(laserGeo, laserMat)
    laserA.position.y = 6.5
    laserB.position.y = 8.5
    laserB.rotation.y = Math.PI / 2
    group.add(laserA, laserB)
    disposables.push(laserGeo, laserMat)

    return {
      preset,
      group,
      update: (dt, t, w, audio) => {
        if (audio.beat) {
          beats += 1
          const ring = shockRings[nextRing % ringPoolSize]
          nextRing += 1
          ring.r = 1.4
          ring.life = 1
          ring.mat.color.set(preset.palette[beats % 3])
          if (!this.reducedMotion && w > 0.5 && beats % 2 === 0) {
            this.strobeFlash = 0.65 * w
          }
          const burst = this.reducedMotion ? 6 : 22
          for (let i = 0; i < burst; i++) {
            const idx = sparkCursor % sparkMax
            sparkCursor += 1
            const ang = rand(0, TAU)
            const sp = rand(6, 17)
            sparkPos[idx * 3] = 0
            sparkPos[idx * 3 + 1] = 4.2
            sparkPos[idx * 3 + 2] = 0
            sparkVel[idx * 3] = Math.cos(ang) * sp
            sparkVel[idx * 3 + 1] = rand(-1.5, 5.5)
            sparkVel[idx * 3 + 2] = Math.sin(ang) * sp
            sparkLife[idx] = 1
          }
        }

        for (const rg of shockRings) {
          if (rg.life <= 0) {
            rg.mat.opacity = 0
            continue
          }
          rg.r += (12 + audio.level * 18) * dt
          rg.life -= 0.72 * dt
          rg.mesh.scale.set(rg.r, rg.r, 1 + audio.bass * 2.5)
          rg.mat.opacity = Math.max(0, rg.life) * 0.82 * w
        }

        const pos = sparkGeo.getAttribute('position') as THREE.BufferAttribute
        for (let i = 0; i < sparkMax; i++) {
          if (sparkLife[i] <= 0) {
            pos.setXYZ(i, 0, -50, 0)
            continue
          }
          sparkPos[i * 3] += sparkVel[i * 3] * dt
          sparkPos[i * 3 + 1] += sparkVel[i * 3 + 1] * dt
          sparkPos[i * 3 + 2] += sparkVel[i * 3 + 2] * dt
          sparkVel[i * 3] *= 0.96
          sparkVel[i * 3 + 1] *= 0.96
          sparkVel[i * 3 + 2] *= 0.96
          sparkLife[i] -= 0.85 * dt
          pos.setXYZ(i, sparkPos[i * 3], sparkPos[i * 3 + 1], sparkPos[i * 3 + 2])
        }
        pos.needsUpdate = true
        sparkMat.opacity = 0.88 * w
        sparkMat.size = 0.6 + audio.high * 0.9

        const sweep = this.reducedMotion ? 0 : Math.sin(t * 1.8) * 5.2
        laserA.position.y = 7.2 + sweep
        laserA.rotation.y = t * 0.35
        laserB.position.y = 7.2 - sweep
        laserB.rotation.y = -t * 0.35 + Math.PI / 2
        laserMat.opacity = (0.14 + audio.high * 0.55) * w
      },
      dispose: () => disposables.forEach((d) => d.dispose()),
    }
  }

  // 4. SMOLDER (`smolder`): Crimson ember plumes, drifting embers, moody horizon flare streaks
  private buildSmolderLayer(preset: VesperPreset): PresetLayerHandle {
    const group = new THREE.Group()
    const disposables: { dispose: () => void }[] = []

    const count = this.reducedMotion ? 55 : 145
    const pos = new Float32Array(count * 3)
    const phases = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU)
      const r = rand(2, 30)
      pos[i * 3] = Math.cos(a) * r
      pos[i * 3 + 1] = rand(0.4, 17)
      pos[i * 3 + 2] = Math.sin(a) * r
      phases[i] = rand(0, TAU)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const mat = new THREE.PointsMaterial({
      color: preset.palette[0],
      map: getSoftHaloTexture(),
      size: 0.72,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const embers = new THREE.Points(geo, mat)
    group.add(embers)
    disposables.push(geo, mat)

    // Crimson volumetric smoke halos
    const plumes: THREE.Sprite[] = []
    for (let i = 0; i < 8; i++) {
      const sm = new THREE.SpriteMaterial({
        map: getSoftHaloTexture(),
        color: preset.palette[1],
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      disposables.push(sm)
      const sp = new THREE.Sprite(sm)
      const a = (i / 8) * TAU
      sp.position.set(Math.cos(a) * 14, 4.5 + (i % 3) * 2.2, Math.sin(a) * 14)
      sp.scale.set(14, 10, 1)
      group.add(sp)
      plumes.push(sp)
    }

    // Horizon flare ring
    const flareGeo = new THREE.RingGeometry(24, 24.4, 64)
    const flareMat = new THREE.MeshBasicMaterial({
      color: preset.palette[3],
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const flare = new THREE.Mesh(flareGeo, flareMat)
    flare.rotation.x = Math.PI / 2
    flare.position.y = 4.2
    group.add(flare)
    disposables.push(flareGeo, flareMat)
    let flareLife = 0

    return {
      preset,
      group,
      update: (dt, t, w, audio) => {
        const attr = geo.getAttribute('position') as THREE.BufferAttribute
        const fallSpeed = (1 + audio.level * 1.4) * (this.reducedMotion ? 0.3 : 1)
        for (let i = 0; i < count; i++) {
          let y = attr.getY(i) - (0.45 + (i % 5) * 0.14) * dt * fallSpeed
          if (y < 0.3) y = 17.5
          attr.setY(i, y)
          attr.setX(i, attr.getX(i) + Math.sin(t * 0.8 + phases[i]) * 0.2 * dt)
        }
        attr.needsUpdate = true
        mat.size = 0.58 + audio.bass * 0.72
        mat.opacity = 0.72 * w

        for (let i = 0; i < plumes.length; i++) {
          const sp = plumes[i]
          const a = (i / plumes.length) * TAU + (this.reducedMotion ? 0 : t * 0.06)
          sp.position.x = Math.cos(a) * 14
          sp.position.z = Math.sin(a) * 14
          sp.material.opacity = (0.1 + audio.bass * 0.16) * w
        }

        if (audio.beat) {
          flareLife = 1
          flare.position.y = rand(2.5, 9.5)
        }
        if (flareLife > 0) flareLife = Math.max(0, flareLife - dt * 1.8)
        flareMat.opacity = flareLife * 0.48 * w
      },
      dispose: () => disposables.forEach((d) => d.dispose()),
    }
  }

  // 5. RAIN (`rain`): Slanted 3D spectral glass-rain streaks + floor splash ripples + glints
  private buildRainLayer(preset: VesperPreset): PresetLayerHandle {
    const group = new THREE.Group()
    const disposables: { dispose: () => void }[] = []

    const dropCount = this.reducedMotion ? 90 : 260
    const dropGeo = new THREE.BoxGeometry(0.028, 1.4, 0.028)
    const dropMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const drops = new THREE.InstancedMesh(dropGeo, dropMat, dropCount)
    const col = new THREE.Color()
    const dropState = Array.from({ length: dropCount }, (_, i) => {
      const a = rand(0, TAU)
      const r = rand(2, 32)
      col.set(preset.palette[i % 3])
      drops.setColorAt(i, col)
      return {
        x: Math.cos(a) * r,
        y: rand(0.5, 22),
        z: Math.sin(a) * r,
        v: rand(12, 22),
      }
    })
    if (drops.instanceColor) drops.instanceColor.needsUpdate = true
    group.add(drops)
    disposables.push(dropGeo, dropMat)

    // Floor splash ripples
    const rippleGeo = new THREE.RingGeometry(0.85, 1.0, 28)
    disposables.push(rippleGeo)
    const ripples = Array.from({ length: 18 }, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: preset.palette[2],
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      disposables.push(mat)
      const mesh = new THREE.Mesh(rippleGeo, mat)
      mesh.rotation.x = -Math.PI / 2
      mesh.position.y = 0.04
      group.add(mesh)
      return { mesh, mat, r: 0.2, life: 0 }
    })
    let rCursor = 0

    return {
      preset,
      group,
      update: (dt, _t, w, audio) => {
        const sp = (0.75 + audio.bass * 1.1) * (this.reducedMotion ? 0.35 : 1)
        dropMat.opacity = 0.56 * w
        for (let i = 0; i < dropCount; i++) {
          const d = dropState[i]
          d.y -= d.v * dt * sp
          d.x += d.v * 0.14 * dt * sp
          if (d.y < 0.2) {
            if (Math.random() < 0.18) {
              const rp = ripples[rCursor % ripples.length]
              rCursor += 1
              rp.mesh.position.x = d.x
              rp.mesh.position.z = d.z
              rp.r = 0.25
              rp.life = 1
            }
            const a = rand(0, TAU)
            const r = rand(2, 32)
            d.x = Math.cos(a) * r
            d.y = rand(18, 24)
            d.z = Math.sin(a) * r
          }
          this.dummy.position.set(d.x, d.y, d.z)
          this.dummy.rotation.set(0, 0, 0.14)
          this.dummy.scale.set(1, 0.75 + audio.high * 0.9, 1)
          this.dummy.updateMatrix()
          drops.setMatrixAt(i, this.dummy.matrix)
        }
        drops.instanceMatrix.needsUpdate = true

        for (const rp of ripples) {
          if (rp.life <= 0) {
            rp.mat.opacity = 0
            continue
          }
          rp.r += 3.2 * dt
          rp.life -= 1.3 * dt
          rp.mesh.scale.setScalar(rp.r)
          rp.mat.opacity = Math.max(0, rp.life) * 0.55 * w
        }
      },
      dispose: () => disposables.forEach((d) => d.dispose()),
    }
  }

  // 6. STUTTER (`stutter`): 16th-note BPM-quantized orbiting equalizer bars
  private buildStutterLayer(preset: VesperPreset): PresetLayerHandle {
    const group = new THREE.Group()
    const count = this.reducedMotion ? 36 : 72
    const geo = new THREE.BoxGeometry(1.5, 0.22, 0.18)
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const inst = new THREE.InstancedMesh(geo, mat, count)
    const col = new THREE.Color()
    const bars = Array.from({ length: count }, (_, i) => {
      const row = i % 8
      col.set(preset.palette[i % preset.palette.length])
      inst.setColorAt(i, col)
      return {
        ang: (i / count) * TAU,
        dir: i % 2 === 0 ? 1 : -1,
        r: 12 + (i % 4) * 4.5,
        y: 2.2 + row * 1.45,
        len: rand(0.6, 2.2),
        bright: 0,
      }
    })
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true
    group.add(inst)
    let accSec = 0

    return {
      preset,
      group,
      update: (dt, _t, w, audio, _px, _pz, bpm) => {
        const stepSec = 60 / (bpm || 140) / 4
        accSec += dt
        if (accSec > stepSec * 4) accSec = stepSec
        while (accSec >= stepSec) {
          accSec -= stepSec
          const stepAng = (this.reducedMotion ? 0.04 : 0.12) * (1 + audio.mid)
          for (const b of bars) {
            if (Math.random() < 0.14) continue
            b.ang += b.dir * stepAng * (Math.random() < 0.1 ? 3 : 1)
          }
        }
        if (audio.beat) {
          for (let i = 0; i < 8; i++) {
            bars[(Math.random() * count) | 0].bright = 1
          }
        }
        mat.opacity = 0.75 * w
        for (let i = 0; i < count; i++) {
          const b = bars[i]
          b.bright *= 0.88
          const x = Math.cos(b.ang) * b.r
          const z = Math.sin(b.ang) * b.r
          const hScale = 0.65 + audio.mid * 3.2 + b.bright * 2.4
          this.dummy.position.set(x, b.y, z)
          this.dummy.rotation.set(0, -b.ang + Math.PI / 2, 0)
          this.dummy.scale.set(b.len, hScale, 1)
          this.dummy.updateMatrix()
          inst.setMatrixAt(i, this.dummy.matrix)
        }
        inst.instanceMatrix.needsUpdate = true
      },
      dispose: () => {
        geo.dispose()
        mat.dispose()
      },
    }
  }

  // 7. BLOOM (`bloom`): Spiraling curl-noise neon petals erupting from the central core
  private buildBloomLayer(preset: VesperPreset): PresetLayerHandle {
    const group = new THREE.Group()
    const max = this.reducedMotion ? 90 : 240
    const pos = new Float32Array(max * 3)
    const cols = new Float32Array(max * 3)
    const state = Array.from({ length: max }, (_, i) => {
      const c = new THREE.Color(preset.palette[i % preset.palette.length])
      cols[i * 3] = c.r
      cols[i * 3 + 1] = c.g
      cols[i * 3 + 2] = c.b
      return {
        x: 0,
        y: -50,
        z: 0,
        ang: rand(0, TAU),
        curl: rand(-1.6, 1.6),
        sp: rand(3.5, 9.5),
        vy: rand(0.6, 3.6),
        life: rand(0, 1),
      }
    })
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3))
    const mat = new THREE.PointsMaterial({
      size: 1.05,
      map: getSoftHaloTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const pts = new THREE.Points(geo, mat)
    group.add(pts)

    const coreGeo = new THREE.IcosahedronGeometry(1.4, 2)
    const coreMat = new THREE.MeshBasicMaterial({
      color: preset.palette[0],
      wireframe: true,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const core = new THREE.Mesh(coreGeo, coreMat)
    core.position.y = 6.2
    group.add(core)

    return {
      preset,
      group,
      update: (dt, t, w, audio) => {
        const attr = geo.getAttribute('position') as THREE.BufferAttribute
        const speedMul = (1 + audio.bass * 1.4) * (this.reducedMotion ? 0.35 : 1)
        for (let i = 0; i < max; i++) {
          const p = state[i]
          p.life -= 0.28 * dt
          if (p.life <= 0) {
            p.x = 0
            p.y = 5.6
            p.z = 0
            p.ang = rand(0, TAU)
            p.life = 1
          }
          p.ang += p.curl * dt
          p.x += Math.cos(p.ang) * p.sp * dt * speedMul
          p.z += Math.sin(p.ang) * p.sp * dt * speedMul
          p.y += p.vy * dt * speedMul
          attr.setXYZ(i, p.x, p.y, p.z)
        }
        attr.needsUpdate = true
        mat.opacity = 0.82 * w
        mat.size = 0.85 + audio.bass * 1.15
        core.scale.setScalar(1 + audio.bass * 0.9)
        core.rotation.y = t * 0.65
        core.rotation.x = t * 0.35
        coreMat.opacity = (0.35 + audio.level * 0.45) * w
      },
      dispose: () => {
        geo.dispose()
        mat.dispose()
        coreGeo.dispose()
        coreMat.dispose()
      },
    }
  }

  // 8. STATIC (`static`): Procedural scanline + film-grain veil cylinder + dust motes + glitch slices
  private buildStaticLayer(preset: VesperPreset): PresetLayerHandle {
    const group = new THREE.Group()
    const disposables: { dispose: () => void }[] = []

    const cylGeo = new THREE.CylinderGeometry(35, 35, 28, 48, 1, true)
    const cylMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uWeight: { value: 0 },
        uHigh: { value: 0 },
        uColor: { value: new THREE.Color(preset.palette[0]) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uWeight;
        uniform float uHigh;
        uniform vec3 uColor;
        varying vec2 vUv;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        void main() {
          float scan = sin(vUv.y * 260.0 + uTime * 8.0) * 0.5 + 0.5;
          float grain = hash(floor(vUv * vec2(180.0, 120.0)) + floor(uTime * 18.0));
          float band = smoothstep(0.92, 1.0, sin(vUv.y * 18.0 - uTime * 3.0) * 0.5 + 0.5);
          float alpha = (0.04 + grain * (0.08 + uHigh * 0.16) + band * 0.14) * scan * uWeight;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    })
    const cyl = new THREE.Mesh(cylGeo, cylMat)
    cyl.position.y = 12
    group.add(cyl)
    disposables.push(cylGeo, cylMat)

    const count = this.reducedMotion ? 36 : 80
    const pos = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU)
      const r = rand(3, 28)
      pos[i * 3] = Math.cos(a) * r
      pos[i * 3 + 1] = rand(0.6, 15)
      pos[i * 3 + 2] = Math.sin(a) * r
    }
    const moteGeo = new THREE.BufferGeometry()
    moteGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const moteMat = new THREE.PointsMaterial({
      color: preset.palette[2],
      map: getSoftHaloTexture(),
      size: 0.65,
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    group.add(new THREE.Points(moteGeo, moteMat))
    disposables.push(moteGeo, moteMat)

    return {
      preset,
      group,
      update: (dt, t, w, audio) => {
        cylMat.uniforms.uTime.value = this.reducedMotion ? 0 : t
        cylMat.uniforms.uWeight.value = w
        cylMat.uniforms.uHigh.value = audio.high
        moteMat.opacity = (0.45 + audio.level * 0.35) * w
        const attr = moteGeo.getAttribute('position') as THREE.BufferAttribute
        for (let i = 0; i < count; i++) {
          let y = attr.getY(i) + 0.3 * dt * (this.reducedMotion ? 0.3 : 1)
          if (y > 16) y = 0.6
          attr.setY(i, y)
        }
        attr.needsUpdate = true
      },
      dispose: () => disposables.forEach((d) => d.dispose()),
    }
  }

  // 9. CODE (`code`): Dual cylindrical curtains of glowing scrolling monospace glyph rain
  private buildCodeLayer(preset: VesperPreset): PresetLayerHandle {
    const group = new THREE.Group()
    const disposables: { dispose: () => void }[] = []
    const tex = createCodeGlyphTexture(preset.palette)
    tex.repeat.set(6, 2)
    disposables.push(tex)

    const outerGeo = new THREE.CylinderGeometry(28, 28, 22, 48, 1, true)
    const outerMat = new THREE.MeshBasicMaterial({
      map: tex,
      color: preset.palette[0],
      transparent: true,
      opacity: 0.72,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const outer = new THREE.Mesh(outerGeo, outerMat)
    outer.position.y = 10.5
    group.add(outer)
    disposables.push(outerGeo, outerMat)

    const innerGeo = new THREE.CylinderGeometry(11.5, 11.5, 18, 36, 1, true)
    const innerMat = new THREE.MeshBasicMaterial({
      map: tex,
      color: preset.palette[1],
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const inner = new THREE.Mesh(innerGeo, innerMat)
    inner.position.y = 9.5
    group.add(inner)
    disposables.push(innerGeo, innerMat)
    let glitchTimer = 0

    return {
      preset,
      group,
      update: (dt, t, w, audio) => {
        const scroll = (0.28 + audio.level * 0.65) * (this.reducedMotion ? 0.25 : 1)
        tex.offset.y = (tex.offset.y + dt * scroll) % 1
        if (audio.beat) glitchTimer = 0.14
        if (glitchTimer > 0) glitchTimer = Math.max(0, glitchTimer - dt)
        outerMat.color.set(glitchTimer > 0 && !this.reducedMotion ? preset.palette[3] : preset.palette[0])
        outerMat.opacity = 0.72 * w
        innerMat.opacity = (0.24 + audio.mid * 0.25) * w
        inner.rotation.y = this.reducedMotion ? 0 : -t * 0.08
      },
      dispose: () => disposables.forEach((d) => d.dispose()),
    }
  }

  // 10. FADE (`fade`): Slow decaying memory wisps + wide translucent concentric floor ripples
  private buildFadeLayer(preset: VesperPreset): PresetLayerHandle {
    const group = new THREE.Group()
    const disposables: { dispose: () => void }[] = []

    const count = this.reducedMotion ? 40 : 95
    const pos = new Float32Array(count * 3)
    const drift = Array.from({ length: count }, (_, i) => {
      const a = rand(0, TAU)
      const r = rand(3, 30)
      pos[i * 3] = Math.cos(a) * r
      pos[i * 3 + 1] = rand(0.8, 16)
      pos[i * 3 + 2] = Math.sin(a) * r
      return { vx: rand(-0.25, 0.25), vy: rand(-0.15, 0.25), vz: rand(-0.25, 0.25) }
    })
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const mat = new THREE.PointsMaterial({
      color: preset.palette[0],
      map: getSoftHaloTexture(),
      size: 0.95,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    group.add(new THREE.Points(geo, mat))
    disposables.push(geo, mat)

    const rippleGeo = new THREE.RingGeometry(0.92, 1.0, 48)
    disposables.push(rippleGeo)
    const ripples = Array.from({ length: 8 }, (_, i) => {
      const rm = new THREE.MeshBasicMaterial({
        color: preset.palette[i % 3],
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      disposables.push(rm)
      const m = new THREE.Mesh(rippleGeo, rm)
      m.rotation.x = -Math.PI / 2
      m.position.set(rand(-14, 14), 0.05, rand(-14, 14))
      group.add(m)
      return { mesh: m, mat: rm, r: rand(1, 8), life: rand(0.2, 1) }
    })

    return {
      preset,
      group,
      update: (dt, _t, w, audio) => {
        const attr = geo.getAttribute('position') as THREE.BufferAttribute
        const sp = this.reducedMotion ? 0.3 : 1
        for (let i = 0; i < count; i++) {
          const d = drift[i]
          let x = attr.getX(i) + d.vx * dt * sp
          let y = attr.getY(i) + d.vy * dt * sp
          let z = attr.getZ(i) + d.vz * dt * sp
          if (Math.hypot(x, z) > 32 || y < 0.4 || y > 17) {
            const a = rand(0, TAU)
            const r = rand(4, 24)
            x = Math.cos(a) * r
            y = rand(1, 14)
            z = Math.sin(a) * r
          }
          attr.setXYZ(i, x, y, z)
        }
        attr.needsUpdate = true
        mat.opacity = (0.38 + audio.level * 0.45) * w

        for (const rp of ripples) {
          rp.r += 1.2 * dt * sp
          rp.life -= 0.14 * dt * sp
          if (rp.life <= 0) {
            rp.r = 0.6
            rp.life = 1
            rp.mesh.position.x = rand(-18, 18)
            rp.mesh.position.z = rand(-18, 18)
          }
          rp.mesh.scale.setScalar(rp.r)
          rp.mat.opacity = Math.max(0, rp.life) * 0.34 * w
        }
      },
      dispose: () => disposables.forEach((d) => d.dispose()),
    }
  }

  // 11. SIGNAL (`signal`): 3 live 360-degree 3D oscilloscope ribbons driven by Web Audio wave buffer
  private buildSignalLayer(preset: VesperPreset): PresetLayerHandle {
    const group = new THREE.Group()
    const disposables: { dispose: () => void }[] = []
    const segs = 160
    const ribbons: { geo: THREE.BufferGeometry; mat: THREE.LineBasicMaterial; radius: number; y: number }[] = []

    for (let k = 0; k < 3; k++) {
      const radius = 21 + k * 2.4
      const y = 6.2 + (k - 1) * 2.2
      const pos = new Float32Array((segs + 1) * 3)
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      const mat = new THREE.LineBasicMaterial({
        color: preset.palette[k % preset.palette.length],
        transparent: true,
        opacity: 0.85 - k * 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const line = new THREE.Line(geo, mat)
      group.add(line)
      disposables.push(geo, mat)
      ribbons.push({ geo, mat, radius, y })
    }

    // Rising signal sparks
    const count = this.reducedMotion ? 40 : 110
    const sPos = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU)
      const r = rand(4, 24)
      sPos[i * 3] = Math.cos(a) * r
      sPos[i * 3 + 1] = rand(1, 16)
      sPos[i * 3 + 2] = Math.sin(a) * r
    }
    const sGeo = new THREE.BufferGeometry()
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3))
    const sMat = new THREE.PointsMaterial({
      color: preset.palette[1],
      map: getSoftHaloTexture(),
      size: 0.6,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    group.add(new THREE.Points(sGeo, sMat))
    disposables.push(sGeo, sMat)

    return {
      preset,
      group,
      update: (dt, t, w, audio) => {
        const wave = audio.wave
        for (let k = 0; k < ribbons.length; k++) {
          const rb = ribbons[k]
          const attr = rb.geo.getAttribute('position') as THREE.BufferAttribute
          for (let i = 0; i <= segs; i++) {
            const f = i / segs
            const ang = f * TAU + (this.reducedMotion ? 0 : t * (0.06 + k * 0.02))
            let v: number
            if (audio.hasWave && wave.length > 0) {
              const idx = Math.min(wave.length - 1, Math.floor(f * wave.length * (0.5 + k * 0.22)))
              v = (wave[idx] - 128) / 128
            } else {
              v = Math.sin(f * 24 + t * (1.8 + k * 0.45) + k) * 0.35 * (0.5 + audio.bass)
            }
            const x = Math.cos(ang) * rb.radius
            const z = Math.sin(ang) * rb.radius
            const y = rb.y + v * (3.6 + k * 0.7)
            attr.setXYZ(i, x, y, z)
          }
          attr.needsUpdate = true
          rb.mat.opacity = (0.85 - k * 0.18) * w
        }

        const attr = sGeo.getAttribute('position') as THREE.BufferAttribute
        const sp = (1 + audio.level * 1.6) * (this.reducedMotion ? 0.3 : 1)
        for (let i = 0; i < count; i++) {
          let y = attr.getY(i) + (0.65 + (i % 4) * 0.25) * dt * sp
          if (y > 18) y = 1.0
          attr.setY(i, y)
        }
        attr.needsUpdate = true
        sMat.opacity = 0.65 * w
      },
      dispose: () => disposables.forEach((d) => d.dispose()),
    }
  }

  dispose(): void {
    for (const layer of this.layers.values()) {
      this.root.remove(layer.group)
      layer.dispose()
    }
    this.layers.clear()
    for (const d of this.disposables) d.dispose()
    this.disposables.length = 0
  }
}
