/**
 * Where the AI bandit starts: on another airfield or carrier, not behind you. Pure: no React, no store.
 * It must be somewhere a fighter can take off from (a long enough runway, or a carrier deck) and a few kilometres off,
 * so it is seen taking off and has to fly out to find you.
 */

import { AIRPORTS, type AirportDef } from '../config/airports'
import { headingVector, runwayEnds } from './airportGeometry'

export interface AiBase {
  /** Where its wheels start (world x/z) and the heading of the take-off (deg). */
  x: number
  z: number
  headingDeg: number
  name: string
  carrier: boolean
}

/** Closest and furthest a base may be from the player, and the shortest runway a fighter takes off from (m). */
const NEAR_M = 3000
const FAR_M = 22000
const MIN_RUNWAY_M = 1400

export function pickAiBase(opts: { playerAirportId: string; from: { x: number; z: number }; rng(): number; airports?: readonly AirportDef[] }): AiBase | null {
  const usable = (opts.airports ?? AIRPORTS).filter((a) => a.id !== opts.playerAirportId && a.class !== 'seaport' && (a.class === 'carrier' || Math.max(...a.runways.map((r) => r.length)) >= MIN_RUNWAY_M))
  const dist = (a: AirportDef) => Math.hypot(a.center.x - opts.from.x, a.center.z - opts.from.z)
  let pool = usable.filter((a) => dist(a) >= NEAR_M && dist(a) <= FAR_M)
  // Nothing in the ideal ring (a small arena): the nearest one that is not right on top of the player.
  if (!pool.length) pool = usable.filter((a) => dist(a) >= 1500).sort((p, q) => dist(p) - dist(q)).slice(0, 2)
  if (!pool.length) return null
  const a = pool[Math.min(pool.length - 1, Math.floor(opts.rng() * pool.length))]
  const ends = runwayEnds(a)
  // A carrier launches over the bow only; a runway is used in the direction that points at the player.
  const carrier = a.class === 'carrier'
  const toPlayer = { x: opts.from.x - a.center.x, z: opts.from.z - a.center.z }
  const score = (h: number) => headingVector(h).x * toPlayer.x + headingVector(h).z * toPlayer.z
  const end = carrier ? ends[0] : ends.slice(0, 2).reduce((best, e) => (score(e.headingDeg) > score(best.headingDeg) ? e : best))
  const d = headingVector(end.headingDeg)
  // A little way along the runway, not on the very edge of it.
  const lead = carrier ? 10 : 80
  return { x: end.threshold.x + d.x * lead, z: end.threshold.z + d.z * lead, headingDeg: end.headingDeg, name: a.name, carrier }
}
