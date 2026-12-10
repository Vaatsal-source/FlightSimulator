/**
 * Dogfight radar contacts: which enemies the scope shows, and where. Pure, so the head-up radar (chase and free views) and the cockpit
 * display show the same picture. The scope is heading-up, 12 km across; an enemy shows when it is within 6 km, or within 12 km and
 * closing on you (oncoming).
 */

import type { Vec3 } from '../simulation/types'

export const RADAR_RANGE_M = 12_000
export const RADAR_NEAR_M = 6_000
const CLOSING_MS = 5
export const RADAR_ALT_MARK_M = 300
const DEG = Math.PI / 180

export interface RadarOwn {
  position: Vec3
  headingDeg: number
  groundSpeed: number
  verticalSpeed: number
}

export interface RadarOther {
  id: string
  position: Vec3
  velocity: Vec3
}

export interface RadarContact {
  id: string
  /** On the scope, as a share of its radius: x to the right, y up (so the nose is +y). */
  x: number
  y: number
  dist: number
  /** Closing on you faster than a few m/s. */
  oncoming: boolean
  /** Its height above (+) or below (-) you. */
  dy: number
  /** Where it is heading, as an angle from straight up the scope (radians, clockwise). */
  course: number
}

export function radarContacts(own: RadarOwn, others: RadarOther[]): RadarContact[] {
  const heading = own.headingDeg * DEG
  const ov = { x: Math.sin(heading) * own.groundSpeed, y: own.verticalSpeed, z: -Math.cos(heading) * own.groundSpeed }
  const out: RadarContact[] = []
  for (const o of others) {
    const dx = o.position.x - own.position.x
    const dy = o.position.y - own.position.y
    const dz = o.position.z - own.position.z
    const dist = Math.hypot(dx, dy, dz)
    const closing = -((dx * (o.velocity.x - ov.x) + dy * (o.velocity.y - ov.y) + dz * (o.velocity.z - ov.z)) / (dist || 1))
    const oncoming = closing > CLOSING_MS
    if (dist > RADAR_RANGE_M || (dist > RADAR_NEAR_M && !oncoming)) continue
    const bearing = Math.atan2(dx, -dz) - heading
    const r = Math.min(1, Math.hypot(dx, dz) / RADAR_RANGE_M)
    out.push({
      id: o.id,
      x: Math.sin(bearing) * r,
      y: Math.cos(bearing) * r,
      dist,
      oncoming,
      dy,
      course: Math.atan2(o.velocity.x, -o.velocity.z) - heading,
    })
  }
  return out
}
