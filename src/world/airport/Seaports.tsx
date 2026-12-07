import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, SphereGeometry, Vector3, type Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { AIRPORTS, type AirportDef } from '../../config/airports'
import { getTerrainSampler } from '../terrain/terrainSampler'

/**
 * The seaports: a water runway marked with buoys and lights, a pier and quay on the shore, and a hangar, fuel truck and bus
 * (public/models/props, Sketchfab CC BY). Seaplanes take off from and land on the water runway.
 */
const RANGE = 16000

const cache = new Map<string, Promise<Object3D | null>>()
function load(name: string): Promise<Object3D | null> {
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
          }
        })
        return g.scene as Object3D
      })
      .catch(() => null)
    cache.set(name, p)
  }
  return p
}

interface Port {
  airport: AirportDef
  group: Group
  disposables: { dispose(): void }[]
}

function buildPort(a: AirportDef): Port {
  const group = new Group()
  group.name = `seaport-${a.id}`
  group.visible = false
  const disposables: { dispose(): void }[] = []
  const rw = a.runways[0]
  const h = (rw.headingDeg * Math.PI) / 180
  const d = new Vector3(Math.sin(h), 0, -Math.cos(h))
  const side = new Vector3(-d.z, 0, d.x)
  const dock = a.dock ?? a.center
  const terrain = getTerrainSampler()
  const lampGeo = new SphereGeometry(0.45, 8, 6)
  disposables.push(lampGeo)

  // Buoys along both edges of the water runway, and amber lights at its four corners.
  const buoyGeo = new SphereGeometry(2.2, 8, 6)
  const buoyMat = new MeshBasicMaterial({ color: 0xf4f4f0, fog: false })
  const lightGeo = new SphereGeometry(2.2, 8, 6)
  const lightMat = new MeshBasicMaterial({ color: 0xffb53a, fog: false })
  disposables.push(buoyGeo, buoyMat, lightGeo, lightMat)
  const edge: Vector3[] = []
  const lights: Vector3[] = []
  const half = rw.length / 2
  for (let u = -half; u <= half; u += 70) {
    for (const s of [-1, 1]) edge.push(new Vector3(a.center.x + d.x * u + side.x * s * (rw.width / 2), 1.0, a.center.z + d.z * u + side.z * s * (rw.width / 2)))
  }
  for (const u of [-half, half]) for (const s of [-1, 1]) lights.push(new Vector3(a.center.x + d.x * u + side.x * s * (rw.width / 2), 1.2, a.center.z + d.z * u + side.z * s * (rw.width / 2)))
  // A line of buoys marks the taxi lane from the pier to the runway.
  const lane = new Vector3(a.center.x - dock.x, 0, a.center.z - dock.z)
  const laneLen = lane.length()
  lane.normalize()
  for (let u = 150; u < laneLen - rw.width / 2 - 30; u += 45) edge.push(new Vector3(dock.x + lane.x * u + side.x * 14, 0.3, dock.z + lane.z * u + side.z * 14), new Vector3(dock.x + lane.x * u - side.x * 14, 0.3, dock.z + lane.z * u - side.z * 14))
  const place = (geo: SphereGeometry, mat: MeshBasicMaterial, spots: Vector3[]) => {
    const m = new InstancedMesh(geo, mat, spots.length)
    const t = new Matrix4()
    spots.forEach((p, i) => m.setMatrixAt(i, t.makeTranslation(p.x, p.y, p.z)))
    m.frustumCulled = false
    group.add(m)
  }
  place(buoyGeo, buoyMat, edge)
  place(lightGeo, lightMat, lights)

  // The pier runs out from the shore along the taxi lane; the quay is the slab at its foot. Everything is placed along the lane (u = metres
  // out to sea from the shore, v = metres to the side) and stands on the ground or the water under it.
  const wood = new MeshLambertMaterial({ color: 0x7b6a55 })
  const dark = new MeshLambertMaterial({ color: 0x4a3f33 })
  const concrete = new MeshLambertMaterial({ color: 0x9a9892 })
  const white = new MeshLambertMaterial({ color: 0xe8e8e2 })
  const orange = new MeshLambertMaterial({ color: 0xe86a1c })
  const glass = new MeshLambertMaterial({ color: 0x23486b })
  const steel = new MeshLambertMaterial({ color: 0xb9bdc2 })
  const hull = new MeshLambertMaterial({ color: 0xf2f2f0 })
  const lampMat = new MeshBasicMaterial({ color: 0xfff1b8, fog: false })
  const mats = [wood, dark, concrete, white, orange, glass, steel, hull, lampMat]
  disposables.push(...mats)
  const PIER = 210
  const yaw = Math.atan2(lane.x, lane.z)
  const ground = terrain.heightAt(dock.x, dock.z)
  const gy = Math.max(0.7, ground + 0.3)
  const boxes: { dispose(): void }[] = []
  const box = (w: number, h: number, d: number, m: MeshLambertMaterial, u: number, v: number, y: number, ry = 0): Mesh => {
    const g = new BoxGeometry(w, h, d)
    boxes.push(g)
    const mesh = new Mesh(g, m)
    // u along the lane, v across it: the box's own z is along the lane.
    mesh.position.set(dock.x + lane.x * u + side.x * v, y, dock.z + lane.z * u + side.z * v)
    mesh.rotation.y = yaw + ry
    group.add(mesh)
    return mesh
  }
  // The deck, its edge rails and the piles under it.
  box(9, 0.5, PIER, wood, PIER / 2 - 10, 0, 1.0)
  box(0.3, 1.0, PIER, dark, PIER / 2 - 10, 4.3, 1.75)
  box(0.3, 1.0, PIER, dark, PIER / 2 - 10, -4.3, 1.75)
  const pile = new BoxGeometry(0.7, 4.5, 0.7)
  boxes.push(pile)
  const piles = new InstancedMesh(pile, dark, Math.ceil(PIER / 9) * 2)
  const pm = new Matrix4()
  let pi = 0
  for (let u = -10; u < PIER - 10; u += 9) for (const v of [-4, 4]) piles.setMatrixAt(pi++, pm.makeTranslation(dock.x + lane.x * u + side.x * v, -1.2, dock.z + lane.z * u + side.z * v))
  piles.count = pi
  piles.frustumCulled = false
  group.add(piles)
  // Lamp posts every 45 m, with a lamp on top, and a brighter one at the very end.
  for (let u = 20; u < PIER - 10; u += 45) {
    box(0.3, 4.2, 0.3, steel, u, 4.4, 3.1)
    const lamp = new Mesh(lampGeo, lampMat)
    lamp.position.set(dock.x + lane.x * u + side.x * 4.4, 5.4, dock.z + lane.z * u + side.z * 4.4)
    group.add(lamp)
  }
  // The pontoon: a floating landing stage at the pier's end where a seaplane ties up, with orange fenders.
  box(5, 0.7, 26, white, PIER - 8, 11, 0.45)
  box(0.5, 0.8, 26, orange, PIER - 8, 8.6, 0.55)
  box(0.5, 0.8, 26, orange, PIER - 8, 13.4, 0.55)
  box(7, 0.6, 6, wood, PIER - 20, 8, 0.7)
  // The quay and its white edge line, a control tower with a glass cab, fuel tanks and crates.
  const quay = box(110, 1.4, 70, concrete, -30, 0, gy)
  quay.rotation.y = yaw
  box(110, 0.06, 1, white, 5, 0, gy + 0.75)
  box(7, 9, 7, concrete, -40, -22, gy + 4.5)
  box(9, 3.4, 9, glass, -40, -22, gy + 10.7)
  box(10, 0.5, 10, white, -40, -22, gy + 12.6)
  const tankGeo = new CylinderGeometry(6, 6, 9, 16)
  boxes.push(tankGeo)
  for (const v of [26, 40]) {
    const tank = new Mesh(tankGeo, white)
    tank.position.set(dock.x - lane.x * 52 + side.x * v, gy + 4.6, dock.z - lane.z * 52 + side.z * v)
    group.add(tank)
  }
  for (let k = 0; k < 6; k++) box(2.4, 2.4, 2.4, k % 2 ? orange : steel, -12 - (k % 3) * 3, 18 + Math.floor(k / 3) * 3, gy + 1.9)
  // Two moored boats beside the pier.
  const boat = (u: number, v: number) => {
    box(3.2, 1.6, 10, hull, u, v, 0.4)
    box(2.4, 1.6, 4, white, u - 1, v, 1.9)
    box(2.4, 0.6, 3, glass, u + 1.2, v, 1.7)
  }
  boat(PIER - 60, 12)
  boat(PIER - 100, -12)
  disposables.push(...boxes)
  return { airport: a, group, disposables }
}

