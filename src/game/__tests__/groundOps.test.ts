import { describe, expect, it } from 'vitest'
import { AIRPORTS } from '../../config/airports'

/** Ships have a deck and nothing else: no taxiways, stands, buildings or ground plateau. */
const LAND_AIRPORTS = AIRPORTS.filter((a) => a.class !== 'carrier' && a.class !== 'seaport')
import { airportLayout, airportRunways, endsOf, headingVector, inRect, isPavedAt } from '../airportGeometry'
import { distanceToRoute, GroundOps, planTaxiRoute, routeDistance, TAXI_SPEED_LIMIT, type GroundInputs, type TaxiRoute } from '../groundOps'
import { BRIDGE_SECONDS, newTurnaround, SERVICE_SECONDS, type GateServices } from '../gateServices'

const angleDiff = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180)

function place(airportId: string, runwayEnd: string) {
  return { airportId, runwayEnd }
}

const primaryEnds = LAND_AIRPORTS.flatMap((a) => endsOf(airportRunways(a)[0]).map((e) => ({ airport: a, end: e })))

describe('taxi route planning', () => {
  it.each(primaryEnds.map((p) => [p.airport.code, p.end.designator, p] as const))('%s runway %s: stand, taxiway, hold line and line-up make sense', (_code, _rw, p) => {
    const route = planTaxiRoute(place(p.airport.id, p.end.designator))
    const layout = airportLayout(p.airport)
    expect(route.end.designator).toBe(p.end.designator)
    // Parked on the apron, facing the runway side.
    expect(inRect(layout.apron, route.stand.x, route.stand.z)).toBe(true)
    // Paved all the way to the hold line.
    for (let i = 0; i <= route.holdIndex; i++) expect(isPavedAt(route.points[i].x, route.points[i].z), `point ${i}`).toBe(true)
    // The hold line is short of the runway; the line-up point is on it.
    const rect = route.end.runway.rect
    expect(inRect(rect, route.points[route.holdIndex].x, route.points[route.holdIndex].z, 0)).toBe(false)
    expect(inRect(rect, route.points[route.lineUpIndex].x, route.points[route.lineUpIndex].z, 0)).toBe(true)
    // Rolling from the centreline point to the line-up point is in the direction of the runway end.
    const a = route.points[route.lineUpIndex - 1]
    const b = route.points[route.lineUpIndex]
    const heading = ((Math.atan2(b.x - a.x, -(b.z - a.z)) * 180) / Math.PI + 360) % 360
    expect(angleDiff(heading, route.end.headingDeg)).toBeLessThan(1)
    // The line-up point is close to the threshold, not mid-runway.
    expect(Math.hypot(b.x - route.end.threshold.x, b.z - route.end.threshold.z)).toBeLessThan(140)
    // The stand is within a short taxi of the hold line.
    expect(routeDistance(route.points, route.points[0], 1, route.holdIndex)).toBeLessThan(3200)
  })

  it('stands are nose-in: the aircraft faces the terminal and the first leg is straight back, towards the taxiway', () => {
    for (const [airport, end] of [['harbor', '09L'], ['central', '36']] as const) {
      const route = planTaxiRoute(place(airport, end))
      const v = headingVector(route.stand.headingDeg)
      const dx = route.points[1].x - route.points[0].x
      const dz = route.points[1].z - route.points[0].z
      // Backwards: the pushback takes it straight away from the building.
      expect((v.x * dx + v.z * dz) / Math.hypot(dx, dz)).toBeLessThan(-0.99)
      // The nose points at the terminal side of the apron, not along it.
      const primary = airportRunways(route.end.airport)[0]
      const d = headingVector(primary.def.headingDeg)
      expect(Math.abs(v.x * d.x + v.z * d.z)).toBeLessThan(0.01)
    }
  })

  it('a chosen end on a secondary runway uses the primary runway end that points the same way', () => {
    // Central Field: runway 36 is primary; its crossing runway is 09/27.
    const route = planTaxiRoute(place('central', '09'))
    expect(route.end.runway.index).toBe(0)
  })

  it('measures distances along the route and to it', () => {
    const route = planTaxiRoute(place('central', '36'))
    const p = route.points
    expect(routeDistance(p, p[0], 1, 1)).toBeCloseTo(Math.hypot(p[1].x - p[0].x, p[1].z - p[0].z), 6)
    expect(distanceToRoute(p, { x: p[1].x, z: p[1].z })).toBeCloseTo(0, 6)
    expect(distanceToRoute(p, { x: p[1].x + 500, z: p[1].z + 500 })).toBeGreaterThan(100)
  })
})

