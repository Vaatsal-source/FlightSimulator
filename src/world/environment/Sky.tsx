import { useAir } from '../environment/airContext'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BackSide, Vector2, LinearFilter, Mesh, ShaderMaterial, SphereGeometry, Texture, TextureLoader } from 'three'
import type { TimeOfDay, Weather } from '../types'
import { getNoiseTexture, NOISE_GLSL } from './noiseTexture'
import { displayColor, environmentFor, SKY_RADIUS } from './constants'

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // Pinned to the far end of the depth range: the sky is drawn last and only where nothing nearer has been drawn, so the
  // GPU skips shading every pixel that terrain, cockpit or aircraft already cover.
  gl_Position.z = gl_Position.w * 0.99999;
}
`

// Writes final display values (no tone mapping), so the horizon equals the fog colour exactly.
const FRAGMENT = /* glsl */ `
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uStars;
uniform float uCirrus;
uniform float uMist;
uniform vec3 uMistColor;
uniform vec2 uDrift;
uniform sampler2D tPano;
uniform float uPano;
uniform float uPanoLight;
varying vec3 vDir;
float h21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
${NOISE_GLSL}
float n2(vec2 p) { return tNoise(p); }
void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.55));
  // Haze: a pale, bright band that thickens towards the horizon, like light scattering through the lower air.
  col = mix(col, uHorizon * 1.05 + 0.02, exp(-up * 8.0) * 0.4);
  // Below the horizon it is exactly the fog colour, so where the sea ends (or is fogged out) there is no visible edge.
  col = mix(col, uHorizon, clamp(-d.y * 3.0, 0.0, 1.0));

  // High above the clouds the real panorama's clouds take over (clouds above and below the horizon), faded in with altitude. Only the
  // clouds are kept: the sky between them is our own, so the colours follow the time of day. Sunlit tops are white by day, the horizon
  // colour at dusk and dawn, and dark at night.
  if (uPano > 0.001) {
    vec2 puv = vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.1415927 + 0.5);
    vec3 pc = texture2D(tPano, puv).rgb;
    float cloud = smoothstep(0.42, 0.85, pc.r);
    float day = clamp(uSunDir.y * 1.6 + 0.25, 0.0, 1.0);
    vec3 lit = mix(uHorizon * 1.05, vec3(1.0), day);
    vec3 cloudCol = lit * (0.4 + 0.6 * pc.r) * mix(0.3, 1.0, uPanoLight);
    col = mix(col, cloudCol, cloud * uPano);
  }
  float s = max(dot(d, uSunDir), 0.0);
  float lowSun = 1.0 - clamp(uSunDir.y, 0.0, 1.0);
  // Wide warm glow hugging the horizon, tighter halo, then the disc.
  col += uSunColor * pow(s, 5.0) * exp(-abs(d.y) * 5.0) * (0.25 + 0.5 * lowSun);
  col += uSunColor * pow(s, 28.0) * 0.30;
  col += uSunColor * pow(s, 500.0) * 0.55;
  float disc = smoothstep(0.99935, 0.99965, s) * smoothstep(-0.03, 0.02, d.y);
  col = mix(col, vec3(1.0, 0.98, 0.92), disc);
  // High cirrus: thin streaks, projected onto a plane overhead so they thin out towards the horizon.
  if (uCirrus > 0.0 && d.y > 0.03) {
    vec2 p = d.xz / (d.y + 0.12) * vec2(1.4, 3.4) + (cameraPosition.xz - uDrift) * vec2(0.00012, 0.00028);
    float f = 0.55 * n2(p) + 0.3 * n2(p * 2.3 + 7.0) + 0.15 * n2(p * 5.1 + 3.0);
    float c = smoothstep(0.5, 0.82, f) * smoothstep(0.03, 0.3, d.y) * 0.6;
    vec3 cir = mix(uHorizon, vec3(1.0), 0.65) * (0.65 + 0.35 * clamp(uSunDir.y + 0.3, 0.0, 1.0));
    cir += uSunColor * pow(s, 8.0) * 0.25;
    col = mix(col, cir, c * (1.0 - uStars));
  }
  if (uStars > 0.0 && d.y > 0.0) {
    vec3 id = floor(d * 190.0);
    float h = fract(sin(dot(id, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float twinkle = 0.75 + 0.25 * fract(h * 91.7);
    col += vec3(smoothstep(0.9968, 1.0, h) * smoothstep(0.0, 0.22, d.y) * uStars * twinkle);
  }
  // A touch of noise stops the smooth gradient from banding.
  col += (h21(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mix(col, uMistColor, uMist), 1.0);
}
`

/**
 * Gradient sky dome with a sun disc and glow, tinted per time of day. It is
 * re-centred on the camera every frame (place it after the camera rig), so a
 * 60 km camera far plane never clips it.
 */
export function Sky({ timeOfDay, weather = 'clear', detail = 'full' }: { timeOfDay: TimeOfDay; weather?: Weather; detail?: 'lite' | 'mid' | 'full' }) {
  const air = useAir()
  const ref = useRef<Mesh>(null)
  const camera = useThree((s) => s.camera)
  const panoReady = useRef(false)

  const resources = useMemo(() => {
    const geometry = new SphereGeometry(SKY_RADIUS, 32, 20)
    const look = environmentFor('noon')
    const material = new ShaderMaterial({
      uniforms: {
        uHorizon: { value: displayColor(look.horizonColor) },
        uZenith: { value: displayColor(look.zenithColor) },
        uSunDir: { value: look.sunDirection.clone() },
        uSunColor: { value: displayColor(look.sunColor) },
        uStars: { value: 0 },
        uCirrus: { value: detail === 'lite' ? 0 : 1 },
        uMist: { value: 0 },
        uMistColor: { value: displayColor(look.cloudColor) },
        uDrift: { value: new Vector2() },
        uNoiseTex: { value: getNoiseTexture() },
        tPano: { value: null as Texture | null },
        uPano: { value: 0 },
        uPanoLight: { value: 1 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: BackSide,
      depthTest: true,
      depthWrite: false,
      fog: false,
    })
    return { geometry, material }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- built once; `detail` is applied by the effect below
  }, [])

  useEffect(() => {
    const look = environmentFor(timeOfDay, weather)
    const u = resources.material.uniforms
    u.uMistColor.value.copy(displayColor(look.cloudColor))
    u.uHorizon.value.copy(displayColor(look.horizonColor))
    u.uZenith.value.copy(displayColor(look.zenithColor))
    u.uSunDir.value.copy(look.sunDirection)
    u.uSunColor.value.copy(displayColor(look.sunColor))
    u.uStars.value = look.stars
    u.uCirrus.value = detail !== 'lite' && weather !== 'fog' && weather !== 'thunderstorm' ? 1 : 0
    // The panorama is a daytime photograph: dimmer at dusk, dark at night.
    u.uPanoLight.value = Math.min(1, Math.max(0.1, 0.3 + 0.95 * look.sunDirection.y))
  }, [resources, timeOfDay, weather, detail])

  // The above-the-clouds panorama (Sketchfab "Hdri Perfect Ski Panorama E", CC BY) loads after the first frame.
  useEffect(() => {
    let alive = true
    const tex = new TextureLoader().load(`${import.meta.env.BASE_URL}textures/panorama.webp`, (t) => {
      if (!alive) {
        t.dispose()
        return
      }
      t.minFilter = LinearFilter
      t.generateMipmaps = false
      t.needsUpdate = true
      resources.material.uniforms.tPano.value = t
      panoReady.current = true
    })
    return () => {
      alive = false
      tex.dispose()
    }
  }, [resources])

  useEffect(
    () => () => {
      resources.geometry.dispose()
      resources.material.dispose()
    },
    [resources],
  )

  const clear = useMemo(() => {
    const sky = environmentFor(timeOfDay)
    return { horizon: displayColor(sky.horizonColor), zenith: displayColor(sky.zenithColor) }
  }, [timeOfDay])
  const base = useMemo(() => {
    const sky = environmentFor(timeOfDay, weather)
    return { horizon: displayColor(sky.horizonColor), zenith: displayColor(sky.zenithColor) }
  }, [timeOfDay, weather])
  useFrame(() => {
    const u = resources.material.uniforms
    const above = Math.min(1, Math.max(0, (camera.position.y - 1600) / 1000))
    u.uHorizon.value.copy(base.horizon).lerp(clear.horizon, above)
    u.uZenith.value.copy(base.zenith).lerp(clear.zenith, above)
    u.uMist.value = 1 - (1 - air.density) ** 3
    u.uDrift.value.set(air.dx * 1.65, air.dz * 1.65)
    // Above about 3.5 km the panorama starts to show; by 6.5 km it adds a faint distant backdrop.
    const alt = camera.position.y
    const k = Math.min(1, Math.max(0, (alt - 3500) / 3000))
    resources.material.uniforms.uPano.value = panoReady.current ? 0.18 * k * k * (3 - 2 * k) : 0
    if (ref.current) ref.current.position.copy(camera.position)
  })

  return <mesh ref={ref} geometry={resources.geometry} material={resources.material} renderOrder={1000} frustumCulled={false} />
}
