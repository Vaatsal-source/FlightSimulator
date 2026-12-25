import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, RepeatWrapping, SRGBColorSpace, TextureLoader, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3, type Object3D } from 'three'
import { DELHI_GROUND_M } from '../../config/delhiAirport'
import { visualScaleFor } from '../../config/delhiScale'
import { VIDP_BOUNDARY, VIDP_BRIDGES, VIDP_PARKING } from '../../config/delhiTaxi'
import { useGroundStore } from '../../state/groundStore'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { instanceParts, loadParts } from './kitModels'
import { instantiateTraffic, loadTrafficTemplate } from '../traffic/trafficAssets'
import { TRAFFIC_MODELS, type TrafficModelSpec } from '../traffic/trafficModels'

/**
 * The life of the real airport (VIDP): an aircraft at every parking position (they are all mapped in OpenStreetMap), every jet bridge of the terminals, and the
 * tractors, baggage carts and service vehicles that stand about the aircraft. The player's own stand is left free (the gate departure puts its aircraft, bridge
 * and ground crew there). Aircraft are only drawn when they are near enough to see.
 */
const DEG = Math.PI / 180
const BUILD_RANGE = 7000
const DRAW_RANGE = 2600
const CENTRE = { x: -900, z: 300 }
/** The two air traffic control towers of the airport (OpenStreetMap: "Delhi IGI tower"). */
const TOWERS = [
  { x: -745, z: 6 },
  { x: -562, z: -225 },
]

const hash = (n: number): number => {
  let h = (Math.floor(n) * 2654435761) >>> 0
  h ^= h >>> 15
  h = Math.imul(h, 2246822519) >>> 0
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}

/** Which aircraft stands on position `i`: mostly narrow-bodies, some wide-bodies. */
function modelFor(i: number): TrafficModelSpec {
  const r = hash(i * 31 + 7)
  const id = r < 0.38 ? 'a320' : r < 0.7 ? 'b737' : r < 0.88 ? 'b787' : 'a350'
  return TRAFFIC_MODELS.find((m) => m.id === id)!
}

const _m = new Matrix4()
const _q = new Quaternion()
const _s = new Vector3()
const _p = new Vector3()
const _up = new Vector3(0, 1, 0)

function boxes(geo: BoxGeometry, mat: MeshStandardMaterial, n: number): InstancedMesh {
  const m = new InstancedMesh(geo, mat, n)
  m.castShadow = true
  m.receiveShadow = true
  m.frustumCulled = false
  return m
}

