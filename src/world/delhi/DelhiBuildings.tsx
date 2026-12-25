import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  BufferAttribute,
  CanvasTexture,
  BufferGeometry,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Mesh,
  MeshLambertMaterial,
  SRGBColorSpace,
  TextureLoader,
  DoubleSide,
  Float32BufferAttribute,
  Quaternion,
  Vector3,
  AdditiveBlending,
  Points,
  PointsMaterial,
  LineBasicMaterial,
  LineSegments,
} from 'three'
import { useGameStore } from '../../state/gameStore'
import { DELHI_GROUND_M } from '../../config/delhiAirport'
import { getAirport } from '../../config/airports'
import { airportRunways, inRect } from '../../game/airportGeometry'
import { VIDP_BOUNDARY, VIDP_BRIDGES } from '../../config/delhiTaxi'
import { TILE_SIZE, TileBuilder, proceduralTile, type UvMesh } from './delhiTiles'
import { buildGround, LAMP_SCALE, markBox, newOccupancy } from './groundTiles'
import { nearAirside } from './delhiAirside'
import { footOf, instanceParts, loadParts, type Part } from './kitModels'
import { createDelhiMaterials } from './delhiMaterials'
import { TREE_MODELS, type TreeModelData } from '../terrain/treeModelData'
import { TREE_MODELS_LOW } from '../terrain/treeModelLow'

/**
 * The real New Delhi round the camera (OpenStreetMap, see scripts/delhi): the buildings with their windows and hipped roofs, the land cover, the roads and
 * railways, and the trees, in 1 km tiles. A tile's files are fetched, the buildings are built a few at a time, then its ground (and its trees, if it is near).
 * Tiles far from the camera are dropped. Only in the Delhi world.
 */
/** No tree inside the airport (its boundary in OpenStreetMap) or near a runway. */
const BOUNDARY = VIDP_BOUNDARY
const B_BOX = BOUNDARY.reduce((b, p) => ({ x0: Math.min(b.x0, p[0]), x1: Math.max(b.x1, p[0]), z0: Math.min(b.z0, p[1]), z1: Math.max(b.z1, p[1]) }), { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity })
function inAirport(x: number, z: number): boolean {
  if (x < B_BOX.x0 - 40 || x > B_BOX.x1 + 40 || z < B_BOX.z0 - 40 || z > B_BOX.z1 + 40) return false
  let c = false
  for (let i = 0, j = BOUNDARY.length - 1; i < BOUNDARY.length; j = i++) {
    const [xi, zi] = BOUNDARY[i], [xj, zj] = BOUNDARY[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c
  }
  return c
}
const runwayZone = (x: number, z: number): boolean => inAirport(x, z) || nearAirside(x, z, 150) || airportRunways(getAirport('vidp')).some((r) => inRect(r.rect, x, z, 140))

/** No house, shop or office stands inside the airport or beside its runways and taxiways: only its terminals. */
const skipIn = (key: string) => {
  const [i, j] = key.split('_').map(Number)
  return (x: number, z: number, kind: number): boolean => {
    const wx = i * TILE_SIZE + x, wz = j * TILE_SIZE + z
    if (!runwayZone(wx, wz)) return false
    // Of the public buildings only the terminals stay: the ones at the stands (sheds, hangars and the like are not built).
    return kind !== 4 || !VIDP_BRIDGES.some((b) => Math.hypot(b[2] - wx, b[3] - wz) < 280)
  }
}

/** Is the tile outside the region the map covers (its tiles' bounding box)? */
function beyondMap(res: { index: Index | null }, i: number, j: number): boolean {
  const t = res.index?.tiles
  if (!t || t.length === 0) return false
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (const e of t) { x0 = Math.min(x0, e[0]); x1 = Math.max(x1, e[0]); z0 = Math.min(z0, e[1]); z1 = Math.max(z1, e[1]) }
  return i < x0 || i > x1 || j < z0 || j > z1
}

const REACH = 4800
const KEEP = 5800
/** Beyond this the buildings are plain boxes; they get their roofs and windows when the camera comes within HIGH. */
const LOW_FROM = 2400
const HIGH = 2000
const TREE_REACH = 1700
/** Beyond this the city's trees are drawn with the reduced models. */
const TREE_DETAIL = 350
const PER_FRAME = 110
const MAX_FETCHES = 4

interface Index {
  tiles: [number, number, number][]
  ground?: [number, number][]
}

interface Slot {
  stage: 'loading' | 'buildings' | 'ground' | 'ready'
  bld?: ArrayBuffer | null
  gnd?: ArrayBuffer | null
  pending: number
  builder?: TileBuilder
  /** The building bytes, kept for the rebuild of a distant tile as a near one. */
  bytes?: ArrayBuffer | null
  low?: boolean
  rebuilding?: boolean
  bMeshes: Mesh[]
  occupancy: Uint8Array
  meshes: Mesh[]
  trees?: Float32Array
  forest?: Float32Array
  treeMesh?: Group
  treeLow?: boolean
}

const toGeometry = (m: UvMesh, up = false): BufferGeometry => {
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(m.positions, 3))
  geo.setAttribute('color', new BufferAttribute(m.colors, 3))
  geo.setAttribute('uv', new BufferAttribute(m.uvs, 2))
  if (up) {
    // The ground is flat: every normal points up (without them a normal-mapped surface has no shading frame).
    const n = new Float32Array(m.positions.length)
    for (let i = 1; i < n.length; i += 3) n[i] = 1
    geo.setAttribute('normal', new BufferAttribute(n, 3))
  }
  geo.setIndex(new BufferAttribute(m.indices, 1))
  geo.computeBoundingSphere()
  geo.computeBoundingBox()
  return geo
}

