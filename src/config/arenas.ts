/**
 * The three dogfight arenas: separate worlds (see worldId.ts), each a field of its own with no coast or island edge. Their airfields,
 * the carrier group and the city layouts live here so that the terrain, the scenery and the menus all read the same numbers.
 */

import type { AirportDef } from './airports'
import type { CitySite } from './city'

/** Where the arenas' action is: they are all centred on the origin. */
export const ARENA_RADIUS_M = 22_000

/** The height of the city Domination map's ground (m): a flat plain with a little swell. */
export const URBAN_GROUND_M = 22

/** The height of the mountain arenas' valley floors and the battlefield's plain (m). */
export const LAND_GROUND_M = 140
export const DESERT_AIRPORTS: readonly AirportDef[] = [
  {
    id: 'palmyra',
    code: 'FDPA',
    name: 'Palmyra International',
    class: 'international',
    center: { x: 0, z: 2600 },
    elevation: LAND_GROUND_M,
    runways: [
      { headingDeg: 0, length: 3200, width: 45 },
      { headingDeg: 0, length: 2800, width: 45, along: 0, across: -300 },
    ],
  },
  {
    id: 'deirzor',
    code: 'FDDZ',
    name: 'Deir ez-Zor Strip',
    class: 'short',
    center: { x: -9000, z: -7000 },
    elevation: LAND_GROUND_M,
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

const strip = (id: string, code: string, name: string, x: number, z: number, headingDeg: number, length: number): AirportDef => ({ id, code, name, class: 'short', center: { x, z }, elevation: LAND_GROUND_M, runways: [{ headingDeg, length, width: 30 }] })

export const SNOW_AIRPORTS: readonly AirportDef[] = [strip('frostvale', 'FCFV', 'Frostvale Strip', 0, 0, 0, 2400), strip('glacier', 'FCGL', 'Glacier Airstrip', 9000, -6500, 90, 2000)]
export const RED_AIRPORTS: readonly AirportDef[] = [strip('redrock', 'FCRR', 'Redrock Strip', 0, 0, 0, 2400), strip('mesa', 'FCMS', 'Mesa Airstrip', 9000, -6500, 90, 2000)]
export const BATTLE_AIRPORTS: readonly AirportDef[] = [strip('frontline', 'FCFL', 'Frontline Field', 0, 0, 0, 2400), strip('outpost', 'FCOP', 'Outpost Strip', -9000, -7000, 90, 2000)]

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

/** Domination on an arena: the two team bases and three airbases of the Domination maps, on that arena's level ground. */
const basesAt = (ground: number): readonly AirportDef[] => DOMINATION_AIRPORTS.map((a) => ({ ...a, elevation: ground }))
export const ARENA_BASES = {
  desert: basesAt(LAND_GROUND_M),
  country: basesAt(LAND_GROUND_M),
  battlefield: basesAt(LAND_GROUND_M),
  snow: basesAt(LAND_GROUND_M),
  red: basesAt(LAND_GROUND_M),
}
/** Every arena airfield, whatever world is loaded: the server checks a race's runway against these. */
export const ARENA_FIELDS = { desert: DESERT_AIRPORTS, country: COUNTRY_AIRPORTS, snow: SNOW_AIRPORTS, red: RED_AIRPORTS, battlefield: BATTLE_AIRPORTS }
export type LandArena = keyof typeof ARENA_FIELDS
export const arenaOfAirport = (id: string): LandArena | undefined => (Object.keys(ARENA_FIELDS) as LandArena[]).find((w) => ARENA_FIELDS[w].some((a) => a.id === id))
