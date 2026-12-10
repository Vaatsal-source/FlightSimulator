/**
 * Maritime traffic: ships that sail back and forth on open water out of each seaport. Their positions are a pure function of time, so the
 * world draws them and a search-and-rescue mission can fly to one. Routes are picked from the terrain so a ship never crosses land.
 */

import { AIRPORTS } from '../config/airports'
import { getTerrainSampler } from '../world/terrain/terrainSampler'

export interface ShipRoute {
  id: number
  kind: 'cargo' | 'tanker' | 'ferry'
  /** Start and end of the leg it sails to and fro (m). */
  a: { x: number; z: number }
  b: { x: number; z: number }
  /** Speed (m/s). */
  speed: number
  /** Seconds into its cycle at time zero. */
  phase: number
  /** Metres. */
  length: number
}

const ROUTE_LENGTH = 5000
const KINDS: ShipRoute['kind'][] = ['cargo', 'tanker', 'ferry']

let cached: ShipRoute[] | null = null

/** The sea route nearest a seaport that stays on water the whole way, trying 24 headings. */
function openWaterLeg(cx: number, cz: number, offset: number): { a: { x: number; z: number }; b: { x: number; z: number } } | null {
  const terrain = getTerrainSampler()
  for (let k = 0; k < 24; k++) {
    const ang = (k / 24) * Math.PI * 2
    const dx = Math.sin(ang)
    const dz = Math.cos(ang)
    const a = { x: cx + dx * (1500 + offset), z: cz + dz * (1500 + offset) }
    const b = { x: a.x + dx * ROUTE_LENGTH, z: a.z + dz * ROUTE_LENGTH }
    let clear = true
    for (let s = 0; s <= 20 && clear; s++) {
      const x = cx + dx * (700 + (s / 20) * (ROUTE_LENGTH + 1500 + offset))
      const z = cz + dz * (700 + (s / 20) * (ROUTE_LENGTH + 1500 + offset))
      if (terrain.surfaceAt(x, z) !== 'water') clear = false
    }
    if (clear) return { a, b }
  }
  return null
}

/** Two ships per seaport (built once, the first time they are asked for). */
export function maritimeRoutes(): readonly ShipRoute[] {
  if (cached) return cached
  const routes: ShipRoute[] = []
  for (const port of AIRPORTS) {
    if (port.class !== 'seaport') continue
    for (let n = 0; n < 2; n++) {
      const leg = openWaterLeg(port.center.x, port.center.z, n * 900)
      if (!leg) continue
      const id = routes.length
      routes.push({ id, kind: KINDS[id % KINDS.length], ...leg, speed: 6 + (id % 3) * 1.5, phase: (id * 977) % 600, length: id % 3 === 1 ? 240 : 170 })
    }
  }
  cached = routes
  return routes
}

/** Where a ship is at sim time `t`, and the way it is heading (radians, 0 = +z). */
export function shipPositionAt(route: ShipRoute, t: number): { x: number; z: number; heading: number } {
  const leg = Math.hypot(route.b.x - route.a.x, route.b.z - route.a.z)
  const cycle = (2 * leg) / route.speed
  const u = (((t + route.phase) % cycle) + cycle) % cycle
  const forward = u < cycle / 2
  const f = (forward ? u : cycle - u) / (cycle / 2)
  const x = route.a.x + (route.b.x - route.a.x) * f
  const z = route.a.z + (route.b.z - route.a.z) * f
  const heading = Math.atan2(route.b.x - route.a.x, route.b.z - route.a.z) + (forward ? 0 : Math.PI)
  return { x, z, heading }
}
