import * as THREE from 'three'
import { gardenRng } from '@/lib/garden/prng'
import type { ScenePalette } from '@/lib/garden/palettes'
import type { GardenWorld } from '@/lib/open-world/types'
import { createGlowHaloSprite } from './atmosphere'

type TrackFn = <T extends { dispose: () => void }>(obj: T) => T

/**
 * Encircling lush botanical woodland grove + mossy stone border pillars
 * replacing the monotonous perimeter picket fence in watercolor walk mode.
 */
export function buildWoodlandPerimeter(
  world: GardenWorld,
  palette: ScenePalette,
  root: THREE.Group,
  track: TrackFn,
): { recolor: (p: ScenePalette) => void } {
  const rng = gardenRng(4921)
  const halfX = world.bounds.maxX
  const halfZ = world.bounds.maxZ

  // ── Low mossy garden stone wall pillars & coping around the perimeter ──
  const stoneWallMat = track(
    new THREE.MeshStandardMaterial({
      color: '#6b6760',
      roughness: 0.94,
      metalness: 0.02,
    }),
  )
  const wallPostGeo = track(new THREE.BoxGeometry(0.62, 0.92, 0.62))
  const wallSegGeo = track(new THREE.BoxGeometry(1, 0.56, 0.36))
  const wallPosts: THREE.Matrix4[] = []
  const wallSegs: THREE.Matrix4[] = []
  const dummy = new THREE.Object3D()

  const addWallEdge = (ax: number, az: number, bx: number, bz: number) => {
    const dist = Math.hypot(bx - ax, bz - az)
    const count = Math.max(4, Math.round(dist / 4.2))
    for (let i = 0; i <= count; i++) {
      const t = i / count
      const x = ax + (bx - ax) * t
      const z = az + (bz - az) * t
      if (Math.abs(x) < 3.4 && Math.abs(z - world.gate.z) < 2.2) continue
      dummy.position.set(x, 0.44, z)
      dummy.rotation.set(0, (rng() - 0.5) * 0.08, 0)
      dummy.scale.set(1, 0.92 + rng() * 0.16, 1)
      dummy.updateMatrix()
      wallPosts.push(dummy.matrix.clone())

      if (i < count) {
        const nx = ax + (bx - ax) * ((i + 1) / count)
        const nz = az + (bz - az) * ((i + 1) / count)
        const mx = (x + nx) * 0.5
        const mz = (z + nz) * 0.5
        if (Math.abs(mx) < 3.4 && Math.abs(mz - world.gate.z) < 2.2) continue
        const segLen = Math.hypot(nx - x, nz - z)
        dummy.position.set(mx, 0.28, mz)
        dummy.rotation.set(0, Math.atan2(nx - x, nz - z) + Math.PI / 2, 0)
        dummy.scale.set(segLen, 1, 1)
        dummy.updateMatrix()
        wallSegs.push(dummy.matrix.clone())
      }
    }
  }
  addWallEdge(-halfX, -halfZ, halfX, -halfZ)
  addWallEdge(halfX, -halfZ, halfX, halfZ)
  addWallEdge(halfX, halfZ, -halfX, halfZ)
  addWallEdge(-halfX, halfZ, -halfX, -halfZ)

  const postInst = new THREE.InstancedMesh(wallPostGeo, stoneWallMat, wallPosts.length)
  wallPosts.forEach((m, i) => postInst.setMatrixAt(i, m))
  postInst.instanceMatrix.needsUpdate = true
  postInst.receiveShadow = true
  root.add(postInst)

  const segInst = new THREE.InstancedMesh(wallSegGeo, stoneWallMat, wallSegs.length)
  wallSegs.forEach((m, i) => segInst.setMatrixAt(i, m))
  segInst.instanceMatrix.needsUpdate = true
  segInst.receiveShadow = true
  root.add(segInst)

  // ── Encircling layered woodland grove (pines + broadleaf canopies) ──
  const trunkGeo = track(new THREE.CylinderGeometry(0.18, 0.34, 3.6, 7))
  const pineGeo1 = track(new THREE.ConeGeometry(1.75, 4.4, 8))
  const pineGeo2 = track(new THREE.ConeGeometry(1.3, 3.8, 8))
  const crownGeo = track(new THREE.IcosahedronGeometry(2.1, 2))

  const trunkMat = track(new THREE.MeshStandardMaterial({ color: '#452e22', roughness: 0.92 }))
  const pineMat = track(new THREE.MeshStandardMaterial({ color: '#264d38', roughness: 0.88 }))
  const oakMat = track(new THREE.MeshStandardMaterial({ color: '#356641', roughness: 0.86 }))

  const pineCount = 62
  const oakCount = 46
  const totalTrees = pineCount + oakCount

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, totalTrees)
  const pineLowerInst = new THREE.InstancedMesh(pineGeo1, pineMat, pineCount)
  const pineUpperInst = new THREE.InstancedMesh(pineGeo2, pineMat, pineCount)
  const oakCrownInst = new THREE.InstancedMesh(crownGeo, oakMat, oakCount)

  const treeColor = new THREE.Color()
  let tIdx = 0
  let pIdx = 0
  let oIdx = 0

  for (let i = 0; i < totalTrees; i++) {
    const ang = (i / totalTrees) * Math.PI * 2 + (rng() - 0.5) * 0.08
    // Leave an inviting open entry framing south of the entrance gate
    const tx = Math.cos(ang) * (42.5 + rng() * 8.5)
    const tz = Math.sin(ang) * (42.5 + rng() * 8.5)
    if (Math.abs(tx) < 7.5 && tz > 34) {
      // Shift away from the front gate opening
      const shiftX = tx < 0 ? -9.5 - rng() * 5 : 9.5 + rng() * 5
      dummy.position.set(shiftX, 1.8, tz)
    } else {
      dummy.position.set(tx, 1.8, tz)
    }
    const baseX = dummy.position.x
    const baseZ = dummy.position.z
    const hScale = 0.82 + rng() * 0.92

    dummy.position.set(baseX, 1.65 * hScale, baseZ)
    dummy.rotation.set(0, rng() * Math.PI * 2, (rng() - 0.5) * 0.06)
    dummy.scale.set(0.85 + rng() * 0.4, hScale, 0.85 + rng() * 0.4)
    dummy.updateMatrix()
    trunkInst.setMatrixAt(tIdx++, dummy.matrix)

    const shade = 0.78 + rng() * 0.42
    treeColor.setRGB(shade, shade * (0.96 + rng() * 0.08), shade * 0.94)

    if (i % 5 !== 0 && pIdx < pineCount) {
      dummy.position.set(baseX, 3.8 * hScale, baseZ)
      dummy.scale.set(hScale * 0.95, hScale * 1.05, hScale * 0.95)
      dummy.updateMatrix()
      pineLowerInst.setMatrixAt(pIdx, dummy.matrix)
      pineLowerInst.setColorAt(pIdx, treeColor)

      dummy.position.set(baseX, 6.2 * hScale, baseZ)
      dummy.scale.set(hScale * 0.88, hScale * 1.02, hScale * 0.88)
      dummy.updateMatrix()
      pineUpperInst.setMatrixAt(pIdx, dummy.matrix)
      pineUpperInst.setColorAt(pIdx, treeColor)
      pIdx++
    } else if (oIdx < oakCount) {
      dummy.position.set(baseX, 4.3 * hScale, baseZ)
      dummy.rotation.set(rng() * 0.5, rng() * Math.PI * 2, rng() * 0.5)
      dummy.scale.set(hScale * (1.05 + rng() * 0.35), hScale * (0.8 + rng() * 0.25), hScale * (1.0 + rng() * 0.35))
      dummy.updateMatrix()
      oakCrownInst.setMatrixAt(oIdx, dummy.matrix)
      oakCrownInst.setColorAt(oIdx, treeColor)
      oIdx++
    }
  }

  trunkInst.count = tIdx
  pineLowerInst.count = pIdx
  pineUpperInst.count = pIdx
  oakCrownInst.count = oIdx
  trunkInst.instanceMatrix.needsUpdate = true
  pineLowerInst.instanceMatrix.needsUpdate = true
  pineUpperInst.instanceMatrix.needsUpdate = true
  oakCrownInst.instanceMatrix.needsUpdate = true
  if (pineLowerInst.instanceColor) pineLowerInst.instanceColor.needsUpdate = true
  if (pineUpperInst.instanceColor) pineUpperInst.instanceColor.needsUpdate = true
  if (oakCrownInst.instanceColor) oakCrownInst.instanceColor.needsUpdate = true

  root.add(trunkInst, pineLowerInst, pineUpperInst, oakCrownInst)

  const applyColors = (next: ScenePalette) => {
    const s = next.starAlpha ?? 0
    const deepNight = s >= 0.55
    const tw = s > 0.18 && !deepNight
    const isAutumn = (next.leafAlpha ?? 0) > 0.7 && (next.petalAlpha ?? 0) < 0.2
    const isWinter = (next.snowAlpha ?? 0) > 0.35

    stoneWallMat.color.set(deepNight ? '#344154' : tw ? '#645458' : '#7a756c')
    pineMat.color.set(
      deepNight ? '#152d3c' : tw ? '#2e3c3c' : isWinter ? '#4a6a78' : '#244e37',
    )
    oakMat.color.set(
      deepNight
        ? '#1d3a46'
        : tw
          ? '#4b4c39'
          : isWinter
            ? '#648090'
            : isAutumn
              ? '#9c5a2b'
              : '#366b41',
    )
    trunkMat.color.set(deepNight ? '#241e26' : '#4a3122')
  }
  applyColors(palette)

  return { recolor: applyColors }
}

