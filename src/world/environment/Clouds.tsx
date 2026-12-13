import { useAir } from './airContext'
import { WORLD } from '../../config/world'
import { CLOUD_BANDS, smooth } from '../../simulation/airMass'
import { mulberry32 } from '../util/random'
import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  CanvasTexture,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  Object3D,
  CircleGeometry,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
} from 'three'
import type { QualityProfile } from '../../config/quality'
import type { TimeOfDay, Weather } from '../types'
import { environmentFor } from './constants'
import { CLOUD_MIN_ALT, generateClouds, puffLight, type CloudSpec } from './envMath'

/** Clouds are grouped into square cells of this size (m), each one instanced mesh. */
const wrap = (v: number, size: number) => v - Math.round(v / size) * size
const CELL = 20000
/** Half the diagonal of a cell, plus cloud extent: a cell is skipped when even its nearest edge is out of range. */
const CELL_RADIUS = CELL * 0.72

const VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
#include <fog_pars_vertex>
attribute float aLight;
varying vec2 vUv;
varying float vLight;
varying float vFade;
void main() {
  vUv = uv;
  vLight = aLight;
  vec4 centre = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec2 size = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
  vec4 mvPosition = modelViewMatrix * centre;
  float d = -mvPosition.z;
  // Face the camera, and thin out when the camera is inside or very close to a puff.
  mvPosition.xy += position.xy * size;
  // (Fully gone inside about a third of its size: a screen-filling puff close up is the most expensive thing the clouds can do.)
  vFade = smoothstep(0.3, 1.0, d / max(0.01, size.x * 0.9));
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}
`

const FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uLit;
uniform vec3 uShade;
uniform float uOpacity;
varying vec2 vUv;
varying float vLight;
varying float vFade;
#include <common>
#include <logdepthbuf_pars_fragment>
#include <fog_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  vec4 t = texture2D(uMap, vUv);
  float a = t.a * vFade * uOpacity;
  if (a < 0.01) discard;
  // Flat-bottomed cumulus: each puff is darker at its base and brighter on top.
  float lit = clamp(vLight + (vUv.y - 0.45) * 0.55, 0.0, 1.0);
  vec3 col = mix(uShade, uLit, lit) * (0.88 + 0.12 * t.r);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

/** A soft, lumpy white blob: several overlapping radial gradients, painted once. */
function makePuffTexture(): CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    let seed = 1234567
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
    const blob = (x: number, y: number, r: number, a: number) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `rgba(255,255,255,${a})`)
      g.addColorStop(0.55, `rgba(255,255,255,${a * 0.55})`)
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, size, size)
    }
    blob(size / 2, size / 2, size * 0.46, 0.9)
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rnd() * 0.5
      const d = size * (0.14 + rnd() * 0.14)
      blob(size / 2 + Math.cos(a) * d, size / 2 + Math.sin(a) * d * 0.85, size * (0.16 + rnd() * 0.12), 0.75)
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.minFilter = LinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = false
  return texture
}

interface Cell {
  mesh: InstancedMesh
  cx: number
  cz: number
  /** The clouds of this cell, kept so the lighting can be redone when the sun moves. */
  clouds: CloudSpec[]
  puffCount: number
}

/**
 * Deterministic soft clouds around the lowest cloud layer over the whole world.
 * Each puff is a camera-facing sprite with a shaded base and a sunlit
 * highlight (two triangles each). Clouds are split into 20 km cells (one
 * instanced mesh each), so the frustum culls cells off-screen and cells beyond
 * the fog distance are hidden.
 */
export function Clouds({ profile, timeOfDay, weather = 'clear' }: { profile: QualityProfile; timeOfDay: TimeOfDay; weather?: Weather }) {
  const air = useAir()
  const camera = useThree((s) => s.camera)
  const count = Math.round(profile.cloudCount * environmentFor(timeOfDay, weather).cloudScale)
  const cullDistance = profile.fogFar * 1.05

  const resources = useMemo(() => {
    // A round sprite instead of a square: the puff texture is transparent in the corners, which would be shaded for nothing.
    const geometry = new CircleGeometry(0.5, 14)
    const texture = makePuffTexture()
    const material = new ShaderMaterial({
      uniforms: UniformsUtils.merge([
        UniformsLib.fog,
        { uMap: { value: null }, uLit: { value: new Color(0xffffff) }, uShade: { value: new Color(0x8394a8) }, uOpacity: { value: 0.92 } },
      ]),
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      fog: true,
    })
    const clouds = generateClouds(count)

    const byCell = new Map<string, CloudSpec[]>()
    for (const c of clouds) {
      const key = `${Math.floor(c.x / CELL)},${Math.floor(c.z / CELL)}`
      const list = byCell.get(key)
      if (list) list.push(c)
      else byCell.set(key, [c])
    }

    const cells: Cell[] = []
    for (const [key, list] of byCell) {
      const [ix, iz] = key.split(',').map(Number)
      const puffCount = list.reduce((n, c) => n + c.puffs.length, 0)
      // Shaded bases first, then the sunlit highlights, so the highlights draw on top.
      const mesh = new InstancedMesh(geometry, material, puffCount * 2)
      cells.push({ mesh, cx: (ix + 0.5) * CELL, cz: (iz + 0.5) * CELL, clouds: list, puffCount })
    }
    // One instanced draw for wind-borne filaments from 15 to 550 metres away.
    const random = mulberry32(2853)
    const seeds = Array.from({ length: profile.shadows ? 96 : 48 }, () => ({
      x: random() * 1100, y: random() * 500, z: random() * 1100, width: 28 + random() * 130,
    }))
    const wisps = new InstancedMesh(geometry.clone(), material.clone(), seeds.length)
    material.uniforms.uMap.value = texture
    wisps.material.uniforms.uMap.value = texture
    wisps.frustumCulled = false
    wisps.renderOrder = 2
    const brightness = new Float32Array(seeds.length).fill(0.72)
    wisps.geometry.setAttribute('aLight', new InstancedBufferAttribute(brightness, 1))
    return { geometry, material, texture, cells, seeds, wisps, dummy: new Object3D() }
  }, [count, profile.shadows])

  // Placement and lighting depend on the sun, so they are redone per time of day.
  useEffect(() => {
    const look = environmentFor(timeOfDay, weather)
    const u = resources.material.uniforms
    resources.wisps.material.uniforms.uLit.value.set(look.cloudColor)
    resources.wisps.material.uniforms.uShade.value.set(look.cloudShade)
    u.uLit.value.set(look.cloudColor)
    u.uShade.value.set(look.cloudShade)
    const d = new Object3D()
    const sx = look.sunDirection.x
    const sz = look.sunDirection.z
    const sl = Math.hypot(sx, sz) || 1
    for (const cell of resources.cells) {
      const { mesh, puffCount } = cell
      const light = new Float32Array(puffCount * 2)
      let k = 0
      for (const c of cell.clouds) {
        for (const p of c.puffs) {
          d.position.set(p.x, p.y, p.z)
          d.scale.set(p.rx * 2.5, p.rx * 1.45, 1)
          d.updateMatrix()
          mesh.setMatrixAt(k, d.matrix)
          const ox = p.x - c.x
          const oz = p.z - c.z
          const ol = Math.hypot(ox, oz) || 1
          const toward = ((ox / ol) * (sx / sl) + (oz / ol) * (sz / sl)) * 0.5 + 0.5
          const h = Math.max(0, Math.min(1, (p.y - (c.y - 30)) / 60))
          light[k] = puffLight(h, toward)
          // Highlight: smaller, higher and shifted towards the sun.
          d.position.set(p.x + (sx / sl) * p.rx * 0.45, p.y + p.rx * 0.2, p.z + (sz / sl) * p.rx * 0.45)
          d.scale.set(p.rx * 1.5, p.rx * 0.95, 1)
          d.updateMatrix()
          mesh.setMatrixAt(puffCount + k, d.matrix)
          light[puffCount + k] = Math.min(1, light[k] + 0.35)
          k++
        }
      }
      // One light value per instance, as an instanced attribute of this mesh's own geometry copy.
      if (mesh.geometry !== resources.geometry) mesh.geometry.dispose()
      mesh.geometry = resources.geometry.clone()
      mesh.geometry.setAttribute('aLight', new InstancedBufferAttribute(light, 1))
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
    }
  }, [resources, timeOfDay, weather])

  useEffect(
    () => () => {
      resources.wisps.material.dispose()
      resources.wisps.geometry.dispose()
      resources.wisps.dispose()
      resources.geometry.dispose()
      resources.material.dispose()
      resources.texture.dispose()
      for (const c of resources.cells) {
        if (c.mesh.geometry !== resources.geometry) c.mesh.geometry.dispose()
        c.mesh.dispose()
      }
    },
    [resources],
  )

  useFrame(() => {
    const p = camera.position
    const { wisps, seeds, dummy } = resources
    const band = CLOUD_BANDS.find((layer) => Math.abs(p.y - layer.height) < layer.depth + 300)
    const drift = band?.drift ?? 1
    const fringe = band ? 1 - smooth(0.65, 1.28, Math.abs(p.y - band.height) / band.depth) : 0
    const strength = smooth(CLOUD_MIN_ALT, CLOUD_MIN_ALT + 100, p.y)
      * Math.min(1, air.density * 2.5 + air.rain * 0.5 + fringe * 0.22)
    wisps.visible = strength > 0.005
    if (wisps.visible) {
      wisps.material.uniforms.uOpacity.value = 0.24 * strength
      for (let i = 0; i < seeds.length; i++) {
        const seed = seeds[i]
        const x = wrap(seed.x + air.dx * drift - p.x, 1100)
        const y = wrap(seed.y - p.y, 500)
        const z = wrap(seed.z + air.dz * drift - p.z, 1100)
        const fade = (1 - smooth(360, 550, Math.hypot(x, z))) * (1 - smooth(170, 250, Math.abs(y)))
          * smooth(CLOUD_MIN_ALT, CLOUD_MIN_ALT + seed.width * 0.32, p.y + y)
        dummy.position.set(p.x + x, p.y + y, p.z + z)
        dummy.scale.set(seed.width * fade, seed.width * 0.32 * fade, 1)
        dummy.updateMatrix()
        wisps.setMatrixAt(i, dummy.matrix)
      }
      wisps.instanceMatrix.needsUpdate = true
    }
    const reach = cullDistance + CELL_RADIUS
    const reach2 = reach * reach
    for (const c of resources.cells) {
      // Wrap the cloud field as the prevailing wind carries it over the map.
      const dx = wrap(c.cx + air.dx - p.x, WORLD.terrainSize)
      const dz = wrap(c.cz + air.dz - p.z, WORLD.terrainSize)
      c.mesh.position.set(p.x + dx - c.cx, 0, p.z + dz - c.cz)
      c.mesh.visible = dx * dx + dz * dz < reach2
    }
  })

  return (
    <group>
      <primitive object={resources.wisps} />
      {resources.cells.map((c, i) => (
        <primitive key={i} object={c.mesh} />
      ))}
    </group>
  )
}
