import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { Box3, Matrix4, Vector3, BoxGeometry, ConeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, type Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { DepartureProcedure } from '../../game/departureProcedure'
import { useProcedure } from '../../state/procedureStore'
import { getAircraft } from '../../config/aircraftCatalog'
import { getAirport } from '../../config/airports'
import { useGroundStore } from '../../state/groundStore'
import { getTelemetry } from '../../state/telemetry'
import type { AircraftRenderState } from '../../simulation/types'
import { PARK_RADIUS } from '../../game/arrivalOps'
import { vehicleGeometry } from './vehicleGeometry'
import { useGameStore } from '../../state/gameStore'
import { instanceParts, loadParts } from '../delhi/kitModels'
import { visualScaleFor } from '../../config/delhiScale'
import { CITY_AIRPORT_ID } from '../../config/cityWorld'

const smooth = (t: number): number => t * t * (3 - 2 * t)
const _q = new Quaternion()

/** The gate vehicles' models (see scripts/prepare-ground-vehicles.mjs): each loaded once, its front towards -z. */
const MODEL_URL = { tug: 'ground-tug', catering: 'ground-catering', fuel: 'ground-fuel' } as const
const modelCache = new Map<string, Promise<Object3D | null>>()
function loadModel(name: keyof typeof MODEL_URL): Promise<Object3D | null> {
  let p = modelCache.get(name)
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}models/props/${MODEL_URL[name]}.glb`)
      .then((g) => g.scene as Object3D)
      .catch(() => null)
    modelCache.set(name, p)
  }
  return p
}

/** Where the catering truck and the fuel truck wait, in the aircraft's frame at the stand (x right, z aft), and where they come from. */
const CATERING = { park: { x: -6.9, z: 11.5 }, from: { x: -52, z: 11.5 }, turn: Math.PI / 2 }
const FUEL = { park: { x: 8.5, z: 16 }, from: { x: 8.5, z: 90 }, turn: 0, scale: 0.55 }
/** Seconds for a truck to drive in or out. */
const DRIVE_S = 14

/**
 * The two vehicles of a gate flight that are not always there: the tug, which drives up to the nose wheel, pushes the aircraft off the
 * stand and drives away, and the boarding stairs, which are driven up to the door when the pilot asks for them (an alternative to the
 * jet bridge) and away again.
 */
export function GateVehicles({ renderState }: { renderState: AircraftRenderState }) {
  const route = useGroundStore((s) => s.route)
  const res = useMemo(() => {
    if (!route) return null
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7, flatShading: true })
    const tugGeo = vehicleGeometry('tug')
    const stairsGeo = vehicleGeometry('stairs')
    const tug = new Group()
    const tugMesh = new Mesh(tugGeo, material)
    tugMesh.castShadow = true
    tug.add(tugMesh)
    tug.visible = false
    const stairs = new Group()
    const stairsMesh = new Mesh(stairsGeo, material)
    stairsMesh.castShadow = true
    stairs.add(stairsMesh)
    stairs.visible = false
    // The parking box: a painted square round the stand, the size of the area in which the aircraft counts as parked. Yellow, and green once the
    // aircraft is inside it.
    const edge = new BoxGeometry(2 * PARK_RADIUS + 0.4, 0.06, 0.4)
    const paint = new MeshBasicMaterial({ color: 0xffd23f, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    const box = new Group()
    for (const [x, z, turn] of [[0, -PARK_RADIUS, 0], [0, PARK_RADIUS, 0], [-PARK_RADIUS, 0, Math.PI / 2], [PARK_RADIUS, 0, Math.PI / 2]] as const) {
      const m = new Mesh(edge, paint)
      m.position.set(x, 0, z)
      m.rotation.y = turn
      box.add(m)
    }
    // The trucks of the servicing live in the aircraft's frame at the stand.
    const lot = new Group()
    lot.position.set(route.stand.x, getAirport(route.airportId).elevation, route.stand.z)
    lot.rotation.y = (-route.stand.headingDeg * Math.PI) / 180
    const catering = new Group()
    const fuel = new Group()
    catering.visible = false
    fuel.visible = false
    const crew = new Group()
    lot.add(catering, fuel, crew)
    box.position.set(route.stand.x, getAirport(route.airportId).elevation + 0.1, route.stand.z)
    box.rotation.y = (-route.stand.headingDeg * Math.PI) / 180
    // Traffic cones round the aircraft at the stand, in its frame: at the wing tips and ahead of the nose.
    const coneGeo = new ConeGeometry(0.22, 0.6, 10)
    const coneMat = new MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.6 })
    const cones = new Group()
    cones.visible = false
    for (let n = 0; n < 6; n++) {
      const c = new Mesh(coneGeo, coneMat)
      c.position.y = 0.3
      cones.add(c)
    }
    return { cones, coneGeo, coneMat, tug, tugMesh, stairs, stairsMesh, material, tugGeo, stairsGeo, box, edge, paint, lot, catering, fuel, crew, k: { catering: 1, fuel: 1 } }
  }, [route])

  // At Delhi's stands: a ground power unit at the nose, a baggage tractor with its cart and a belt loader at the rear hold, round the player's aircraft.
  const aircraftId = useGameStore((s) => s.aircraftId)
  useEffect(() => {
    if (!res || !route || route.airportId !== CITY_AIRPORT_ID) return
    let live = true
    const g = getAircraft(aircraftId).geometry
    const len = g.length * visualScaleFor(g.wingspan)
    const at = (x: number, z: number, yaw: number): Matrix4 => new Matrix4().compose(new Vector3(x, 0, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw), new Vector3(0.8, 0.8, 0.8))
    // In the aircraft's frame: x to the right, z aft, the nose 0.53 lengths ahead of the origin.
    const sets = [
      ['gpu', at(-6, -0.53 * len + 7, Math.PI)],
      ['tractor', at(-11, -0.15 * len, 0)],
      ['beltloader', at(9, 0.12 * len, Math.PI)],
    ] as const
    for (const [file, m] of sets) {
      void loadParts(file).then((parts) => {
        if (!live) return
        for (const im of instanceParts(parts, [m])) res.crew.add(im)
      })
    }
    return () => {
      live = false
    }
  }, [res, route, aircraftId])

  // The models, once they have loaded: the tug's replaces the box-built one, and the two trucks are added.
  useEffect(() => {
    if (!res) return
    let live = true
    void loadModel('tug').then((m) => {
      if (!live || !m) return
      const tug = m.clone(true)
      // A towbarless tug, drawn the length of the one before it (5.6 m, like the scaled-down aircraft of the city map): the fork (its +z end) goes towards the aircraft and takes the nose wheel.
      tug.scale.setScalar(0.61)
      const box = new Box3().setFromObject(new Group().add(tug))
      // The group's origin is 0.5 m ahead of the nose wheel, so the fork reaches 0.55 m past the wheel.
      tug.position.z -= box.max.z - 1.05
      res.tugMesh.visible = false
      res.tug.add(tug)
    })
    void loadModel('catering').then((m) => {
      if (live && m) res.catering.add(m.clone(true))
    })
    void loadModel('fuel').then((m) => {
      if (!live || !m) return
      const f = m.clone(true)
      f.scale.setScalar(FUEL.scale)
      res.fuel.add(f)
    })
    return () => {
      live = false
    }
  }, [res])

  useEffect(
    () => () => {
      if (!res) return
      res.material.dispose()
      res.coneGeo.dispose()
      res.coneMat.dispose()
      res.tugGeo.dispose()
      res.stairsGeo.dispose()
      res.edge.dispose()
      res.paint.dispose()
    },
    [res],
  )

  useFrame((_, delta) => {
    if (!res || !route) return
    const ground = getTelemetry().ground
    const ground0 = getAirport(route.airportId).elevation

    // The parking box turns green when the aircraft is in it.
    const rs0 = renderState
    res.paint.color.set(Math.hypot(rs0.position.x - route.stand.x, rs0.position.z - route.stand.z) < PARK_RADIUS ? 0x35ff7a : 0xffd23f)

    // The servicing trucks: they drive in when the ground crew is called and out when they have done.
    const p0 = useProcedure.getState().proc
    const proc = p0 !== null && p0.kind === 'departure' ? (p0 as DepartureProcedure) : null
    const dt = Math.min(0.1, delta)
    // The ground equipment stays while the aircraft is at the stand.
    res.crew.visible = Math.hypot(rs0.position.x - route.stand.x, rs0.position.z - route.stand.z) < 40
    // They are at work from the start (the gate departure begins with the ground crew about the aircraft) and leave when their job is done.
    const sv0 = ground?.services ?? null
    const cateringWant = proc !== null ? (proc.catering !== 'leaving' && proc.catering !== 'done' ? 1 : 0) : sv0 !== null && !sv0.boarded ? 1 : 0
    // The fuel truck is there from the start (even when the tanks are already full) until the servicing is over.
    const fuelWant = sv0 === null ? 0 : sv0.refuelling || !sv0.fuelled || (proc !== null ? proc.step < 11 : !sv0.boarded) ? 1 : 0
    for (const [key, want, spec, group] of [
      ['catering', cateringWant, CATERING, res.catering],
      ['fuel', fuelWant, FUEL, res.fuel],
    ] as const) {
      const cur = res.k[key]
      res.k[key] = cur < want ? Math.min(want, cur + dt / DRIVE_S) : Math.max(want, cur - dt / DRIVE_S)
      const e = smooth(res.k[key])
      group.visible = res.k[key] > 0.001 && group.children.length > 0
      group.position.set(spec.from.x + (spec.park.x - spec.from.x) * e, 0, spec.from.z + (spec.park.z - spec.from.z) * e)
      group.rotation.y = spec.turn
    }

    // The stairs: backed up to the door as they come, straight back out as they go.
    const sv = ground?.services
    const p = sv ? sv.stairsProgress : 0
    res.stairs.visible = p > 0.001
    if (res.stairs.visible) {
      const { doorWorld, side, floorY } = route.bridge
      // Backed up to the left side of the fuselage, square on to it.
      const away = (1 - smooth(p)) * 30
      res.stairs.position.set(doorWorld.x - side.x * (3.4 + away), ground0, doorWorld.z - side.z * (3.4 + away))
      res.stairs.rotation.y = Math.atan2(side.x, side.z)
      res.stairsMesh.scale.y = Math.max(0.5, floorY / 3.0)
    }

    // The tug: at the nose wheel, ahead of it, facing the aircraft.
    // Before the pushback it waits where it will drive in from, ahead of the nose, with the cones round the aircraft.
    const waiting = proc !== null && proc.step < 23 && !ground?.tug && ground?.phase === 'coldDark'
    const tug = ground?.tug ?? (waiting ? { stage: 'connecting' as const, progress: 0 } : null)
    res.tug.visible = !!tug
    res.cones.visible = proc !== null && proc.step < 23 && ground?.phase === 'coldDark'
    if (res.cones.visible) {
      const rs = renderState
      const g = getAircraft(rs.aircraftId).geometry
      _q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
      const yaw = Math.atan2(2 * (_q.w * _q.y + _q.x * _q.z), 1 - 2 * (_q.y * _q.y + _q.x * _q.x))
      const c = Math.cos(yaw)
      const s = Math.sin(yaw)
      const half = g.wingspan / 2 + 3
      const spots: [number, number][] = [[-half, g.gear.mainLeft.z - 2], [half, g.gear.mainRight.z - 2], [-half, g.gear.mainLeft.z + 8], [half, g.gear.mainRight.z + 8], [-3, g.gear.nose.z - 7], [3, g.gear.nose.z - 7]]
      res.cones.children.forEach((cone, n) => {
        const [x, z] = spots[n]
        cone.position.set(rs.position.x + x * c + z * s, getAirport(route.airportId).elevation + 0.3, rs.position.z - x * s + z * c)
      })
    }
    if (tug) {
      const rs = renderState
      const info = getAircraft(rs.aircraftId).geometry
      const k = visualScaleFor(info.wingspan)
      const gear = { nose: { z: info.gear.nose.z * k } }
      _q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
      const yaw = Math.atan2(2 * (_q.w * _q.y + _q.x * _q.z), 1 - 2 * (_q.y * _q.y + _q.x * _q.x))
      // Offsets in the aircraft's frame (x right, z aft): the connected tug sits 3.4 m ahead of the nose wheel.
      const connectZ = gear.nose.z - 0.5 // the tug's front rests against the nose wheel
      let x = 0
      let z = connectZ
      let turn = 0
      if (tug.stage === 'connecting') {
        const k = 1 - smooth(tug.progress)
        x = 15 * k
        z = connectZ - 22 * k
        turn = 1.2 * k
      } else if (tug.stage === 'disconnecting') {
        const k = smooth(tug.progress)
        x = -15 * k
        z = connectZ - 24 * k
        turn = -1.2 * k
      }
      const c = Math.cos(yaw)
      const s = Math.sin(yaw)
      // Rotating (x, z) about the vertical by the aircraft's yaw.
      res.tug.position.set(rs.position.x + x * c + z * s, ground0, rs.position.z - x * s + z * c)
      res.tug.rotation.y = yaw + turn
    }
  })

  if (!res) return null
  return (
    <>
      <primitive object={res.box} />
      <primitive object={res.tug} />
      <primitive object={res.cones} />
      <primitive object={res.lot} />
      <primitive object={res.stairs} />
    </>
  )
}
