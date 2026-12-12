import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion } from 'three'
import { getAircraft } from '../../config/aircraftCatalog'
import { getAirport } from '../../config/airports'
import { useGroundStore } from '../../state/groundStore'
import { getTelemetry } from '../../state/telemetry'
import type { AircraftRenderState } from '../../simulation/types'
import { PARK_RADIUS } from '../../game/arrivalOps'
import { vehicleGeometry } from './vehicleGeometry'

const smooth = (t: number): number => t * t * (3 - 2 * t)
const _q = new Quaternion()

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
    box.position.set(route.stand.x, getAirport(route.airportId).elevation + 0.1, route.stand.z)
    box.rotation.y = (-route.stand.headingDeg * Math.PI) / 180
    return { tug, stairs, stairsMesh, material, tugGeo, stairsGeo, box, edge, paint }
  }, [route])

  useEffect(
    () => () => {
      if (!res) return
      res.material.dispose()
      res.tugGeo.dispose()
      res.stairsGeo.dispose()
      res.edge.dispose()
      res.paint.dispose()
    },
    [res],
  )

  useFrame(() => {
    if (!res || !route) return
    const ground = getTelemetry().ground
    const ground0 = getAirport(route.airportId).elevation

    // The parking box turns green when the aircraft is in it.
    const rs0 = renderState
    res.paint.color.set(Math.hypot(rs0.position.x - route.stand.x, rs0.position.z - route.stand.z) < PARK_RADIUS ? 0x35ff7a : 0xffd23f)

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
    const tug = ground?.tug
    res.tug.visible = !!tug
    if (tug) {
      const rs = renderState
      const gear = getAircraft(rs.aircraftId).geometry.gear
      _q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
      const yaw = Math.atan2(2 * (_q.w * _q.y + _q.x * _q.z), 1 - 2 * (_q.y * _q.y + _q.x * _q.x))
      // Offsets in the aircraft's frame (x right, z aft): the connected tug sits 3.4 m ahead of the nose wheel.
      const connectZ = gear.nose.z - 3.4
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
      res.tug.position.set(rs.position.x + x * c + z * s, rs.position.y + gear.nose.y, rs.position.z - x * s + z * c)
      res.tug.rotation.y = yaw + turn
    }
  })

  if (!res) return null
  return (
    <>
      <primitive object={res.box} />
      <primitive object={res.tug} />
      <primitive object={res.stairs} />
    </>
  )
}
