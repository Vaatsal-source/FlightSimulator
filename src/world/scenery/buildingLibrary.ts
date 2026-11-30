/**
 * The game's buildings (public/models/scenery/buildings.glb, built by scripts/prepare-buildings.mjs from the CC0 Kenney City Kit and
 * Quaternius Buildings Pack): one mesh per building, flat colours in the vertices, standing on y = 0 and centred on x/z, in metres.
 * Loaded once and shared. `merge` turns any list of placed buildings into one geometry, so a whole city or a town centre is one draw.
 */

import { BufferAttribute, BufferGeometry, type InterleavedBufferAttribute, type Mesh, type Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

export interface PlacedBuilding {
  name: string
  x: number
  /** Height of the ground at the building's base (m). */
  y: number
  z: number
  /** Turn about the vertical (rad). */
  yaw: number
  /** Stretch across the footprint and in height. */
  sxz?: number
  sy?: number
}

export interface BuildingLibrary {
  has(name: string): boolean
  /** Size of a building as modelled (m). */
  size(name: string): { w: number; d: number; h: number } | null
  /** Many placed buildings as one geometry (position, normal, colour). */
  merge(items: readonly PlacedBuilding[]): BufferGeometry
}

interface Source {
  pos: Float32Array
  nor: Float32Array
  col: Float32Array
  idx: Uint32Array
  w: number
  d: number
  h: number
}

function toLibrary(sources: Map<string, Source>): BuildingLibrary {
  return {
    has: (name) => sources.has(name),
    size: (name) => {
      const s = sources.get(name)
      return s ? { w: s.w, d: s.d, h: s.h } : null
    },
    merge(items) {
      let verts = 0
      let tris = 0
      const used = items.filter((it) => sources.has(it.name))
      for (const it of used) {
        const s = sources.get(it.name)!
        verts += s.pos.length / 3
        tris += s.idx.length
      }
      const pos = new Float32Array(verts * 3)
      const nor = new Float32Array(verts * 3)
      const col = new Float32Array(verts * 3)
      const idx = new Uint32Array(tris)
      let v = 0
      let t = 0
      for (const it of used) {
        const s = sources.get(it.name)!
        const sxz = it.sxz ?? 1
        const sy = it.sy ?? 1
        const c = Math.cos(it.yaw)
        const sn = Math.sin(it.yaw)
        const n = s.pos.length / 3
        for (let i = 0; i < n; i++) {
          const x = s.pos[i * 3] * sxz
          const y = s.pos[i * 3 + 1] * sy
          const z = s.pos[i * 3 + 2] * sxz
          // Yaw about +Y: x' = x cos + z sin, z' = -x sin + z cos (the same turn three.js applies).
          pos[(v + i) * 3] = it.x + x * c + z * sn
          pos[(v + i) * 3 + 1] = it.y + y
          pos[(v + i) * 3 + 2] = it.z - x * sn + z * c
          const nx = s.nor[i * 3]
          const ny = s.nor[i * 3 + 1]
          const nz = s.nor[i * 3 + 2]
          nor[(v + i) * 3] = nx * c + nz * sn
          nor[(v + i) * 3 + 1] = ny
          nor[(v + i) * 3 + 2] = -nx * sn + nz * c
          col[(v + i) * 3] = s.col[i * 3]
          col[(v + i) * 3 + 1] = s.col[i * 3 + 1]
          col[(v + i) * 3 + 2] = s.col[i * 3 + 2]
        }
        for (let i = 0; i < s.idx.length; i++) idx[t + i] = s.idx[i] + v
        v += n
        t += s.idx.length
      }
      const g = new BufferGeometry()
      g.setAttribute('position', new BufferAttribute(pos, 3))
      g.setAttribute('normal', new BufferAttribute(nor, 3))
      g.setAttribute('color', new BufferAttribute(col, 3))
      g.setIndex(new BufferAttribute(idx, 1))
      g.computeBoundingSphere()
      return g
    },
  }
}

/** An attribute as a plain, tightly packed array (the file stores its attributes interleaved, so `.array` alone is not the data). */
function packVec3(a: BufferAttribute | InterleavedBufferAttribute): Float32Array {
  const out = new Float32Array(a.count * 3)
  for (let i = 0; i < a.count; i++) {
    out[i * 3] = a.getX(i)
    out[i * 3 + 1] = a.getY(i)
    out[i * 3 + 2] = a.getZ(i)
  }
  return out
}

/** The library from a loaded scene: every mesh with position, normal, colour and an index. */
export function libraryFromScene(scene: Object3D): BuildingLibrary {
  const sources = new Map<string, Source>()
  scene.updateMatrixWorld(true)
  scene.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    const g = mesh.geometry
    const pos = g.getAttribute('position')
    const nor = g.getAttribute('normal')
    const col = g.getAttribute('color')
    const index = g.getIndex()
    if (!pos || !nor || !col || !index) return
    g.computeBoundingBox()
    const b = g.boundingBox!
    sources.set(mesh.name, {
      pos: packVec3(pos),
      nor: packVec3(nor),
      col: packVec3(col),
      idx: Uint32Array.from(index.array as ArrayLike<number>),
      w: b.max.x - b.min.x,
      d: b.max.z - b.min.z,
      h: b.max.y - b.min.y,
    })
    g.dispose()
  })
  return toLibrary(sources)
}

let cache: Promise<BuildingLibrary | null> | null = null

/** Load the buildings once; null if the file cannot be loaded (the scenery then keeps its simple procedural houses). */
export function loadBuildings(): Promise<BuildingLibrary | null> {
  cache ??= new GLTFLoader()
    .loadAsync(`${import.meta.env.BASE_URL}models/scenery/buildings.glb`)
    .then((gltf) => libraryFromScene(gltf.scene))
    .catch((err) => {
      console.warn('The building models failed to load; the scenery keeps its simple houses', err)
      return null
    })
  return cache
}

/** A library made from sources directly (tests). */
export function libraryFromSources(sources: Map<string, Source>): BuildingLibrary {
  return toLibrary(sources)
}
