/**
 * The three dogfight arenas: separate worlds (see worldId.ts), each a field of its own with no coast or island edge. Their airfields,
 * the carrier group and the city layouts live here so that the terrain, the scenery and the menus all read the same numbers.
 */

import type { AirportDef } from './airports'
import type { CitySite } from './city'

/** Where the arenas' action is: they are all centred on the origin. */
export const ARENA_RADIUS_M = 22_000

/** The height of the urban arena's ground (m): a flat plain with a little swell. */
export const URBAN_GROUND_M = 22

export const URBAN_AIRPORTS: readonly AirportDef[] = [
  {
    id: 'metro',
    code: 'FUMI',
    name: 'Metro International',
    class: 'international',
    center: { x: 0, z: 2600 },
    elevation: URBAN_GROUND_M,
    runways: [
      { headingDeg: 0, length: 3200, width: 45 },
      { headingDeg: 0, length: 2800, width: 45, along: 0, across: -300 },
    ],
  },
  {
    id: 'harbourside',
    code: 'FUHS',
    name: 'Harbourside Field',
    class: 'short',
    center: { x: -9000, z: -7000 },
    elevation: URBAN_GROUND_M,
    runways: [{ headingDeg: 90, length: 1900, width: 30 }],
  },
]

export const COUNTRY_AIRPORTS: readonly AirportDef[] = [
  {
    id: 'highland',
    code: 'FCHL',
    name: 'Highland Valley Strip',
    class: 'short',
    center: { x: 0, z: 0 },
    elevation: 140,
    runways: [{ headingDeg: 0, length: 2100, width: 30 }],
  },
  {
    id: 'ridgetop',
    code: 'FCRT',
    name: 'Ridgetop Airstrip',
    class: 'short',
    center: { x: 9000, z: -6500 },
    elevation: 140,
    runways: [{ headingDeg: 90, length: 1800, width: 30 }],
  },
]

/** The Domination maps' ground height at their airfields (m): the terrain is levelled to it round each of them. */
export const DOMINATION_GROUND_M = 140
/** The sea map's islands are low and flat, like Central (m above the sea). */
export const DOMSEA_ISLAND_M = 12

const mil = (id: string, code: string, name: string, x: number, z: number, elevation: number, headingDeg: number, length: number): AirportDef => ({
  id,
  code,
  name,
  class: 'military',
  center: { x, z },
  elevation,
  runways: [{ headingDeg, length, width: 45 }],
})

/** Where the three airbases of every Domination map stand (two near a team's base, one between): the same on all three maps. */
const SITE_SPOTS = [
  { x: -8500, z: -4500, heading: 0 },
  { x: 0, z: 3200, heading: 90 },
  { x: 8500, z: -4500, heading: 0 },
] as const

/**
 * Domination, land map: rolling country with two military bases, where the red and the blue team spawn, and three airbases between them
 * that the teams fight to hold. The sites near each base are close to it; the third lies between the two.
 */
export const DOMINATION_AIRPORTS: readonly AirportDef[] = [
  mil('redwing', 'FDRW', 'Redwing Air Base', -15000, 0, DOMINATION_GROUND_M, 90, 3200),
  mil('bluecrest', 'FDBC', 'Bluecrest Air Base', 15000, 0, DOMINATION_GROUND_M, 270, 3200),
  mil('alder', 'FDAL', 'Alder Airbase', SITE_SPOTS[0].x, SITE_SPOTS[0].z, DOMINATION_GROUND_M, SITE_SPOTS[0].heading, 2600),
  mil('midway', 'FDMW', 'Midway Airbase', SITE_SPOTS[1].x, SITE_SPOTS[1].z, DOMINATION_GROUND_M, SITE_SPOTS[1].heading, 2600),
  mil('cobalt', 'FDCB', 'Cobalt Airbase', SITE_SPOTS[2].x, SITE_SPOTS[2].z, DOMINATION_GROUND_M, SITE_SPOTS[2].heading, 2600),
]

