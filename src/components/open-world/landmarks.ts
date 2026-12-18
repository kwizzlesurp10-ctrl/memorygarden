import * as THREE from 'three'
import { gardenRng } from '@/lib/garden/prng'
import type { ScenePalette } from '@/lib/garden/palettes'
import type { GardenWorld } from '@/lib/open-world/types'
import { minDistanceToPaths } from '@/lib/open-world/cc0-placement'
import { createWindGrassMaterial, updateWindGrassUniforms } from './shaders'
import { createGlowHaloSprite } from './atmosphere'

type TrackFn = <T extends { dispose: () => void }>(obj: T) => T

/** Build a curved 3-blade grass tuft geometry with uv.y = 0 at root, 1 at tip. */
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const blades = [
    { angle: 0.0, lean: 0.09, h: 0.42, w: 0.055, ox: 0, oz: 0 },
    { angle: 2.15, lean: 0.12, h: 0.34, w: 0.048, ox: 0.03, oz: -0.02 },
    { angle: 4.25, lean: 0.1, h: 0.37, w: 0.05, ox: -0.025, oz: 0.025 },
  ]

  let vOffset = 0
  for (const b of blades) {
    const cos = Math.cos(b.angle)
    const sin = Math.sin(b.angle)
    const segs = 3
    for (let s = 0; s <= segs; s++) {
      const t = s / segs
      const width = b.w * (1 - t * 0.88)
      const y = b.h * t
      const curve = t * t * b.lean
      // Local blade cross-section along X, curving toward +Z
      const lx0 = -width * 0.5
      const lx1 = width * 0.5
      const lz = curve

      const wx0 = b.ox + lx0 * cos - lz * sin
      const wz0 = b.oz + lx0 * sin + lz * cos
      const wx1 = b.ox + lx1 * cos - lz * sin
      const wz1 = b.oz + lx1 * sin + lz * cos

      positions.push(wx0, y, wz0, wx1, y, wz1)
      uvs.push(0, t, 1, t)
    }
    for (let s = 0; s < segs; s++) {
      const row = vOffset + s * 2
      indices.push(row, row + 1, row + 2, row + 1, row + 3, row + 2)
    }
    vOffset += (segs + 1) * 2
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

export interface MeadowHandle {
  grassMat: THREE.ShaderMaterial
  wildflowerMat: THREE.MeshStandardMaterial
  tick: (timeSec: number) => void
  recolor: (palette: ScenePalette, fogColor: THREE.Color, fogNear: number, fogFar: number) => void
}

/** Lush GPU wind-swaying meadow grass blades + dotted wildflowers. */
export function buildMeadowGrassAndWildflowers(
  world: GardenWorld,
  palette: ScenePalette,
  fogColor: THREE.Color,
  root: THREE.Group,
  track: TrackFn,
  reducedMotion: boolean,
): MeadowHandle {
  const tuftGeo = track(createGrassTuftGeometry())
  const grassMat = track(createWindGrassMaterial(palette, fogColor))
  grassMat.uniforms.uWindStrength.value = reducedMotion ? 0 : 1.0

  const grassCount = reducedMotion ? 1600 : 4800
  const grassMesh = new THREE.InstancedMesh(tuftGeo, grassMat, grassCount)
  grassMesh.frustumCulled = false
  grassMesh.receiveShadow = true

  const rng = gardenRng(3071)
  const dummy = new THREE.Object3D()
  const color = new THREE.Color()
  const spanX = (world.bounds.maxX - world.bounds.minX) * 0.48
  const spanZ = (world.bounds.maxZ - world.bounds.minZ) * 0.48
  const deckAngle = 1.18
  const deckR = world.pond.radius + 0.55
  const deckX = world.pond.x + Math.cos(deckAngle) * deckR
  const deckZ = world.pond.z + Math.sin(deckAngle) * deckR

  let placed = 0
  let attempts = 0
  while (placed < grassCount && attempts < grassCount * 4) {
    attempts++
    const x = (rng() * 2 - 1) * spanX
    const z = (rng() * 2 - 1) * spanZ

    const pondD = Math.hypot(x - world.pond.x, z - world.pond.z)
    if (pondD < world.pond.radius + 0.35) continue
    if (Math.hypot(x - deckX, z - deckZ) < 2.35) continue

    const scCenter = world.sanctuaryCircle ?? { x: 0, z: -25, radius: 7 }
    const scD = Math.hypot(x - scCenter.x, z - scCenter.z)
    if (scD < 1.85) continue

    const pathD = minDistanceToPaths(x, z, world.paths)
    if (pathD < 1.15 && rng() > 0.08) continue

    const nearPondEdge = pondD < world.pond.radius + 2.2
    const nearPathEdge = pathD < 2.2
    const scaleY = nearPondEdge
      ? 1.2 + rng() * 0.95
      : nearPathEdge
        ? 0.6 + rng() * 0.65
        : 0.8 + rng() * 1.25
    const scaleXZ = 1.05 + rng() * 0.85

    dummy.position.set(x, 0, z)
    dummy.rotation.set(0, rng() * Math.PI * 2, 0)
    dummy.scale.set(scaleXZ, scaleY, scaleXZ)
    dummy.updateMatrix()
    grassMesh.setMatrixAt(placed, dummy.matrix)

    // Subtle organic botanical hue/value variation per tuft
    const shade = 0.82 + rng() * 0.34
    const warm = rng() * 0.12
    color.setRGB(shade + warm * 0.4, shade + warm * 0.15, shade - warm * 0.2)
    grassMesh.setColorAt(placed, color)
    placed++
  }
  grassMesh.count = placed
  grassMesh.instanceMatrix.needsUpdate = true
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true
  root.add(grassMesh)

  // Delicate instanced meadow wildflowers (petite daisies, buttercups, lavender & blush rose buds)
  const petalGeo = track(new THREE.IcosahedronGeometry(0.036, 1))
  petalGeo.scale(1.18, 0.72, 1.18)
  const wildflowerMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.7,
      emissive: palette.accent ?? '#e8b878',
      emissiveIntensity: (palette.starAlpha ?? 0) > 0.35 ? 0.14 : 0.05,
    }),
  )
  const flowerCount = reducedMotion ? 160 : 380
  const flowers = new THREE.InstancedMesh(petalGeo, wildflowerMat, flowerCount)
  const flowerColors = [
    new THREE.Color('#fffbeb'), // creamy daisy
    new THREE.Color('#fde047'), // golden buttercup
    new THREE.Color('#f9a8d4'), // blush wild rose
    new THREE.Color('#c4b5fd'), // meadow lavender
    new THREE.Color('#fdba74'), // peach marigold
  ]

  let fPlaced = 0
  let fAttempts = 0
  while (fPlaced < flowerCount && fAttempts < flowerCount * 5) {
    fAttempts++
    const x = (rng() * 2 - 1) * (spanX * 0.92)
    const z = (rng() * 2 - 1) * (spanZ * 0.92)
    const pondD = Math.hypot(x - world.pond.x, z - world.pond.z)
    if (pondD < world.pond.radius + 0.55) continue
    if (Math.hypot(x - deckX, z - deckZ) < 2.45) continue
    const scCenter = world.sanctuaryCircle ?? { x: 0, z: -25, radius: 7 }
    if (Math.hypot(x - scCenter.x, z - scCenter.z) < 2.2) continue
    const pathD = minDistanceToPaths(x, z, world.paths)
    if (pathD < 1.25) continue

    const clusterBias = pathD < 3.8 || pondD < world.pond.radius + 4.2
    if (!clusterBias && rng() > 0.35) continue

    const s = 0.72 + rng() * 0.65
    const y = 0.28 + rng() * 0.22
    dummy.position.set(x, y, z)
    dummy.rotation.set((rng() - 0.5) * 0.4, rng() * Math.PI * 2, (rng() - 0.5) * 0.4)
    dummy.scale.setScalar(s)
    dummy.updateMatrix()
    flowers.setMatrixAt(fPlaced, dummy.matrix)
    flowers.setColorAt(fPlaced, flowerColors[Math.floor(rng() * flowerColors.length)])
    fPlaced++
  }
  flowers.count = fPlaced
  flowers.instanceMatrix.needsUpdate = true
  if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true
  root.add(flowers)

  return {
    grassMat,
    wildflowerMat,
    tick: (timeSec: number) => {
      grassMat.uniforms.uTime.value = timeSec
    },
    recolor: (nextPalette, nextFog, fogNear, fogFar) => {
      updateWindGrassUniforms(grassMat, nextPalette, nextFog, fogNear, fogFar)
      const star = nextPalette.starAlpha ?? 0
      wildflowerMat.emissive.set(nextPalette.accent ?? '#e8b878')
      wildflowerMat.emissiveIntensity = star > 0.35 ? 0.14 : 0.05
    },
  }
}

