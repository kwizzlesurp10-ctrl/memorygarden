import * as THREE from 'three'
import type { ScenePalette } from '@/lib/garden/palettes'

/** Derive normalized sun and moon directions from a ScenePalette. */
export function celestialDirections(palette: ScenePalette): {
  sunDir: THREE.Vector3
  moonDir: THREE.Vector3
  sunIntensity: number
  moonIntensity: number
} {
  const star = palette.starAlpha ?? 0
  let sunDir = new THREE.Vector3(0.32, 0.55, -0.77).normalize()
  let sunIntensity: number

  if (palette.sun) {
    const u = palette.sun.x / 1200 - 0.5
    const elev = Math.max(0.035, (468 - palette.sun.y) / 420)
    sunDir = new THREE.Vector3(u * 1.4, elev * 0.95, -0.85).normalize()
    sunIntensity = Math.max(0, Math.min(1, 1 - star * 1.15))
  } else {
    sunIntensity = Math.max(0, (0.35 - star) * 2.2)
  }

  let moonDir = new THREE.Vector3(-0.34, 0.48, -0.81).normalize()
  let moonIntensity = 0
  if (palette.moon) {
    const mu = palette.moon.x / 1200 - 0.5
    const melev = Math.max(0.18, (465 - palette.moon.y) / 420)
    moonDir = new THREE.Vector3(mu * 1.3, melev * 0.92, -0.82).normalize()
    moonIntensity = Math.max(0, Math.min(1, (star - 0.15) * 1.45))
  } else if (star > 0.35) {
    moonIntensity = Math.min(1, (star - 0.35) * 1.6)
  }

  return { sunDir, moonDir, sunIntensity, moonIntensity }
}

export interface SkyUniforms {
  [uniform: string]: THREE.IUniform<unknown>
  uTime: THREE.IUniform<number>
  uSkyTop: THREE.IUniform<THREE.Color>
  uSkyUpper: THREE.IUniform<THREE.Color>
  uSkyMid: THREE.IUniform<THREE.Color>
  uSkyLower: THREE.IUniform<THREE.Color>
  uSkyHorizon: THREE.IUniform<THREE.Color>
  uSunDir: THREE.IUniform<THREE.Vector3>
  uSunColor: THREE.IUniform<THREE.Color>
  uSunGlow: THREE.IUniform<THREE.Color>
  uSunIntensity: THREE.IUniform<number>
  uMoonDir: THREE.IUniform<THREE.Vector3>
  uMoonIntensity: THREE.IUniform<number>
  uCloudColor: THREE.IUniform<THREE.Color>
  uCloudHighlight: THREE.IUniform<THREE.Color>
  uStarAlpha: THREE.IUniform<number>
}