/** Domination, sea map: open sea, a carrier for each team to launch from, and the three airbases on small islands. (The carriers are in carrier.ts.) */
export const DOMSEA_AIRPORTS: readonly AirportDef[] = [
  mil('isle-alpha', 'FSIA', 'Alpha Island Airbase', SITE_SPOTS[0].x, SITE_SPOTS[0].z, DOMSEA_ISLAND_M, SITE_SPOTS[0].heading, 2600),
  mil('isle-bravo', 'FSIB', 'Bravo Island Airbase', SITE_SPOTS[1].x, SITE_SPOTS[1].z, DOMSEA_ISLAND_M, SITE_SPOTS[1].heading, 2600),
  mil('isle-charlie', 'FSIC', 'Charlie Island Airbase', SITE_SPOTS[2].x, SITE_SPOTS[2].z, DOMSEA_ISLAND_M, SITE_SPOTS[2].heading, 2600),
]

/** Domination, city map: a flat plain covered in towers and blocks, with the two bases and the three airbases set into it. */
export const DOMCITY_AIRPORTS: readonly AirportDef[] = [
  mil('redmont', 'FKRM', 'Redmont Air Base', -15000, 0, URBAN_GROUND_M, 90, 3200),
  mil('bluemont', 'FKBM', 'Bluemont Air Base', 15000, 0, URBAN_GROUND_M, 270, 3200),
  mil('skyline', 'FKSL', 'Skyline Airbase', SITE_SPOTS[0].x, SITE_SPOTS[0].z, URBAN_GROUND_M, SITE_SPOTS[0].heading, 2600),
  mil('downtown', 'FKDT', 'Downtown Airbase', SITE_SPOTS[1].x, SITE_SPOTS[1].z, URBAN_GROUND_M, SITE_SPOTS[1].heading, 2600),
  mil('uptown', 'FKUT', 'Uptown Airbase', SITE_SPOTS[2].x, SITE_SPOTS[2].z, URBAN_GROUND_M, SITE_SPOTS[2].heading, 2600),
]

/**
 * The city map's cities: a grid of them over the whole play zone (and a little beyond it), none on an airfield, so wherever a pilot looks
 * there are towers and blocks and the horizon is never empty.
 */
export const DOMCITY_CITIES: readonly CitySite[] = (() => {
  const out: CitySite[] = []
  const step = 4200
  let n = 0
  for (let gx = -26000; gx <= 26000; gx += step) {
    for (let gz = -26000; gz <= 26000; gz += step) {
      n++
      // A little jitter, so the grid does not look like one.
      const x = gx + ((n * 7919) % 600) - 300
      const z = gz + ((n * 104729) % 600) - 300
      if (DOMCITY_AIRPORTS.some((a) => Math.hypot(x - a.center.x, z - a.center.z) < 4500)) continue
      out.push({ x, z, yaw: ((n * 37) % 100) / 100, blocks: 19, pitch: 150, lot: 118, tall: 1.2 + ((n * 13) % 8) / 10 })
    }
  }
  return out
})()

/** The urban arena's cities: one huge city round the airport, and more beyond it, so the horizon is never empty. */
export const URBAN_CITIES: readonly CitySite[] = [
  { x: 0, z: -2200, yaw: 0.05, blocks: 27, pitch: 150, lot: 118, tall: 1.9 },
  { x: -13000, z: -2000, yaw: 0.3, blocks: 17, pitch: 150, lot: 118, tall: 1.6 },
  { x: 14000, z: -3000, yaw: 0.15, blocks: 17, pitch: 150, lot: 118, tall: 1.6 },
  { x: 2000, z: -16000, yaw: 0.4, blocks: 17, pitch: 150, lot: 118, tall: 1.5 },
  { x: -2000, z: 17000, yaw: 0.2, blocks: 17, pitch: 150, lot: 118, tall: 1.5 },
  { x: 9500, z: 9500, yaw: 0.5, blocks: 15, pitch: 150, lot: 118, tall: 1.4 },
  { x: -10500, z: 10500, yaw: 0.1, blocks: 15, pitch: 150, lot: 118, tall: 1.4 },
  { x: 10500, z: -12500, yaw: 0.35, blocks: 15, pitch: 150, lot: 118, tall: 1.4 },
  { x: -20000, z: 9000, yaw: 0.25, blocks: 15, pitch: 150, lot: 118, tall: 1.3 },
  { x: 22000, z: 8000, yaw: 0.45, blocks: 15, pitch: 150, lot: 118, tall: 1.3 },
  { x: 20000, z: -22000, yaw: 0.05, blocks: 15, pitch: 150, lot: 118, tall: 1.3 },
  { x: -21000, z: -16000, yaw: 0.6, blocks: 15, pitch: 150, lot: 118, tall: 1.3 },
]