/** A scripted pilot flying the departure. */
function pilot(route: TaxiRoute, takeoffFlaps = 1 / 3) {
  const ops = new GroundOps(route, takeoffFlaps)
  const state: GroundInputs = {
    x: route.stand.x,
    z: route.stand.z,
    headingDeg: route.stand.headingDeg,
    groundSpeed: 0,
    onGround: true,
    heightAboveGround: 0,
    engineRunning: false,
    engineStart: 0,
    parkingBrake: true,
    flaps: 0,
    time: 0,
  }
  const tick = (over: Partial<GroundInputs> = {}, seconds = 0.5) => {
    Object.assign(state, over)
    state.time += seconds
    return ops.update({ ...state })
  }
  return { ops, state, tick }
}

describe('GroundOps phases', () => {
  const route = planTaxiRoute(place('harbor', '09L'))
  const hold = route.points[route.holdIndex]

  it('starts cold and dark and says how to start', () => {
    const { ops, tick } = pilot(route)
    const v = tick()
    expect(ops.phase).toBe('coldDark')
    expect(v.atc).toContain('Start the engines')
    expect(v.taxi).toBeNull()
    expect(v.checklist.every((c) => !c.done || c.id === 'flaps')).toBe(true)
  })

  it('flies a whole departure: start, taxi, hold short, clearance, line up, roll, airborne', () => {
    const { ops, tick } = pilot(route)
    expect(tick({ engineStart: 0.3 }).phase).toBe('starting')
    expect(tick({ engineStart: 0, engineRunning: true }).phase).toBe('taxi')
    const v = tick({ parkingBrake: false, flaps: 1 / 3 })
    // Any runway can be assigned: asking for 09L at Harbor (a parallel runway) gives 09L, reached across the primary runway.
    expect(route.end.designator).toBe('09L')
    expect(v.atc).toContain(`taxi to runway ${route.end.designator}`)
    expect(v.taxi).not.toBeNull()
    expect(v.taxi!.distanceToHold).toBeGreaterThan(100)
    expect(v.checklist.find((c) => c.id === 'engines')!.done).toBe(true)
    expect(v.checklist.find((c) => c.id === 'brake')!.done).toBe(true)
    expect(v.checklist.find((c) => c.id === 'flaps')!.done).toBe(true)

    // Taxi along the route at a legal speed, stopping at the hold line.
    for (let i = 1; i <= route.holdIndex; i++) {
      const p = route.points[i]
      tick({ x: p.x, z: p.z, groundSpeed: 5 })
    }
    expect(ops.phase).not.toBe('lineUp')
    tick({ x: hold.x, z: hold.z, groundSpeed: 0 })
    expect(ops.phase).toBe('holdShort')
    expect(ops.view.cleared).toBe(false)
    // Held for the delay, the clearance comes.
    for (let t = 0; t < 12; t++) tick({ groundSpeed: 0 })
    expect(ops.view.cleared).toBe(true)
    expect(ops.view.atc).toContain('cleared for take-off')

    // Onto the runway and lined up.
    const lu = route.points[route.lineUpIndex]
    tick({ x: lu.x, z: lu.z, headingDeg: route.end.headingDeg, groundSpeed: 2 })
    expect(ops.phase).toBe('lineUp')
    expect(tick({ groundSpeed: 20 }).phase).toBe('takeoff')
    expect(tick({ onGround: false, heightAboveGround: 25, groundSpeed: 80 }).phase).toBe('airborne')
    expect(ops.view.checklist.every((c) => c.done)).toBe(true)
  })

  it('flags speeding, leaving the taxiway and entering the runway without clearance', () => {
    const { ops, tick } = pilot(route)
    tick({ engineRunning: true, parkingBrake: false })
    expect(ops.phase).toBe('taxi')
    expect(tick({ groundSpeed: TAXI_SPEED_LIMIT + 2 }).warning).toContain('Slow down')
    expect(tick({ x: route.stand.x + 4000, z: route.stand.z + 4000, groundSpeed: 3 }).warning).toContain('Off the taxiway')
    const lu = route.points[route.lineUpIndex]
    const v = tick({ x: lu.x, z: lu.z, groundSpeed: 3 })
    expect(v.warning).toContain('incursion')
    // Not lined up, because it was not cleared.
    expect(ops.phase).toBe('taxi')
  })

  it('goes back to cold and dark when the engines are shut down on the stand', () => {
    const { ops, tick } = pilot(route)
    tick({ engineRunning: true, parkingBrake: false })
    expect(ops.phase).toBe('taxi')
    tick({ engineRunning: false, engineStart: 0, parkingBrake: true })
    expect(ops.phase).toBe('coldDark')
    expect(ops.view.taxi).toBeNull()
    // An aborted start returns to cold and dark too.
    tick({ engineStart: 0.4 })
    expect(ops.phase).toBe('starting')
    tick({ engineStart: 0 })
    expect(ops.phase).toBe('coldDark')
  })

  it('the guidance points at the next waypoint and the distance falls as the route is flown', () => {
    const { tick } = pilot(route)
    tick({ engineRunning: true, parkingBrake: false })
    const start = tick({ groundSpeed: 3 }).taxi!
    // On the stand the first leg is straight back: the tug takes the aircraft there.
    expect(Math.abs(Math.abs(start.bearingRelDeg) - 180)).toBeLessThan(5)
    // Pushed back and swung round, facing along the taxiway: the next waypoint is straight ahead.
    const [p1, p2] = [route.points[1], route.points[2]]
    const heading = (((Math.atan2(p2.x - p1.x, -(p2.z - p1.z)) * 180) / Math.PI) % 360 + 360) % 360
    const after = tick({ x: p1.x, z: p1.z, headingDeg: heading, groundSpeed: 3 }).taxi!
    expect(Math.abs(after.bearingRelDeg)).toBeLessThan(5)
    const mid = route.points[2]
    const later = tick({ x: mid.x, z: mid.z, groundSpeed: 5 }).taxi!
    expect(later.distanceToHold).toBeLessThan(start.distanceToHold - 100)
  })
})

