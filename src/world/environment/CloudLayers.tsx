import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, DoubleSide, Fog, Mesh, PlaneGeometry, ShaderMaterial, Vector2 } from 'three'
import { CLOUD_BANDS, smooth } from '../../simulation/airMass'
import type { QualityProfile } from '../../config/quality'
import type { TimeOfDay, Weather } from '../types'
import { useAir } from './airContext'
import { environmentFor } from './constants'
import { getNoiseTexture, NOISE_GLSL } from './noiseTexture'

const vertexShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 worldPoint;
void main() {
  vec4 point = modelMatrix * vec4(position, 1.0);
  worldPoint = point.xyz;
  gl_Position = projectionMatrix * viewMatrix * point;
  #include <logdepthbuf_vertex>
}
`

const fragmentShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${NOISE_GLSL}
varying vec3 worldPoint;
uniform vec2 drift;
uniform vec2 scale;
uniform float offset;
uniform float cut;
uniform float opacity;
uniform float reach;
uniform vec3 lit;
uniform vec3 shade;
uniform vec2 sun;
void main() {
  #include <logdepthbuf_fragment>
  float dist = distance(cameraPosition, worldPoint);
  if (dist > reach) discard;
  vec2 p = (worldPoint.xz - drift) / scale + offset;
  float base = tNoise(p);
  float n = 0.62 * base + 0.28 * tNoise(p * 3.1 + 11.0) + 0.1 * tNoise(p * 9.0);
  float detail = tNoise(p * 23.0) - 0.5;
  float cover = smoothstep(cut - 0.12, cut + 0.14, n + detail * 0.07);
  float a = opacity * cover * (1.0 - smoothstep(reach * 0.53, reach, dist));
  if (a < 0.004) discard;
  float edge = base - tNoise(p + sun * 0.18);
  float top = smoothstep(-600.0, 600.0, cameraPosition.y - worldPoint.y);
  float light = 0.38 + top * 0.53 + edge * 0.9 + detail * 0.16 - n * 0.22;
  gl_FragColor = vec4(mix(shade, lit, clamp(light, 0.0, 1.0)), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

// Depth-tested slices supply long-range parallax. Near a crossing, fade the
// individual slice out and let fog and the local wisps take over.
export function CloudLayers({ profile, timeOfDay, weather }: { profile: QualityProfile; timeOfDay: TimeOfDay; weather: Weather }) {
  const air = useAir()
  const look = environmentFor(timeOfDay, weather)
  const clear = environmentFor(timeOfDay)
  const skyColor = useMemo(() => new Color(clear.fogColor), [clear])
  const cloudColor = useMemo(() => new Color(look.cloudColor), [look])
  const sunlight = useMemo(() => new Color(clear.cloudColor), [clear])
  const layers = useMemo(() => {
    const reach = Math.min(46000, profile.fogFar * 1.65)
    const geometry = new PlaneGeometry(reach * 2, reach * 2)
    geometry.rotateX(-Math.PI / 2)
    const meshes = CLOUD_BANDS.flatMap((band, index) => {
      const slices = index === 2 || !profile.shadows ? [0] : [-0.42, 0.42]
      return slices.map((slice) => {
        const material = new ShaderMaterial({
          vertexShader, fragmentShader, side: DoubleSide, transparent: true, depthWrite: false,
          uniforms: {
            uNoiseTex: { value: getNoiseTexture() },
            drift: { value: new Vector2() },
            scale: { value: new Vector2(band.scale * band.stretch, band.scale) },
            offset: { value: band.offset }, cut: { value: 0 }, opacity: { value: 0 },
            reach: { value: reach }, lit: { value: new Color() }, shade: { value: new Color() },
            sun: { value: new Vector2() },
          },
        })
        material.forceSinglePass = true
        const mesh = new Mesh(geometry, material)
        mesh.position.y = band.height + band.depth * slice
        mesh.frustumCulled = false
        return { mesh, band, opacity: 1 - Math.pow(1 - band.opacity * 0.97, 1 / slices.length) }
      })
    })
    return { geometry, meshes }
  }, [profile])

  useEffect(() => () => {
    layers.geometry.dispose()
    for (const { mesh } of layers.meshes) mesh.material.dispose()
  }, [layers])

  useFrame(({ camera, scene }) => {
    const p = camera.position
    const above = smooth(1600, 2600, p.y)
    const mist = air.density
    if (scene.fog instanceof Fog) {
      const range = profile.fogFar * (look.fogScale + (1 - look.fogScale) * above)
      scene.fog.far = range / (1 + mist * mist * range / 155) / (1 + air.rain * 1.6)
      scene.fog.near = Math.max(4, scene.fog.far * (0.25 - mist * 0.2))
      scene.fog.color.set(look.fogColor).lerp(skyColor, above).lerp(cloudColor, mist)
    }
    for (const { mesh, band, opacity } of layers.meshes) {
      mesh.position.x = p.x
      mesh.position.z = p.z
      const distance = Math.abs(mesh.position.y - p.y)
      mesh.renderOrder = -1 - distance
      const u = mesh.material.uniforms
      u.drift.value.set(air.dx * band.drift, air.dz * band.drift)
      u.cut.value = air.cut
      u.sun.value.set(look.sunDirection.x, look.sunDirection.z)
      u.lit.value.set(look.cloudColor).lerp(sunlight, above)
      u.shade.value.set(look.cloudShade)
      const horizonFade = 1 - smooth(0.1, 0.85, air.rain)
      u.opacity.value = opacity * smooth(5, 180, distance) * (1 - mist) * (0.8 + 0.2 * horizonFade)
    }
  })
  return <>{layers.meshes.map(({ mesh }) => <primitive key={mesh.uuid} object={mesh} />)}</>
}
