/**
 * Deterministic natural height function of the 100 km world. Pure TypeScript
 * (no three.js), allocation-free per call. The physics sampler and the chunk
 * builder (also inside the terrain worker) both evaluate this exact function
 * at the WORLD.physicsGridStep vertices, so they agree bit for bit.
 *
 * World frame: +X east, +Z south (north = -Z), y up, sea level 0.
 *
 * Layout:
 * - main island of radius ~WORLD.islandRadius around the airport, with a
 *   domain-warped coast (bays, peninsulas, coves) and sandy beaches;
 * - four small islets at fixed centres off the diagonals;
 * - low rolling country around the airport, hills growing inland;
 * - four eroded mountain ranges far from the airport, peaks ~1,800 m;
 * - three river valleys whose lower reaches are sea-level channels, and two
 *   sea-level lakes (the only water is the y = 0 plane);
 * - the central field's approach / departure corridors, the ring course,
 *   then every airport's approach surfaces and plateau (airportTerrain.ts)
 *   enforced last, padded by two grid cells so the triangulated grid obeys
 *   them exactly.
 */

import { desertTownAt } from '../../config/arenaLayout'
import { ARENA_BASES, ARENA_FIELDS, LAND_GROUND_M, type LandArena } from '../../config/arenas'
import { stampRelief, stampWoods } from './arenaStamps'
import { APPROACH_CORRIDOR, DEPARTURE_CORRIDOR, RUNWAY, WORLD, type Rect } from '../../config/world'
import { RING_COURSE } from '../../game/courses'
import { AIRPORT_SITES, APPROACH_CARVE_BASE, APPROACH_FADE, APPROACH_HALF_WIDTH, APPROACH_LENGTH, APPROACH_SLOPE, FLAT_MARGIN, PAD } from './airportTerrain'
import { AIRPORTS, HOME_AIRPORT_ID } from '../../config/airports'
import { COUNTRY_AIRPORTS, DOMINATION_AIRPORTS, DOMSEA_AIRPORTS, DOMSEA_ISLAND_M, URBAN_GROUND_M } from '../../config/arenas'
import { HAS_BASES, IS_MAIN_WORLD, IS_WAR_WORLD, WORLD_ID } from '../../config/worldId'
import { DELHI_GROUND_M } from '../../config/cityAirport'
import { WAR_B64, WAR_HI, WAR_LO, WAR_SIDE, WAR_SIZE } from './warData'
import { TILE, VALLEY, tileForest, tileRelief01, tileWeight, valleyForest, valleyRelief01, valleyWeight } from './tileTerrain'
import { erodedFbm2, fbm2, gradNoise2, ridgedGrad2, smoothstep, valueNoise2 } from './noise'
import { barcelonaHeight } from '../../config/barcelonaSeaField'
import { IS_CITY_WORLD } from '../../config/cityWorld'

// ---------------------------------------------------------------- helpers

/** Distance from (x, z) to a rectangle, 0 inside. */
function rectDist(x: number, z: number, r: Rect): number {
  const dx = r.minX - x > 0 ? r.minX - x : x - r.maxX > 0 ? x - r.maxX : 0
  const dz = r.minZ - z > 0 ? r.minZ - z : z - r.maxZ > 0 ? z - r.maxZ : 0
  if (dx === 0 && dz === 0) return 0
  return Math.sqrt(dx * dx + dz * dz)
}

// ---------------------------------------------------------------- tuning

const SEED = WORLD.seed | 0
const S_WARP_X = SEED + 3
const S_WARP_Z = SEED + 5
const S_COAST = SEED + 11
const S_COVE = SEED + 13
const S_BAY = SEED + 17
const S_HILLS = SEED + 23
const S_ROLL = SEED + 29
const S_RIDGE = SEED + 37
const S_ERODE = SEED + 41
const S_RANGE = SEED + 43
const S_MEANDER_X = SEED + 53
const S_MEANDER_Z = SEED + 59
const S_LAKE = SEED + 61
const S_ISLE = SEED + 67
const S_FOREST = SEED + 71
const S_MOIST = SEED + 73
const S_TILE = SEED + 79

const R = WORLD.islandRadius
// The coast fades out towards the edge of the world square.
const HALF_SIZE = WORLD.terrainSize / 2
const ELEV = RUNWAY.elevation

/** Upper bound of the natural height (m); used for LOD distance and tests. */
export const TERRAIN_MAX_HEIGHT = 2000
/** Grid heights at or below this count as water. */
export const WATER_THRESHOLD = 0.3

const APPROACH_CAP = ELEV + 12 // spec limit +15
const DEPARTURE_CAP = ELEV + 35 // spec limit +40
const CORRIDOR_FADE = 700

const RING_INNER = 450 // spec: 300 m horizontally
const RING_OUTER = 950
const RING_MARGIN = 100 // spec: 80 m below the ring centre
const ringX = RING_COURSE.map((r) => r.position.x)
const ringZ = RING_COURSE.map((r) => r.position.z)
const ringCap = RING_COURSE.map((r) => r.position.y - RING_MARGIN)
const RING_N = IS_MAIN_WORLD ? RING_COURSE.length : 0