interface KoiActor {
  group: THREE.Group
  tail: THREE.Mesh
  orbitR: number
  speed: number
  phase: number
  dir: number
  depth: number
}

/** Animated school of graceful articulated Koi fish + expanding concentric pond ripples. */
export function buildAnimatedKoiSchool(
  world: GardenWorld,
  root: THREE.Group,
  track: TrackFn,
): { tick: (timeSec: number) => void } {
  const koiColors = [
    { body: '#ff6b35', accent: '#fff7ed' }, // Kohaku orange-white
    { body: '#fbbf24', accent: '#fef3c7' }, // Yamabuki gold
    { body: '#f8fafc', accent: '#ef4444' }, // Tancho ivory-crimson
    { body: '#f97316', accent: '#1e293b' }, // Showa calico
    { body: '#fde047', accent: '#ffffff' }, // Sunlit lemon koi
  ]

  const bodyGeo = track(new THREE.SphereGeometry(0.11, 10, 8))
  bodyGeo.scale(0.65, 0.55, 2.25)
  const tailGeo = track(new THREE.ConeGeometry(0.085, 0.22, 4))
  tailGeo.rotateX(-Math.PI / 2)
  tailGeo.scale(0.35, 1.0, 1.0)
  const finGeo = track(new THREE.PlaneGeometry(0.12, 0.08))

  const actors: KoiActor[] = []
  koiColors.forEach((kc, idx) => {
    const group = new THREE.Group()
    const bodyMat = track(
      new THREE.MeshStandardMaterial({
        color: kc.body,
        emissive: kc.body,
        emissiveIntensity: 0.34,
        roughness: 0.32,
      }),
    )
    const accentMat = track(
      new THREE.MeshStandardMaterial({
        color: kc.accent,
        emissive: kc.accent,
        emissiveIntensity: 0.22,
        roughness: 0.35,
        side: THREE.DoubleSide,
      }),
    )

    const body = new THREE.Mesh(bodyGeo, bodyMat)
    group.add(body)

    const spot = new THREE.Mesh(track(new THREE.SphereGeometry(0.068, 8, 6)), accentMat)
    spot.scale.set(0.8, 0.5, 1.35)
    spot.position.set(0, 0.032, 0.05)
    group.add(spot)

    const tail = new THREE.Mesh(tailGeo, accentMat)
    tail.position.set(0, 0, -0.24)
    group.add(tail)

    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(finGeo, accentMat)
      fin.rotation.x = -Math.PI / 2
      fin.rotation.z = side * 0.45
      fin.position.set(side * 0.085, -0.01, 0.04)
      group.add(fin)
    }

    const scale = 0.85 + (idx % 3) * 0.2
    group.scale.setScalar(scale)
    root.add(group)

    actors.push({
      group,
      tail,
      orbitR: world.pond.radius * (0.28 + (idx % 4) * 0.13),
      speed: (0.22 + (idx % 3) * 0.07) * (idx % 2 === 0 ? 1 : -1),
      phase: idx * 1.28,
      dir: idx % 2 === 0 ? 1 : -1,
      depth: 0.015 + (idx % 3) * 0.008,
    })
  })

  // Expanding concentric luminous water-ripple rings across the pond
  const rippleRings: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number; cx: number; cz: number }[] = []
  const ringGeo = track(new THREE.RingGeometry(0.88, 1.0, 28))
  const rippleAnchors = [
    { r: world.pond.radius * 0.45, a: 0.5 },
    { r: world.pond.radius * 0.65, a: 2.1 },
    { r: world.pond.radius * 0.35, a: 3.7 },
    { r: world.pond.radius * 0.72, a: 4.9 },
    { r: world.pond.radius * 0.2, a: 1.4 },
  ]
  rippleAnchors.forEach((anc, idx) => {
    const rMat = track(
      new THREE.MeshBasicMaterial({
        color: '#e0f2fe',
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    const mesh = new THREE.Mesh(ringGeo, rMat)
    mesh.rotation.x = -Math.PI / 2
    const cx = world.pond.x + Math.cos(anc.a) * anc.r
    const cz = world.pond.z + Math.sin(anc.a) * anc.r
    mesh.position.set(cx, 0.068, cz)
    root.add(mesh)
    rippleRings.push({ mesh, mat: rMat, phase: idx * 0.72, cx, cz })
  })

  return {
    tick: (timeSec: number) => {
      for (const koi of actors) {
        const ang = timeSec * koi.speed + koi.phase
        const wobbleR = koi.orbitR + Math.sin(timeSec * 0.8 + koi.phase) * 0.42
        const x = world.pond.x + Math.cos(ang) * wobbleR
        const z = world.pond.z + Math.sin(ang) * wobbleR
        const nextAng = ang + 0.05 * koi.dir
        const nx = world.pond.x + Math.cos(nextAng) * wobbleR
        const nz = world.pond.z + Math.sin(nextAng) * wobbleR
        koi.group.position.set(x, koi.depth, z)
        koi.group.rotation.y = Math.atan2(nx - x, nz - z)
        koi.tail.rotation.y = Math.sin(timeSec * 7.5 + koi.phase * 3) * 0.48
      }

      for (const rr of rippleRings) {
        const cycle = (timeSec * 0.36 + rr.phase) % 1
        const radius = 0.25 + cycle * 1.15
        rr.mesh.scale.setScalar(radius)
        rr.mat.opacity = Math.sin(cycle * Math.PI) * 0.24
      }
    },
  }
}

/** Handcrafted timber lakeside viewing pier extending gently onto the pond edge with glowing lanterns. */
export function buildPondViewingDeck(
  world: GardenWorld,
  woodMat: THREE.Material,
  stoneMat: THREE.Material,
  palette: ScenePalette,
  root: THREE.Group,
  track: TrackFn,
): { recolor: (p: ScenePalette) => void } {
  const deck = new THREE.Group()
  const deckW = 2.4
  const deckLen = 2.5

  // Plank deck slats
  const plankGeo = track(new THREE.BoxGeometry(deckW, 0.08, 0.26))
  for (let i = 0; i < 8; i++) {
    const plank = new THREE.Mesh(plankGeo, woodMat)
    plank.position.set(0, 0.22, -deckLen * 0.5 + 0.16 + i * 0.31)
    plank.castShadow = true
    plank.receiveShadow = true
    deck.add(plank)
  }

  // Timber support pilings & corner lantern posts
  const pilingGeo = track(new THREE.CylinderGeometry(0.085, 0.095, 1.05, 8))
  const postGeo = track(new THREE.CylinderGeometry(0.075, 0.085, 1.15, 8))
  const lanternMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fffbeb',
      emissive: '#fbbf24',
      emissiveIntensity: 1.5,
      roughness: 0.25,
    }),
  )
  const orbGeo = track(new THREE.CylinderGeometry(0.09, 0.08, 0.18, 6))
  const capGeo = track(new THREE.ConeGeometry(0.15, 0.1, 6))
  const halos: THREE.Sprite[] = []

  for (const sx of [-deckW * 0.44, deckW * 0.44]) {
    // Support pilings at shore & water end
    for (const sz of [-deckLen * 0.42, deckLen * 0.42]) {
      const piling = new THREE.Mesh(pilingGeo, woodMat)
      piling.position.set(sx, -0.18, sz)
      deck.add(piling)
    }

    // Side handrail
    const rail = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.06, deckLen * 0.86)), woodMat)
    rail.position.set(sx, 0.78, 0)
    deck.add(rail)

    // Water-facing glowing lantern post
    const post = new THREE.Mesh(postGeo, woodMat)
    post.position.set(sx, 0.72, -deckLen * 0.42)
    post.castShadow = true
    deck.add(post)

    const orb = new THREE.Mesh(orbGeo, lanternMat)
    orb.position.set(sx, 1.38, -deckLen * 0.42)
    deck.add(orb)

    const cap = new THREE.Mesh(capGeo, stoneMat)
    cap.position.set(sx, 1.52, -deckLen * 0.42)
    deck.add(cap)

    const halo = createGlowHaloSprite(palette.glow ?? '#ffd27d', 1.15, 0.7)
    halo.position.set(sx, 1.38, -deckLen * 0.42)
    deck.add(halo)
    halos.push(halo)
  }

  // Place deck along the south-southeast pond edge pointing smoothly toward the pond center
  const deckAngle = 1.18
  const r = world.pond.radius + 0.55
  deck.position.set(
    world.pond.x + Math.cos(deckAngle) * r,
    0,
    world.pond.z + Math.sin(deckAngle) * r,
  )
  deck.lookAt(world.pond.x, 0, world.pond.z)
  // lookAt points +Z toward pond; rotate Y by PI so -Z water-end extends over water
  deck.rotation.y += Math.PI
  root.add(deck)

  return {
    recolor: (next) => {
      const s = next.starAlpha ?? 0
      lanternMat.emissiveIntensity = s > 0.45 ? 2.1 : s > 0.18 ? 1.45 : 0.42
      for (const h of halos) {
        ;(h.material as THREE.SpriteMaterial).opacity = s > 0.18 ? 0.75 : 0.2
      }
    },
  }
}

