import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, Group, Mesh, MeshLambertMaterial } from 'three'
import { AIRPORTS, type AirportDef } from '../../config/airports'
import { busRoute } from './airportDetail'
import { busPose, busTimetable, type BusPose } from './busMotion'
import { load } from './propModels'
import { CITY_AIRPORT_ID } from '../../config/cityWorld'

/**
 * The shuttle buses of the international airports. They really drive: each runs up and down its apron lane behind the parked aircraft, stops
 * at every gate for a few seconds, then carries on; at the end of the lane it turns round (changing to the other lane) and comes back. Two
 * buses per airport, started at different points of the same round. Built when the camera comes within range and drawn only while it
 * stays there. Pure motion is in busMotion.ts, so it can be tested.
 */
const BUILD_RANGE = 6000
const KEEP_RANGE = 8000
const DEG = Math.PI / 180

interface Node {
  airport: AirportDef
  group: Group
  built: boolean
  buses: { holder: Group; offset: number }[]
  route: { across: number; stops: number[] }
  timetable: ReturnType<typeof busTimetable>
}

export function AirportBuses() {
  const { list, root } = useMemo(() => {
    const list: Node[] = []
    for (const a of AIRPORTS) {
      if (a.id === CITY_AIRPORT_ID) continue
      const route = busRoute(a)
      if (!route) continue
      const group = new Group()
      group.name = `buses-${a.id}`
      group.position.set(a.center.x, a.elevation, a.center.z)
      group.rotation.y = -a.runways[0].headingDeg * DEG
      group.visible = false
      list.push({ airport: a, group, built: false, buses: [], route, timetable: busTimetable(route.stops) })
    }
    const root = new Group()
    root.name = 'AirportBuses'
    for (const n of list) root.add(n.group)
    return { list, root }
  }, [])
  const spare = useMemo(() => ({ geo: new BoxGeometry(2.6, 3.2, 11), mat: new MeshLambertMaterial({ color: 0xeeeeee }) }), [])
  const pose = useMemo<BusPose>(() => ({ x: 0, z: 0, rotY: 0, moving: false }), [])

  useEffect(
    () => () => {
      spare.geo.dispose()
      spare.mat.dispose()
    },
    [spare],
  )

  useFrame(({ camera, clock }) => {
    const p = camera.position
    const t = clock.elapsedTime
    for (const n of list) {
      const dist = Math.hypot(n.airport.center.x - p.x, n.airport.center.z - p.z)
      n.group.visible = dist < KEEP_RANGE
      if (!n.built && dist < BUILD_RANGE) {
        n.built = true
        // Two buses on the same round, half a round apart. The model (public/models/props/bus.glb) when it has loaded, else a plain box.
        for (let i = 0; i < 2; i++) {
          const holder = new Group()
          holder.visible = false
          n.group.add(holder)
          n.buses.push({ holder, offset: (i * n.timetable.cycle) / 2 })
          void load('bus').then((tpl) => {
            const body = tpl ? tpl.clone(true) : new Mesh(spare.geo, spare.mat)
            if (!tpl) body.position.y = 1.6
            holder.add(body)
            holder.visible = true
          })
        }
      }
      if (!n.group.visible) continue
      for (const b of n.buses) {
        busPose(n.route, n.timetable, t + b.offset, pose)
        b.holder.position.set(pose.x, 0.05, pose.z)
        b.holder.rotation.y = pose.rotY
      }
    }
  })
  return <primitive object={root} />
}