/** Everything the central corridor and ring rules can touch lies in this box. */
const CONSTRAINT_BOX: Rect = (() => {
  let minX = Math.min(APPROACH_CORRIDOR.minX, DEPARTURE_CORRIDOR.minX)
  let maxX = Math.max(APPROACH_CORRIDOR.maxX, DEPARTURE_CORRIDOR.maxX)
  let minZ = Math.min(APPROACH_CORRIDOR.minZ, DEPARTURE_CORRIDOR.minZ)
  let maxZ = Math.max(APPROACH_CORRIDOR.maxZ, DEPARTURE_CORRIDOR.maxZ)
  for (let i = 0; i < RING_N; i++) {
    minX = Math.min(minX, ringX[i])
    maxX = Math.max(maxX, ringX[i])
    minZ = Math.min(minZ, ringZ[i])
    maxZ = Math.max(maxZ, ringZ[i])
  }
  const m = Math.max(RING_OUTER, CORRIDOR_FADE + PAD) + 10
  return { minX: minX - m, maxX: maxX + m, minZ: minZ - m, maxZ: maxZ + m }
})()

// ---------------------------------------------------------------- features

interface Range {
  ax: number
  az: number
  bx: number
  bz: number
  width: number
  /** Relative peak height. */
  peak: number
}

/** Mountain range axes (m), all far from the airport. */
const RANGES: readonly Range[] = [
  { ax: 16000, az: -12000, bx: 41000, bz: -38000, width: 12500, peak: 1 }, // north-east: the high range
  { ax: -23000, az: 8000, bx: -42000, bz: -14000, width: 10000, peak: 0.7 }, // west
  { ax: 22000, az: 23000, bx: 38000, bz: 40000, width: 10000, peak: 0.55 }, // south-east
  { ax: -30000, az: -18000, bx: -22000, bz: -30000, width: 7000, peak: 0.45 }, // northern highlands
  // More ranges out towards the coasts, so the mountains are spread over the whole island.
  { ax: -52000, az: 30000, bx: -38000, bz: 52000, width: 9000, peak: 0.8 }, // south-west
  { ax: 52000, az: -6000, bx: 62000, bz: 20000, width: 8500, peak: 0.75 }, // east
  { ax: 30000, az: 64000, bx: 48000, bz: 54000, width: 7500, peak: 0.6 }, // south-east coast
  { ax: 40000, az: -64000, bx: 60000, bz: -56000, width: 8000, peak: 0.65 }, // north-east coast
  { ax: -58000, az: -34000, bx: -44000, bz: -52000, width: 8000, peak: 0.7 }, // north-west
]

interface River {
  xs: Float64Array
  zs: Float64Array
  /** Distance from the source to each vertex. */
  ss: Float64Array
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/** River courses, source first; each runs out past the coast into the sea. */
const RIVER_PATHS: readonly (readonly [number, number])[][] = [
  // North: between the high range and the northern highlands.
  [
    [5500, -17000],
    [4000, -28000],
    [8500, -39500],
    [6000, -51000],
    [8500, -63500],
    [8000, -80500],
  ],
  // East: south of the high range.
  [
    [19500, 4000],
    [31000, 9500],
    [43500, 5500],
    [56000, 12500],
    [68000, 11000],
    [82000, 14000],
  ],
  // South-west.
  [
    [-11000, 14500],
    [-17000, 26500],
    [-28000, 37000],
    [-34000, 51000],
    [-42000, 63500],
    [-46500, 80500],
  ],
]

const RIVER_MAX_VALLEY = 1700
const MEANDER = 260

const RIVERS: readonly River[] = RIVER_PATHS.map((pts) => {
  const n = pts.length
  const xs = new Float64Array(n)
  const zs = new Float64Array(n)
  const ss = new Float64Array(n)
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (let i = 0; i < n; i++) {
    xs[i] = pts[i][0]
    zs[i] = pts[i][1]
    if (i > 0) ss[i] = ss[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1])
    minX = Math.min(minX, xs[i])
    maxX = Math.max(maxX, xs[i])
    minZ = Math.min(minZ, zs[i])
    maxZ = Math.max(maxZ, zs[i])
  }
  const m = RIVER_MAX_VALLEY + MEANDER + 50
  return { xs, zs, ss, minX: minX - m, maxX: maxX + m, minZ: minZ - m, maxZ: maxZ + m }
})

interface Lake {
  x: number
  z: number
  radius: number
}

/** Sea-level lakes in lowland basins. */
export const LAKES: readonly Lake[] = !IS_MAIN_WORLD
  ? []
  : [
      { x: -14500, z: -10000, radius: 1800 },
      { x: 41000, z: -9000, radius: 2200 },
      { x: -40000, z: 36000, radius: 2000 },
      { x: 10000, z: 19500, radius: 2400 },
    ]
