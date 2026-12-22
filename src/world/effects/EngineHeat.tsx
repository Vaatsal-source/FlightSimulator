import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { AdditiveBlending, CylinderGeometry, Group, Mesh, Quaternion, ShaderMaterial, Vector3 } from 'three'
import { getAircraft } from '../../config/aircraftCatalog'
import type { AircraftRenderState } from '../../simulation/types'
import { getTelemetry } from '../../state/telemetry'

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
/** Warm, shimmering haze: bands of hot air that ripple down the plume, soft at its edges and fading with distance. */
const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uPower;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    // vUv.y runs from the nozzle (0) to the far end (1); vUv.x goes round the cone.
    float along = vUv.y;
    float n = noise(vec2(vUv.x * 9.0 + uTime * 0.7, along * 7.0 - uTime * 4.5));
    float n2 = noise(vec2(vUv.x * 21.0 - uTime * 0.4, along * 16.0 - uTime * 7.0));
    float ripple = 0.35 + 0.65 * (0.6 * n + 0.4 * n2);
    float fade = pow(1.0 - along, 1.6) * smoothstep(0.0, 0.06, along);
    float a = uPower * fade * ripple * 0.95;
    vec3 col = mix(vec3(1.0, 0.86, 0.68), vec3(1.0, 0.97, 0.9), along);
    gl_FragColor = vec4(col, a);
  }
`

const _q = new Quaternion()
const _v = new Vector3()

/** Where each engine's exhaust is, in the body frame (x right, y up, z aft): the engine pods' strike points, moved back to the nozzle. */
function exhausts(id: ReturnType<typeof getAircraft>['id']): Vector3[] {
  const pts = getAircraft(id).geometry.strikePoints
  return Object.entries(pts)
    .filter(([k]) => /engine/i.test(k))
    .map(([, p]) => new Vector3(p.x, p.y + 0.2, p.z + 2.6))
}

/** The hot air behind the running engines: a shimmering plume that is plainest at the gate and on the taxiway, and thins out as the aircraft speeds up. */
export function EngineHeat({ renderState }: { renderState: AircraftRenderState }) {
  const id = renderState.aircraftId
  const res = useMemo(() => {
    const points = exhausts(id)
    if (points.length === 0 || getAircraft(id).engineKind === 'piston') return null
    const group = new Group()
    // A cone along +z (aft): narrow at the nozzle, wide at the far end.
    const length = 11
    const geo = new CylinderGeometry(1.7, 0.35, length, 20, 1, true)
    geo.rotateX(-Math.PI / 2)
    geo.translate(0, 0, length / 2)
    const mats: ShaderMaterial[] = []
    const meshes = points.map((p) => {
      const mat = new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: { uTime: { value: 0 }, uPower: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: 2,
      })
      mats.push(mat)
      const m = new Mesh(geo, mat)
      m.position.copy(p)
      m.frustumCulled = false
      m.renderOrder = 4
      group.add(m)
      return m
    })
    return { group, geo, mats, meshes }
  }, [id])

  useEffect(
    () => () => {
      if (!res) return
      res.geo.dispose()
      for (const m of res.mats) m.dispose()
    },
    [res],
  )

  useFrame(({ clock }) => {
    if (!res) return
    const t = getTelemetry()
    // Visible with the engines running at the gate and on the ground at low speed; it thins out in the air (the wind carries it away).
    const power = t.engineRunning ? (0.35 + 0.65 * Math.max(0, Math.min(1, t.n1))) * (t.onGround ? 1 - Math.min(1, t.airspeed / 70) : 0) : 0
    res.group.visible = power > 0.03
    if (!res.group.visible) return
    _q.set(renderState.orientation.x, renderState.orientation.y, renderState.orientation.z, renderState.orientation.w)
    res.group.quaternion.copy(_q)
    _v.set(renderState.position.x, renderState.position.y, renderState.position.z)
    const e = getAircraft(id).geometry
    void e
    res.group.position.copy(_v)
    for (const m of res.mats) {
      m.uniforms.uTime.value = clock.elapsedTime
      m.uniforms.uPower.value = power
    }
  })

  return res ? <primitive object={res.group} /> : null
}
