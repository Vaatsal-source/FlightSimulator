import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { CylinderGeometry, FramebufferTexture, Group, Mesh, Quaternion, ShaderMaterial, Vector2, Vector3, type WebGLRenderer } from 'three'
import { getAircraft } from '../../config/aircraftCatalog'
import type { AircraftRenderState } from '../../simulation/types'
import { getTelemetry } from '../../state/telemetry'
import { useGameStore } from '../../state/gameStore'

/**
 * The hot air behind a running engine, as a real distortion: the plume is a cone that, as it is drawn, takes a copy of the picture drawn so far and
 * shows it again, shifted by a rippling noise, so that the ground, the sky and the aircraft behind it waver. A faint warm glow rides on it near the nozzle.
 * (The cone writes log depth like the rest of the world, or it would be hidden by the depth buffer.)
 */
const VERT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewDir = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }
`
const FRAG = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform sampler2D uScene;
  uniform vec2 uRes;
  uniform float uTime;
  uniform float uPower;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewDir;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    #include <logdepthbuf_fragment>
    float along = 1.0 - vUv.y; // 0 at the nozzle, 1 at the far end
    // The middle of the cone, seen from the camera, is denser than its edge.
    float core = pow(clamp(abs(dot(normalize(vNormalV), normalize(vViewDir))), 0.0, 1.0), 0.8);
    float fade = pow(1.0 - along, 1.6) * smoothstep(0.0, 0.08, along);
    float mask = clamp(core * fade * uPower, 0.0, 1.0);
    vec2 q = gl_FragCoord.xy / uRes;
    vec2 flow = vec2(uTime * 0.6, -uTime * 3.2);
    float n1 = noise(vec2(vUv.x * 6.0, along * 7.0) + flow);
    float n2 = noise(vec2(vUv.x * 12.0, along * 13.0) + flow * 1.7);
    vec2 off = (vec2(n1, n2) - 0.5) * 0.03 * mask * (0.5 + along * 0.5);
    vec3 col = texture2D(uScene, clamp(q + off, vec2(0.001), vec2(0.999))).rgb;
    float glow = pow(1.0 - along, 3.0) * core * uPower * 0.3;
    col += vec3(1.0, 0.72, 0.45) * glow * (0.6 + 0.4 * n1);
    gl_FragColor = vec4(col, clamp(mask * 1.2, 0.0, 1.0));
  }
`

const _q = new Quaternion()
const _size = new Vector2()

/** Where each engine's exhaust is, in the body frame (x right, y up, z aft): the engine pods' strike points, moved back to the nozzle. */
function exhausts(id: ReturnType<typeof getAircraft>['id']): Vector3[] {
  const pts = getAircraft(id).geometry.strikePoints
  return Object.entries(pts)
    .filter(([k]) => /engine/i.test(k))
    .map(([, p]) => new Vector3(p.x, p.y + 0.2, p.z + 2.6))
}

/** The hot air behind the running engines: plainest at the gate and on the taxiway, thinning out as the aircraft speeds up. */
export function EngineHeat({ renderState }: { renderState: AircraftRenderState }) {
  const id = renderState.aircraftId
  const res = useMemo(() => {
    const points = exhausts(id)
    if (points.length === 0 || getAircraft(id).engineKind === 'piston') return null
    const group = new Group()
    // A cone along +z (aft): narrow at the nozzle (the top of the cylinder, which has v = 1), wide at the far end.
    const length = 8
    const geo = new CylinderGeometry(0.55, 1.5, length, 24, 1, true)
    geo.rotateX(-Math.PI / 2)
    geo.translate(0, 0, length / 2)
    const state: { tex: FramebufferTexture | null; frame: number } = { tex: null, frame: -1 }
    const mats: ShaderMaterial[] = []
    const meshes = points.map((p, i) => {
      const mat = new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: { uScene: { value: null }, uRes: { value: new Vector2(1, 1) }, uTime: { value: 0 }, uPower: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: 2,
      })
      mats.push(mat)
      const m = new Mesh(geo, mat)
      m.position.copy(p)
      m.frustumCulled = false
      m.renderOrder = 4
      // Just before a plume is drawn, the picture so far is copied for it to bend (the copy is the size of the drawing buffer, whatever the resolution is).
      m.onBeforeRender = (renderer: WebGLRenderer) => {
        renderer.getDrawingBufferSize(_size)
        const w = Math.max(1, Math.floor(_size.x))
        const h = Math.max(1, Math.floor(_size.y))
        if (!state.tex || state.tex.image.width !== w || state.tex.image.height !== h) {
          state.tex?.dispose()
          state.tex = new FramebufferTexture(w, h)
          for (const mm of mats) {
            mm.uniforms.uScene.value = state.tex
            mm.uniforms.uRes.value.set(w, h)
          }
        }
        // One copy a frame is enough for both plumes.
        if (state.frame === renderer.info.render.frame) return
        state.frame = renderer.info.render.frame
        renderer.copyFramebufferToTexture(state.tex)
      }
      void i
      group.add(m)
      return m
    })
    return { group, geo, mats, meshes, state }
  }, [id])

  useEffect(
    () => () => {
      if (!res) return
      res.geo.dispose()
      res.state.tex?.dispose()
      for (const m of res.mats) m.dispose()
    },
    [res],
  )

  useFrame(({ clock }) => {
    if (!res) return
    const t = getTelemetry()
    // Always there while the engines run: strongest at the gate, thinning a little as the aircraft speeds up, and in the air a longer, steadier streak.
    const spool = 0.35 + 0.65 * Math.max(0, Math.min(1, t.n1))
    const power = t.engineRunning ? spool * (t.onGround ? 1 - 0.35 * Math.min(1, t.airspeed / 70) : 0.7) : 0
    const stretch = 1 + Math.min(1.2, t.airspeed / 120)
    for (const m of res.meshes) m.scale.z = stretch
    // Not from the cockpit: the own aircraft's plume is behind the eye, and drawing it costs a copy of the whole picture every frame.
    res.group.visible = power > 0.03 && useGameStore.getState().cameraMode !== 'cockpit'
    if (!res.group.visible) return
    _q.set(renderState.orientation.x, renderState.orientation.y, renderState.orientation.z, renderState.orientation.w)
    res.group.quaternion.copy(_q)
    res.group.position.set(renderState.position.x, renderState.position.y, renderState.position.z)
    for (const m of res.mats) {
      m.uniforms.uTime.value = clock.elapsedTime
      m.uniforms.uPower.value = power
    }
  })

  return res ? <primitive object={res.group} /> : null
}
