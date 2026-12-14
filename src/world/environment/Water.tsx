import { useAir } from '../environment/airContext'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  Color,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from 'three'
import type { QualityProfile } from '../../config/quality'
import type { TimeOfDay, Weather } from '../types'
import { displayColor, environmentFor } from './constants'
import { snapWaterCenter } from './envMath'
import { WAVES, waveState } from '../../simulation/waves'
import { getNoiseTexture, NOISE_GLSL } from './noiseTexture'

/** Side of the water square (m): it follows the camera, so even from high up the sea reaches the haze and its edge is never seen. */
const WATER_SIZE = 400000

/**
 * The sea's waves: direction, wavelength (m) and height (m). Each fades out where a pixel on the water spans a good part of its
 * wavelength (the view's footprint on the sea, which grows with distance and at grazing angles); wider than that, a wave only
 * aliases into regular stripes and shimmer.
 */


const f = (n: number) => n.toFixed(6)
const WAVE_CODE = WAVES.map((w) => {
  const l = Math.hypot(w.dir[0], w.dir[1])
  const k = (2 * Math.PI) / w.len
  const speed = Math.sqrt(9.81 * k)
  const fade = `(1.0 - smoothstep(${f(w.len * 0.1)}, ${f(w.len * 0.45)}, foot))`
  return `  if (foot < ${f(w.len * 0.45)}) s += wave(p, vec2(${f(w.dir[0] / l)}, ${f(w.dir[1] / l)}), ${f(k)}, ${f(speed)}, ${f(w.amp)} * ${fade});`
}).join('\n')

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}
`

// Waves only bend the normal; the surface itself stays flat at y = 0 for physics.
// Output is final display values (no tone mapping), matching the sky and fog.
const FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform float uLight;
/** Sea state: how much the swell is exaggerated, and how many whitecaps break. */
uniform float uChop;
uniform float uFoam;
varying vec3 vWorld;
${NOISE_GLSL}

// Slope (d height / d xz) of one sine wave: the direction, wavenumber k, angular speed w (both constants, worked out in JS, not per pixel)
// and the amplitude already faded for distance.
vec2 wave(vec2 p, vec2 dir, float k, float w, float amp) {
  return dir * (amp * k * cos(dot(dir, p) * k + uTime * w));
}

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec2 p = vWorld.xz;
  // Metres of sea one pixel covers along the view (about a 0.12 degree pixel), stretched at glancing angles.
  float foot = dist * 0.0022 / (V.y + 0.04);

  vec2 s = vec2(0.0);
  vec2 swell = vec2(0.0);
  float foam = 0.0;
#ifndef CHEAP
  // Fine octaves fade out with distance, so the far sea does not shimmer; beyond their range they cost nothing at all.
  // The wave trains are bent by a slow warp, so the crests curve and bunch instead of running in dead-straight parallel lines.
  vec2 warp = (vec2(tNoise(p * 0.0035), tNoise(p * 0.0035 + 17.3)) - 0.5) * 90.0;
  p += warp;
${WAVE_CODE}

  s *= uChop;
  swell = s;
  // Whitecaps break on the steepest crests (taken from the swell alone, before the ripples), broken up by a slow noise.
  if (dist < 6000.0) {
    float cap = tNoise(p * 0.05 + vec2(uTime * 0.03, 0.0));
    float crest = length(swell) + 0.4 * (cap - 0.5);
    foam = smoothstep(0.26, 0.4, crest) * uFoam * (1.0 - smoothstep(1500.0, 6000.0, dist));
  }
  // Close to the camera the swell is joined by ripples: two scrolling layers of the shared noise texture, read as a slope.
  float rf = 1.0 - smoothstep(120.0, 800.0, dist);
  if (rf > 0.0) {
    vec2 q1 = p * 0.28 + vec2(uTime * 0.18, uTime * 0.07);
    vec2 q2 = p * 0.75 + vec2(-uTime * 0.12, uTime * 0.21);
    float a1 = tNoise(q1);
    float a2 = tNoise(q2);
    s += rf * (vec2(tNoise(q1 + vec2(0.37, 0.0)) - a1, tNoise(q1 + vec2(0.0, 0.37)) - a1) * 0.22
             + vec2(tNoise(q2 + vec2(0.37, 0.0)) - a2, tNoise(q2 + vec2(0.0, 0.37)) - a2) * 0.12);
  }

#endif

  vec3 N = normalize(vec3(-s.x, 1.0, -s.y));
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = mix(0.05, 1.0, pow(1.0 - ndv, 4.0));

  vec3 R = reflect(-V, N);
  float ry = clamp(R.y, 0.0, 1.0);
  vec3 sky = mix(uHorizon, uZenith, pow(ry, 0.5));
  // The bright haze round the sun is mirrored too, not only the glint.
  float sd = max(dot(R, uSunDir), 0.0) * step(0.0, R.y);
  sky += uSunColor * (0.08 * pow(sd, 6.0));

  // Depth-free shallow tint: lighter at glancing angles and on wave faces, with broad patches of clearer and darker water.
  float patchTint = tNoise(p * 0.0011) - 0.5;
  float tint = clamp(0.2 + 0.55 * pow(1.0 - ndv, 1.5) + length(swell) * 1.2 + 0.28 * patchTint, 0.0, 1.0);
  // Altitude cues: swell lines and sea texture at several scales, fixed to the world. A pixel-size test fades each scale in only when a
  // pixel covers a small part of it (no shimmer), so from high up you see the broad swell and patches, and as you come down the lines
  // spread apart, finer streaks and white flecks appear: how big and how far apart they look is how high you are.
  float cue = 0.0;
  float line = 0.0;
  float fleck = 0.0;
  // Every scale is only worked out where it can be seen: beyond about 2 km per pixel nothing here shows (that is most of the sea on screen
  // from altitude, and it costs nothing), and each finer scale (and its texture reads) stops where its own fade reaches zero.
  if (foot < 2200.0) {
    vec2 drift = vec2(uTime * 0.05, uTime * 0.02);
    // Blotches (contrast stretched: the texture's values sit close to the middle).
    if (foot < 700.0) {
      float f0 = 1.0 - smoothstep(90.0, 700.0, foot);
      cue += (tNoise(p * 0.0016 + 21.0) - 0.5) * 2.4 * f0 * 0.45;
      if (foot < 140.0) {
        float f1 = 1.0 - smoothstep(16.0, 140.0, foot);
        cue += (tNoise(p * 0.0045 + drift * 0.1) - 0.5) * 2.4 * f1 * 0.5;
        if (foot < 40.0) {
          float f2 = 1.0 - smoothstep(4.0, 40.0, foot);
          cue += (tNoise(p * 0.018 + drift * 0.4 + 3.1) - 0.5) * 2.4 * f2 * 0.45;
          // Wind streaks: long thin lines along the wind, spacing about 30 m.
          vec2 wd0 = vec2(0.8, 0.6);
          cue += (tNoise(vec2(dot(p, wd0) * 0.004, dot(p, vec2(-wd0.y, wd0.x)) * 0.034) + 11.0) - 0.5) * 2.4 * f2 * 0.5;
          if (foot < 9.0) {
            float f3 = 1.0 - smoothstep(1.2, 9.0, foot);
            cue += (tNoise(p * 0.07 + drift + 7.7) - 0.5) * 2.4 * f3 * 0.4;
            // Small white flecks where the wind tears the tops off the waves; only near the surface.
            fleck = smoothstep(0.76, 0.9, tNoise(p * 0.22 + drift * 2.0 + 5.3)) * f3 * (0.5 + uFoam);
          }
        }
      }
    }
    // Swell lines: bright crests running across the wind, wavy rather than ruler-straight, at 90 m, 380 m and 1.5 km spacing. Their
    // spacing on the screen is the clearest height cue there is. All three run the same way (no crossing, so no waffle), are fixed to
    // the world (they do not crawl) and fade in and out slowly.
    vec2 wn = vec2(-0.6, 0.8);
    float bend = sin(p.x * 0.0013 + p.y * 0.0009) * 2.6 + sin(p.y * 0.0021 - p.x * 0.0007) * 1.4;
    float along = dot(p, wn);
    line = pow(sin(along * 0.0042 + bend * 0.5 + 2.1) * 0.5 + 0.5, 6.0) * (1.0 - smoothstep(240.0, 2200.0, foot)) * 0.32;
    if (foot < 520.0) {
      line += pow(sin(along * 0.0165 + bend * 0.7 + 1.3) * 0.5 + 0.5, 7.0) * (1.0 - smoothstep(60.0, 520.0, foot)) * 0.36;
      if (foot < 110.0) line += pow(sin(along * 0.0698 + bend) * 0.5 + 0.5, 8.0) * (1.0 - smoothstep(12.0, 110.0, foot)) * 0.34;
    }
  }
  tint = clamp(tint + cue * 0.55 + line * 0.5, 0.0, 1.0);
  vec3 body = mix(uDeep, uShallow, tint) * uLight * (1.0 + cue * 0.3 + line * 0.45);
  // Light shining through the waves facing away from the sun: the crests glow a green-blue.
  float back = pow(max(dot(-V, uSunDir), 0.0), 3.0) * clamp(length(swell) * 5.0, 0.0, 1.0) * max(uSunDir.y, 0.0);
  body += uShallow * vec3(0.5, 0.95, 0.85) * (0.55 * back) * uLight;
  vec3 col = mix(body, sky, fres);
  // Foam: white, lit like the sky, and it shows through the glint.
  vec3 foamCol = mix(vec3(0.74, 0.8, 0.84), vec3(1.0), uLight) * (0.35 + 0.65 * uLight);
  col = mix(col, foamCol, clamp(foam + fleck * 0.7, 0.0, 1.0) * 0.85);

  // Solid everywhere. The sea used to be a little see-through near the camera and solid beyond 600 m: the edge of that zone moved with
  // you, and the sea floor (coarse chunks that change as you approach) showed through it, so the water's edge and level seemed to
  // fluctuate. Now the shoreline is only where the terrain meets the water, and it holds still.
  gl_FragColor = vec4(col, 1.0);
  #include <logdepthbuf_fragment>
  #include <fog_fragment>
}
`

