import { describe, expect, it } from 'vitest'
import { getAirport } from '../../config/airports'
import { airportLayout, airportRunways, isPavedAt, runwayAt, runwayEnds } from '../airportGeometry'
import { planTaxiRoute } from '../groundOps'

const place = (airportId: string, runwayEnd: string) => ({ airportId, runwayEnd }) as never

describe('gate departure on a parallel runway', () => {
  const ap = getAirport('capehaven')
  const ends = runwayEnds(ap)
  const secondary = ends.find((e) => e.runway.index !== 0)!
  const primary = ends.find((e) => e.runway.index === 0)!

  it('is assigned the runway the place names, not always the one beside the terminal', () => {
    expect(planTaxiRoute(place(ap.id, secondary.designator)).end.runway.index).toBe(secondary.runway.index)
    expect(planTaxiRoute(place(ap.id, primary.designator)).end.runway.index).toBe(0)
  })

  it('leads from the stand over the primary runway to the parallel one, holding short of it and lining up on its centreline', () => {
    const r = planTaxiRoute(place(ap.id, secondary.designator))
    expect(r.holdIndex).toBeLessThan(r.lineUpIndex)
    const rw = airportRunways(ap)[secondary.runway.index]
    // The hold-short point is clear of the parallel runway's edge; the line-up point is on its centreline.
    const toLocal = (p: { x: number; z: number }) => {
      const h = (airportRunways(ap)[0].def.headingDeg * Math.PI) / 180
      const d = { x: Math.sin(h), z: -Math.cos(h) }
      const right = { x: -d.z, z: d.x }
      const prim = airportRunways(ap)[0].rect
      return { across: (p.x - prim.cx) * right.x + (p.z - prim.cz) * right.z }
    }
    const lineUp = toLocal(r.points[r.lineUpIndex])
    expect(lineUp.across).toBeCloseTo(rw.def.across ?? 0, 0)
    expect(Math.abs(toLocal(r.points[r.holdIndex]).across - (rw.def.across ?? 0))).toBeGreaterThan(rw.def.width / 2)
  })
})

describe('international airports: a taxiway for every parallel runway', () => {
  const ap = getAirport('capehaven')
  const lay = airportLayout(ap)
  it('has a paved taxiway of its own beside each parallel runway', () => {
    const parallels = airportRunways(ap).filter((r) => r.index !== 0)
    expect(parallels.length).toBeGreaterThan(0)
    for (const rw of parallels) {
      const t = lay.runwayTaxiways[rw.index]
      expect(t).toBeDefined()
      expect(isPavedAt(t.cx, t.cz)).toBe(true)
      // It does not lie on any runway.
      expect(runwayAt(t.cx, t.cz)).toBeNull()
    }
  })
  it('routes a departure along the runway\'s own taxiway (every point of the route is paved)', () => {
    for (const e of runwayEnds(ap).filter((x) => x.runway.index !== 0)) {
      const r = planTaxiRoute(place(ap.id, e.designator))
      expect(r.end.runway.index).toBe(e.runway.index)
      // Every leg between the stand and the line-up point is inside paving (the stand itself is on the apron).
      for (let i = 1; i < r.points.length; i++) {
        const mid = { x: (r.points[i].x + r.points[i - 1].x) / 2, z: (r.points[i].z + r.points[i - 1].z) / 2 }
        expect(isPavedAt(mid.x, mid.z)).toBe(true)
      }
    }
  })
})