export function createAtmosphericSkyMaterial(palette: ScenePalette): THREE.ShaderMaterial {
  const { sunDir, moonDir, sunIntensity, moonIntensity } = celestialDirections(palette)
  const sky = palette.sky
  const uniforms: SkyUniforms = {
    uTime: { value: 0 },
    uSkyTop: { value: new THREE.Color(sky[0] ?? '#1b0e33') },
    uSkyUpper: { value: new THREE.Color(sky[1] ?? sky[0] ?? '#4d2450') },
    uSkyMid: { value: new THREE.Color(sky[2] ?? '#93424f') },
    uSkyLower: { value: new THREE.Color(sky[3] ?? sky[2] ?? '#d97a4e') },
    uSkyHorizon: { value: new THREE.Color(sky[sky.length - 1] ?? '#ffc987') },
    uSunDir: { value: sunDir },
    uSunColor: { value: new THREE.Color(palette.sun?.disk ?? '#fff6d8') },
    uSunGlow: { value: new THREE.Color(palette.sun?.glow ?? palette.glow ?? '#ffb877') },
    uSunIntensity: { value: sunIntensity },
    uMoonDir: { value: moonDir },
    uMoonIntensity: { value: moonIntensity },
    uCloudColor: { value: new THREE.Color(palette.cloud ?? '#f8f4f9') },
    uCloudHighlight: { value: new THREE.Color(palette.rim ?? palette.glow ?? '#ffe4b8') },
    uStarAlpha: { value: palette.starAlpha ?? 0 },
  }

  return new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: true,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyUpper;
      uniform vec3 uSkyMid;
      uniform vec3 uSkyLower;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSunGlow;
      uniform float uSunIntensity;
      uniform vec3 uMoonDir;
      uniform float uMoonIntensity;
      uniform vec3 uCloudColor;
      uniform vec3 uCloudHighlight;
      uniform float uStarAlpha;

      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.05 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.15, 1.0);
        float elev = clamp(dir.y, 0.0, 1.0);

        // Smooth 5-stop atmospheric gradient
        vec3 col = uSkyHorizon;
        col = mix(col, uSkyLower, smoothstep(0.0, 0.14, elev));
        col = mix(col, uSkyMid, smoothstep(0.11, 0.34, elev));
        col = mix(col, uSkyUpper, smoothstep(0.30, 0.62, elev));
        col = mix(col, uSkyTop, smoothstep(0.58, 0.96, elev));

        // Subtle below-horizon ground reflection tint
        if (h < 0.0) {
          col = mix(uSkyHorizon, uSkyMid * 0.45, smoothstep(0.0, -0.14, h));
        }

        // Mie scattering & radiant Sun disc + golden horizon bloom
        if (uSunIntensity > 0.005) {
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float lowSun = 1.0 - smoothstep(0.06, 0.52, uSunDir.y);
          float broadGlow = pow(sunDot, 5.0) * (0.14 + lowSun * 0.22);
          float midHalo = pow(sunDot, 28.0) * (0.28 + lowSun * 0.26);
          float tightCorona = pow(sunDot, 180.0) * 0.72;
          float sunDisc = smoothstep(0.9982, 0.9994, sunDot) * 1.65;

          float horizonBand = exp(-elev * 7.2) * (0.08 + lowSun * 0.36);
          col += uSunGlow * (broadGlow + midHalo + horizonBand * pow(sunDot, 1.8)) * uSunIntensity;
          col += uSunColor * (tightCorona + sunDisc) * uSunIntensity;
        }

        // Luminous Moon disc + silvery atmospheric halo + subtle crater shading
        if (uMoonIntensity > 0.005) {
          vec3 mDir = normalize(uMoonDir);
          float moonDot = max(dot(dir, mDir), 0.0);
          float moonHalo = pow(moonDot, 10.0) * 0.18 + pow(moonDot, 64.0) * 0.38;
          float moonDisc = smoothstep(0.9985, 0.9992, moonDot);
          // Subtle lunar mare texture inside disc
          vec3 upRef = vec3(0.0, 1.0, 0.0);
          vec3 mRight = normalize(cross(upRef, mDir));
          vec3 mUp = cross(mDir, mRight);
          vec2 mUv = vec2(dot(dir - mDir, mRight), dot(dir - mDir, mUp)) * 42.0;
          float mare = fbm(mUv + vec2(3.1, 1.7));
          vec3 moonCol = mix(vec3(0.76, 0.84, 0.92), vec3(0.97, 0.99, 1.0), smoothstep(0.32, 0.68, mare));
          col += vec3(0.62, 0.78, 0.95) * moonHalo * uMoonIntensity;
          col = mix(col, moonCol * 1.45, moonDisc * uMoonIntensity);
        }

        // Soft painterly drifting cloud deck above the horizon
        if (elev > 0.025) {
          vec2 cloudUv = dir.xz / (elev + 0.16) * 0.62;
          float t = uTime * 0.011;
          float warp = fbm(cloudUv * 0.85 + vec2(t * 0.6, -t * 0.25));
          float n1 = fbm(cloudUv * 1.35 + vec2(t + warp * 0.45, warp * 0.35));
          float n2 = fbm(cloudUv * 2.8 - vec2(t * 1.3, t * 0.4));
          float cloudDensity = smoothstep(0.46, 0.78, n1 * 0.78 + n2 * 0.22);
          float horizonFade = smoothstep(0.025, 0.22, elev) * (1.0 - smoothstep(0.72, 0.98, elev) * 0.45);
          float alpha = cloudDensity * horizonFade * mix(0.68, 0.34, uStarAlpha);

          // Sun/moon rim illumination on clouds
          float sunEdge = pow(max(dot(dir, normalize(uSunDir)), 0.0), 3.0) * uSunIntensity;
          float moonEdge = pow(max(dot(dir, normalize(uMoonDir)), 0.0), 4.0) * uMoonIntensity;
          vec3 cloudShadow = mix(uSkyMid * 0.82, uCloudColor * 0.65, 0.55);
          vec3 cloudLit = mix(uCloudColor, uCloudHighlight, clamp(0.28 + sunEdge * 0.85 + moonEdge * 0.5, 0.0, 1.0));
          // Vertical shade across cloud billows
          vec3 cloudCol = mix(cloudShadow, cloudLit, smoothstep(0.42, 0.76, n1));
          cloudCol += uSunGlow * sunEdge * 0.32;
          col = mix(col, cloudCol, clamp(alpha, 0.0, 0.85));
        }

        // Subtle atmospheric horizon mist melt
        float mist = exp(-abs(h) * 16.0) * 0.16;
        col = mix(col, uSkyHorizon, mist);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
}

