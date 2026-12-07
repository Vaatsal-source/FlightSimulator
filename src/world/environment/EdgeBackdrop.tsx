import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BackSide, BufferAttribute, BufferGeometry, Color, Mesh, ShaderMaterial } from 'three'
import { WORLD } from '../../config/world'
import type { TimeOfDay, Weather } from '../types'
import { displayColor, environmentFor } from './constants'

/**
 * A ring of distant mountain ridges round the edge of the map, so the sea beyond the last island is not empty. It is drawn like the sky:
 * pinned to the far end of the depth range and centred on the camera, so nothing clips it; and it only shows in the directions where the
 * edge of the world is near (within about 100 km), fading out towards the middle of the map. Hazy: it takes the horizon colour.
 */
const SEGMENTS = 360

const VERTEX = /* glsl */ `
varying vec3 vDir;
varying float vH;
void main() {
  vDir = position;
  vH = position.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w * 0.99998;
}
`

const FRAGMENT = /* glsl */ `
uniform vec3 uHaze;
uniform vec3 uRock;
uniform vec2 uCam;
uniform float uHalf;
varying vec3 vDir;
varying float vH;
void main() {
  vec2 dir = normalize(vDir.xz);
  // Distance from the camera to the square edge of the world, along this direction.
  float tx = dir.x > 0.0 ? (uHalf - uCam.x) / dir.x : (-uHalf - uCam.x) / dir.x;
  float tz = dir.y > 0.0 ? (uHalf - uCam.y) / dir.y : (-uHalf - uCam.y) / dir.y;
  float edge = min(abs(dir.x) < 1e-4 ? 1e9 : tx, abs(dir.y) < 1e-4 ? 1e9 : tz);
  float show = 1.0 - smoothstep(35000.0, 115000.0, edge);
  // The foot of the ridge reaches below the horizon haze and melts into it; only the crest is darker.
  float up = clamp((vH + 3000.0) / 6500.0, 0.0, 1.0);
  vec3 col = mix(uHaze, uRock, smoothstep(0.42, 1.0, up) * 0.75);
  float a = show * smoothstep(0.0, 0.05, up) * 0.96;
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, a);
}
`

/** The ridge line: height of the crest (m, at the ring's 50 km radius) for each segment, peaky and different all the way round. */
function ridge(a: number): number {
  const n = Math.abs(Math.sin(a * 5 + 0.7)) * 0.5 + Math.abs(Math.sin(a * 13 + 2.1)) * 0.3 + Math.abs(Math.sin(a * 31 + 4.4)) * 0.2
  const big = 0.5 + 0.5 * Math.sin(a * 3 + 1.3)
  return 1500 + 3200 * n * (0.45 + 0.55 * big)
}

export function EdgeBackdrop({ timeOfDay, weather = 'clear' }: { timeOfDay: TimeOfDay; weather?: Weather }) {
  const ref = useRef<Mesh>(null)
  const camera = useThree((s) => s.camera)
  const res = useMemo(() => {
    const R = 50000
    const pos = new Float32Array((SEGMENTS + 1) * 2 * 3)
    const idx: number[] = []
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = (i / SEGMENTS) * Math.PI * 2
      const x = Math.sin(a) * R
      const z = -Math.cos(a) * R
      pos.set([x, -4000, z], i * 6)
      pos.set([x, ridge(a), z], i * 6 + 3)
      if (i < SEGMENTS) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(pos, 3))
    geometry.setIndex(idx)
    const material = new ShaderMaterial({
      uniforms: { uHaze: { value: new Color(0x9fb4cc) }, uRock: { value: new Color(0x4d5f78) }, uCam: { value: [0, 0] }, uHalf: { value: WORLD.terrainSize / 2 } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
    })
    return { geometry, material }
  }, [])

  useEffect(() => {
    const look = environmentFor(timeOfDay, weather)
    const haze = displayColor(look.horizonColor)
    res.material.uniforms.uHaze.value.copy(haze)
    // The rock is the haze, darker and cooler.
    res.material.uniforms.uRock.value.copy(haze).multiplyScalar(0.55)
  }, [res, timeOfDay, weather])

  useEffect(
    () => () => {
      res.geometry.dispose()
      res.material.dispose()
    },
    [res],
  )

  useFrame(() => {
    if (ref.current) ref.current.position.copy(camera.position)
    res.material.uniforms.uCam.value = [camera.position.x, camera.position.z]
  })

  return <mesh ref={ref} geometry={res.geometry} material={res.material} renderOrder={999} frustumCulled={false} />
}