describe('the gate departure procedure', () => {
  const route = planTaxiRoute(place('central', '36'), 'a320')
  const at: GroundInputs = { x: route.stand.x, z: route.stand.z, headingDeg: route.stand.headingDeg, groundSpeed: 0, onGround: true, heightAboveGround: 0, engineRunning: false, engineStart: 0, parkingBrake: true, flaps: 0, time: 0 }
  const PARKED = { parkingBrake: true, engineRunning: false, groundSpeed: 0 }
  const run = (s: GateServices, seconds: number) => {
    for (let t = 0; t < seconds; t += 0.5) s.update(0.5, PARKED)
  }

  it('does not tick off boarding or doors just because the engines start', () => {
    const sv = newTurnaround('a320')!
    const ops = new GroundOps(route, 1 / 3, true)
    const v = ops.update({ ...at, services: sv.view, engineRunning: true, engineStart: 1 })
    expect(v.checklist.find((c) => c.id === 'boarded')?.done).toBe(false)
    expect(v.checklist.find((c) => c.id === 'doorsClosed')?.done).toBe(false)
    expect(v.checklist.find((c) => c.id === 'access')?.done).toBe(false)
  })

  it('asks for the steps in order: bridge, doors, passengers, fuel, doors, bridge away, switches, then the tug', () => {
    const sv = newTurnaround('a320')!
    const ops = new GroundOps(route, 1 / 3, true)
    ops.update({ ...at, services: sv.view })
    expect(ops.requirements('pushback', sv.view)[0]).toContain('jet bridge')
    sv.command({ type: 'bridge' }, PARKED)
    run(sv, BRIDGE_SECONDS + 1)
    ops.update({ ...at, services: sv.view })
    expect(ops.requirements('pushback', sv.view)[0]).toContain('open the doors')
    sv.command({ type: 'doors' }, PARKED)
    ops.update({ ...at, services: sv.view })
    expect(ops.requirements('pushback', sv.view)[0]).toContain('board')
    sv.command({ type: 'passengers' }, PARKED)
    sv.command({ type: 'refuel' }, PARKED)
    run(sv, SERVICE_SECONDS + 5)
    ops.update({ ...at, services: sv.view })
    expect(ops.requirements('pushback', sv.view)[0]).toContain('close the doors')
    sv.command({ type: 'doors' }, PARKED)
    sv.command({ type: 'bridge' }, PARKED)
    run(sv, BRIDGE_SECONDS + 1)
    ops.update({ ...at, services: sv.view })
    expect(ops.requirements('pushback', sv.view)[0]).toContain('battery')
    for (const name of ['battery', 'beacon', 'seatbelt'] as const) sv.command({ type: 'switch', name, on: true }, PARKED)
    const v = ops.update({ ...at, services: sv.view })
    expect(ops.requirements('pushback', sv.view)).toEqual([])
    // The engines still wait for the tug.
    expect(ops.requirements('engines', sv.view)[0]).toContain('tug')
    expect(v.checklist.filter((c) => !c.done).map((c) => c.id)).toContain('pushback')
    ops.update({ ...at, services: sv.view, pushbackDone: true })
    expect(ops.requirements('engines', sv.view)).toEqual([])
  })

  it('shows a refusal as the warning for a few seconds', () => {
    const ops = new GroundOps(route, 1 / 3, true)
    ops.update({ ...at, time: 10 })
    ops.refuse('Engine start: first open the doors.')
    expect(ops.view.warning).toContain('Engine start')
    expect(ops.update({ ...at, time: 12 }).warning).toContain('Engine start')
    expect(ops.update({ ...at, time: 30 }).warning).toBeNull()
  })
})