/**
 * Ocean plane at y = 0 that follows the camera in x/z (snapped), so it always
 * reaches the horizon. 'animated' is a wave shader (normals only, Fresnel sky
 * reflection, sun glint, fog and log depth aware); 'simple' is a tinted
 * standard material. Terrain under the sea is negative, so the shore is
 * resolved by the logarithmic depth buffer.
 */
export function Water({ profile, timeOfDay, weather = 'clear' }: { profile: QualityProfile; timeOfDay: TimeOfDay; weather?: Weather }) {
  const air = useAir()
  const ref = useRef<Mesh>(null)
  const camera = useThree((s) => s.camera)
  const animated = profile.waterDetail === 'animated'

  const geometry = useMemo(() => {
    const g = new PlaneGeometry(WATER_SIZE, WATER_SIZE, 1, 1)
    g.rotateX(-Math.PI / 2)
    return g
  }, [])

  const material = useMemo(() => {
    const look = environmentFor('noon')
    return new ShaderMaterial({
      uniforms: UniformsUtils.merge([
        UniformsLib.fog,
        {
          uTime: { value: 0 },
          uSunDir: { value: new Vector3() },
          uSunColor: { value: new Color() },
          uDeep: { value: new Color() },
          uShallow: { value: new Color() },
          uHorizon: { value: new Color() },
          uZenith: { value: new Color() },
          uLight: { value: look.waterLight },
          uChop: { value: 1 },
          uFoam: { value: 0.3 },
          uNoiseTex: { value: getNoiseTexture() },
        },
      ]),
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      // The low tier skips the wave train, foam and ripples but keeps the sea texture and swell lines, so height can still be read.
      defines: animated ? {} : { CHEAP: '' },
      fog: true,
      transparent: false,
    })
  }, [animated])

  const chop = weather === 'thunderstorm' ? 1.6 : weather === 'rain' ? 1.3 : weather === 'overcast' ? 1.15 : weather === 'fog' ? 0.8 : 1
  useEffect(() => {
    const look = environmentFor(timeOfDay, weather)
    const u = material.uniforms
    u.uSunDir.value.copy(look.sunDirection)
    u.uSunColor.value.copy(displayColor(look.sunColor))
    u.uDeep.value.copy(displayColor(look.waterDeep))
    u.uShallow.value.copy(displayColor(look.waterShallow))
    u.uHorizon.value.copy(displayColor(look.horizonColor))
    u.uZenith.value.copy(displayColor(look.zenithColor))
    u.uLight.value = look.waterLight
    // Sea state follows the weather: a storm heaps the sea up and breaks it white.
    u.uFoam.value = weather === 'thunderstorm' ? 1.2 : weather === 'rain' ? 0.8 : weather === 'overcast' ? 0.55 : weather === 'fog' ? 0.2 : 0.3
  }, [material, timeOfDay, weather])

  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => material.dispose(), [material])

  useFrame(() => {
    const m = ref.current
    if (!m) return
    // A hand's breadth below sea level: a beach is nearly flat at height 0, and a water plane lying exactly on it flickers.
    m.position.y = -0.15
    m.position.x = snapWaterCenter(camera.position.x)
    m.position.z = snapWaterCenter(camera.position.z)
    waveState.time = air.time
    waveState.chop = chop * (0.92 + air.front * 0.16)
    material.uniforms.uChop.value = waveState.chop
    material.uniforms.uTime.value = air.time
  })

  return <mesh ref={ref} geometry={geometry} material={material} position={[0, 0, 0]} renderOrder={1} frustumCulled={false} />
}