export function Seaports() {
  const camera = useThree((s) => s.camera)
  const { ports, root } = useMemo(() => {
    const ports = AIRPORTS.filter((a) => a.class === 'seaport').map(buildPort)
    const root = new Group()
    root.name = 'Seaports'
    for (const p of ports) root.add(p.group)
    return { ports, root }
  }, [])
  const built = useMemo(() => new Set<string>(), [])

  useEffect(
    () => () => {
      for (const p of ports) for (const d of p.disposables) d.dispose()
    },
    [ports],
  )

  useFrame(() => {
    const c = camera.position
    for (const p of ports) {
      const a = p.airport
      const near = Math.hypot(a.center.x - c.x, a.center.z - c.z) < RANGE
      p.group.visible = near
      if (near && !built.has(a.id) && a.dock) {
        built.add(a.id)
        // Buildings on the shore, inland of the quay.
        const lane = new Vector3(a.center.x - a.dock.x, 0, a.center.z - a.dock.z).normalize()
        const yaw = Math.atan2(lane.x, lane.z)
        const side = new Vector3(-lane.z, 0, lane.x)
        const terrain = getTerrainSampler()
        const put = (name: string, along: number, across: number, rot: number) => {
          void load(name).then((tpl) => {
            if (!tpl) return
            const m = tpl.clone(true)
            const x = a.dock!.x - lane.x * along + side.x * across
            const z = a.dock!.z - lane.z * along + side.z * across
            m.position.set(x, terrain.heightAt(x, z), z)
            m.rotation.y = yaw + rot
            p.group.add(m)
          })
        }
        put('hangar', 50, 0, Math.PI / 2)
        put('hangar', 50, 30, Math.PI / 2)
        put('fueltruck', 28, -18, Math.PI / 2)
        put('bus', 26, 22, 0)
      }
    }
  })
  return <primitive object={root} />
}