const LAKE_BLEND = 1800

interface Islet {
  x: number
  z: number
  radius: number
  peak: number
  /** Inland distance, as a fraction of the radius, where the relief reaches its peak (1 = a dome). */
  plateau: number
}

/** Small offshore islands, at fixed centres beyond the main coast. */
export const ISLETS: readonly Islet[] = [
  // Islands with an airfield: low flat-topped tablelands big enough for a runway and its approach.
  { x: -89000, z: -87500, radius: 8000, peak: 45, plateau: 0.6 }, // Gull Island
  { x: 87500, z: 80000, radius: 8500, peak: 60, plateau: 0.65 }, // Eastern Isle
  { x: -91000, z: 72500, radius: 7500, peak: 50, plateau: 0.65 }, // Southwest Isle
  { x: 0, z: -127500, radius: 7000, peak: 40, plateau: 0.65 }, // North Cape
  { x: -127500, z: 17500, radius: 17000, peak: 60, plateau: 0.65 }, // Tradewind: the international island
  { x: 107500, z: -87500, radius: 9000, peak: 45, plateau: 0.7 }, // Coral Cay
  // Mountain and scenery islands.
  { x: 77500, z: -89000, radius: 7000, peak: 280, plateau: 1 },
  { x: 135000, z: 45000, radius: 7500, peak: 320, plateau: 1 },
  { x: -30000, z: 135000, radius: 5500, peak: 150, plateau: 1 },
  { x: 52500, z: 120000, radius: 4500, peak: 90, plateau: 1 },
  { x: -126000, z: -60000, radius: 5500, peak: 260, plateau: 1 },
  { x: 102500, z: 102500, radius: 5000, peak: 170, plateau: 1 },
]

// ---------------------------------------------------------------- pieces

/** Signed distance inland (m) from the main island coast; negative at sea. */
function mainCoast(x: number, z: number): number {
  const wx = x + 5200 * fbm2(x * (1 / 24000) + 3.1, z * (1 / 24000) - 1.7, 2, S_WARP_X)
  const wz = z + 5200 * fbm2(x * (1 / 24000) - 5.3, z * (1 / 24000) + 2.9, 2, S_WARP_Z)
  const rw = Math.sqrt(wx * wx + wz * wz)
  const cn = fbm2(wx * (1 / 15000), wz * (1 / 15000), 4, S_COAST)
  let c = R * (1 + 0.32 * cn) - rw
  // Bays and peninsulas.
  c += 2800 * fbm2(x * (1 / 8000) - 1.3, z * (1 / 8000) + 4.1, 3, S_BAY)
  // Coves and headlands only matter near the shore.
  if (c > -6000 && c < 6000) {
    c += 900 * (1 - smoothstep(3500, 6000, Math.abs(c))) * fbm2(x * (1 / 3200), z * (1 / 3200), 2, S_COVE)
  }
  // Keep the coast well inside the world square.
  const edge = Math.max(Math.abs(x), Math.abs(z)) / HALF_SIZE
  if (edge > 0.8) c -= 14000 * smoothstep(0.8, 0.96, edge)
  return c
}

/** Mountain mask 0..~1 from the range axes. */
function rangeMask(x: number, z: number): number {
  let m = 0
  for (let i = 0; i < RANGES.length; i++) {
    const g = RANGES[i]
    const dx = g.bx - g.ax
    const dz = g.bz - g.az
    let t = ((x - g.ax) * dx + (z - g.az) * dz) / (dx * dx + dz * dz)
    t = t < 0 ? 0 : t > 1 ? 1 : t
    const ex = x - (g.ax + dx * t)
    const ez = z - (g.az + dz * t)
    const d2 = ex * ex + ez * ez
    if (d2 >= g.width * g.width * 1.8) continue
    const w = g.width * (1 + 0.3 * valueNoise2(x * (1 / 9000), z * (1 / 9000), S_RANGE + i))
    const k = (1 - smoothstep(0.15 * w, w, Math.sqrt(d2))) * g.peak
    if (k > m) m = k
  }
  return m
}

/**
 * Mountain relief (m) for a range mask 0..1: a broad massif, sharp warped
 * ridge lines on top, and eroded gullies on the flanks. Shortest feature
 * wavelengths stay above ~200 m so the 30 m grid follows them faithfully.
 */
function mountainRelief(x: number, z: number, mask: number): number {
  const wx = x + 1400 * gradNoise2(x * (1 / 6000), z * (1 / 6000), S_RIDGE + 7)
  const wz = z + 1400 * gradNoise2(x * (1 / 6000) + 9.1, z * (1 / 6000) - 4.7, S_RIDGE + 9)
  const ridges = ridgedGrad2(wx * (1 / 6500), wz * (1 / 6500), 5, S_RIDGE)
  const e = erodedFbm2(x * (1 / 2600), z * (1 / 2600), 4, S_ERODE)
  const massif = mask * mask * (3 - 2 * mask)
  return 1850 * massif * (0.18 + 0.82 * ridges * ridges) + 90 * massif * e
}