const vehicleCache = new Map<string, Promise<Object3D | null>>()
/** The catering truck and the fuel truck of the gate flights (public/models/props), each loaded once. */
function loadVehicle(name: 'catering' | 'fuel'): Promise<Object3D | null> {
  let p = vehicleCache.get(name)
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}models/props/ground-${name}.glb`)
      .then((g) => g.scene as Object3D)
      .catch(() => null)
    vehicleCache.set(name, p)
  }
  return p
}

export function DelhiAirport() {
  const camera = useThree((s) => s.camera)
  const route = useGroundStore((s) => s.route)
  const res = useMemo(() => {
    const group = new Group()
    group.name = 'delhi-airport'
    const unit = new BoxGeometry(1, 1, 1)
    const bridgeMat = new MeshStandardMaterial({ color: 0xd9dcdf, roughness: 0.6, metalness: 0.15 })
    const legMat = new MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.8 })
    // Jet bridges: the corridor, its leg and the cab at the aircraft's door.
    const nb = VIDP_BRIDGES.length
    const corridor = boxes(unit, bridgeMat, nb)
    const leg = boxes(unit, legMat, nb)
    const cab = boxes(unit, bridgeMat, nb)
    VIDP_BRIDGES.forEach(([rx, rz, ex, ez], i) => {
      const len = Math.hypot(ex - rx, ez - rz)
      const yaw = Math.atan2(ex - rx, ez - rz)
      _q.setFromAxisAngle(_up, yaw)
      _p.set((rx + ex) / 2, DELHI_GROUND_M + 5.4, (rz + ez) / 2)
      corridor.setMatrixAt(i, _m.compose(_p, _q, _s.set(3.2, 3.3, len)))
      _p.set((rx * 0.35 + ex * 0.65), DELHI_GROUND_M + 2.4, (rz * 0.35 + ez * 0.65))
      leg.setMatrixAt(i, _m.compose(_p, _q, _s.set(0.8, 4.8, 0.8)))
      _p.set(ex, DELHI_GROUND_M + 5.2, ez)
      cab.setMatrixAt(i, _m.compose(_p, _q, _s.set(3.8, 3.6, 3.8)))
    })
    // The wall round the airport: along its boundary, 3.4 m high, in the concrete of the airports' walls.
    const wallPos: number[] = []
    const wallUv: number[] = []
    const wallIdx: number[] = []
    let run = 0
    for (let i = 0; i < VIDP_BOUNDARY.length; i++) {
      const [ax, az] = VIDP_BOUNDARY[i]
      const [bx, bz] = VIDP_BOUNDARY[(i + 1) % VIDP_BOUNDARY.length]
      const len = Math.hypot(bx - ax, bz - az)
      if (len < 0.5) continue
      const nx = (-(bz - az) / len) * 0.25, nz = ((bx - ax) / len) * 0.25
      const y0 = DELHI_GROUND_M, y1 = DELHI_GROUND_M + 3.4
      const quad = (p: number[][], u0: number, u1: number): void => {
        const k = wallPos.length / 3
        for (const q of p) wallPos.push(q[0], q[1], q[2])
        wallUv.push(u0, 0, u1, 0, u0, 1, u1, 1)
        wallIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
      }
      const u0 = run / 3.5, u1 = (run + len) / 3.5
      quad([[ax + nx, y0, az + nz], [bx + nx, y0, bz + nz], [ax + nx, y1, az + nz], [bx + nx, y1, bz + nz]], u0, u1)
      quad([[ax - nx, y0, az - nz], [bx - nx, y0, bz - nz], [ax - nx, y1, az - nz], [bx - nx, y1, bz - nz]], u0, u1)
      quad([[ax - nx, y1, az - nz], [bx - nx, y1, bz - nz], [ax + nx, y1, az + nz], [bx + nx, y1, bz + nz]], u0, u1)
      run += len
    }
    const wallGeo = new BufferGeometry()
    wallGeo.setAttribute('position', new Float32BufferAttribute(wallPos, 3))
    wallGeo.setAttribute('uv', new Float32BufferAttribute(wallUv, 2))
    wallGeo.setIndex(wallIdx)
    wallGeo.computeVertexNormals()
    const wallMap = new TextureLoader().load(`${import.meta.env.BASE_URL}textures/wall.webp`)
    wallMap.wrapS = wallMap.wrapT = RepeatWrapping
    wallMap.colorSpace = SRGBColorSpace
    wallMap.anisotropy = 8
    const wallMat = new MeshStandardMaterial({ map: wallMap, roughness: 0.92, side: DoubleSide })
    const wall = new Mesh(wallGeo, wallMat)
    wall.castShadow = true
    wall.receiveShadow = true
    group.add(wall)
    for (const m of [corridor, leg, cab]) {
      m.instanceMatrix.needsUpdate = true
      group.add(m)
    }
    return { gates: [] as number[], vehicles: false, vehiclePos: [] as { x: number; z: number }[], vehicleInst: [] as InstancedMesh[], wallGeo, wallMat, wallMap, applyOwn: null as (() => void) | null, jet: null as InstancedMesh[] | null, boxes: [corridor, leg, cab], group, unit, mats: [bridgeMat, legMat], planes: [] as { holder: Group; x: number; z: number; cx: number; cz: number }[], built: false, dead: false, clock: 0 }
  }, [])

  // The aircraft at the stands: made when the camera first comes near the airport.
  useFrame((_, delta) => {
    const dx = camera.position.x - CENTRE.x
    const dz = camera.position.z - CENTRE.z
    if (!res.built && Math.hypot(dx, dz) < BUILD_RANGE) {
      res.built = true
      const mine = route ? { x: route.stand.x, z: route.stand.z } : null
      res.gates = []
      VIDP_PARKING.forEach(([x, z, h], i) => {
        // The player's own stand: its aircraft is the player's.
        if (mine && Math.hypot(x - mine.x, z - mine.z) < 45) return
        // An aircraft at most gates (the stands with a jet bridge), and at only a few of the remote stands.
        const atGate = VIDP_BRIDGES.some(([, , ex, ez]) => Math.hypot(ex - x, ez - z) < 50)
        if (hash(i * 53 + 11) > (atGate ? 0.7 : 0.07)) return
        if (atGate) res.gates.push(i)
        const spec = modelFor(i)
        void loadTrafficTemplate(spec).then((tpl) => {
          if (!tpl || res.dead) return
          const holder = instantiateTraffic(spec, tpl)
          const half = (spec.lengthM * visualScaleFor(40)) / 2
          const f = { x: Math.sin(h * DEG), z: -Math.cos(h * DEG) }
          // The parking position is the nose; the model's origin is its middle.
          holder.position.set(x - f.x * half, DELHI_GROUND_M, z - f.z * half)
          holder.rotation.y = -h * DEG
          holder.visible = false
          res.group.add(holder)
          res.planes.push({ holder, x, z, cx: x - f.x * half, cz: z - f.z * half })
          // At a gate there is a catering truck and a fuel truck about the aircraft, as in the picture of a real turnaround.
          if (atGate && hash(i * 29 + 5) < 0.6) {
            for (const v of ['catering', 'fuel'] as const) {
              void loadVehicle(v).then((tpl) => {
                if (!tpl || res.dead) return
                const truck = tpl.clone(true)
                if (v === 'catering') {
                  truck.position.set(-6.9, 0, 11.5)
                  truck.scale.setScalar(0.8)
                  truck.rotation.y = Math.PI / 2
                } else {
                  truck.position.set(8.5, 0, 16)
                  truck.scale.setScalar(0.45)
                }
                holder.add(truck)
              })
            }
          }
        })
      })
    }
    // Once the aircraft are placed: a ground power unit at each nose, a baggage tractor with its cart behind and a belt loader at the rear hold.
    if (res.built && !res.vehicles) {
      res.vehicles = true
      const gpu: Matrix4[] = [], tractor: Matrix4[] = [], loader: Matrix4[] = []
      const at = (x: number, z: number, yaw: number, s = 0.8): Matrix4 => new Matrix4().compose(new Vector3(x, DELHI_GROUND_M, z), new Quaternion().setFromAxisAngle(_up, yaw), new Vector3(s, s, s))
      for (const i of res.gates) {
        const [nx, nz, h] = VIDP_PARKING[i]
        const len = modelFor(i).lengthM * visualScaleFor(40)
        const f = { x: Math.sin(h * DEG), z: -Math.cos(h * DEG) }
        const r = { x: -f.z, z: f.x }
        const c = { x: nx - f.x * (len / 2), z: nz - f.z * (len / 2) }
        const yaw = -h * DEG
        gpu.push(at(nx - f.x * 7 - r.x * 6, nz - f.z * 7 - r.z * 6, yaw + Math.PI))
        tractor.push(at(c.x + f.x * len * 0.33 - r.x * 11, c.z + f.z * len * 0.33 - r.z * 11, yaw))
        loader.push(at(c.x + f.x * len * 0.2 + r.x * 9, c.z + f.z * len * 0.2 + r.z * 9, Math.atan2(r.z, -r.x)))
        res.vehiclePos.push({ x: nx, z: nz })
      }
      for (const [file, list] of [['gpu', gpu], ['tractor', tractor], ['beltloader', loader]] as const) {
        void loadParts(file).then((parts) => {
          if (res.dead) return
          for (const im of instanceParts(parts, list)) {
            res.group.add(im)
            res.vehicleInst.push(im)
          }
          res.applyOwn?.()
        })
      }
    }
    res.clock += delta
    if (res.clock > 0.5) {
      res.clock = 0
      // (Not the aircraft on the player's own stand, whenever the route of the flight becomes known.)
      const mine = route ? route.stand : null
      for (const p of res.planes) {
        // The player's aircraft stands there: no other aircraft within the reach of its wings, nose or tail.
        const own = mine !== null && (Math.hypot(p.x - mine.x, p.z - mine.z) < 58 || Math.hypot(p.cx - mine.x, p.cz - mine.z) < 55)
        p.holder.visible = !own && Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < DRAW_RANGE
      }
    }
  })

  // The real models: the jet bridges (a glTF jetway, stretched to each bridge's length) in place of the plain boxes, and the control towers.
  useEffect(() => {
    const loader = new GLTFLoader()
    const base = `${import.meta.env.BASE_URL}models/delhi/`
    void loader.loadAsync(`${base}jetway.glb`).then((g) => {
      if (res.dead) return
      g.scene.updateMatrixWorld(true)
      const meshes: Mesh[] = []
      g.scene.traverse((o) => {
        if ((o as Mesh).isMesh) meshes.push(o as Mesh)
      })
      // The model runs from its cab (z = -2.5) to the terminal end (z = 22): 24.5 m, the floor 5 m above the ground.
      const n = VIDP_BRIDGES.length
      const inst = meshes.map((m) => {
        const im = new InstancedMesh(m.geometry, m.material, n)
        im.castShadow = true
        im.receiveShadow = true
        im.frustumCulled = false
        return im
      })
      const t = new Matrix4()
      VIDP_BRIDGES.forEach(([rx, rz, ex, ez], i) => {
        const len = Math.hypot(ex - rx, ez - rz)
        const s = Math.max(0.8, Math.min(2.4, (len + 2.5) / 24.5))
        const dx = (rx - ex) / len, dz = (rz - ez) / len
        t.compose(_p.set(ex + dx * 2.5 * s, DELHI_GROUND_M, ez + dz * 2.5 * s), _q.setFromAxisAngle(_up, Math.atan2(dx, dz)), _s.set(1, 1, s))
        meshes.forEach((m, k) => inst[k].setMatrixAt(i, new Matrix4().multiplyMatrices(t, m.matrixWorld)))
      })
      for (const im of inst) {
        im.instanceMatrix.needsUpdate = true
        res.group.add(im)
      }
      res.jet = inst
      res.applyOwn?.()
      // The plain boxes are no longer needed.
      for (const b of res.boxes) b.visible = false
    }).catch(() => undefined)
    void loader.loadAsync(`${base}tower.glb`).then((g) => {
      if (res.dead) return
      for (const t of TOWERS) {
        const m = g.scene.clone(true)
        // Bigger than mapped, like the terminals, so that the airport is not dwarfed by the aircraft.
        m.scale.setScalar(1.5)
        m.position.set(t.x, DELHI_GROUND_M, t.z)
        res.group.add(m)
      }
    }).catch(() => undefined)
  }, [res])

  // The bridge of the player's own stand is the game's (it moves to the door); the mapped one there is taken away.
  useEffect(() => {
    const apply = (): void => {
      if (!route) return
      if (!res.jet) {
        res.applyOwn = apply
        return
      }
      const k = VIDP_BRIDGES.findIndex(([rx, rz]) => Math.hypot(rx - route.bridge.base.x, rz - route.bridge.base.z) < 15)
      if (k < 0) return
      for (const im of res.jet) {
        im.setMatrixAt(k, new Matrix4().makeScale(0, 0, 0))
        im.instanceMatrix.needsUpdate = true
      }
    }
    // The ground equipment of the stands within reach of the player's aircraft goes too.
    if (route) {
      res.vehiclePos.forEach((p, k) => {
        if (Math.hypot(p.x - route.stand.x, p.z - route.stand.z) < 75) for (const im of res.vehicleInst) im.setMatrixAt(k, new Matrix4().makeScale(0, 0, 0))
      })
      for (const im of res.vehicleInst) im.instanceMatrix.needsUpdate = true
    }
    res.applyOwn = apply
    apply()
  }, [route, res])

  useEffect(
    () => () => {
      res.dead = true
      res.unit.dispose()
      res.wallGeo.dispose()
      res.wallMat.dispose()
      res.wallMap.dispose()
      for (const m of res.mats) m.dispose()
    },
    [res],
  )

  return <primitive object={res.group} />
}

