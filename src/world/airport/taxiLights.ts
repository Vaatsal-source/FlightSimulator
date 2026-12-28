/** Where the gate-departure taxi lights go (pure, so the geometry can be tested). */

import { headingVector } from '../../game/airportGeometry'
import type { TaxiRoute as Route } from '../../game/groundOps'

/** Spacing of the yellow centreline lights (m). */
export const SPACING = 14
export const STOP_BAR_HALF_WIDTH = 16
export const STOP_BAR_SPACING = 3.5
export const LIGHT_HEIGHT = 0.12

/** The turn radius the taxi lines are rounded with (m); a corner never takes more than half of either leg. */
export const CORNER_RADIUS = 50

/** The route's polyline with every corner rounded off by a smooth curve (a quadratic blend between a point on each leg). */
export function roundedPath(points: readonly { x: number; z: number }[], radius = CORNER_RADIUS): { x: number; z: number }[] {
  if (points.length < 3) return points.map((p) => ({ ...p }))
  const out = [{ ...points[0] }]
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]
    const a = points[i - 1]
    const b = points[i + 1]
    const la = Math.hypot(p.x - a.x, p.z - a.z)
    const lb = Math.hypot(b.x - p.x, b.z - p.z)
    const r = Math.min(radius, la / 2, lb / 2)
    if (r < 1 || la === 0 || lb === 0) {
      out.push({ ...p })
      continue
    }
    const from = { x: p.x + ((a.x - p.x) / la) * r, z: p.z + ((a.z - p.z) / la) * r }
    const to = { x: p.x + ((b.x - p.x) / lb) * r, z: p.z + ((b.z - p.z) / lb) * r }
    const steps = 10
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const u = 1 - t
      out.push({ x: u * u * from.x + 2 * u * t * p.x + t * t * to.x, z: u * u * from.z + 2 * u * t * p.z + t * t * to.z })
    }
  }
  out.push({ ...points[points.length - 1] })
  return out
}

/** An arrival's lights begin this far past the landing threshold (m), on the centreline, and lead to the exit. */
const TOUCHDOWN_M = 300

/** The route's points, on an arrival led in along the runway: the exit alone is too far off to be seen from the touchdown. */
function litPoints(route: Route): { x: number; z: number }[] {
  if (route.kind !== 'arrival') return route.points
  const { threshold: t, headingDeg } = route.end
  const d = headingVector(headingDeg)
  const exit = route.points[0]
  if ((exit.x - t.x) * d.x + (exit.z - t.z) * d.z <= TOUCHDOWN_M) return route.points
  return [{ x: t.x + d.x * TOUCHDOWN_M, z: t.z + d.z * TOUCHDOWN_M }, ...route.points]
}

/** Positions of the centreline lights along the route, from the stand to the line-up point (arrival: runway to stand). */
export function centrelineLights(route: Route): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = []
  let carry = 0
  const path = roundedPath(litPoints(route))
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]
    const b = path[i + 1]
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    if (len === 0) continue
    let s = carry
    while (s < len) {
      out.push({ x: a.x + ((b.x - a.x) * s) / len, z: a.z + ((b.z - a.z) * s) / len })
      s += SPACING
    }
    carry = s - len
  }
  return out
}

/** Positions of the red stop-bar lights across the connector at the hold-short line. */
export function stopBarLights(route: Route): { x: number; z: number }[] {
  const hold = route.points[route.holdIndex]
  const before = route.points[route.holdIndex - 1]
  // Across the connector: perpendicular to the direction of travel into the hold point.
  const dx = hold.x - before.x
  const dz = hold.z - before.z
  const l = Math.hypot(dx, dz) || 1
  const px = -dz / l
  const pz = dx / l
  const out: { x: number; z: number }[] = []
  // An even row from edge to edge, so it is centred on the hold line whatever the spacing.
  const n = Math.round((2 * STOP_BAR_HALF_WIDTH) / STOP_BAR_SPACING)
  for (let i = 0; i <= n; i++) {
    const t = -STOP_BAR_HALF_WIDTH + (i * 2 * STOP_BAR_HALF_WIDTH) / n
    out.push({ x: hold.x + px * t, z: hold.z + pz * t })
  }
  return out
}