export function updateAtmosphericSkyUniforms(
  mat: THREE.ShaderMaterial,
  palette: ScenePalette,
  timeSec?: number,
): void {
  const u = mat.uniforms as SkyUniforms
  if (timeSec !== undefined) u.uTime.value = timeSec
  const sky = palette.sky
  const { sunDir, moonDir, sunIntensity, moonIntensity } = celestialDirections(palette)
  u.uSkyTop.value.set(sky[0] ?? '#1b0e33')
  u.uSkyUpper.value.set(sky[1] ?? sky[0] ?? '#4d2450')
  u.uSkyMid.value.set(sky[2] ?? '#93424f')
  u.uSkyLower.value.set(sky[3] ?? sky[2] ?? '#d97a4e')
  u.uSkyHorizon.value.set(sky[sky.length - 1] ?? '#ffc987')
  u.uSunDir.value.copy(sunDir)
  u.uSunColor.value.set(palette.sun?.disk ?? '#fff6d8')
  u.uSunGlow.value.set(palette.sun?.glow ?? palette.glow ?? '#ffb877')
  u.uSunIntensity.value = sunIntensity
  u.uMoonDir.value.copy(moonDir)
  u.uMoonIntensity.value = moonIntensity
  u.uCloudColor.value.set(palette.cloud ?? '#f8f4f9')
  u.uCloudHighlight.value.set(palette.rim ?? palette.glow ?? '#ffe4b8')
  u.uStarAlpha.value = palette.starAlpha ?? 0
}

