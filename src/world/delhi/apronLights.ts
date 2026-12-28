/**
 * The floodlighting of the terminals at night, in both cities: warm pools on the paving at every stand and jet bridge (painted by the ground's own
 * materials, so the slabs and markings show in it), a lamp on the terminal wall behind each bridge, and the lit glass of the ground floor.
 */
import { AdditiveBlending, BufferGeometry, CanvasTexture, Float32BufferAttribute, Points, PointsMaterial, type Material, type Texture } from 'three'
import { VIDP_BRIDGES, VIDP_PARKING, VIDP_STANDS } from '../../config/cityTaxi'
import { DELHI_GROUND_M } from '../../config/cityAirport'
import { nightUniform } from '../terrain/terrainMaterial'

/** How far a pool reaches from a stand, and from the foot of a bridge (m). */
const STAND_R = 60
const BRIDGE_R = 40
const LAMP_HEIGHT = 11

const SPOTS = [...VIDP_STANDS.map((s) => [s.x, s.z, STAND_R]), ...VIDP_PARKING.map((p) => [p[0], p[1], STAND_R]), ...VIDP_BRIDGES.map((b) => [b[0], b[1], BRIDGE_R])]
const X0 = Math.min(...SPOTS.map((s) => s[0])) - STAND_R
const Z0 = Math.min(...SPOTS.map((s) => s[1])) - STAND_R
const WIDTH = Math.max(...SPOTS.map((s) => s[0])) + STAND_R - X0
const DEPTH = Math.max(...SPOTS.map((s) => s[1])) + STAND_R - Z0

let map: Texture | null = null
/** The pools seen from above: black, with a soft warm disc at every stand and bridge. */
function poolMap(): Texture {
  if (map) return map
  const S = 2048
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')!
  g.fillStyle = '#000'
  g.fillRect(0, 0, S, S)
  g.globalCompositeOperation = 'lighter'
  g.scale(S / WIDTH, S / DEPTH)
  for (const [x, z, r] of SPOTS) {
    const pool = g.createRadialGradient(x - X0, z - Z0, 0, x - X0, z - Z0, r)
    pool.addColorStop(0, 'rgba(255,205,140,0.6)')
    pool.addColorStop(0.5, 'rgba(255,205,140,0.3)')
    pool.addColorStop(1, 'rgba(255,205,140,0)')
    g.fillStyle = pool
    g.fillRect(x - X0 - r, z - Z0 - r, 2 * r, 2 * r)
  }
  map = new CanvasTexture(c)
  map.flipY = false
  return map
}

/** Adds light of its own, after dark, to what a material shows. `expr` is the light (GLSL, a vec3), of the world position `vLampPos`. */
function addLight(material: Material, key: string, expr: string, uniforms: () => Record<string, { value: unknown }>, pars = ''): void {
  if (material.userData.lamp) return
  material.userData.lamp = true
  const before = material.onBeforeCompile
  const beforeKey = material.customProgramCacheKey
  const base = beforeKey.call(material)
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer)
    Object.assign(shader.uniforms, { uLampNight: nightUniform }, uniforms())
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLampPos;')
      // (worldpos_vertex is only there with shadows: the position is worked out here, instances included.)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
vec4 lampPos = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
lampPos = instanceMatrix * lampPos;
#endif
vLampPos = (modelMatrix * lampPos).xyz;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLampPos;\nuniform float uLampNight;\n${pars}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += ${expr} * uLampNight;`)
  }
  material.customProgramCacheKey = () => `${key} ${base}`
  material.needsUpdate = true
}

/** The paving: the pools of the floodlights fall on it. */
export function floodlit(material: Material): void {
  const uv = `(vLampPos.xz - vec2(${X0.toFixed(1)}, ${Z0.toFixed(1)})) / vec2(${WIDTH.toFixed(1)}, ${DEPTH.toFixed(1)})`
  addLight(material, 'floodlit', `(diffuseColor.rgb * 0.9 + 0.03) * texture2D(uPools, ${uv}).rgb`, () => ({ uPools: { value: poolMap() } }), 'uniform sampler2D uPools;')
}

/** The glass of the ground floor, lit from inside. */
export function litInside(material: Material): void {
  addLight(material, 'litInside', 'diffuseColor.rgb * vec3(1.0, 0.78, 0.5) * 0.9', () => ({}))
}

/** The lamps on the terminal walls, one above the foot of every bridge. Their opacity is set by the caller. */
export function wallLamps(): Points<BufferGeometry, PointsMaterial> {
  const dot = document.createElement('canvas')
  dot.width = dot.height = 32
  const g = dot.getContext('2d')!
  const glow = g.createRadialGradient(16, 16, 0, 16, 16, 16)
  glow.addColorStop(0, 'rgba(255,255,255,1)')
  glow.addColorStop(0.3, 'rgba(255,235,200,0.8)')
  glow.addColorStop(1, 'rgba(255,200,140,0)')
  g.fillStyle = glow
  g.fillRect(0, 0, 32, 32)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(VIDP_BRIDGES.flatMap((b) => [b[0], DELHI_GROUND_M + LAMP_HEIGHT, b[1]]), 3))
  const lamps = new Points(geometry, new PointsMaterial({ size: 6, map: new CanvasTexture(dot), color: 0xffdcae, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }))
  lamps.name = 'terminal-lamps'
  return lamps
}