/** Carves river valleys (never raises the terrain). */
function carveRivers(x: number, z: number, h: number): number {
  for (let k = 0; k < RIVERS.length; k++) {
    const rv = RIVERS[k]
    if (x < rv.minX || x > rv.maxX || z < rv.minZ || z > rv.maxZ) continue
    // Meandering: measure the distance from a gently warped point.
    const px = x + MEANDER * valueNoise2(x * (1 / 1700), z * (1 / 1700), S_MEANDER_X)
    const pz = z + MEANDER * valueNoise2(x * (1 / 1700), z * (1 / 1700), S_MEANDER_Z)
    let best = Infinity
    let bestS = 0
    const n = rv.xs.length
    for (let i = 0; i < n - 1; i++) {
      const ax = rv.xs[i]
      const az = rv.zs[i]
      const dx = rv.xs[i + 1] - ax
      const dz = rv.zs[i + 1] - az
      const len2 = dx * dx + dz * dz
      let t = ((px - ax) * dx + (pz - az) * dz) / len2
      t = t < 0 ? 0 : t > 1 ? 1 : t
      const ex = px - (ax + dx * t)
      const ez = pz - (az + dz * t)
      const d2 = ex * ex + ez * ez
      if (d2 < best) {
        best = d2
        bestS = rv.ss[i] + t * (rv.ss[i + 1] - rv.ss[i])
      }
    }
    const total = rv.ss[n - 1]
    const f = bestS / total // 0 at the source, 1 at the far end (out at sea)
    const valley = 650 + 1000 * f
    const d = Math.sqrt(best)
    if (d >= valley) continue
    const chan = 34 + 56 * f
    // Bed: a dry creek at the source, below sea level after ~4.5 km.
    const bed = -3 + 26 * (1 - smoothstep(0, 4500, bestS))
    const bank = smoothstep(chan * 0.55, chan * 1.4, d)
    let target = bed + 4.5 * bank
    if (h > target) {
      const v = smoothstep(chan, valley, d)
      target += (h - target) * v
    }
    if (target < h) h = target
  }
  return h
}

/** Carves the sea-level lakes and flattens their shores (never raises). */
function carveLakes(x: number, z: number, h: number): number {
  for (let i = 0; i < LAKES.length; i++) {
    const l = LAKES[i]
    const dx = x - l.x
    const dz = z - l.z
    const reach = l.radius * 1.3 + LAKE_BLEND
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue
    const d = Math.sqrt(dx * dx + dz * dz)
    if (d > reach) continue
    const rr = l.radius * (1 + 0.28 * fbm2(x * (1 / 1400), z * (1 / 1400), 2, S_LAKE + i))
    let target: number
    if (d < rr) {
      const q = d / rr
      target = 1.0 - 9 * (1 - q * q)
    } else {
      target = 1.0 + 1.5 * smoothstep(rr, rr + 200, d)
      if (h > target) target += (h - target) * smoothstep(rr + 100, rr + LAKE_BLEND, d)
    }
    if (target < h) h = target
  }
  return h
}

/** Islet relief and signed distance inland; returns -Infinity far from every islet. */
let isletHeight = 0
function isletCoast(x: number, z: number): number {
  let best = -Infinity
  isletHeight = 0
  for (let i = 0; i < ISLETS.length; i++) {
    const s = ISLETS[i]
    const dx = x - s.x
    const dz = z - s.z
    const reach = s.radius * 2.2
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue
    const d = Math.sqrt(dx * dx + dz * dz)
    const c = s.radius * (1 + 0.3 * fbm2(x * (1 / 1500), z * (1 / 1500), 3, S_ISLE + i)) - d
    if (c > best) {
      best = c
      const k = smoothstep(0, s.radius * s.plateau, c)
      isletHeight = s.peak * k * k * (0.75 + 0.25 * fbm2(x * (1 / 700), z * (1 / 700), 3, S_ISLE + 50 + i))
    }
  }
  return best
}

const N_SITES = AIRPORT_SITES.length
/**
 * Coarse lookup of the airports whose constraints can touch a point: a bit
 * mask per MASK_CELL square (bit i = AIRPORT_SITES[i]), so the ~all calls far
 * from every airport cost one array read.
 */