/** Procedural twinkling celestial starfield with Milky Way density clustering. */
export function createStarfield(radius = 165, count = 900): {
  points: THREE.Points
  material: THREE.ShaderMaterial
  geometry: THREE.BufferGeometry
} {
  const positions = new Float32Array(count * 3)
  const sizes = new Float32Array(count)
  const phases = new Float32Array(count)
  const colors = new Float32Array(count * 3)

  const starColors = [
    new THREE.Color('#ffffff'),
    new THREE.Color('#ffe8c4'),
    new THREE.Color('#cde6ff'),
    new THREE.Color('#ffd4e2'),
    new THREE.Color('#e6f2ff'),
  ]

  // Deterministic LCG for stable star constellations
  let s = 133791
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }

  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2
    // Concentrate some stars in a gentle overhead arc
    const inBand = i < count * 0.35
    let phi: number
    if (inBand) {
      const bandTilt = Math.sin(theta + 0.6) * 0.28 + 0.58 + (rand() - 0.5) * 0.22
      phi = Math.max(0.08, Math.min(Math.PI * 0.46, bandTilt))
    } else {
      phi = Math.acos(0.08 + rand() * 0.92)
    }

    const r = radius
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta)
    positions[i * 3 + 1] = r * Math.cos(phi)
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)

    const bright = rand() > 0.88
    sizes[i] = bright ? 2.6 + rand() * 2.2 : 1.0 + rand() * 1.4
    phases[i] = rand() * Math.PI * 2

    const c = starColors[Math.floor(rand() * starColors.length)]
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3))

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAlpha: { value: 0 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
    },
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPhase;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vTwinkle;
      varying float vBright;
      void main() {
        vColor = aColor;
        vTwinkle = 0.58 + 0.42 * sin(uTime * (1.3 + fract(aPhase) * 1.8) + aPhase * 6.2831);
        vBright = smoothstep(2.2, 4.2, aSize);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (1.1 + vTwinkle * 0.25);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAlpha;
      varying vec3 vColor;
      varying float vTwinkle;
      varying float vBright;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        if (d > 0.5) discard;
        float core = exp(-d * d * 24.0);
        float halo = exp(-d * 6.0) * 0.45;
        // Subtle 4-point diffraction spikes for bright stars
        float crossSpike = (exp(-abs(p.x) * 26.0) * exp(-abs(p.y) * 5.0) + exp(-abs(p.y) * 26.0) * exp(-abs(p.x) * 5.0)) * vBright * 0.55;
        float intensity = (core + halo + crossSpike) * vTwinkle * uAlpha;
        gl_FragColor = vec4(vColor * (1.15 + vBright * 0.4), intensity);
      }
    `,
  })

  const points = new THREE.Points(geometry, material)
  points.frustumCulled = false
  points.renderOrder = -950
  return { points, material, geometry }
}

/** Custom GLSL reflective living water shader with Fresnel sky reflection, specular sunpath, caustics & organic edge. */
export function createReflectiveWaterMaterial(
  palette: ScenePalette,
  pondCenter: { x: number; z: number },
  pondRadius: number,
  styleSoftness = 0.78,
): THREE.ShaderMaterial {
  const { sunDir, moonDir, sunIntensity, moonIntensity } = celestialDirections(palette)
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uShallowColor: { value: new THREE.Color(palette.waterTint[0] ?? '#6bb8c9') },
      uDeepColor: { value: new THREE.Color(palette.waterTint[1] ?? '#143347') },
      uSkyTop: { value: new THREE.Color(palette.sky[1] ?? '#2c4875') },
      uSkyHorizon: { value: new THREE.Color(palette.sky[palette.sky.length - 1] ?? '#f0cfa0') },
      uSunDir: { value: sunDir },
      uSunColor: { value: new THREE.Color(palette.sun?.glow ?? palette.glow ?? '#ffd9a0') },
      uSunIntensity: { value: sunIntensity },
      uMoonDir: { value: moonDir },
      uMoonIntensity: { value: moonIntensity },
      uRippleColor: { value: new THREE.Color(palette.ripple ?? '#d8f0ff') },
      uGlowColor: { value: new THREE.Color(palette.glow ?? '#ffcf8f') },
      uPondCenter: { value: new THREE.Vector2(pondCenter.x, pondCenter.z) },
      uPondRadius: { value: pondRadius },
      uStarAlpha: { value: palette.starAlpha ?? 0 },
      uStyleSoftness: { value: styleSoftness },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float w1 = sin(wp.x * 1.45 + uTime * 1.15) * cos(wp.z * 1.25 - uTime * 0.95);
        float w2 = sin((wp.x * 0.7 - wp.z * 0.9) * 2.1 + uTime * 1.65);
        wp.y += (w1 * 0.012 + w2 * 0.006);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunIntensity;
      uniform vec3 uMoonDir;
      uniform float uMoonIntensity;
      uniform vec3 uRippleColor;
      uniform vec3 uGlowColor;
      uniform vec2 uPondCenter;
      uniform float uPondRadius;
      uniform float uStarAlpha;
      uniform float uStyleSoftness;

      varying vec3 vWorldPos;
      varying vec2 vUv;

      float waveHeight(vec2 p, float t) {
        float h = 0.0;
        h += sin(p.x * 2.2 + t * 1.35 + sin(p.y * 1.4) * 0.6) * 0.35;
        h += sin(p.y * 2.8 - t * 1.1 + p.x * 1.1) * 0.25;
        h += cos((p.x * 3.6 - p.y * 3.1) + t * 1.85) * 0.16;
        h += sin(length(p - uPondCenter) * 4.5 - t * 1.9) * 0.12;
        return h;
      }

      void main() {
        vec2 rel = vWorldPos.xz - uPondCenter;
        float dist = length(rel);
        float angle = atan(rel.y, rel.x);
        // Subtle organic shoreline modulation
        float organicR = uPondRadius * (1.0 + 0.032 * sin(angle * 3.0 + 0.4) + 0.02 * cos(angle * 5.0 - 1.1));
        float normR = dist / max(0.001, organicR);
        if (normR > 1.02) discard;

        // Analytical normal via finite differences — style-parameterized ripple softness
        float eps = 0.055;
        float hC = waveHeight(vWorldPos.xz, uTime);
        float hX = waveHeight(vWorldPos.xz + vec2(eps, 0.0), uTime);
        float hZ = waveHeight(vWorldPos.xz + vec2(0.0, eps), uTime);
        float normalStrength = mix(0.84, 0.56, clamp(uStyleSoftness, 0.0, 1.0));
        vec3 N = normalize(vec3((hC - hX) * normalStrength, 1.0, (hC - hZ) * normalStrength));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float NoV = max(dot(N, V), 0.0);
        float fresnel = 0.06 + 0.44 * pow(1.0 - NoV, 3.0);

        // Deep crystal-clear jewel-toned liquid glass (lets swimming koi shine through!)
        float depthFactor = smoothstep(1.0, 0.14, normR);
        vec3 richShallow = mix(uShallowColor * 0.65, vec3(0.08, 0.34, 0.38), 0.55);
        vec3 richDeep = mix(uDeepColor * 0.55, vec3(0.02, 0.08, 0.16), 0.62);
        vec3 waterBody = mix(richShallow, richDeep, depthFactor * 0.92);

        // Animated underwater caustics shimmering gently on shallow floor
        float causticA = sin(vWorldPos.x * 4.4 + uTime * 1.4 + cos(vWorldPos.z * 3.9 - uTime * 1.1));
        float causticB = cos(vWorldPos.z * 4.8 - uTime * 1.2 + sin(vWorldPos.x * 3.5 + uTime * 0.9));
        float caustics = pow(max(0.0, (causticA * causticB) * 0.5 + 0.5), 3.6);
        waterBody += uRippleColor * caustics * (1.0 - depthFactor * 0.65) * (0.18 - uStarAlpha * 0.06);

        // Controlled sky reflection so water stays rich dark mirror, never washed-out white
        vec3 R = reflect(-V, N);
        float reflElev = clamp(R.y, 0.0, 1.0);
        vec3 skyRefl = mix(uSkyHorizon * 0.42, uSkyTop * 0.72, smoothstep(0.0, 0.42, reflElev));
        float waveGlint = smoothstep(-0.25, 0.5, hC);
        vec3 col = mix(waterBody, skyRefl * (0.78 + 0.32 * waveGlint), clamp(fresnel, 0.08, 0.48));

        // Sun / Moon dancing specular sparkle path on ripples
        if (uSunIntensity > 0.01) {
          vec3 L = normalize(uSunDir);
          vec3 H = normalize(L + V);
          float specBroad = pow(max(dot(N, H), 0.0), 48.0) * 0.24;
          float specSparkle = pow(max(dot(N, H), 0.0), 260.0) * 1.35;
          col += uSunColor * (specBroad + specSparkle) * uSunIntensity;
        }
        if (uMoonIntensity > 0.01) {
          vec3 L = normalize(uMoonDir);
          vec3 H = normalize(L + V);
          float specMoon = pow(max(dot(N, H), 0.0), 68.0) * 0.26 + pow(max(dot(N, H), 0.0), 240.0) * 1.15;
          col += vec3(0.7, 0.88, 1.0) * specMoon * uMoonIntensity;
        }

        // Warm golden candlelight shimmer pools around the 4 floating candle boats
        vec2 c1 = uPondCenter + vec2(cos(0.5), sin(0.5)) * (uPondRadius * 0.45);
        vec2 c2 = uPondCenter + vec2(cos(2.1), sin(2.1)) * (uPondRadius * 0.65);
        vec2 c3 = uPondCenter + vec2(cos(3.7), sin(3.7)) * (uPondRadius * 0.35);
        vec2 c4 = uPondCenter + vec2(cos(4.9), sin(4.9)) * (uPondRadius * 0.72);
        float candleGlow =
          exp(-length(vWorldPos.xz - c1) * 1.95) +
          exp(-length(vWorldPos.xz - c2) * 1.95) +
          exp(-length(vWorldPos.xz - c3) * 1.95) +
          exp(-length(vWorldPos.xz - c4) * 1.95);
        float flicker = 0.88 + 0.12 * sin(uTime * 5.2 + vWorldPos.x * 2.0);
        col += vec3(1.0, 0.72, 0.34) * candleGlow * (0.2 + uStarAlpha * 0.48) * flicker;

        // Delicate shoreline lapping shimmer & painterly watercolor wash edge
        float edgeWave = sin(angle * 12.0 + uTime * 1.7) * 0.015;
        float featherStart = mix(0.92, 0.84, clamp(uStyleSoftness, 0.0, 1.0));
        float foamBand = smoothstep(featherStart + edgeWave, 0.97 + edgeWave, normR) * (1.0 - smoothstep(0.975, 1.02, normR));
        col = mix(col, mix(uRippleColor, vec3(0.9, 0.96, 1.0), 0.35), foamBand * mix(0.24, 0.36, uStyleSoftness));

        // Translucent liquid glass so koi fish underneath remain clearly visible
        float edgeFadeInner = mix(0.9, 0.79, clamp(uStyleSoftness, 0.0, 1.0));
        float alpha = smoothstep(1.02, edgeFadeInner, normR) * mix(0.84, 0.74, depthFactor * 0.35);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  })
}

export function updateReflectiveWaterUniforms(
  mat: THREE.ShaderMaterial,
  palette: ScenePalette,
  timeSec?: number,
  styleSoftness?: number,
): void {
  const u = mat.uniforms
  if (timeSec !== undefined) u.uTime.value = timeSec
  if (styleSoftness !== undefined && u.uStyleSoftness) u.uStyleSoftness.value = styleSoftness
  const { sunDir, moonDir, sunIntensity, moonIntensity } = celestialDirections(palette)
  ;(u.uShallowColor.value as THREE.Color).set(palette.waterTint[0] ?? '#6bb8c9')
  ;(u.uDeepColor.value as THREE.Color).set(palette.waterTint[1] ?? '#143347')
  ;(u.uSkyTop.value as THREE.Color).set(palette.sky[1] ?? '#2c4875')
  ;(u.uSkyHorizon.value as THREE.Color).set(palette.sky[palette.sky.length - 1] ?? '#f0cfa0')
  ;(u.uSunDir.value as THREE.Vector3).copy(sunDir)
  ;(u.uSunColor.value as THREE.Color).set(palette.sun?.glow ?? palette.glow ?? '#ffd9a0')
  u.uSunIntensity.value = sunIntensity
  ;(u.uMoonDir.value as THREE.Vector3).copy(moonDir)
  u.uMoonIntensity.value = moonIntensity
  ;(u.uRippleColor.value as THREE.Color).set(palette.ripple ?? '#d8f0ff')
  ;(u.uGlowColor.value as THREE.Color).set(palette.glow ?? '#ffcf8f')
  u.uStarAlpha.value = palette.starAlpha ?? 0
}

/** Custom GLSL instanced wind-swaying grass blade shader with backlit sun translucency & fog. */
export function createWindGrassMaterial(palette: ScenePalette, fogColor: THREE.Color): THREE.ShaderMaterial {
  const { sunDir, sunIntensity } = celestialDirections(palette)
  const rootCol = new THREE.Color(palette.hills[2] ?? palette.bank ?? '#1d3624')
  const tipCol = new THREE.Color(palette.hills[0] ?? '#6da368').lerp(
    new THREE.Color(palette.rim ?? '#ffe8a8'),
    0.22,
  )
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uRootColor: { value: rootCol },
      uTipColor: { value: tipCol },
      uSunDir: { value: sunDir },
      uSunColor: { value: new THREE.Color(palette.rim ?? palette.glow ?? '#ffe0a0') },
      uSunIntensity: { value: sunIntensity },
      uFogColor: { value: fogColor.clone() },
      uFogNear: { value: 20.0 },
      uFogFar: { value: 88.0 },
      uWindStrength: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWindStrength;
      varying float vHeight;
      varying float vShade;
      varying float vFogDepth;
      varying vec3 vWorldPos;
      varying vec3 vInstanceColor;

      void main() {
        vHeight = uv.y;
        #ifdef USE_INSTANCING_COLOR
          vInstanceColor = instanceColor;
        #else
          vInstanceColor = vec3(1.0);
        #endif

        vec4 localPos = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          vec4 worldOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #else
          vec4 worldOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #endif

        // Multi-frequency organic wind wave sweeping across the meadow
        float waveA = sin(worldOrigin.x * 0.24 + worldOrigin.z * 0.18 + uTime * 1.55);
        float waveB = cos(worldOrigin.x * 0.55 - worldOrigin.z * 0.42 + uTime * 2.45) * 0.4;
        float gust = (waveA + waveB) * 0.15 * uWindStrength;
        float bend = uv.y * uv.y;
        localPos.x += gust * bend;
        localPos.z += gust * 0.55 * bend;
        // Slight graceful droop when wind bends blade
        localPos.y -= abs(gust) * 0.08 * bend;

        vShade = 0.85 + 0.15 * waveA;

        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * localPos;
        #else
          vec4 wp = modelMatrix * localPos;
        #endif
        vWorldPos = wp.xyz;
        vec4 mvPos = viewMatrix * wp;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uRootColor;
      uniform vec3 uTipColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uSunIntensity;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;

      varying float vHeight;
      varying float vShade;
      varying float vFogDepth;
      varying vec3 vWorldPos;
      varying vec3 vInstanceColor;

      void main() {
        vec3 base = mix(uRootColor, uTipColor, smoothstep(0.05, 0.95, vHeight));
        base *= vInstanceColor * vShade;

        // Warm translucent sunlit glow through grass tips
        vec3 V = normalize(cameraPosition - vWorldPos);
        float backLight = pow(max(dot(-V, normalize(uSunDir)), 0.0), 3.0);
        base += uSunColor * (backLight * 0.35 + 0.12) * vHeight * vHeight * uSunIntensity;

        float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
        vec3 finalCol = mix(base, uFogColor, fogFactor);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  })
}

export function updateWindGrassUniforms(
  mat: THREE.ShaderMaterial,
  palette: ScenePalette,
  fogColor: THREE.Color,
  fogNear = 36,
  fogFar = 135,
): void {
  const star = palette.starAlpha ?? 0
  const deepNight = star >= 0.55
  const twilight = star > 0.18 && !deepNight
  const { sunDir, sunIntensity } = celestialDirections(palette)
  // Keep meadow lush botanical emerald-sage kissed by atmosphere (never muddy purple dirt)
  const isWinter = (palette.snowAlpha ?? 0) > 0.35
  const isAutumn = (palette.leafAlpha ?? 0) > 0.7 && (palette.petalAlpha ?? 0) < 0.2
  const rootCol = new THREE.Color(isWinter ? '#3a5468' : isAutumn ? '#3e3d24' : '#1e4229')
  const tipCol = new THREE.Color(isWinter ? '#7898ad' : isAutumn ? '#8d7a3c' : '#58944a')
  if (deepNight) {
    rootCol.lerp(new THREE.Color('#0d202d'), 0.55)
    tipCol.lerp(new THREE.Color('#34606e'), 0.52)
  } else if (twilight) {
    rootCol.lerp(new THREE.Color('#2d2934'), 0.32)
    tipCol.lerp(new THREE.Color('#d99b52'), 0.36)
  } else {
    tipCol.lerp(new THREE.Color(palette.rim ?? '#e8f0a8'), 0.22)
  }
  ;(mat.uniforms.uRootColor.value as THREE.Color).copy(rootCol)
  ;(mat.uniforms.uTipColor.value as THREE.Color).copy(tipCol)
  ;(mat.uniforms.uSunDir.value as THREE.Vector3).copy(sunDir)
  ;(mat.uniforms.uSunColor.value as THREE.Color).set(palette.rim ?? palette.glow ?? '#ffe0a0')
  mat.uniforms.uSunIntensity.value = sunIntensity
  ;(mat.uniforms.uFogColor.value as THREE.Color).copy(fogColor)
  mat.uniforms.uFogNear.value = fogNear
  mat.uniforms.uFogFar.value = fogFar
}

/** Custom GLSL soft glowing bokeh orb shader for fireflies, pollen & sanctuary motes (never harsh squares!). */
export function createSoftGlowParticleMaterial(
  color: string | THREE.Color,
  opts: {
    size?: number
    opacity?: number
    pulseSpeed?: number
  } = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uSize: { value: opts.size ?? 24.0 },
      uOpacity: { value: opts.opacity ?? 0.9 },
      uPulseSpeed: { value: opts.pulseSpeed ?? 2.2 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aScale;
      uniform float uTime;
      uniform float uSize;
      uniform float uPulseSpeed;
      uniform float uPixelRatio;
      varying float vPulse;

      void main() {
        float phase = aPhase;
        float sc = aScale > 0.01 ? aScale : 1.0;
        vPulse = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * uPulseSpeed + phase * 6.2831));
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(1.0, -mvPosition.z);
        gl_PointSize = clamp((uSize * sc * uPixelRatio) / dist * (0.8 + vPulse * 0.45), 2.5, 42.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vPulse;

      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        if (d > 0.5) discard;
        // Soft luminous core + dreamy radial bokeh falloff
        float core = exp(-d * d * 28.0);
        float halo = exp(-d * d * 7.5) * 0.55;
        vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), core * 0.65);
        float alpha = (core + halo) * vPulse * uOpacity;
        gl_FragColor = vec4(col * 1.45, alpha);
      }
    `,
  })
}

