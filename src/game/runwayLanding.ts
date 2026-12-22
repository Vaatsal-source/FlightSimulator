/** Which runway a touchdown was on: the airport's runway under the aircraft, in the direction it was going. */

import { AIRPORTS, type AirportDef } from '../config/airports'
import { airportRunways, inRect, runwayEnds, type RunwayEnd } from './airportGeometry'

const angleDiff = (a: number, b: number): number => (((a - b) % 360) + 540) % 360 - 180

/** Which runway end a touchdown was on (the airport's runway under the aircraft, in the direction it was going), or null. */
export function runwayLandedOn(x: number, z: number, headingDeg: number, airports: readonly AirportDef[] = AIRPORTS): RunwayEnd | null {
  for (const a of airports) {
    if (Math.hypot(a.center.x - x, a.center.z - z) > 6000) continue
    for (const rw of airportRunways(a)) {
      if (!inRect(rw.rect, x, z, 25)) continue
      const ends = runwayEnds(a).filter((e) => e.runway === rw)
      let best: RunwayEnd | null = null
      let bestOff = 91
      for (const e of ends) {
        const off = Math.abs(angleDiff(headingDeg, e.headingDeg))
        if (off < bestOff) {
          bestOff = off
          best = e
        }
      }
      if (best) return best
    }
  }
  return null
}