const MASK_CELL = 2000
const MASK_N = Math.ceil(WORLD.terrainSize / MASK_CELL) + 2
const MASK_ORIGIN = -(MASK_N * MASK_CELL) / 2
const INV_MASK_CELL = 1 / MASK_CELL
const SITE_MASK = (() => {
  if (N_SITES > 31) throw new Error('airport bit mask holds at most 31 airports')
  const m = new Int32Array(MASK_N * MASK_N)
  for (let k = 0; k < N_SITES; k++) {
    const bx = AIRPORT_SITES[k].box
    const i0 = Math.max(0, Math.floor((bx.minX - MASK_ORIGIN) * INV_MASK_CELL))
    const i1 = Math.min(MASK_N - 1, Math.floor((bx.maxX - MASK_ORIGIN) * INV_MASK_CELL))
    const j0 = Math.max(0, Math.floor((bx.minZ - MASK_ORIGIN) * INV_MASK_CELL))
    const j1 = Math.min(MASK_N - 1, Math.floor((bx.maxZ - MASK_ORIGIN) * INV_MASK_CELL))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) m[j * MASK_N + i] |= 1 << k
  }
  return m
})()

function sitesNear(x: number, z: number): number {
  const i = Math.floor((x - MASK_ORIGIN) * INV_MASK_CELL)
  const j = Math.floor((z - MASK_ORIGIN) * INV_MASK_CELL)
  if (i < 0 || j < 0 || i >= MASK_N || j >= MASK_N) return 0
  return SITE_MASK[j * MASK_N + i]
}
const APP_HALF = APPROACH_HALF_WIDTH + PAD
const APP_END = APPROACH_LENGTH + PAD
const FLAT_GROW = FLAT_MARGIN + PAD

function applyConstraints(x: number, z: number, h: number): number {
  const b = CONSTRAINT_BOX
  if (IS_MAIN_WORLD && x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) {
    // Central field's original approach / departure corridors: flat caps, padded by two cells.
    let d = rectDist(x, z, APPROACH_CORRIDOR) - PAD
    if (d < CORRIDOR_FADE && h > APPROACH_CAP) {
      h = d <= 0 ? APPROACH_CAP : h + (APPROACH_CAP - h) * (1 - smoothstep(0, CORRIDOR_FADE, d))
    }
    d = rectDist(x, z, DEPARTURE_CORRIDOR) - PAD
    if (d < CORRIDOR_FADE && h > DEPARTURE_CAP) {
      h = d <= 0 ? DEPARTURE_CAP : h + (DEPARTURE_CAP - h) * (1 - smoothstep(0, CORRIDOR_FADE, d))
    }

    // Ring course: keep the terrain well below every ring.
    for (let i = 0; i < RING_N; i++) {
      const dx = x - ringX[i]
      const dz = z - ringZ[i]
      const d2 = dx * dx + dz * dz
      if (d2 < RING_OUTER * RING_OUTER && h > ringCap[i]) {
        const w = 1 - smoothstep(RING_INNER, RING_OUTER, Math.sqrt(d2))
        h += (ringCap[i] - h) * w
      }
    }
  }

  const near = sitesNear(x, z)
  if (near === 0) return h

  // Approach surfaces at both ends of every runway: a sloped cap (elevation +
  // 12 m + 3 % of the distance from the threshold) over a padded 1.5 km
  // corridor out to 10 km, faded back to natural terrain.
  for (let i = 0; i < N_SITES; i++) {
    if ((near & (1 << i)) === 0) continue
    const s = AIRPORT_SITES[i]
    const bx = s.box
    if (x < bx.minX || x > bx.maxX || z < bx.minZ || z > bx.maxZ) continue
    for (let k = 0; k < s.runways.length; k++) {
      const r = s.runways[k]
      const ox = x - r.cx
      const oz = z - r.cz
      const along = ox * r.dx + oz * r.dz
      const out = (along < 0 ? -along : along) - r.halfL
      const cap = s.elevation + APPROACH_CARVE_BASE + APPROACH_SLOPE * (out > 0 ? out : 0)
      if (h <= cap) continue
      const across = oz * r.dx - ox * r.dz
      const e = (across < 0 ? -across : across) - APP_HALF
      const f = out - APP_END
      if (e <= 0 && f <= 0) {
        h = cap
        continue
      }
      const ee = e > 0 ? e : 0
      const ff = f > 0 ? f : 0
      if (ee >= APPROACH_FADE || ff >= APPROACH_FADE) continue
      const d = Math.sqrt(ee * ee + ff * ff)
      if (d < APPROACH_FADE) h += (cap - h) * (1 - smoothstep(0, APPROACH_FADE, d))
    }
  }

  // Airport plateaus, applied last: exact over the flat zones plus margin and
  // two grid cells, then a smooth blend (from the nearest zone) to the
  // (capped) natural terrain.
  for (let i = 0; i < N_SITES; i++) {
    if ((near & (1 << i)) === 0) continue
    const s = AIRPORT_SITES[i]
    const bx = s.flatBox
    if (x < bx.minX || x > bx.maxX || z < bx.minZ || z > bx.maxZ) continue
    let dMin = Infinity
    for (let k = 0; k < s.flats.length; k++) {
      const r = s.flats[k]
      const ox = x - r.cx
      const oz = z - r.cz
      const along = ox * r.dx + oz * r.dz
      const across = oz * r.dx - ox * r.dz
      const e = (along < 0 ? -along : along) - r.halfL - FLAT_GROW
      const f = (across < 0 ? -across : across) - r.halfW - FLAT_GROW
      if (e <= 0 && f <= 0) return s.elevation
      const ee = e > 0 ? e : 0
      const ff = f > 0 ? f : 0
      const d = Math.sqrt(ee * ee + ff * ff)
      if (d < dMin) dMin = d
    }
    if (dMin < s.blend) h = s.elevation + (h - s.elevation) * smoothstep(0, s.blend, dMin)
  }
  return h
}