/** Custom GLSL volumetric sunbeam / god-ray cone shader with view-grazing fade. */
export function createSunbeamMaterial(palette: ScenePalette): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(palette.sun?.glow ?? palette.glow ?? '#ffe4b0') },
      uOpacity: { value: 0.12 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float facing = pow(abs(dot(normalize(vNormalW), V)), 1.65);
        float vertFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float shimmer = 0.8 + 0.2 * sin(vUv.x * 12.566 + uTime * 0.45);
        float alpha = facing * vertFade * shimmer * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  })
}

/** Custom GLSL animated Aurora Borealis curtain shader for starry nights. */
export function createAuroraShaderMaterial(colorA = '#34d399', colorB = '#a855f7'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) },
      uOpacity: { value: 0.45 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 pos = position;
        pos.z += sin(uv.x * 10.0 + uTime * 0.35) * 2.5;
        pos.y += cos(uv.x * 6.0 - uTime * 0.25) * 1.4;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float curtain =
          sin(vUv.x * 24.0 + uTime * 0.55) * 0.5 + 0.5;
        float curtain2 =
          sin(vUv.x * 42.0 - uTime * 0.8 + sin(vUv.x * 9.0) * 2.0) * 0.5 + 0.5;
        float folds = pow(curtain * 0.65 + curtain2 * 0.35, 1.8);
        float vMask = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        float hMask = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
        vec3 col = mix(uColorA, uColorB, smoothstep(0.2, 0.85, vUv.y));
        gl_FragColor = vec4(col * 1.35, folds * vMask * hMask * uOpacity);
      }
    `,
  })
}

/** Custom GLSL Starlight Mirror Basin shader for the Sanctuary Circle centerpiece. */
export function createStarlightBasinMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uColorDeep: { value: new THREE.Color('#0c1430') },
      uColorGlow: { value: new THREE.Color('#67e8f9') },
      uColorGold: { value: new THREE.Color('#fde68a') },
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
      uniform vec3 uColorDeep;
      uniform vec3 uColorGlow;
      uniform vec3 uColorGold;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float ang = atan(p.y, p.x);
        float rings = sin(r * 18.0 - uTime * 2.1) * 0.5 + 0.5;
        float swirl = sin(ang * 5.0 + r * 6.0 - uTime * 1.1) * 0.5 + 0.5;
        float shimmer = pow(rings * 0.6 + swirl * 0.4, 2.4);
        vec3 col = mix(uColorDeep, uColorGlow, shimmer * 0.68);
        col += uColorGold * smoothstep(0.32, 0.0, r) * (0.45 + 0.25 * sin(uTime * 2.6));
        // Subtle rim reflection
        col += uColorGlow * smoothstep(0.75, 0.98, r) * 0.45;
        gl_FragColor = vec4(col, 0.96);
      }
    `,
  })
}