/** Graceful sagging catenary fairy-light string garlands across the pergola, pond lanterns & Sanctuary Gate. */
export function buildFairyLightGarlands(
  world: GardenWorld,
  palette: ScenePalette,
  root: THREE.Group,
  track: TrackFn,
): { recolor: (p: ScenePalette) => void; tick: (timeSec: number) => void } {
  const wireMat = track(new THREE.MeshBasicMaterial({ color: '#26201c' }))
  const bulbGeo = track(new THREE.SphereGeometry(0.042, 6, 6))
  const bulbMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fffbeb',
      emissive: '#fbbf24',
      emissiveIntensity: 1.75,
      roughness: 0.2,
    }),
  )

  const sc = world.sanctuaryCircle ?? { x: 0, z: -25, radius: 7 }
  const deckAngle = 1.18
  const deckR = world.pond.radius + 0.55
  const deckCx = world.pond.x + Math.cos(deckAngle) * deckR
  const deckCz = world.pond.z + Math.sin(deckAngle) * deckR
  const inX = -Math.cos(deckAngle)
  const inZ = -Math.sin(deckAngle)
  const rightX = Math.sin(deckAngle)
  const rightZ = -Math.cos(deckAngle)
  const pierWaterX = deckCx + inX * (2.5 * 0.42)
  const pierWaterZ = deckCz + inZ * (2.5 * 0.42)
  const pierHalfW = 2.4 * 0.44

  const spans: Array<{ a: THREE.Vector3; b: THREE.Vector3; sag: number; bulbs: number }> = [
    // Entrance pergola front & back fairy garlands
    { a: new THREE.Vector3(-1.95, 3.05, 30.52), b: new THREE.Vector3(1.95, 3.05, 30.52), sag: 0.42, bulbs: 9 },
    { a: new THREE.Vector3(-1.95, 3.05, 29.08), b: new THREE.Vector3(1.95, 3.05, 29.08), sag: 0.42, bulbs: 9 },
    // Sanctuary Torii gateway warm garland
    { a: new THREE.Vector3(sc.x - 2.0, 2.48, sc.z + sc.radius), b: new THREE.Vector3(sc.x + 2.0, 2.48, sc.z + sc.radius), sag: 0.36, bulbs: 9 },
    // Warm miniature fairy strand draped between the two Koi Pond viewing pier lanterns
    {
      a: new THREE.Vector3(pierWaterX - rightX * pierHalfW, 1.38, pierWaterZ - rightZ * pierHalfW),
      b: new THREE.Vector3(pierWaterX + rightX * pierHalfW, 1.38, pierWaterZ + rightZ * pierHalfW),
      sag: 0.24,
      bulbs: 5,
    },
  ]

  const halos: { sprite: THREE.Sprite; phase: number; baseOpacity: number }[] = []

  spans.forEach((sp, sIdx) => {
    const mid = sp.a.clone().lerp(sp.b, 0.5)
    mid.y -= sp.sag
    const curve = new THREE.QuadraticBezierCurve3(sp.a, mid, sp.b)
    const wire = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 18, 0.01, 4, false)), wireMat)
    root.add(wire)

    for (let i = 1; i <= sp.bulbs; i++) {
      const t = i / (sp.bulbs + 1)
      const pt = curve.getPoint(t)
      const bulb = new THREE.Mesh(bulbGeo, bulbMat)
      bulb.position.copy(pt)
      bulb.position.y -= 0.04
      root.add(bulb)

      const halo = createGlowHaloSprite(palette.glow ?? '#ffd77a', 0.48, 0.55)
      halo.position.copy(bulb.position)
      root.add(halo)
      halos.push({ sprite: halo, phase: sIdx * 1.3 + i * 0.7, baseOpacity: 0.55 })
    }
  })

  return {
    tick: (timeSec: number) => {
      for (const h of halos) {
        const twinkle = 0.82 + 0.18 * Math.sin(timeSec * 3.1 + h.phase)
        ;(h.sprite.material as THREE.SpriteMaterial).opacity = h.baseOpacity * twinkle
      }
    },
    recolor: (next) => {
      const s = next.starAlpha ?? 0
      bulbMat.emissiveIntensity = s > 0.45 ? 2.2 : s > 0.18 ? 1.65 : 0.38
      const baseOp = s > 0.45 ? 0.72 : s > 0.18 ? 0.52 : 0.12
      for (const h of halos) {
        h.baseOpacity = baseOp
        ;(h.sprite.material as THREE.SpriteMaterial).color.set(next.glow ?? '#ffd77a')
      }
    },
  }
}