// ---------------------------------------------------------------- the Warzone island

let warGrid: Uint16Array | null = null

/** The baked relief at (x, z): bilinear over the 512 x 512 grid, edge value beyond it (open sea). */
function warGridHeight(x: number, z: number): number {
  if (!warGrid) {
    const bin = atob(WAR_B64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    warGrid = new Uint16Array(bytes.buffer, 0, bytes.byteLength >> 1)
  }
  const n = WAR_SIZE
  const fx = ((x + WAR_SIDE / 2) / WAR_SIDE) * n - 0.5
  const fz = ((z + WAR_SIDE / 2) / WAR_SIDE) * n - 0.5
  const i = Math.max(0, Math.min(n - 2, Math.floor(fx)))
  const j = Math.max(0, Math.min(n - 2, Math.floor(fz)))
  const u = Math.max(0, Math.min(1, fx - i))
  const v = Math.max(0, Math.min(1, fz - j))
  const a = warGrid[j * n + i]
  const b = warGrid[j * n + i + 1]
  const c = warGrid[(j + 1) * n + i]
  const d = warGrid[(j + 1) * n + i + 1]
  const t = (a + (b - a) * u + (c - a + (a - b - c + d) * u) * v) / 65535
  return WAR_LO + t * (WAR_HI - WAR_LO)
}

/** The Warzone island's ground: the baked relief with eroded detail on the slopes (the 156 m grid cannot show features under ~300 m). */
function warHeightAt(x: number, z: number): number {
  let h = warGridHeight(x, z)
  if (h > 4) {
    const t = smoothstep(4, 350, h)
    h += t * (20 * erodedFbm2(x * (1 / 800), z * (1 / 800), 3, S_TILE + 21) + 9 * fbm2(x * (1 / 260), z * (1 / 260), 2, S_ROLL))
  }
  return h
}

// ---------------------------------------------------------------- the dogfight arenas

/** How close to an arena airfield the country is flat (m): flat up to NEAR, back to the natural ground by FAR. */
const ARENA_FLAT_NEAR = 1800
const ARENA_FLAT_FAR = 6500

function countryFlatten(x: number, z: number): number {
  const domination = WORLD_ID === 'domination'
  let d = Infinity
  for (const a of domination ? DOMINATION_AIRPORTS : COUNTRY_AIRPORTS) d = Math.min(d, Math.hypot(x - a.center.x, z - a.center.z))
  // The Domination map keeps a wide level plain round every airbase, so there is room to fly the capture zones low and fast.
  return domination ? smoothstep(4500, 11000, d) : smoothstep(ARENA_FLAT_NEAR, ARENA_FLAT_FAR, d)
}

/** 0 on an airfield, 1 well away from all of them: the mountains keep clear of the runways and their approaches. */
function arenaFlatten(x: number, z: number, airports: readonly { center: { x: number; z: number } }[]): number {
  let d = Infinity
  for (const a of airports) d = Math.min(d, Math.hypot(x - a.center.x, z - a.center.z))
  return smoothstep(ARENA_FLAT_NEAR, ARENA_FLAT_FAR, d)
}

/**
 * The ground of an arena with downloaded scenery, whichever world this page is running (the server measures an arena race's
 * height window with it). The city and the battlefield are level; the mountain maps rise out of a valley floor, level round
 * the airfields.
 */
export function landArenaHeight(world: LandArena, x: number, z: number, airports: readonly { center: { x: number; z: number } }[] = ARENA_FIELDS[world]): number {
  if (world === 'battlefield') return LAND_GROUND_M
  const flat = arenaFlatten(x, z, airports)
  const floor = LAND_GROUND_M + 18 * flat * fbm2(x * (1 / 2600) + 0.7, z * (1 / 2600) + 3.1, 3, S_HILLS)
  // A desert town stands on level sand.
  const relief = flat * (world === 'desert' ? 1 - 0.92 * desertTownAt(x, z) : 1)
  return floor + relief * (stampRelief(world, x, z) + 22 * erodedFbm2(x * (1 / 700), z * (1 / 700), 3, S_TILE + 41))
}

/**
 * The arenas' ground. There is no coast: the land (or the sea) simply goes on, so the edge of the map never shows.
 *   naval    deep open sea everywhere
 *   urban    a flat plain with a gentle swell
 *   country  broad valleys between ridge lines and mountains, flat round the airstrips
 */
function arenaHeightAt(x: number, z: number): number {
  if (WORLD_ID === 'naval') return -180
  // New Delhi: the plain is level (the airport's own height).
  if (WORLD_ID === 'barcelona') return barcelonaHeight(x, z, DELHI_GROUND_M)
  if (IS_CITY_WORLD) return DELHI_GROUND_M
  if (WORLD_ID === 'domsea') {
    // Open sea with a small island under each airbase: level at the airfield, falling away to the sea floor, with a beach on the way.
    let d = Infinity
    for (const a of DOMSEA_AIRPORTS) d = Math.min(d, Math.hypot(x - a.center.x, z - a.center.z))
    return -180 + (DOMSEA_ISLAND_M + 180) * (1 - smoothstep(3300, 6800, d))
  }
  if (WORLD_ID === 'domcity') return URBAN_GROUND_M + 5 * fbm2(x * (1 / 3200) + 4.1, z * (1 / 3200) - 2.7, 3, S_ROLL)
  if (WORLD_ID === 'desert' || WORLD_ID === 'battlefield' || WORLD_ID === 'country' || WORLD_ID === 'snow' || WORLD_ID === 'red') return landArenaHeight(WORLD_ID, x, z, HAS_BASES ? ARENA_BASES[WORLD_ID] : ARENA_FIELDS[WORLD_ID])
  // country: the valley floor, with ridges and peaks rising out of it.
  const floor = 130 + 45 * fbm2(x * (1 / 5200) + 0.7, z * (1 / 5200) + 3.1, 3, S_HILLS)
  const range = smoothstep(-0.25, 0.35, fbm2(x * (1 / 15000) + 9.2, z * (1 / 15000) - 4.4, 2, S_HILLS + 5))
  const ridge = ridgedGrad2(x * (1 / 6500) + 3.3, z * (1 / 6500) - 1.9, 4, S_TILE + 31)
  // The Domination map's hills are lower and rounder than the Countryside's mountains.
  const peaks = (WORLD_ID === 'domination' ? 650 : 1500) * Math.pow(ridge, 1.7) * range
  const foothills = 220 * (0.5 + 0.5 * fbm2(x * (1 / 3000) - 6, z * (1 / 3000) + 8, 4, S_HILLS + 9)) * (0.35 + 0.65 * range)
  const rough = 40 * erodedFbm2(x * (1 / 1100), z * (1 / 1100), 3, S_TILE + 41)
  return floor + (peaks + foothills + rough) * countryFlatten(x, z)
}

// ---------------------------------------------------------------- height

/**
 * Terrain before the airport, corridor and ring constraints (m, seabed
 * negative). Used to choose airport sites and to check them in tests.
 */
/** The airports' positions, for the flat country round them (the Warzone island has its own relief and uses none of this). */
const FLAT_CENTRES = AIRPORTS.filter((a) => a.class !== 'carrier' && a.class !== 'seaport' && a.id !== HOME_AIRPORT_ID).map((a) => ({ x: a.center.x, z: a.center.z }))
const FLAT_NEAR = 2800
const FLAT_FAR = 9500
/** The centres bucketed by FLAT_FAR-sized cells (each in its own and the eight neighbouring cells), so a height query only looks at the few airports near it. */
const FLAT_CELLS = (() => {
  const m = new Map<number, { x: number; z: number }[]>()
  for (const c of FLAT_CENTRES) {
    const ix = Math.floor(c.x / FLAT_FAR)
    const iz = Math.floor(c.z / FLAT_FAR)
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        const key = (ix + a) * 4096 + (iz + b)
        const list = m.get(key)
        if (list) list.push(c)
        else m.set(key, [c])
      }
    }
  }
  return m
})()

