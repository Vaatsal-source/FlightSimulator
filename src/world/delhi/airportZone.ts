import { VIDP_BOUNDARY, VIDP_BRIDGES, VIDP_PARKING, VIDP_TAXI_NODES } from '../../config/cityTaxi'
import { getAirport } from '../../config/airports'
import { airportRunways, inRect } from '../../game/airportGeometry'
import { nearAirside } from './delhiAirside'
import { seaDistance } from '../../config/barcelonaSeaField'
import { CITY_AIRPORT_ID, IS_BARCELONA } from '../../config/cityWorld'

/** The airport's ground: inside its boundary (OpenStreetMap), within 150 m of a taxiway, stand or bridge, or within 140 m of a runway. No house, tree or field stands there. */
const BOUNDARY = VIDP_BOUNDARY
const B_BOX = BOUNDARY.reduce((b, p) => ({ x0: Math.min(b.x0, p[0]), x1: Math.max(b.x1, p[0]), z0: Math.min(b.z0, p[1]), z1: Math.max(b.z1, p[1]) }), { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity })
export function inAirport(x: number, z: number): boolean {
  if (x < B_BOX.x0 - 40 || x > B_BOX.x1 + 40 || z < B_BOX.z0 - 40 || z > B_BOX.z1 + 40) return false
  let c = false
  for (let i = 0, j = BOUNDARY.length - 1; i < BOUNDARY.length; j = i++) {
    const [xi, zi] = BOUNDARY[i], [xj, zj] = BOUNDARY[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c
  }
  return c
}
/**
 * The whole airport complex: the convex hull of its boundary, taxiways, stands and bridges. The mapped boundary does not take in all of it (the cargo and hangar
 * area to the west is outside it), but the taxiways and stands go all through it.
 */
const HULL = ((): [number, number][] => {
  const pts: [number, number][] = VIDP_BOUNDARY.map((p) => [p[0], p[1]] as [number, number])
  for (let i = 0; i < VIDP_TAXI_NODES.length; i += 2) pts.push([VIDP_TAXI_NODES[i], VIDP_TAXI_NODES[i + 1]])
  for (const p of VIDP_PARKING) pts.push([p[0], p[1]])
  for (const b of VIDP_BRIDGES) pts.push([b[2], b[3]])
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: [number, number], a: [number, number], b: [number, number]): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: [number, number][] = []
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p) }
  const upper: [number, number][] = []
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p) }
  return lower.slice(0, -1).concat(upper.slice(0, -1))
})()
export const AIRPORT_HULL: readonly (readonly [number, number])[] = HULL
function inHull(x: number, z: number): boolean {
  let c = false
  for (let i = 0, j = HULL.length - 1; i < HULL.length; j = i++) {
    const [xi, zi] = HULL[i], [xj, zj] = HULL[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c
  }
  return c
}
let RUNWAYS: ReturnType<typeof airportRunways> | null = null
const compute = (x: number, z: number): boolean => {
  if (IS_BARCELONA && seaDistance(x, z) < 25) return true // (nothing is built or planted in the sea)
  if (inHull(x, z) || inAirport(x, z) || nearAirside(x, z, 150)) return true
  RUNWAYS ??= airportRunways(getAirport(CITY_AIRPORT_ID))
  return RUNWAYS.some((r) => inRect(r.rect, x, z, 140))
}
/** The answers are kept per 10 m cell of the map (asked for every tree, lamp and house of every tile built: it was a good part of the time to build a tile). */
const CELL = 10, X0 = -14000, Z0 = -13000, NX = 2800, NZ = 2600
const cache = new Uint8Array(NX * NZ)
export const runwayZone = (x: number, z: number): boolean => {
  const ix = Math.floor((x - X0) / CELL), iz = Math.floor((z - Z0) / CELL)
  if (ix < 0 || iz < 0 || ix >= NX || iz >= NZ) return compute(x, z)
  const k = iz * NX + ix
  let v = cache[k]
  if (v === 0) { v = compute(X0 + (ix + 0.5) * CELL, Z0 + (iz + 0.5) * CELL) ? 2 : 1; cache[k] = v }
  return v === 2
}
