import { useEffect, useMemo } from 'react'
import { Box3, BufferAttribute, Group, Vector3, type Mesh, type Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DELHI_GROUND_M } from '../../config/cityAirport'
import { matte } from '../matte'
import { lightTerminal } from './barcelonaNight'
import { BCN_BUILDINGS, BCN_TERMINALS } from './barcelonaFrame'

/**
 * The terminals and the control tower of El Prat, built from the author's terminal models. Each model is turned so that its long side runs along the long side of the
 * real building (its footprint in OpenStreetMap, as a rectangle: centre, direction of the long side in degrees from east towards south, length, width) and
 * stretched to that size. The tower is the one the map has (the old control tower).
 */
interface Spot {
  file: string
  x: number
  z: number
  /** Direction of the long side, degrees (x east, z south). */
  angle: number
  length: number
  width: number
}

const SPOTS: Spot[] = [...BCN_TERMINALS, ...BCN_BUILDINGS]

/** Long axis of the model (angle in the xz plane) and its extents along and across it, from its vertices. */
function measure(root: Object3D): { phi: number; lo: Vector3; hi: Vector3; len: number; wid: number; cx: number; cz: number; minY: number; h: number } {
  root.updateMatrixWorld(true)
  const v = new Vector3()
  const pts: number[] = []
  root.traverse((o) => {
    const m = o as Mesh
    if (!m.isMesh) return
    const p = m.geometry.getAttribute('position')
    const step = Math.max(1, Math.floor(p.count / 4000))
    for (let i = 0; i < p.count; i += step) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld)
      pts.push(v.x, v.y, v.z)
    }
  })
  // Only what stands above the hardstand counts as the building (the models come with a lot of flat ground round them).
  let lowY = 1e9
  for (let i = 1; i < pts.length; i += 3) lowY = Math.min(lowY, pts[i])
  const tall: number[] = []
  for (let i = 0; i < pts.length; i += 3) if (pts[i + 1] > lowY + 5) tall.push(pts[i], pts[i + 1], pts[i + 2])
  if (tall.length > 300) { pts.length = 0; pts.push(...tall) }
  let mx = 0, mz = 0
  const n = pts.length / 3
  for (let i = 0; i < pts.length; i += 3) { mx += pts[i]; mz += pts[i + 2] }
  mx /= n; mz /= n
  let sxx = 0, szz = 0, sxz = 0
  for (let i = 0; i < pts.length; i += 3) { const dx = pts[i] - mx, dz = pts[i + 2] - mz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz }
  const phi = 0.5 * Math.atan2(2 * sxz, sxx - szz)
  const c = Math.cos(phi), s = Math.sin(phi)
  let u0 = 1e9, u1 = -1e9, w0 = 1e9, w1 = -1e9, y0 = 1e9, y1 = -1e9
  for (let i = 0; i < pts.length; i += 3) {
    const u = pts[i] * c + pts[i + 2] * s, w = -pts[i] * s + pts[i + 2] * c
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1])
  }
  const cu = (u0 + u1) / 2, cw = (w0 + w1) / 2
  return { phi, lo: new Vector3(u0, y0, w0), hi: new Vector3(u1, y1, w1), len: u1 - u0, wid: w1 - w0, cx: cu * c - cw * s, cz: cu * s + cw * c, minY: y0, h: y1 - y0 }
}

/** The box of the building itself: what stands more than 5 m above the lowest point (the flat ground round the model is left out). */
function buildingBox(root: Object3D): Box3 {
  root.updateMatrixWorld(true)
  const v = new Vector3()
  const all: number[] = []
  let low = 1e9
  root.traverse((o) => {
    const m = o as Mesh
    if (!m.isMesh) return
    const p = m.geometry.getAttribute('position')
    for (let i = 0; i < p.count; i += Math.max(1, Math.floor(p.count / 6000))) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld)
      all.push(v.x, v.y, v.z)
      low = Math.min(low, v.y)
    }
  })
  const box = new Box3()
  let n = 0
  for (let i = 0; i < all.length; i += 3) if (all[i + 1] > low + 5) { box.expandByPoint(v.set(all[i], all[i + 1], all[i + 2])); n++ }
  if (n < 200) return new Box3().setFromObject(root)
  box.min.y = low
  return box
}

/**
 * The models come standing on a flat slab of pale ground of their own, which lay as white patches over the aprons and the grass: its triangles are taken out
 * (the airport's paving is under them). Their materials are made matte (they are photographs of walls and roofs: the lighting is plain either way).
 */
function tidy(scene: Object3D): Object3D {
  scene.updateMatrixWorld(true)
  const v = new Vector3()
  let low = Infinity
  const meshes: Mesh[] = []
  scene.traverse((o) => {
    const m = o as Mesh
    if (!m.isMesh) return
    meshes.push(m)
    const p = m.geometry.getAttribute('position')
    for (let i = 0; i < p.count; i++) low = Math.min(low, v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).y)
  })
  for (const m of meshes) {
    const p = m.geometry.getAttribute('position')
    const flat = new Uint8Array(p.count)
    for (let i = 0; i < p.count; i++) flat[i] = v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).y < low + 1.2 ? 1 : 0
    const index = m.geometry.index
    const n = index ? index.count : p.count
    const keep: number[] = []
    for (let i = 0; i < n; i += 3) {
      const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, c = index ? index.getX(i + 2) : i + 2
      if (!(flat[a] && flat[b] && flat[c])) keep.push(a, b, c)
    }
    if (keep.length < n) m.geometry.setIndex(keep)
    m.material = Array.isArray(m.material) ? m.material.map(matte) : matte(m.material)
    for (const mat of [m.material].flat()) lightTerminal(mat)
  }
  return scene
}