/** 0.12 right at an airport, rising to 1 at FLAT_FAR: how much of the hills and rolling ground is left. */
function airportFlatten(x: number, z: number): number {
  const near = FLAT_CELLS.get(Math.floor(x / FLAT_FAR) * 4096 + Math.floor(z / FLAT_FAR))
  if (!near) return 1
  let d2 = FLAT_FAR * FLAT_FAR
  for (let i = 0; i < near.length; i++) {
    const dx = x - near[i].x
    const dz = z - near[i].z
    const q = dx * dx + dz * dz
    if (q < d2) d2 = q
  }
  if (d2 >= FLAT_FAR * FLAT_FAR) return 1
  return 0.12 + 0.88 * smoothstep(FLAT_NEAR, FLAT_FAR, Math.sqrt(d2))
}

export function baseHeightAt(x: number, z: number): number {
  if (IS_WAR_WORLD) return warHeightAt(x, z)
  if (!IS_MAIN_WORLD) return arenaHeightAt(x, z)
  const cMain = mainCoast(x, z)
  const cIsle = isletCoast(x, z)
  let h: number

  if (cMain >= 0) {
    // ---- main island land
    const r = Math.sqrt(x * x + z * z)
    // Low country around the airport, rising inland.
    const basin = 0.22 + 0.78 * smoothstep(1500, 9000, Math.sqrt(x * x + z * z * 0.6))
    const beach = 2.4 * smoothstep(0, 260, cMain)
    const base = 26 * smoothstep(200, 7000, cMain)
    const hv = fbm2(x * (1 / 4300) + 0.5, z * (1 / 4300) + 0.25, 5, S_HILLS)
    const hillAmp = 150 * smoothstep(250, 5000, cMain)
    const hb = 0.42 + hv * 1.25
    // Soft floor (no crease where the hills flatten out).
    const hills = hillAmp * 0.5 * (hb + Math.sqrt(hb * hb + 0.01))
    const roll = 14 * smoothstep(150, 1500, cMain) * fbm2(x * (1 / 1300), z * (1 / 1300), 2, S_ROLL)
    // Wide flat country round every airport: the hills and rolling ground fade out within a few kilometres of a field.
    h = beach + basin * (base + (hills + roll) * airportFlatten(x, z))

    const mask = rangeMask(x, z) * smoothstep(600, 6000, cMain) * smoothstep(4500, 11000, r)
    if (mask > 0.002) h += mountainRelief(x, z, mask)
    // The baked mountain tile: its relief, with a little eroded detail on top (shortest wavelength ~200 m, above the 30 m grid's reach).
    const tw = tileWeight(x, z) * smoothstep(800, 5000, cMain)
    if (tw > 0) {
      const t = tileRelief01(x, z)
      const e = erodedFbm2(x * (1 / 1500), z * (1 / 1500), 4, S_TILE)
      const ridge = ridgedGrad2(x * (1 / 900), z * (1 / 900), 3, S_TILE + 3)
      h += tw * (TILE.amplitude * Math.pow(t, 1.35) + 70 * t * e + 55 * t * ridge)
    }
    // The baked river valley: braided channels cut into low country, with a little eroded detail on its slopes.
    const vw = valleyWeight(x, z) * smoothstep(800, 5000, cMain)
    if (vw > 0) {
      const t = valleyRelief01(x, z)
      const e = erodedFbm2(x * (1 / 900), z * (1 / 900), 3, S_TILE + 11)
      h += vw * (VALLEY.amplitude * Math.pow(t, 1.15) + 26 * t * e)
    }
    h = carveLakes(x, z, h)
  } else {
    // ---- sea: shelf, then deep water
    h = -150 * (1 - Math.exp(cMain * (1 / 2200)))
  }

  // Small islands rise out of the sea floor.
  if (cIsle > -2000) {
    const hi = cIsle >= 0 ? 2.2 * smoothstep(0, 180, cIsle) + isletHeight : -150 * (1 - Math.exp(cIsle * (1 / 900)))
    if (hi > h) h = hi
  }

  if (h > -2) h = carveRivers(x, z, h)
  return h
}