/** The two textured trees of the game (public/textures/tree.webp, from the Sketchfab model credited on the Credits page): 12 and 15 m, with leaf cards. */
function modelTree(m: TreeModelData): BufferGeometry {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(m.position, 3))
  g.setAttribute('normal', new Float32BufferAttribute(m.normal, 3))
  g.setAttribute('uv', new Float32BufferAttribute(m.uv, 2))
  g.setIndex(m.index)
  g.computeBoundingSphere()
  return g
}

function dropTrees(s: Slot): void {
  if (!s.treeMesh) return
  for (const c of s.treeMesh.children) (c as InstancedMesh).dispose()
  s.treeMesh.removeFromParent()
  s.treeMesh = undefined
}

export function DelhiBuildings() {
  const camera = useThree((s) => s.camera)
  const res = useMemo(() => {
    const group = new Group()
    group.name = 'delhi'
    const mats = createDelhiMaterials()
    const treeGeos = TREE_MODELS.slice(0, 2).map(modelTree)
    const treeGeosLow = TREE_MODELS_LOW.map(modelTree)
    const treeMap = new TextureLoader().load(`${import.meta.env.BASE_URL}textures/tree.webp`)
    treeMap.colorSpace = SRGBColorSpace
    // The leaf cards are alpha-tested; with alpha-to-coverage (the picture is multisampled) their edges are smooth instead of shimmering.
    const treeMat = new MeshLambertMaterial({ map: treeMap, alphaTest: 0.4, alphaToCoverage: true, side: DoubleSide })
    // The lamps of the night (street lights, taxiway edge lights, apron floodlights): glowing points, seen only after dark.
    const lampMat = new PointsMaterial({ size: 3.2, toneMapped: false, map: lampDot(), alphaTest: 0.02, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, fog: false })
    const poleMat = new LineBasicMaterial({ color: 0x4a4f57 })
    const forestParts: Part[][] = []
    const forestState = { ready: false }
    void Promise.all([0, 1, 2, 3].map((k) => loadParts(`forest-${k}`))).then((all) => {
      for (const parts of all) {
        for (const p of parts) for (const m of Array.isArray(p.material) ? p.material : [p.material]) { const mm = m as MeshStandardMaterial; mm.alphaTest = 0.4; mm.side = DoubleSide; mm.alphaToCoverage = true; mm.metalness = 0; mm.roughness = 1 }
        forestParts.push(parts)
      }
      forestState.ready = true
    })
    return { treeGeosLow, forestParts, forestState, group, mats, lampMat, poleMat, treeMat, treeMap, treeGeos, slots: new Map<string, Slot>(), index: null as Index | null, bKnown: new Set<string>(), gKnown: new Set<string>(), active: 0, clock: 0, dead: false, nightK: 0 }
  }, [])

  useEffect(() => {
    const base = `${import.meta.env.BASE_URL}delhi/`
    void fetch(`${base}index.json`)
      .then((r) => r.json() as Promise<Index>)
      .then((ix) => {
        if (res.dead) return
        res.index = ix
        for (const t of ix.tiles) res.bKnown.add(`${t[0]}_${t[1]}`)
        for (const t of ix.ground ?? []) res.gKnown.add(`${t[0]}_${t[1]}`)
      })
      .catch(() => undefined)
    return () => {
      res.dead = true
      for (const s of res.slots.values()) for (const m of s.meshes) m.geometry.dispose()
      res.slots.clear()
      res.mats.dispose()
      for (const g of res.treeGeos) g.dispose()
      for (const g of res.treeGeosLow) g.dispose()
      res.treeMat.dispose()
      res.treeMap.dispose()
      res.lampMat.dispose()
      res.poleMat.dispose()
    }
  }, [res])

  // Night: the lamps glow and the windows of the buildings are lit.
  const timeOfDay = useGameStore((s) => s.settings.timeOfDay)
  useEffect(() => {
    const k = timeOfDay === 'night' ? 1 : timeOfDay === 'evening' ? 0.4 : 0
    res.lampMat.opacity = k
    res.group.traverse((o) => {
      if ((o as Points).isPoints) o.visible = k > 0
    })
    res.nightK = k
    for (const m of [res.mats.facade, res.mats.brick, res.mats.glass]) m.emissive.setScalar(k * 0.5)
  }, [res, timeOfDay])

  useFrame((_, delta) => {
    if (!res.index) return
    res.clock += delta
    const cx = camera.position.x
    const cz = camera.position.z
    const dist = (key: string): number => {
      const [i, j] = key.split('_').map(Number)
      return Math.hypot((i + 0.5) * TILE_SIZE - cx, (j + 0.5) * TILE_SIZE - cz)
    }
    if (res.clock > 0.3) {
      res.clock = 0
      const r = Math.ceil(KEEP / TILE_SIZE)
      const ix0 = Math.floor(cx / TILE_SIZE)
      const iz0 = Math.floor(cz / TILE_SIZE)
      const want: [string, number][] = []
      for (let i = ix0 - r; i <= ix0 + r; i++) {
        for (let j = iz0 - r; j <= iz0 + r; j++) {
          const key = `${i}_${j}`
          const d = dist(key)
          if (d <= REACH && (res.bKnown.has(key) || res.gKnown.has(key) || beyondMap(res, i, j)) && !res.slots.has(key)) want.push([key, d])
        }
      }
      want.sort((a, b) => a[1] - b[1])
      const base = `${import.meta.env.BASE_URL}delhi/`
      for (const [key] of want) {
        if (res.active >= MAX_FETCHES) break
        const slot: Slot = { stage: 'loading', pending: 0, occupancy: newOccupancy(), meshes: [], bMeshes: [], low: dist(key) > LOW_FROM }
        res.slots.set(key, slot)
        const get = (prefix: string, known: boolean, put: (b: ArrayBuffer | null) => void): void => {
          if (!known) return put(null)
          slot.pending++
          res.active++
          void fetch(`${base}${prefix}_${key}.bin`)
            .then((rsp) => (rsp.ok ? rsp.arrayBuffer() : null))
            .catch(() => null)
            .then((b) => {
              put(b)
            })
            .finally(() => {
              slot.pending--
              res.active--
              if (slot.pending === 0 && res.slots.get(key) === slot && !res.dead) {
                slot.stage = slot.bld ? 'buildings' : 'ground'
                if (slot.bld) {
                  slot.bytes = slot.bld
                  slot.builder = new TileBuilder(slot.bld, DELHI_GROUND_M, (x0, z0, x1, z1) => markBox(slot.occupancy, x0 - 1.5, z0 - 1.5, x1 + 1.5, z1 + 1.5), slot.low, skipIn(key))
                }
              }
            })
        }
        const [ti, tj] = key.split('_').map(Number)
        if (!res.bKnown.has(key) && beyondMap(res, ti, tj)) {
          // Outside the mapped region: a made-up suburb, built at once.
          slot.bld = proceduralTile(ti, tj)
          slot.bytes = slot.bld
          slot.stage = 'buildings'
          slot.builder = new TileBuilder(slot.bld, DELHI_GROUND_M, (x0, z0, x1, z1) => markBox(slot.occupancy, x0 - 1.5, z0 - 1.5, x1 + 1.5, z1 + 1.5), slot.low)
          continue
        }
        get('t', res.bKnown.has(key), (b) => (slot.bld = b))
        get('g', res.gKnown.has(key), (b) => (slot.gnd = b))
      }
      for (const [key, s] of res.slots) {
        const d = dist(key)
        if (d > KEEP) {
          for (const m of s.meshes) {
            m.removeFromParent()
            m.geometry.dispose()
          }
          dropTrees(s)
          res.slots.delete(key)
        } else if (s.stage === 'ready' && s.low && s.bytes && d < HIGH) {
          // A distant tile the camera has come up to: its buildings again, with roofs and windows.
          for (const m of s.bMeshes) {
            m.removeFromParent()
            m.geometry.dispose()
            s.meshes.splice(s.meshes.indexOf(m), 1)
          }
          s.bMeshes = []
          s.low = false
          s.rebuilding = true
          s.builder = new TileBuilder(s.bytes, DELHI_GROUND_M, undefined, false, skipIn(key))
          s.stage = 'buildings'
        } else if (s.stage === 'ready' && s.trees && s.trees.length > 0) {
          // The trees only where they can be seen.
          if (!s.treeMesh && d < TREE_REACH && res.forestState.ready) addTrees(res, key, s, d > TREE_DETAIL)
          else if (s.treeMesh && d > TREE_REACH + 400) dropTrees(s)
          // The trees of a tile beyond TREE_DETAIL are the same trees with a fifth of the triangles (a tree there is a few pixels); changed back when the tile comes near.
          else if (s.treeMesh && ((s.treeLow && d < TREE_DETAIL - 120) || (!s.treeLow && d > TREE_DETAIL + 120))) {
            dropTrees(s)
            addTrees(res, key, s, d > TREE_DETAIL)
          }
        }
      }
    }
    // One tile is worked on at a time, a little each frame.
    for (const [key, s] of res.slots) {
      const [i, j] = key.split('_').map(Number)
      if (s.stage === 'buildings' && s.builder) {
        s.builder.step(PER_FRAME)
        if (s.builder.finished) {
          const g = s.builder.geometry
          for (const [m, mat] of [
            [g.facade, res.mats.facade],
            [g.glass, res.mats.glass],
            [g.brick, res.mats.brick],
            [g.tiles, res.mats.tiles],
            [g.flat, res.mats.flat],
          ] as const) {
            if (m.indices.length === 0) continue
            const mesh = new Mesh(toGeometry(m), mat)
            mesh.castShadow = true
            mesh.receiveShadow = true
            mesh.position.set(i * TILE_SIZE, 0, j * TILE_SIZE)
            mesh.matrixAutoUpdate = false
            mesh.updateMatrix()
            res.group.add(mesh)
            s.meshes.push(mesh)
            s.bMeshes.push(mesh)
          }
          // The walls of the terminals: the kit's terminal piece, repeated along each outline and stacked.
          if (g.models.length > 0) {
            const placements = g.models.map((k) => {
              const yaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), k.yaw)
              return new Matrix4().compose(new Vector3(i * TILE_SIZE + k.x, k.y, j * TILE_SIZE + k.z), yaw, new Vector3(k.stretch * MODULE_SCALE, MODULE_SCALE, MODULE_SCALE))
            })
            void loadParts('window-wall').then((parts) => {
              if (res.dead || !res.slots.has(key) || parts.length === 0) return
              const { foot } = footOf(parts)
              for (const im of instanceParts(parts, placements.map((m) => m.multiply(foot)))) {
                res.group.add(im)
                s.meshes.push(im as unknown as Mesh)
                s.bMeshes.push(im as unknown as Mesh)
              }
            })
          }
          s.builder = undefined
          s.stage = s.rebuilding ? 'ready' : 'ground'
          s.rebuilding = false
        }
        break
      }
      if (s.stage === 'ground') {
        if (s.gnd) {
          const out = buildGround(s.gnd, DELHI_GROUND_M, i * 31 + j * 17 + 5, s.occupancy, true, (x, z) => runwayZone(i * TILE_SIZE + x, j * TILE_SIZE + z), { x: i * TILE_SIZE, z: j * TILE_SIZE })
          for (const [m, mat] of [
            [out.grass, res.mats.grass],
            [out.concrete, res.mats.concrete],
            [out.asphalt, res.mats.asphalt],
            [out.plain, res.mats.plain],
          ] as const) {
            if (m.indices.length === 0) continue
            const mesh = new Mesh(toGeometry(m, true), mat)
            // The layers of the ground are painted over the terrain in a fixed order (grass, concrete, asphalt, markings) with no depth test among them:
            // they lie only millimetres apart, which the depth buffer cannot tell apart at a low angle and a distance (it showed as flicker).
            mesh.renderOrder = res.mats.grass === mat ? -20 : res.mats.concrete === mat ? -19 : res.mats.asphalt === mat ? -18 : -17
            mesh.receiveShadow = true
            mesh.position.set(i * TILE_SIZE, 0, j * TILE_SIZE)
            mesh.matrixAutoUpdate = false
            mesh.updateMatrix()
            res.group.add(mesh)
            s.meshes.push(mesh)
          }
          if (out.lights.length > 0) {
            const g = new BufferGeometry()
            const n = out.lights.length / 6
            const p = new Float32Array(n * 3), c = new Float32Array(n * 3)
            for (let q = 0; q < n; q++) {
              p.set(out.lights.subarray(q * 6, q * 6 + 3), q * 3)
              // Strong colours: the points add up on the dark ground, so they are driven well above 1.
              for (let w = 0; w < 3; w++) c[q * 3 + w] = out.lights[q * 6 + 3 + w] * 2.2
            }
            g.setAttribute('position', new Float32BufferAttribute(p, 3))
            g.setAttribute('color', new Float32BufferAttribute(c, 3))
            const pts = new Points(g, res.lampMat)
            pts.position.set(i * TILE_SIZE, 0, j * TILE_SIZE)
            pts.visible = res.nightK > 0
            pts.renderOrder = 1
            res.group.add(pts)
            s.meshes.push(pts as unknown as Mesh)
            // The poles of the lamps (the street lights and floodlights): a thin line from the ground to each.
            const poles: number[] = []
            for (let q = 0; q < n; q++) {
              const y = out.lights[q * 6 + 1]
              if (y > DELHI_GROUND_M + 2 && y < DELHI_GROUND_M + 9.5) poles.push(out.lights[q * 6], DELHI_GROUND_M, out.lights[q * 6 + 2], out.lights[q * 6], y - 0.2, out.lights[q * 6 + 2])
            }
            if (poles.length > 0) {
              const pg = new BufferGeometry()
              pg.setAttribute('position', new Float32BufferAttribute(poles, 3))
              const pl = new LineSegments(pg, res.poleMat)
              pl.position.set(i * TILE_SIZE, 0, j * TILE_SIZE)
              res.group.add(pl)
              s.meshes.push(pl as unknown as Mesh)
            }
          }
          // The floodlight masts of the aprons: the lamp model, a few to a tile.
          if (out.masts.length > 0) {
            const masts = out.masts
            void loadParts('lamp').then((parts) => {
              if (res.dead || !res.slots.has(key) || parts.length === 0) return
              const { foot } = footOf(parts)
              const placements: Matrix4[] = []
              for (let q = 0; q < masts.length; q += 2) {
                placements.push(new Matrix4().compose(new Vector3(i * TILE_SIZE + masts[q], DELHI_GROUND_M, j * TILE_SIZE + masts[q + 1]), new Quaternion(), new Vector3(LAMP_SCALE, LAMP_SCALE, LAMP_SCALE)).multiply(foot))
              }
              for (const im of instanceParts(parts, placements)) {
                res.group.add(im)
                s.meshes.push(im as unknown as Mesh)
              }
            })
          }
          s.trees = out.trees
          s.forest = out.forest
          s.gnd = null
        }
        s.bld = null
        s.stage = 'ready'
        break
      }
    }
  })

  return <primitive object={res.group} />
}