/** Anything no taller than this is a jet bridge (or its stairs and legs) standing out from a terminal; the halls are far taller. */
const BRIDGE_MAX_HEIGHT = 13.5
const CELL = 2

/**
 * The models do not name their jet bridges, so they are told apart by shape: each vertex is marked by how high the model stands over the
 * spot it is on. Sets the `bcnBridge` attribute (1 on a bridge) on a placed model's geometry.
 */
function markBridges(placed: Object3D): void {
  placed.updateMatrixWorld(true)
  const top = new Map<string, number>()
  const v = [new Vector3(), new Vector3(), new Vector3()]
  const meshes: Mesh[] = []
  placed.traverse((o) => {
    const m = o as Mesh
    if (m.isMesh && !m.geometry.getAttribute('bcnBridge')) meshes.push(m)
  })
  for (const m of meshes) {
    const p = m.geometry.getAttribute('position')
    const index = m.geometry.index
    const n = index ? index.count : p.count
    for (let i = 0; i < n; i += 3) {
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(p, index ? index.getX(i + k) : i + k).applyMatrix4(m.matrixWorld)
      // Every cell the triangle reaches over (its box): a big wall or roof triangle has no vertex in most of them.
      const y = Math.max(v[0].y, v[1].y, v[2].y)
      const x1 = Math.floor(Math.max(v[0].x, v[1].x, v[2].x) / CELL)
      const z1 = Math.floor(Math.max(v[0].z, v[1].z, v[2].z) / CELL)
      for (let x = Math.floor(Math.min(v[0].x, v[1].x, v[2].x) / CELL); x <= x1; x++)
        for (let z = Math.floor(Math.min(v[0].z, v[1].z, v[2].z) / CELL); z <= z1; z++) {
          const key = `${x},${z}`
          if (y > (top.get(key) ?? -Infinity)) top.set(key, y)
        }
    }
  }
  for (const m of meshes) {
    const p = m.geometry.getAttribute('position')
    const mark = new Float32Array(p.count)
    for (let i = 0; i < p.count; i++) {
      v[0].fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld)
      const high = top.get(`${Math.floor(v[0].x / CELL)},${Math.floor(v[0].z / CELL)}`) ?? v[0].y
      mark[i] = high - DELHI_GROUND_M < BRIDGE_MAX_HEIGHT ? 1 : 0
    }
    m.geometry.setAttribute('bcnBridge', new BufferAttribute(mark, 1))
  }
}

export function BarcelonaTerminals() {
  const group = useMemo(() => {
    const g = new Group()
    g.name = 'barcelona-terminals'
    return g
  }, [])

  useEffect(() => {
    let alive = true
    const loader = new GLTFLoader()
    const base = `${import.meta.env.BASE_URL}models/barcelona/buildings/`
    const cache = new Map<string, Promise<Object3D>>()
    const load = (file: string): Promise<Object3D> => {
      let p = cache.get(file)
      if (!p) { p = loader.loadAsync(base + file).then((g) => tidy(g.scene)); cache.set(file, p) }
      return p
    }
    for (const spot of SPOTS) {
      void load(spot.file).then((scene) => {
        if (!alive) return
        const model = scene.clone(true)
        const holder = new Group()
        holder.add(model)
        const m = measure(holder)
        // Turn it so that its long side runs along +x, centre it over the origin and stand it on the ground.
        const inner = new Group()
        inner.add(holder)
        holder.rotation.y = m.phi
        holder.updateMatrixWorld(true)
        const box = buildingBox(holder)
        const ctr = box.getCenter(new Vector3())
        holder.position.set(-ctr.x, -box.min.y, -ctr.z)
        const outer = new Group()
        outer.add(inner)
        const sl = spot.length / Math.max(1, box.max.x - box.min.x)
        const sw = spot.width / Math.max(1, box.max.z - box.min.z)
        outer.scale.set(sl, Math.min(1.6, Math.max(0.7, (sl + sw) / 2)), sw)
        outer.rotation.y = -(spot.angle * Math.PI) / 180
        outer.position.set(spot.x, DELHI_GROUND_M, spot.z)
        outer.traverse((o) => {
          const mm = o as Mesh
          if (mm.isMesh) { mm.frustumCulled = true; mm.renderOrder = -12 }
        })
        markBridges(outer)
        group.add(outer)
      }).catch(() => undefined)
    }
    // The control tower: the author's tower model where the map has it.
    void loader.loadAsync(`${base}delhi/tower.glb`).then((g) => {
      if (!alive) return
      const t = g.scene.clone(true)
      t.traverse((o) => {
        const m = o as Mesh
        if (m.isMesh) for (const mat of [m.material].flat()) lightTerminal(mat)
      })
      t.scale.setScalar(1.5)
      t.position.set(-875, DELHI_GROUND_M, 1057)
      group.add(t)
    }).catch(() => undefined)
    return () => { alive = false }
  }, [group])

  return <primitive object={group} />
}