/** Natural terrain height (m) with the seabed kept negative: the physics and render ground. */
export function naturalHeightAt(x: number, z: number): number {
  return applyConstraints(x, z, baseHeightAt(x, z))
}

/** Forest cover 0..1 (clumped woods); shared by tree placement and the ground shader. */
export function forestAt(x: number, z: number): number {
  const n = fbm2(x * (1 / 2400) + 7.1, z * (1 / 2400) - 3.3, 4, S_FOREST)
  const f = smoothstep(-0.08, 0.22, n)
  // The arenas: no woods in the city or at sea; woods on the country's lower slopes, bare rock above them.
  if (WORLD_ID === 'country' || WORLD_ID === 'snow') return stampWoods(WORLD_ID, x, z)
  if (WORLD_ID === 'naval' || WORLD_ID === 'domsea' || WORLD_ID === 'domcity' || WORLD_ID === 'red' || WORLD_ID === 'battlefield' || IS_CITY_WORLD) return 0
  if (WORLD_ID === 'domination') {
    const h = arenaHeightAt(x, z)
    return f * smoothstep(60, 220, h) * (1 - smoothstep(900, 1300, h))
  }
  // The Warzone island: jungle on the lower slopes, bare rock above the tree line.
  if (IS_WAR_WORLD) {
    const h = warGridHeight(x, z)
    return f * smoothstep(8, 60, h) * (1 - smoothstep(700, 1100, h))
  }
  // Inside the mountain tile the forest follows its own map: woods in the valleys, bare rock and snow up high.
  const tw = tileWeight(x, z)
  if (tw > 0) return f + (tileForest(x, z) - f) * tw
  // The river valley: woods on its slopes, open ground and gravel on the river beds.
  const vw = valleyWeight(x, z)
  return vw > 0 ? f + (valleyForest(x, z) - f) * vw : f
}

/** Dryness 0..1 (dry grass patches); shared by the ground shader and tree types. */
export function drynessAt(x: number, z: number): number {
  const n = fbm2(x * (1 / 6000) - 2.2, z * (1 / 6000) + 5.4, 3, S_MOIST)
  return smoothstep(-0.25, 0.35, n)
}

