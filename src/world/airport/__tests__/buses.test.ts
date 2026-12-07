import { describe, expect, it } from 'vitest'
import { AIRPORTS } from '../../../config/airports'
import { busRoute, GATE_PITCH } from '../airportDetail'
import { busPose, busTimetable, type BusPose } from '../busMotion'

const pose = (): BusPose => ({ x: 0, z: 0, rotY: 0, moving: false })

describe('shuttle buses', () => {
  it('only the international airports have a bus lane, behind the stands', () => {
    for (const a of AIRPORTS) {
      const r = busRoute(a)
      if (a.class !== 'international') expect(r, a.id).toBeNull()
      else {
        expect(r!.stops.length, a.id).toBe(11)
        expect(r!.stops[1] - r!.stops[0], a.id).toBeCloseTo(GATE_PITCH, 6)
      }
    }
  })

  const route = { across: 400, stops: [-100, -10, 80, 170] }
  const tt = busTimetable(route.stops)

  it('drive along the lane, stopping at every gate, turn at both ends and come round again', () => {
    const p = pose()
    // Sample the round every half second.
    let moved = 0
    let stopped = 0
    let prevAlong = Infinity
    let minAlong = Infinity
    let maxAlong = -Infinity
    for (let t = 0; t < tt.cycle; t += 0.5) {
      busPose(route, tt, t, p)
      const along = -p.z
      minAlong = Math.min(minAlong, along)
      maxAlong = Math.max(maxAlong, along)
      if (Math.abs(along - prevAlong) > 1e-6) moved++
      else stopped++
      prevAlong = along
      // Never leaves the lane band.
      expect(Math.abs(p.x - route.across)).toBeLessThanOrEqual(3.5 + 1e-6)
    }
    expect(minAlong).toBeCloseTo(-100, 5)
    expect(maxAlong).toBeCloseTo(170, 5)
    expect(moved).toBeGreaterThan(20)
    expect(stopped).toBeGreaterThan(20)
  })

  it('face the way they drive and speed up to the same pace everywhere (no jumps)', () => {
    const a = pose()
    const b = pose()
    let last = pose()
    busPose(route, tt, 0, last)
    for (let t = 0.1; t < tt.cycle * 2; t += 0.1) {
      busPose(route, tt, t, a)
      // Moves at most the bus speed (7 m/s) plus the lane change in the turn.
      expect(Math.hypot(a.x - last.x, a.z - last.z)).toBeLessThan(7 * 0.1 + 0.5)
      last = { ...a }
    }
    // Forward in the first half of the round (rotY 0), back in the second (rotY PI).
    busPose(route, tt, 5, a)
    busPose(route, tt, tt.cycle * 0.75, b)
    expect(a.rotY).toBe(0)
    expect(b.rotY).toBeCloseTo(Math.PI, 5)
  })
})
