import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, Group, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3, type Mesh, type Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { AIRPORTS, type AirportDef } from '../../config/airports'
import { getTerrainSampler } from '../terrain/terrainSampler'
import { buildAirportPlan, type AirportPlan, type PavementPatch } from './plan'

/**
 * Real models on the airfields (Sketchfab, CC BY; see public/models/props/CREDITS.md, baked by scripts/prepare-props.mjs):
 *  - air bases: Lynx and Merlin helicopters, Tiger tanks, jeeps, fuel trucks, open hangars, and a wall round the field;
 *  - international airports: a fuel truck or two and a bus on the apron.
 * Placed on the apron in the airport's own frame, away from the buildings and parked aircraft. Built when the camera comes within
 * range, drawn only while it stays there.
 */
type ModelName = 'lynx' | 'merlin' | 'tank' | 'jeep' | 'fueltruck' | 'hangar' | 'bus'

const cache = new Map<ModelName, Promise<Object3D | null>>()
function load(name: ModelName): Promise<Object3D | null> {
  let p = cache.get(name)
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}models/props/${name}.glb`)
      .then((g) => {
        g.scene.traverse((o) => {
          const m = o as Mesh
          if (m.isMesh) {
            m.castShadow = false
            m.receiveShadow = false
            m.frustumCulled = true
          }
        })
        return g.scene as Object3D
      })
      .catch(() => null)
    cache.set(name, p)
  }
  return p
}

const DEG = Math.PI / 180
const BUILD_RANGE = 9000
const KEEP_RANGE = 12000

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Placement {
  model: ModelName
  x: number
  z: number
  rotY: number
}

/** The apron patch: the biggest one. */
function apronOf(plan: AirportPlan): PavementPatch | null {
  let best: PavementPatch | null = null
  for (const p of plan.pavement) if (p.kind === 'apron' && (!best || p.width * p.length > best.width * best.length)) best = p
  return best
}

function placements(a: AirportDef, plan: AirportPlan): Placement[] {
  const apron = apronOf(plan)
  if (!apron) return []
  const rand = rng(a.id.length * 7919 + a.code.charCodeAt(2) * 31 + a.code.charCodeAt(3))
  const taken: { x: number; z: number; r: number }[] = [
    ...plan.buildings.map((b) => ({ x: b.x, z: b.z, r: Math.max(b.width, b.depth) / 2 + 12 })),
    ...plan.detail.parked.map((p) => ({ x: p.x, z: p.z, r: 40 })),
    ...plan.detail.props.map((p) => ({ x: p.x, z: p.z, r: 8 })),
  ]
  const out: Placement[] = []
  // Free spots on the apron, in the apron's own frame (width across, length along), margin from the edge.
  const c = Math.cos(apron.relHeadingDeg * DEG)
  const s = Math.sin(apron.relHeadingDeg * DEG)
  const spot = (radius: number): { x: number; z: number } | null => {
    for (let k = 0; k < 40; k++) {
      const u = (rand() - 0.5) * (apron.width - 2 * radius - 8)
      const v = (rand() - 0.5) * (apron.length - 2 * radius - 8)
      const x = apron.x + u * c + v * s
      const z = apron.z - u * s + v * c
      if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + radius)) continue
      taken.push({ x, z, r: radius })
      return { x, z }
    }
    return null
  }
  const add = (model: ModelName, radius: number, n: number, yaw: () => number) => {
    for (let i = 0; i < n; i++) {
      const p = spot(radius)
      if (p) out.push({ model, ...p, rotY: yaw() })
    }
  }
  if (a.class === 'military') {
    add('merlin', 16, 2, () => rand() * Math.PI * 2)
    add('lynx', 12, 3, () => rand() * Math.PI * 2)
    add('tank', 7, 4, () => Math.floor(rand() * 4) * (Math.PI / 2) + (rand() - 0.5) * 0.2)
    add('jeep', 4, 3, () => rand() * Math.PI * 2)
    add('fueltruck', 7, 2, () => Math.floor(rand() * 4) * (Math.PI / 2))
    add('hangar', 16, 2, () => Math.round(rand()) * Math.PI)
  } else if (a.class === 'international') {
    add('fueltruck', 7, 2, () => Math.floor(rand() * 4) * (Math.PI / 2))
    add('bus', 7, 1, () => Math.floor(rand() * 4) * (Math.PI / 2))
  } else if (a.class === 'regional' || a.class === 'short') {
    add('fueltruck', 7, 1, () => Math.floor(rand() * 4) * (Math.PI / 2))
  }
  return out
}

interface Dressing {
  airport: AirportDef
  group: Group
  built: boolean
  dispose(): void
}

/** A wall round an air base: short boxes along the perimeter, each standing on the ground under it. */
function buildWall(a: AirportDef, plan: AirportPlan, group: Group): { dispose(): void } {
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const p of plan.pavement) {
    const hl = Math.max(p.width, p.length) / 2
    minX = Math.min(minX, p.x - hl)
    maxX = Math.max(maxX, p.x + hl)
    minZ = Math.min(minZ, p.z - hl)
    maxZ = Math.max(maxZ, p.z + hl)
  }
  const M = 140
  minX -= M
  maxX += M
  minZ -= M
  maxZ += M
  const SEG = 36
  const spots: { x: number; z: number; rotY: number }[] = []
  for (let x = minX + SEG / 2; x < maxX; x += SEG) spots.push({ x, z: minZ, rotY: 0 }, { x, z: maxZ, rotY: 0 })
  for (let z = minZ + SEG / 2; z < maxZ; z += SEG) spots.push({ x: minX, z, rotY: Math.PI / 2 }, { x: maxX, z, rotY: Math.PI / 2 })
  const geo = new BoxGeometry(SEG + 0.4, 3.2, 0.7)
  const mat = new MeshLambertMaterial({ color: 0x8e8c86 })
  const mesh = new InstancedMesh(geo, mat, spots.length)
  const terrain = getTerrainSampler()
  const rot = -a.runways[0].headingDeg * DEG
  const m = new Matrix4()
  const q = new Quaternion()
  const pos = new Vector3()
  const one = new Vector3(1, 1, 1)
  spots.forEach((p, i) => {
    // The wall stands on the terrain: look up the world position of the spot.
    const wx = a.center.x + p.x * Math.cos(rot) + p.z * Math.sin(rot)
    const wz = a.center.z - p.x * Math.sin(rot) + p.z * Math.cos(rot)
    const y = terrain.heightAt(wx, wz) - a.elevation + 1.5
    pos.set(p.x, y, p.z)
    q.setFromAxisAngle(new Vector3(0, 1, 0), p.rotY)
    m.compose(pos, q, one)
    mesh.setMatrixAt(i, m)
  })
  mesh.instanceMatrix.needsUpdate = true
  mesh.frustumCulled = false
  mesh.name = 'base-wall'
  group.add(mesh)
  return {
    dispose() {
      geo.dispose()
      mat.dispose()
    },
  }
}

export function AirportModels() {
  const camera = useThree((s) => s.camera)
  const { list, root } = useMemo(() => {
    const list: Dressing[] = AIRPORTS.filter((a) => a.class !== 'carrier' && a.class !== 'seaport').map((a) => {
      const group = new Group()
      group.name = `models-${a.id}`
      group.position.set(a.center.x, a.elevation, a.center.z)
      group.rotation.y = -a.runways[0].headingDeg * DEG
      group.visible = false
      return { airport: a, group, built: false, dispose: () => undefined }
    })
    const root = new Group()
    root.name = 'AirportModels'
    for (const d of list) root.add(d.group)
    return { list, root }
  }, [])
  const walls = useMemo<{ dispose(): void }[]>(() => [], [])

  useEffect(
    () => () => {
      for (const w of walls) w.dispose()
    },
    [walls],
  )

  useFrame(() => {
    const p = camera.position
    for (const d of list) {
      const dx = d.airport.center.x - p.x
      const dz = d.airport.center.z - p.z
      const dist = Math.hypot(dx, dz)
      d.group.visible = dist < KEEP_RANGE
      if (!d.built && dist < BUILD_RANGE) {
        d.built = true
        const plan = buildAirportPlan(d.airport)
        if (d.airport.class === 'military') walls.push(buildWall(d.airport, plan, d.group))
        for (const pl of placements(d.airport, plan)) {
          void load(pl.model).then((tpl) => {
            if (!tpl) return
            const m = tpl.clone(true)
            m.position.set(pl.x, 0, pl.z)
            m.rotation.y = pl.rotY
            d.group.add(m)
          })
        }
      }
    }
  })
  return <primitive object={root} />
}