/** A round, soft-edged lamp (the points would be squares). */
function lampDot(): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 32
  const x = c.getContext('2d')!
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.8)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g
  x.fillRect(0, 0, 32, 32)
  return new CanvasTexture(c)
}

/** The window-wall module is 4.3 m high; a storey of the terminal is 7.5 m. */
const MODULE_SCALE = 7.5 / 4.3

const _m = new Matrix4()
const _s = new Vector3()
const _c = new Color()

/** The trees of a tile: one instanced mesh of each of the two kinds (two draw calls for all of them). */
function addTrees(res: { group: Group; treeGeos: BufferGeometry[]; treeGeosLow: BufferGeometry[]; treeMat: MeshLambertMaterial; forestParts: Part[][] }, key: string, s: Slot, low: boolean): void {
  s.treeLow = low
  const geos = low ? res.treeGeosLow : res.treeGeos
  const trees = s.trees
  if (!trees) return
  const [i, j] = key.split('_').map(Number)
  const holder = new Group()
  holder.position.set(i * TILE_SIZE, 0, j * TILE_SIZE)
  for (const kind of [0, 1]) {
    const list: number[] = []
    for (let k = 0; k < trees.length; k += 4) if ((trees[k + 3] < 0.5 ? 0 : 1) === kind) list.push(k)
    if (list.length === 0) continue
    const mesh = new InstancedMesh(geos[kind], res.treeMat, list.length)
    const colours = new Float32Array(list.length * 3)
    list.forEach((k, n) => {
      const x = trees[k], z = trees[k + 1], size = trees[k + 2], seed = trees[k + 3]
      // A little taller or squatter, turned any way, and a shade lighter or darker.
      _m.makeRotationY(seed * 97.3).scale(_s.set(size * 0.9, size * (0.85 + ((seed * 31) % 1) * 0.35), size * 0.9))
      _m.setPosition(x, DELHI_GROUND_M, z)
      mesh.setMatrixAt(n, _m)
      _c.setHSL(0.26 + ((seed * 13) % 1) * 0.05, 0.25, 0.62 + ((seed * 7) % 1) * 0.3)
      colours[n * 3] = _c.r
      colours[n * 3 + 1] = _c.g
      colours[n * 3 + 2] = _c.b
    })
    mesh.instanceColor = new InstancedBufferAttribute(colours, 3)
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
    holder.add(mesh)
  }
  // The forest: the four tree models of the map's own scene, each an instanced mesh per part.
  const forest = s.forest
  if (forest && forest.length > 0) {
    const mats: Matrix4[][] = [[], [], [], []]
    for (let k = 0; k < forest.length; k += 4) {
      const size = forest[k + 2], seed = forest[k + 3]
      _m.makeRotationY(seed * 97.3).scale(_s.set(size, size * (0.85 + ((seed * 31) % 1) * 0.3), size))
      _m.setPosition(forest[k], DELHI_GROUND_M, forest[k + 1])
      mats[Math.min(3, Math.floor(seed * 4))].push(_m.clone())
    }
    mats.forEach((list, v) => {
      if (list.length === 0 || !res.forestParts[v]) return
      for (const im of instanceParts(res.forestParts[v], list, false)) {
        im.frustumCulled = true
        im.computeBoundingSphere()
        holder.add(im)
      }
    })
  }
  res.group.add(holder)
  s.treeMesh = holder
}
