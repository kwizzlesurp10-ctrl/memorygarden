import * as THREE from 'three'
import type { WorldPortal } from '@/lib/open-world/types'
import { getSoftHaloTexture } from '../atmosphere'

/**
 * Diegetic 3D Resonance Archway inside MemoryGarden's 3D Garden Walkthrough.
 * Walking up and pressing E (or clicking it) transitions into the walkable
 * VESPER 3D visual music experience.
 */
export class VesperPortalLandmark {
  readonly root = new THREE.Group()
  private readonly disposables: { dispose: () => void }[] = []
  private readonly veilMat: THREE.ShaderMaterial
  private readonly outerRing: THREE.Mesh
  private readonly innerRing: THREE.Mesh
  private readonly sigilRing: THREE.Mesh
  private readonly motes: THREE.Points
  private readonly moteBase: Float32Array
  private readonly glowLight: THREE.PointLight
  private readonly reducedMotion: boolean
  readonly portal: WorldPortal

  constructor(portal: WorldPortal, reducedMotion: boolean) {
    this.portal = portal
    this.reducedMotion = reducedMotion
    this.root.name = 'vesper-portal-landmark'
    this.root.userData.vesperPortal = true
    this.root.position.set(portal.x, 0, portal.z)
    this.root.rotation.y = portal.yaw

    const track = <T extends { dispose: () => void }>(obj: T): T => {
      this.disposables.push(obj)
      return obj
    }

    const stoneMat = track(
      new THREE.MeshStandardMaterial({
        color: '#252136',
        roughness: 0.78,
        metalness: 0.22,
      }),
    )
    const trimMat = track(
      new THREE.MeshStandardMaterial({
        color: '#9c86f7',
        emissive: '#6e56cf',
        emissiveIntensity: 0.9,
        roughness: 0.3,
        metalness: 0.65,
      }),
    )

    // Stepped octagonal plinth
    const plinthGeo = track(new THREE.CylinderGeometry(2.65, 2.95, 0.22, 8))
    const plinth = new THREE.Mesh(plinthGeo, stoneMat)
    plinth.position.y = 0.11
    plinth.receiveShadow = true
    plinth.userData.vesperPortal = true
    this.root.add(plinth)

    // Glowing floor resonance ring
    const sigilGeo = track(new THREE.RingGeometry(1.75, 2.02, 48))
    const sigilMat = track(
      new THREE.MeshBasicMaterial({
        color: '#8ab4ff',
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    )
    this.sigilRing = new THREE.Mesh(sigilGeo, sigilMat)
    this.sigilRing.rotation.x = -Math.PI / 2
    this.sigilRing.position.y = 0.24
    this.root.add(this.sigilRing)

    // Twin fluted archway pillars
    const pillarGeo = track(new THREE.CylinderGeometry(0.24, 0.32, 3.8, 10))
    const capGeo = track(new THREE.BoxGeometry(0.76, 0.28, 0.76))
    for (const side of [-1, 1]) {
      const x = side * 1.55
      const pillar = new THREE.Mesh(pillarGeo, stoneMat)
      pillar.position.set(x, 2.05, 0)
      pillar.castShadow = true
      pillar.receiveShadow = true
      pillar.userData.vesperPortal = true
      this.root.add(pillar)

      const cap = new THREE.Mesh(capGeo, stoneMat)
      cap.position.set(x, 4.02, 0)
      cap.userData.vesperPortal = true
      this.root.add(cap)

      const inlayGeo = track(new THREE.BoxGeometry(0.08, 3.2, 0.08))
      const inlay = new THREE.Mesh(inlayGeo, trimMat)
      inlay.position.set(x - side * 0.24, 2.05, 0.16)
      this.root.add(inlay)
    }

    // Semicircular arch lintel
    const archGeo = track(new THREE.TorusGeometry(1.55, 0.24, 12, 36, Math.PI))
    const arch = new THREE.Mesh(archGeo, stoneMat)
    arch.position.set(0, 3.85, 0)
    arch.castShadow = true
    arch.userData.vesperPortal = true
    this.root.add(arch)

    // Illuminated trim tracing the inner arch
    const archTrimGeo = track(new THREE.TorusGeometry(1.36, 0.055, 8, 36, Math.PI))
    const archTrim = new THREE.Mesh(archTrimGeo, trimMat)
    archTrim.position.set(0, 3.85, 0)
    this.root.add(archTrim)

    // Animated harmonic energy veil inside the doorway
    this.veilMat = track(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uProximity: { value: 0 },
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
          uniform float uProximity;
          varying vec2 vUv;
          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float r = length(p);
            float archMask = smoothstep(1.02, 0.72, r);
            float wave1 = sin(r * 14.0 - uTime * 2.6) * 0.5 + 0.5;
            float wave2 = sin(p.y * 10.0 + uTime * 1.9 + sin(p.x * 4.0)) * 0.5 + 0.5;
            float ring = smoothstep(0.18, 0.0, abs(r - (0.58 + 0.05 * sin(uTime * 1.4))));
            vec3 colA = vec3(0.54, 0.71, 1.0);
            vec3 colB = vec3(0.78, 0.63, 1.0);
            vec3 colC = vec3(0.49, 0.88, 0.78);
            vec3 col = mix(colA, colB, wave1);
            col = mix(col, colC, wave2 * 0.42 + ring * 0.55);
            float alpha = archMask * (0.28 + 0.24 * wave1 + ring * 0.36) * (0.78 + uProximity * 0.45);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      }),
    )
    const veilGeo = track(new THREE.CircleGeometry(1.36, 36))
    const veil = new THREE.Mesh(veilGeo, this.veilMat)
    veil.position.set(0, 2.55, 0)
    veil.scale.set(1.0, 1.55, 1.0)
    veil.userData.vesperPortal = true
    this.root.add(veil)

    // Floating concentric harmonic crest rings
    const outerRingGeo = track(new THREE.TorusGeometry(0.72, 0.032, 10, 32))
    const outerRingMat = track(
      new THREE.MeshBasicMaterial({
        color: '#c6a0ff',
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    )
    this.outerRing = new THREE.Mesh(outerRingGeo, outerRingMat)
    this.outerRing.position.set(0, 5.9, 0)
    this.root.add(this.outerRing)

    const innerRingGeo = track(new THREE.TorusGeometry(0.46, 0.028, 10, 28))
    const innerRingMat = track(
      new THREE.MeshBasicMaterial({
        color: '#7ee0c8',
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    )
    this.innerRing = new THREE.Mesh(innerRingGeo, innerRingMat)
    this.innerRing.position.set(0, 5.9, 0)
    this.root.add(this.innerRing)

    // Rising sound motes
    const moteCount = reducedMotion ? 16 : 44
    const positions = new Float32Array(moteCount * 3)
    this.moteBase = new Float32Array(moteCount * 3)
    for (let i = 0; i < moteCount; i++) {
      const a = (i / moteCount) * Math.PI * 2
      const rad = 1.1 + (i % 5) * 0.38
      const x = Math.cos(a) * rad
      const y = 0.4 + ((i * 0.37) % 4.6)
      const z = Math.sin(a) * rad * 0.65
      positions[i * 3] = x
      positions[i * 3 + 1] = y
      positions[i * 3 + 2] = z
      this.moteBase[i * 3] = x
      this.moteBase[i * 3 + 1] = y
      this.moteBase[i * 3 + 2] = z
    }
    const moteGeo = track(new THREE.BufferGeometry())
    moteGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const moteMat = track(
      new THREE.PointsMaterial({
        color: '#c6a0ff',
        map: getSoftHaloTexture(),
        size: 0.28,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    this.motes = new THREE.Points(moteGeo, moteMat)
    this.root.add(this.motes)

    // Soft local indigo/violet beacon light
    this.glowLight = new THREE.PointLight('#a78bfa', 1.8, 13, 1.8)
    this.glowLight.position.set(0, 2.7, 0.5)
    this.root.add(this.glowLight)
  }

  tick(timeMs: number, playerX: number, playerZ: number): void {
    const t = timeMs * 0.001
    const dist = Math.hypot(playerX - this.portal.x, playerZ - this.portal.z)
    const prox = Math.max(0, Math.min(1, 1 - (dist - 3.0) / 10.0))

    this.veilMat.uniforms.uTime.value = this.reducedMotion ? 0 : t
    this.veilMat.uniforms.uProximity.value = prox
    this.glowLight.intensity = 1.5 + prox * 1.4 + (this.reducedMotion ? 0 : Math.sin(t * 2.2) * 0.25)

    if (!this.reducedMotion) {
      this.outerRing.rotation.y = t * 0.55
      this.outerRing.rotation.x = Math.sin(t * 0.7) * 0.35
      this.innerRing.rotation.y = -t * 0.85
      this.innerRing.rotation.z = Math.cos(t * 0.9) * 0.45
      this.sigilRing.rotation.z = t * 0.22

      const pos = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < pos.count; i++) {
        const bx = this.moteBase[i * 3]
        const by = this.moteBase[i * 3 + 1]
        const bz = this.moteBase[i * 3 + 2]
        const y = ((by + t * (0.35 + (i % 3) * 0.12)) % 5.2) + 0.3
        pos.setXYZ(i, bx + Math.sin(t + i) * 0.14, y, bz + Math.cos(t * 0.8 + i) * 0.14)
      }
      pos.needsUpdate = true
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose()
    this.disposables.length = 0
  }
}