/** 2-tier 360-degree layered atmospheric mountain silhouettes with vertical mist shading. */
export function buildHorizonMountainRings(
  palette: ScenePalette,
  root: THREE.Group,
  track: TrackFn,
): { recolor: (p: ScenePalette) => void } {
  const createMountainMat = (baseHex: string, ridgeHex: string, mistHex: string, mistAmt: number) =>
    track(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        fog: false,
        uniforms: {
          uBaseColor: { value: new THREE.Color(baseHex) },
          uRidgeColor: { value: new THREE.Color(ridgeHex) },
          uMistColor: { value: new THREE.Color(mistHex) },
          uMistAmt: { value: mistAmt },
        },
        vertexShader: /* glsl */ `
          varying float vY;
          void main() {
            vY = uv.y;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uBaseColor;
          uniform vec3 uRidgeColor;
          uniform vec3 uMistColor;
          uniform float uMistAmt;
          varying float vY;
          void main() {
            vec3 col = mix(uBaseColor, uRidgeColor, smoothstep(0.1, 0.92, vY));
            // Soft atmospheric valley mist near bottom + faint sky veil on far range
            float valleyMist = exp(-vY * 3.8) * 0.38;
            col = mix(col, uMistColor, clamp(uMistAmt + valleyMist, 0.0, 0.72));
            // Subtle sunlit/moonlit whisper along top crest
            col += uMistColor * smoothstep(0.92, 1.0, vY) * 0.12;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    )

  const buildRing = (
    radius: number,
    baseHeight: number,
    amp: number,
    seed: number,
    mat: THREE.ShaderMaterial,
  ) => {
    const segs = 112
    const geo = track(new THREE.CylinderGeometry(radius, radius + 14, 1, segs, 1, true))
    const pos = geo.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      if (y > 0) {
        const ang = Math.atan2(z, x)
        const h =
          baseHeight +
          Math.sin(ang * 3 + seed) * amp * 0.48 +
          Math.cos(ang * 5 - seed * 1.4) * amp * 0.3 +
          Math.sin(ang * 9 + seed * 2.1) * amp * 0.16 +
          Math.cos(ang * 15 - seed * 0.7) * amp * 0.08
        pos.setY(i, Math.max(2.2, h))
      } else {
        pos.setY(i, -2.5)
      }
    }
    geo.computeVertexNormals()
    const mesh = new THREE.Mesh(geo, mat)
    root.add(mesh)
  }

  const nearMat = createMountainMat(
    palette.hills[2] ?? '#283c34',
    palette.hills[1] ?? '#3d584d',
    palette.sky[2] ?? '#88a8c0',
    0.16,
  )
  const farMat = createMountainMat(
    palette.hills[1] ?? '#3b4f5c',
    palette.hills[0] ?? '#586d7a',
    palette.sky[3] ?? palette.sky[2] ?? '#a8b8c8',
    0.34,
  )

  buildRing(68, 8.8, 5.4, 1.1, nearMat)
  buildRing(112, 17.5, 10.8, 3.7, farMat)

  const applyColors = (next: ScenePalette) => {
    const s = next.starAlpha ?? 0
    const deepNight = s >= 0.55
    const twilight = s > 0.18 && !deepNight
    const horizon = new THREE.Color(next.sky[next.sky.length - 1] ?? next.sky[2] ?? '#a8c0d0')
    const midSky = new THREE.Color(next.sky[2] ?? next.sky[1] ?? '#486080')
    const mistCol = horizon.clone().lerp(midSky, deepNight ? 0.65 : twilight ? 0.45 : 0.4)

    const nearBase = new THREE.Color(next.hills[2] ?? next.bank ?? '#1d3228')
    const nearRidge = new THREE.Color(next.hills[1] ?? '#325042')
    const farBase = new THREE.Color(next.hills[1] ?? '#304556')
    const farRidge = new THREE.Color(next.hills[0] ?? '#52687c')
    if (deepNight) {
      nearBase.lerp(new THREE.Color('#091524'), 0.45)
      nearRidge.lerp(new THREE.Color('#13283d'), 0.45)
      farBase.lerp(new THREE.Color('#12253a'), 0.45)
      farRidge.lerp(new THREE.Color('#213f59'), 0.45)
    } else if (twilight) {
      nearBase.lerp(new THREE.Color('#231630'), 0.35)
      nearRidge.lerp(new THREE.Color('#422648'), 0.35)
      farBase.lerp(new THREE.Color('#4c2d52'), 0.35)
      farRidge.lerp(new THREE.Color('#754764'), 0.35)
    }
    ;(nearMat.uniforms.uBaseColor.value as THREE.Color).copy(nearBase)
    ;(nearMat.uniforms.uRidgeColor.value as THREE.Color).copy(nearRidge)
    ;(nearMat.uniforms.uMistColor.value as THREE.Color).copy(mistCol)
    nearMat.uniforms.uMistAmt.value = deepNight ? 0.18 : twilight ? 0.16 : 0.18
    ;(farMat.uniforms.uBaseColor.value as THREE.Color).copy(farBase)
    ;(farMat.uniforms.uRidgeColor.value as THREE.Color).copy(farRidge)
    ;(farMat.uniforms.uMistColor.value as THREE.Color).copy(mistCol)
    farMat.uniforms.uMistAmt.value = deepNight ? 0.32 : twilight ? 0.28 : 0.34
  }
  applyColors(palette)

  return { recolor: applyColors }
}

/** Sculpted V-notched water lily pads, floating lotus blossoms & pondside swaying cattail reeds. */
export function buildPondEcosystem(
  world: GardenWorld,
  palette: ScenePalette,
  root: THREE.Group,
  track: TrackFn,
): {
  recolor: (p: ScenePalette) => void
  tick: (timeSec: number) => void
  pondLight: THREE.PointLight
} {
  const rng = gardenRng(912)

  // True V-notched lily pad shape
  const padShape = new THREE.Shape()
  const notch = 0.26
  padShape.moveTo(0, 0)
  padShape.absarc(0, 0, 0.38, notch, Math.PI * 2 - notch, false)
  padShape.lineTo(0, 0)
  const padGeo = track(new THREE.ShapeGeometry(padShape, 18))

  const padMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.hills[1] ?? '#2c5a3f').lerp(new THREE.Color('#2d6a4f'), 0.45),
      roughness: 0.58,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  )
  const lotusPetalMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffe4ef',
      emissive: '#f9a8d4',
      emissiveIntensity: 0.28,
      roughness: 0.38,
      side: THREE.DoubleSide,
    }),
  )
  const lotusCoreMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fde047',
      emissive: '#facc15',
      emissiveIntensity: 0.55,
      roughness: 0.35,
    }),
  )

  const petalGeo = track(new THREE.ConeGeometry(0.065, 0.16, 5))
  const coreGeo = track(new THREE.SphereGeometry(0.055, 8, 6))

  const lilyPads: { group: THREE.Group; baseY: number; phase: number }[] = []
  const padClusters = [
    { r: world.pond.radius * 0.78, a: 0.95, scale: 1.15, bloom: true },
    { r: world.pond.radius * 0.84, a: 1.16, scale: 0.78, bloom: false },
    { r: world.pond.radius * 0.58, a: 2.72, scale: 1.05, bloom: true },
    { r: world.pond.radius * 0.68, a: 2.94, scale: 0.72, bloom: false },
    { r: world.pond.radius * 0.75, a: 4.18, scale: 1.2, bloom: true },
    { r: world.pond.radius * 0.82, a: 4.38, scale: 0.82, bloom: false },
    { r: world.pond.radius * 0.46, a: 5.52, scale: 0.95, bloom: false },
    { r: world.pond.radius * 0.76, a: 5.75, scale: 1.08, bloom: true },
  ]

  padClusters.forEach((cfg, idx) => {
    const g = new THREE.Group()
    const pad = new THREE.Mesh(padGeo, padMat)
    pad.rotation.x = -Math.PI / 2
    pad.rotation.z = rng() * Math.PI * 2
    pad.scale.setScalar(cfg.scale)
    pad.receiveShadow = true
    g.add(pad)

    if (cfg.bloom) {
      // Multi-tiered glowing floating water lotus
      for (let tier = 0; tier < 2; tier++) {
        const count = tier === 0 ? 8 : 6
        const tilt = tier === 0 ? 0.95 : 0.48
        const rOff = tier === 0 ? 0.08 : 0.045
        for (let p = 0; p < count; p++) {
          const ang = (p / count) * Math.PI * 2 + tier * 0.35
          const pet = new THREE.Mesh(petalGeo, lotusPetalMat)
          pet.scale.set(0.85, tier === 0 ? 1.0 : 0.82, 0.32)
          pet.position.set(Math.cos(ang) * rOff, 0.055 + tier * 0.025, Math.sin(ang) * rOff)
          pet.rotation.y = -ang + Math.PI / 2
          pet.rotation.x = tilt
          g.add(pet)
        }
      }
      const core = new THREE.Mesh(coreGeo, lotusCoreMat)
      core.position.y = 0.085
      g.add(core)
    }

    g.position.set(
      world.pond.x + Math.cos(cfg.a) * cfg.r,
      0.068,
      world.pond.z + Math.sin(cfg.a) * cfg.r,
    )
    root.add(g)
    lilyPads.push({ group: g, baseY: 0.068, phase: idx * 1.1 })
  })

  // Pondside cattails & tall arching reeds framing the shoreline
  const reedMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.hills[1] ?? '#2d5a3e').lerp(new THREE.Color('#3b6e4c'), 0.45),
      roughness: 0.78,
    }),
  )
  const cattailMat = track(
    new THREE.MeshStandardMaterial({ color: '#5c3a21', roughness: 0.9 }),
  )
  const reedGeo = track(new THREE.CylinderGeometry(0.012, 0.026, 1.35, 5))
  const headGeo = track(new THREE.CapsuleGeometry(0.036, 0.16, 4, 6))

  const reedGroups: { group: THREE.Group; phase: number }[] = []
  const reedAngles = [0.28, 0.42, 1.55, 1.72, 2.35, 3.35, 3.52, 4.78, 5.1, 5.95]
  reedAngles.forEach((baseA, idx) => {
    const cluster = new THREE.Group()
    const rx = world.pond.x + Math.cos(baseA) * (world.pond.radius + 0.18)
    const rz = world.pond.z + Math.sin(baseA) * (world.pond.radius + 0.18)
    const stalks = 4 + (idx % 3)
    for (let s = 0; s < stalks; s++) {
      const hScale = 0.72 + rng() * 0.55
      const stalk = new THREE.Mesh(reedGeo, reedMat)
      const ox = (rng() - 0.5) * 0.55
      const oz = (rng() - 0.5) * 0.55
      stalk.scale.set(1, hScale, 1)
      stalk.position.set(ox, 0.66 * hScale, oz)
      stalk.rotation.z = (rng() - 0.5) * 0.24
      stalk.rotation.x = (rng() - 0.5) * 0.24
      cluster.add(stalk)

      if (s % 2 === 0) {
        const head = new THREE.Mesh(headGeo, cattailMat)
        head.position.set(ox + Math.sin(stalk.rotation.z) * -0.4, 1.12 * hScale, oz)
        cluster.add(head)
      }
    }
    cluster.position.set(rx, 0, rz)
    root.add(cluster)
    reedGroups.push({ group: cluster, phase: idx * 0.85 })
  })

  // Warm floating candlelight PointLight over the pond surface
  const pondLight = new THREE.PointLight('#ffca7a', 1.4, 14, 1.6)
  pondLight.position.set(world.pond.x, 1.15, world.pond.z)
  root.add(pondLight)

  return {
    pondLight,
    tick: (timeSec) => {
      for (const lp of lilyPads) {
        lp.group.position.y = lp.baseY + Math.sin(timeSec * 1.4 + lp.phase) * 0.008
      }
      for (const rg of reedGroups) {
        rg.group.rotation.z = Math.sin(timeSec * 1.3 + rg.phase) * 0.045
      }
      pondLight.intensity = pondLight.userData.baseIntensity
        ? (pondLight.userData.baseIntensity as number) * (0.92 + 0.08 * Math.sin(timeSec * 4.7))
        : pondLight.intensity
    },
    recolor: (next) => {
      const star = next.starAlpha ?? 0
      padMat.color.set(next.hills[1] ?? '#2c5a3f').lerp(new THREE.Color('#2d6a4f'), 0.4)
      reedMat.color.set(next.hills[1] ?? '#2d5a3e').lerp(new THREE.Color('#3b6e4c'), 0.35)
      lotusPetalMat.emissiveIntensity = star > 0.22 ? 0.52 : 0.25
      const baseInt = star > 0.45 ? 3.2 : star > 0.2 ? 2.1 : 0.45
      pondLight.userData.baseIntensity = baseInt
      pondLight.intensity = baseInt
      pondLight.color.set(next.glow ?? '#ffca7a')
    },
  }
}

/** Sculpted gnarled Ancient Grandfather Sakura Tree with sweeping curved branches & layered blossoms. */
export function buildGrandfatherSakura(
  x: number,
  z: number,
  palette: ScenePalette,
  parent: THREE.Group,
  track: TrackFn,
): { recolor: (p: ScenePalette) => void } {
  const sakuraGroup = new THREE.Group()
  sakuraGroup.name = 'grove:sakura_tree'

  const barkMat = track(
    new THREE.MeshStandardMaterial({
      color: '#4a2e20',
      roughness: 0.9,
      metalness: 0.02,
    }),
  )

  // Sweeping curved trunk via TubeGeometry
  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.18, 1.3, 0.1),
    new THREE.Vector3(-0.12, 2.7, -0.08),
    new THREE.Vector3(0.05, 4.1, 0.05),
  ])
  const trunkGeo = track(new THREE.TubeGeometry(trunkCurve, 14, 0.44, 10, false))
  // Taper trunk smoothly from gnarled base to crown
  const tPos = trunkGeo.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < tPos.count; i++) {
    const py = tPos.getY(i)
    const frac = Math.max(0, Math.min(1, py / 4.2))
    const scale = 1.45 - frac * 0.72
    const center = trunkCurve.getPointAt(frac)
    tPos.setX(i, center.x + (tPos.getX(i) - center.x) * scale)
    tPos.setZ(i, center.z + (tPos.getZ(i) - center.z) * scale)
  }
  trunkGeo.computeVertexNormals()
  const trunkMesh = new THREE.Mesh(trunkGeo, barkMat)
  trunkMesh.castShadow = true
  trunkMesh.receiveShadow = true
  sakuraGroup.add(trunkMesh)

  // Flared ancient roots
  const rootGeo = track(new THREE.ConeGeometry(0.32, 1.45, 7))
  for (let r = 0; r < 6; r++) {
    const ang = (r / 6) * Math.PI * 2 + 0.25
    const rootMesh = new THREE.Mesh(rootGeo, barkMat)
    rootMesh.position.set(Math.cos(ang) * 0.62, 0.35, Math.sin(ang) * 0.62)
    rootMesh.rotation.z = -Math.cos(ang) * 0.95
    rootMesh.rotation.x = Math.sin(ang) * 0.95
    rootMesh.castShadow = true
    sakuraGroup.add(rootMesh)
  }

  // 6 sweeping curved primary boughs reaching outward
  const boughDefs = [
    [new THREE.Vector3(0, 3.2, 0), new THREE.Vector3(-1.8, 4.3, 0.9), new THREE.Vector3(-3.3, 4.6, 1.5)],
    [new THREE.Vector3(0, 3.3, 0), new THREE.Vector3(1.9, 4.4, 0.8), new THREE.Vector3(3.4, 4.7, 1.3)],
    [new THREE.Vector3(0, 3.5, 0), new THREE.Vector3(0.4, 4.6, 2.0), new THREE.Vector3(0.7, 4.5, 3.3)],
    [new THREE.Vector3(0, 3.4, 0), new THREE.Vector3(-1.5, 4.8, -1.5), new THREE.Vector3(-2.8, 5.2, -2.4)],
    [new THREE.Vector3(0, 3.5, 0), new THREE.Vector3(1.6, 4.9, -1.4), new THREE.Vector3(2.9, 5.3, -2.2)],
    [new THREE.Vector3(0, 3.9, 0), new THREE.Vector3(-0.2, 5.3, 0.1), new THREE.Vector3(0.1, 6.2, -0.2)],
  ]

  const canopyCenters: THREE.Vector3[] = []
  for (const pts of boughDefs) {
    const curve = new THREE.CatmullRomCurve3(pts)
    const bGeo = track(new THREE.TubeGeometry(curve, 10, 0.18, 7, false))
    const bMesh = new THREE.Mesh(bGeo, barkMat)
    bMesh.castShadow = true
    sakuraGroup.add(bMesh)
    canopyCenters.push(pts[1], pts[2])
  }

  // 132 lush layered translucent sakura blossom clusters (InstancedMesh with ivory/rose/blush variation)
  const blossomGeo = track(new THREE.IcosahedronGeometry(1, 1))
  const blossomMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#f472b6',
      emissiveIntensity: 0.34,
      roughness: 0.52,
      metalness: 0.02,
    }),
  )
  const blossomCount = 132
  const blossomInst = new THREE.InstancedMesh(blossomGeo, blossomMat, blossomCount)
  blossomInst.castShadow = true
  const rng = gardenRng(1507)
  const dummy = new THREE.Object3D()
  const blossomTones = [
    new THREE.Color('#fff1f5'),
    new THREE.Color('#ffd6e8'),
    new THREE.Color('#fbcfe8'),
    new THREE.Color('#f9a8d4'),
    new THREE.Color('#ffe4ec'),
  ]

  for (let i = 0; i < blossomCount; i++) {
    const anchor = canopyCenters[i % canopyCenters.length]
    const theta = rng() * Math.PI * 2
    const rad = rng() * 1.65
    const yOff = (rng() - 0.35) * 1.15
    const sx = 0.42 + rng() * 0.52
    const sy = sx * (0.58 + rng() * 0.25)
    const sz = sx * (0.85 + rng() * 0.3)
    dummy.position.set(anchor.x + Math.cos(theta) * rad, anchor.y + yOff, anchor.z + Math.sin(theta) * rad)
    dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI)
    dummy.scale.set(sx, sy, sz)
    dummy.updateMatrix()
    blossomInst.setMatrixAt(i, dummy.matrix)
    blossomInst.setColorAt(i, blossomTones[Math.floor(rng() * blossomTones.length)])
  }
  blossomInst.instanceMatrix.needsUpdate = true
  if (blossomInst.instanceColor) blossomInst.instanceColor.needsUpdate = true
  sakuraGroup.add(blossomInst)

  // Soft magical pink-gold glow under the canopy
  const sakuraGlow = createGlowHaloSprite('#fbcfe8', 6.5, 0.24)
  sakuraGlow.position.set(0, 4.8, 0)
  sakuraGroup.add(sakuraGlow)

  const sakuraLight = new THREE.PointLight('#fbcfe8', 1.4, 15, 1.6)
  sakuraLight.position.set(0, 4.2, 0.5)
  sakuraGroup.add(sakuraLight)

  sakuraGroup.position.set(x, 0, z)
  parent.add(sakuraGroup)

  return {
    recolor: (next) => {
      const star = next.starAlpha ?? 0
      blossomMat.emissiveIntensity = star > 0.35 ? 0.56 : star > 0.18 ? 0.42 : 0.22
      sakuraLight.intensity = star > 0.35 ? 2.4 : star > 0.18 ? 1.6 : 0.45
    },
  }
}

/** Graceful botanical entrance pergola draped in flowering wisteria & glowing hanging lanterns. */
export function buildOrnatePergola(
  zPos: number,
  woodMat: THREE.Material,
  stoneMat: THREE.Material,
  _ivyMat: THREE.Material,
  palette: ScenePalette,
  root: THREE.Group,
  track: TrackFn,
): { recolor: (p: ScenePalette) => void; light: THREE.PointLight } {
  const group = new THREE.Group()
  const archW = 3.9
  const archH = 3.1
  const archD = 1.45

  const postGeo = track(new THREE.BoxGeometry(0.18, archH, 0.18))
  const plinthGeo = track(new THREE.BoxGeometry(0.32, 0.28, 0.32))
  const leafGeo = track(new THREE.IcosahedronGeometry(0.11, 1))
  const vineLeafMat = track(
    new THREE.MeshStandardMaterial({
      color: '#3f7644',
      emissive: '#1e3a22',
      emissiveIntensity: 0.16,
      roughness: 0.74,
    }),
  )
  const blossomPuffGeo = track(new THREE.IcosahedronGeometry(0.068, 1))
  const wisteriaMat = track(
    new THREE.MeshStandardMaterial({
      color: '#f3e8ff',
      emissive: '#c084fc',
      emissiveIntensity: 0.22,
      roughness: 0.52,
    }),
  )
  const wisteriaBlushMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fce7f3',
      emissive: '#f472b6',
      emissiveIntensity: 0.2,
      roughness: 0.52,
    }),
  )
  const rng = gardenRng(2109)

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = (sx * archW) / 2
      const pz = (sz * archD) / 2
      const plinth = new THREE.Mesh(plinthGeo, stoneMat)
      plinth.position.set(px, 0.14, pz)
      plinth.receiveShadow = true
      group.add(plinth)

      const post = new THREE.Mesh(postGeo, woodMat)
      post.position.set(px, archH / 2, pz)
      post.castShadow = true
      group.add(post)

      // Helical climbing vine stem spiraling organically up each timber post with delicate leaves
      const vinePts: THREE.Vector3[] = []
      const turns = 2.6
      const steps = 20
      for (let s = 0; s <= steps; s++) {
        const frac = s / steps
        const ang = frac * Math.PI * 2 * turns + sx * 1.1 + sz * 0.7
        const vr = 0.125
        vinePts.push(new THREE.Vector3(px + Math.cos(ang) * vr, 0.28 + frac * (archH - 0.35), pz + Math.sin(ang) * vr))
      }
      const vineCurve = new THREE.CatmullRomCurve3(vinePts)
      const vineStem = new THREE.Mesh(track(new THREE.TubeGeometry(vineCurve, 24, 0.022, 5, false)), vineLeafMat)
      group.add(vineStem)

      for (let iv = 1; iv < 18; iv++) {
        const frac = iv / 18
        const pt = vineCurve.getPointAt(frac)
        const ang = frac * Math.PI * 2 * turns + sx * 1.1
        const leaf = new THREE.Mesh(leafGeo, vineLeafMat)
        leaf.position.set(pt.x + Math.cos(ang) * 0.04, pt.y, pt.z + Math.sin(ang) * 0.04)
        leaf.rotation.set((rng() - 0.5) * 0.7, ang, (rng() - 0.5) * 0.7)
        leaf.scale.set(0.58 + rng() * 0.35, 0.26 + rng() * 0.18, 0.72 + rng() * 0.35)
        group.add(leaf)
        if (iv % 4 === 0) {
          const bud = new THREE.Mesh(blossomPuffGeo, iv % 8 === 0 ? wisteriaBlushMat : wisteriaMat)
          bud.position.set(pt.x + Math.cos(ang) * 0.07, pt.y - 0.04, pt.z + Math.sin(ang) * 0.07)
          bud.scale.setScalar(0.52)
          group.add(bud)
        }
      }
    }
  }

  // Gently arched curved overhead beams + timber rafters
  for (const sz of [-archD / 2, 0, archD / 2]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-archW / 2 - 0.35, archH - 0.05, sz),
      new THREE.Vector3(-archW / 4, archH + 0.38, sz),
      new THREE.Vector3(0, archH + 0.52, sz),
      new THREE.Vector3(archW / 4, archH + 0.38, sz),
      new THREE.Vector3(archW / 2 + 0.35, archH - 0.05, sz),
    ])
    const archBeam = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 16, 0.085, 6, false)), woodMat)
    archBeam.castShadow = true
    group.add(archBeam)
  }

  // Longitudinal purlins
  const purlinGeo = track(new THREE.BoxGeometry(0.11, 0.11, archD + 0.65))
  for (let p = -2; p <= 2; p++) {
    const u = p / 2
    const x = u * (archW * 0.48)
    const y = archH + 0.52 * (1 - u * u * 0.88)
    const purlin = new THREE.Mesh(purlinGeo, woodMat)
    purlin.position.set(x, y, 0)
    purlin.castShadow = true
    group.add(purlin)
  }

  // Draped foliage canopy + cascading grape-cluster wisteria racemes hanging softly from the arch
  for (let w = 0; w < 18; w++) {
    const u = (w / 17) * 2 - 1
    const wx = u * (archW * 0.47)
    const wy = archH + 0.46 * (1 - u * u * 0.82)
    const wz = (rng() - 0.5) * archD
    const leaf = new THREE.Mesh(leafGeo, vineLeafMat)
    leaf.position.set(wx, wy + 0.06, wz)
    leaf.scale.set(1.9, 0.72, 1.6)
    group.add(leaf)

    // 3–4 cascading soft floral puffs tapering downward like real wisteria blossoms
    const tiers = 3 + (w % 2)
    const bMat = w % 3 === 0 ? wisteriaBlushMat : wisteriaMat
    for (let t = 0; t < tiers; t++) {
      const puff = new THREE.Mesh(blossomPuffGeo, bMat)
      const taper = 1 - t * 0.22
      puff.position.set(
        wx + (rng() - 0.5) * 0.04,
        wy - 0.08 - t * 0.11,
        wz + (rng() - 0.5) * 0.04,
      )
      puff.scale.set(taper * 1.05, taper * 1.15, taper * 1.05)
      group.add(puff)
    }
  }

  // Two warm glowing hanging entrance lanterns
  const lanternGlassMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fff4d4',
      emissive: '#ffb84d',
      emissiveIntensity: 1.5,
      roughness: 0.2,
    }),
  )
  const cordGeo = track(new THREE.CylinderGeometry(0.012, 0.012, 0.45, 5))
  const bodyGeo = track(new THREE.CylinderGeometry(0.11, 0.09, 0.24, 8))
  const capGeo = track(new THREE.ConeGeometry(0.16, 0.11, 6))
  const halos: THREE.Sprite[] = []

  for (const sx of [-1, 1]) {
    const lx = sx * (archW * 0.34)
    const ly = archH - 0.18
    const cord = new THREE.Mesh(cordGeo, woodMat)
    cord.position.set(lx, ly + 0.3, 0)
    group.add(cord)

    const body = new THREE.Mesh(bodyGeo, lanternGlassMat)
    body.position.set(lx, ly, 0)
    group.add(body)

    const cap = new THREE.Mesh(capGeo, woodMat)
    cap.position.set(lx, ly + 0.16, 0)
    group.add(cap)

    const halo = createGlowHaloSprite(palette.glow ?? '#ffcf70', 1.35, 0.65)
    halo.position.set(lx, ly, 0)
    group.add(halo)
    halos.push(halo)
  }

  const light = new THREE.PointLight('#ffca78', 1.8, 12, 1.5)
  light.position.set(0, archH - 0.25, 0)
  group.add(light)

  group.position.set(0, 0, zPos)
  root.add(group)

  return {
    light,
    recolor: (next) => {
      const star = next.starAlpha ?? 0
      const glowFactor = star > 0.45 ? 2.1 : star > 0.2 ? 1.5 : 0.45
      lanternGlassMat.emissiveIntensity = glowFactor
      light.intensity = star > 0.45 ? 3.0 : star > 0.2 ? 2.1 : 0.4
      wisteriaMat.emissiveIntensity = star > 0.22 ? 0.38 : 0.16
      wisteriaBlushMat.emissiveIntensity = star > 0.22 ? 0.34 : 0.14
      vineLeafMat.color.set(star > 0.55 ? '#1f4238' : star > 0.2 ? '#3e5c3a' : '#3f7644')
      for (const h of halos) {
        ;(h.material as THREE.SpriteMaterial).opacity = star > 0.2 ? 0.72 : 0.22
      }
    },
  }
}

/** Ornate Torii / Moon-Gate Sanctuary archway with hanging lanterns. */
export function buildSanctuaryArchway(
  x: number,
  z: number,
  woodMat: THREE.Material,
  stoneMat: THREE.Material,
  palette: ScenePalette,
  parent: THREE.Group,
  track: TrackFn,
): { recolor: (p: ScenePalette) => void } {
  const scArch = new THREE.Group()

  // Tapered timber columns on carved stone plinths
  const plinthGeo = track(new THREE.CylinderGeometry(0.28, 0.34, 0.36, 10))
  const pillarGeo = track(new THREE.CylinderGeometry(0.15, 0.19, 2.85, 10))
  for (const sx of [-2.0, 2.0]) {
    const plinth = new THREE.Mesh(plinthGeo, stoneMat)
    plinth.position.set(sx, 0.18, 0)
    plinth.receiveShadow = true
    scArch.add(plinth)

    const post = new THREE.Mesh(pillarGeo, woodMat)
    post.position.set(sx, 1.58, 0)
    post.castShadow = true
    scArch.add(post)
  }

  // Lower tie beam
  const tieBeam = new THREE.Mesh(track(new THREE.BoxGeometry(4.65, 0.16, 0.22)), woodMat)
  tieBeam.position.set(0, 2.48, 0)
  tieBeam.castShadow = true
  scArch.add(tieBeam)

  // Gracefully upturned curved upper Torii lintel
  const lintelCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-2.85, 3.16, 0),
    new THREE.Vector3(-1.5, 2.94, 0),
    new THREE.Vector3(0, 2.9, 0),
    new THREE.Vector3(1.5, 2.94, 0),
    new THREE.Vector3(2.85, 3.16, 0),
  ])
  const lintelMesh = new THREE.Mesh(track(new THREE.TubeGeometry(lintelCurve, 20, 0.14, 8, false)), woodMat)
  lintelMesh.castShadow = true
  scArch.add(lintelMesh)

  // Hanging sanctuary glowing lanterns
  const lanternMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fef3c7',
      emissive: '#fbbf24',
      emissiveIntensity: 1.55,
      roughness: 0.25,
    }),
  )
  const orbGeo = track(new THREE.SphereGeometry(0.14, 10, 8))
  const halos: THREE.Sprite[] = []
  for (const sx of [-1.42, 1.42]) {
    const orb = new THREE.Mesh(orbGeo, lanternMat)
    orb.scale.set(0.85, 1.25, 0.85)
    orb.position.set(sx, 2.15, 0)
    scArch.add(orb)

    const halo = createGlowHaloSprite(palette.glow ?? '#ffd98a', 1.4, 0.72)
    halo.position.set(sx, 2.15, 0)
    scArch.add(halo)
    halos.push(halo)
  }

  scArch.position.set(x, 0, z)
  parent.add(scArch)

  return {
    recolor: (next) => {
      const star = next.starAlpha ?? 0
      lanternMat.emissiveIntensity = star > 0.35 ? 2.2 : star > 0.18 ? 1.5 : 0.48
      for (const h of halos) {
        ;(h.material as THREE.SpriteMaterial).opacity = star > 0.2 ? 0.78 : 0.24
      }
    },
  }
}

/** Cozy cottage garden shed with warm glowing window, pitched eaves & flowerbox. */
export function buildCozyGardenShed(
  shedSpec: GardenWorld['shed'],
  woodMat: THREE.Material,
  roofMat: THREE.Material,
  stoneMat: THREE.Material,
  palette: ScenePalette,
  root: THREE.Group,
  track: TrackFn,
): { recolor: (p: ScenePalette) => void } {
  const shed = new THREE.Group()
  const w = shedSpec.width
  const d = shedSpec.depth

  // Stone foundation
  const base = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.2, 0.25, d + 0.2)), stoneMat)
  base.position.y = 0.125
  base.receiveShadow = true
  shed.add(base)

  // Timber cabin body
  const body = new THREE.Mesh(track(new THREE.BoxGeometry(w, 2.4, d)), woodMat)
  body.position.y = 1.4
  body.castShadow = true
  body.receiveShadow = true
  shed.add(body)

  // Pitched roof with generous overhang
  const roofMesh = new THREE.Mesh(
    track(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 1.35, 4)),
    roofMat,
  )
  roofMesh.position.y = 3.25
  roofMesh.rotation.y = Math.PI / 4
  roofMesh.castShadow = true
  shed.add(roofMesh)

  // Cozy stone chimney
  const chimney = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 1.15, 0.42)), stoneMat)
  chimney.position.set(w * 0.28, 3.55, -d * 0.15)
  shed.add(chimney)

  // Warm glowing cottage window on front wall
  const windowMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fef3c7',
      emissive: '#f59e0b',
      emissiveIntensity: 1.45,
      roughness: 0.2,
    }),
  )
  const winPane = new THREE.Mesh(track(new THREE.PlaneGeometry(0.95, 0.85)), windowMat)
  winPane.position.set(w * 0.2, 1.65, d / 2 + 0.02)
  shed.add(winPane)

  // Window glow halo & porch lantern light
  const winHalo = createGlowHaloSprite(palette.glow ?? '#ffca7a', 2.4, 0.5)
  winHalo.position.set(w * 0.2, 1.65, d / 2 + 0.18)
  shed.add(winHalo)

  const door = new THREE.Mesh(track(new THREE.BoxGeometry(0.92, 1.85, 0.08)), roofMat)
  door.position.set(-w * 0.22, 1.12, d / 2 + 0.02)
  shed.add(door)

  shed.position.set(shedSpec.x, 0, shedSpec.z)
  shed.rotation.y = shedSpec.yaw
  root.add(shed)

  return {
    recolor: (next) => {
      const star = next.starAlpha ?? 0
      windowMat.emissiveIntensity = star > 0.35 ? 2.1 : star > 0.18 ? 1.45 : 0.32
      ;(winHalo.material as THREE.SpriteMaterial).opacity = star > 0.2 ? 0.56 : 0.1
    },
  }
}