export type WalkWeatherMode = 'clear' | 'petals' | 'rain'

/** Toggleable 3D gentle rain streaks with falling animation. */
export function buildWeatherRainSystem(
  root: THREE.Group,
  track: TrackFn,
): {
  setVisible: (visible: boolean) => void
  tick: (dt: number) => void
} {
  const dropCount = 640
  const positions = new Float32Array(dropCount * 6)
  const rng = gardenRng(7711)
  const velocities = new Float32Array(dropCount)

  for (let i = 0; i < dropCount; i++) {
    const x = (rng() - 0.5) * 64
    const y = rng() * 22
    const z = (rng() - 0.5) * 68
    const len = 0.55 + rng() * 0.45
    positions[i * 6] = x
    positions[i * 6 + 1] = y
    positions[i * 6 + 2] = z
    positions[i * 6 + 3] = x + 0.08
    positions[i * 6 + 4] = y - len
    positions[i * 6 + 5] = z + 0.04
    velocities[i] = 15 + rng() * 6
  }

  const geo = track(new THREE.BufferGeometry())
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const mat = track(
    new THREE.LineBasicMaterial({
      color: '#cbd5e1',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  )
  const lines = new THREE.LineSegments(geo, mat)
  lines.visible = false
  lines.frustumCulled = false
  root.add(lines)

  return {
    setVisible: (visible: boolean) => {
      lines.visible = visible
    },
    tick: (dt: number) => {
      if (!lines.visible) return
      const pos = geo.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < dropCount; i++) {
        const dy = velocities[i] * dt
        let y0 = pos.getY(i * 2) - dy
        let y1 = pos.getY(i * 2 + 1) - dy
        if (y0 < 0.05) {
          const len = y0 - y1
          y0 = 20 + (i % 5) * 0.8
          y1 = y0 - Math.max(0.5, Math.abs(len))
        }
        pos.setY(i * 2, y0)
        pos.setY(i * 2 + 1, y1)
      }
      pos.needsUpdate = true
    },
  }
}
