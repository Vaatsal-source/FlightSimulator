/**
 * Every airport in the world. Shared contract, owned by the orchestrator.
 * The terrain module may adjust `center` and `elevation` so each site sits on
 * suitable ground (and must report it); nothing else edits this data.
 *
 * World frame: +X east, +Z south, heading 0 = north (-Z), 90 = east (+X).
 * Each airport has a primary runway, `runways[0]`, centred on `center`; its
 * taxiway, apron and buildings are laid out along it. The other runways are
 * either parallel to it (designated L / R) or cross it at right angles, and
 * are placed by an offset in the primary runway's frame. `headingDeg` is the
 * direction of the lower-numbered runway end (e.g. 90 for runway 09/27).
 */

export type AirportClass = 'international' | 'regional' | 'short' | 'military' | 'carrier' | 'seaport'

export interface RunwayDef {
  /** Direction of travel when using the lower-numbered end, 0..180 (deg). */
  headingDeg: number
  length: number
  width: number
  /**
   * Centre offset from the airport centre (m) in the primary runway's frame:
   * along its heading and across to its right. Absent (0) for the primary.
   */
  along?: number
  across?: number
}

export interface AirportDef {
  id: string
  /** Fictional four-letter code shown on the HUD and map. */
  code: string
  name: string
  class: AirportClass
  /** Primary runway centre, world x/z (m). */
  center: { x: number; z: number }
  /** Flattened field elevation (m above sea level). */
  elevation: number
  /** Primary runway first; secondary runways parallel to it or crossing it at 90 degrees. */
  runways: readonly RunwayDef[]
  /** Seaports only: where the dock meets the shore (world x/z). */
  dock?: { x: number; z: number }
}

export const AIRPORT_CLASS_LABEL: Record<AirportClass, string> = {
  international: 'International',
  regional: 'Regional',
  short: 'Short field',
  military: 'Air base',
  carrier: 'Aircraft carrier',
  seaport: 'Seaport',
}

import { CARRIER_DECK, CARRIER_SHIPS } from './carrier'
import { COUNTRY_AIRPORTS, DOMCITY_AIRPORTS, DOMINATION_AIRPORTS, DOMSEA_AIRPORTS, DESERT_AIRPORTS, SNOW_AIRPORTS, RED_AIRPORTS, BATTLE_AIRPORTS, ARENA_BASES, ARENA_FIELDS } from './arenas'
import { HAS_BASES, WORLD_ID } from './worldId'
import { CITY_AIRPORT_CODE, CITY_AIRPORT_ID, CITY_AIRPORT_NAME } from './cityWorld'
import { DELHI_GROUND_M, VIDP_CENTER, VIDP_RUNWAYS } from './cityAirport'

/** The original airport; spawns, challenges and the ring course default to it. */
export const HOME_AIRPORT_ID: string = HAS_BASES ? 'redwing' : { main: 'central', war: 'ironcrest', desert: 'palmyra', country: 'highland', naval: 'arena-carrier', domination: 'redwing', domsea: 'domsea-red', domcity: 'redmont', delhi: 'vidp', barcelona: 'lebl', snow: 'frostvale', red: 'redrock', battlefield: 'frontline' }[WORLD_ID]

/** The Warzone island's airfields, on the flattest ground of the baked relief (found by scripts probing the height grid). */
const WAR_AIRPORTS: readonly AirportDef[] = [
  { id: 'ironcrest', code: 'FWIC', name: 'Ironcrest Air Base', class: 'military', center: { x: 21500, z: 3500 }, elevation: 9, runways: [{ headingDeg: 0, length: 2800, width: 45 }, { headingDeg: 0, length: 2200, width: 45, along: 0, across: -380 }] },
  { id: 'sandhaven', code: 'FWSH', name: 'Sandhaven Naval Station', class: 'military', center: { x: -20500, z: 7000 }, elevation: 4, runways: [{ headingDeg: 135, length: 2600, width: 45 }] },
  { id: 'southcape', code: 'FWSC', name: 'Southcape Outpost', class: 'short', center: { x: -4000, z: 17000 }, elevation: 12, runways: [{ headingDeg: 90, length: 1800, width: 30 }] },
  { id: 'highridge', code: 'FWHR', name: 'Highridge Strip', class: 'short', center: { x: 15000, z: -16500 }, elevation: 102, runways: [{ headingDeg: 90, length: 1700, width: 30 }] },
]

export const MAIN_AIRPORTS: readonly AirportDef[] = [
  {
    id: 'central',
    code: 'FSCF',
    name: 'Central Field',
    class: 'short',
    center: { x: 0, z: 0 },
    elevation: 12,
    runways: [
      { headingDeg: 0, length: 1600, width: 30 },
      { headingDeg: 90, length: 900, width: 23, along: 480, across: 0 },
    ],
  },
  {
    id: 'harbor',
    code: 'FSHI',
    name: 'Harbor International',
    class: 'international',
    center: { x: -47250, z: 16500 },
    elevation: 40,
    runways: [
      { headingDeg: 90, length: 3800, width: 60 },
      { headingDeg: 90, length: 3250, width: 45, along: 0, across: -260 },
      { headingDeg: 90, length: 3100, width: 45, along: 0, across: -520 },
      { headingDeg: 90, length: 2950, width: 45, along: 0, across: -780 },
      { headingDeg: 90, length: 2800, width: 45, along: 0, across: -1040 },
    ],
  },
  {
    id: 'northbay',
    code: 'FSNB',
    name: 'North Bay International',
    class: 'international',
    center: { x: 12000, z: -54500 },
    elevation: 38,
    runways: [
      { headingDeg: 90, length: 3600, width: 60 },
      { headingDeg: 90, length: 3050, width: 45, along: 0, across: -260 },
      { headingDeg: 90, length: 2900, width: 45, along: 0, across: -520 },
      { headingDeg: 90, length: 2750, width: 45, along: 0, across: -780 },
      { headingDeg: 90, length: 2600, width: 45, along: 0, across: -1040 },
    ],
  },
  {
    id: 'ridgeback',
    code: 'FSRB',
    name: 'Ridgeback International',
    class: 'international',
    center: { x: 44250, z: 750 },
    elevation: 29,
    runways: [
      { headingDeg: 90, length: 2800, width: 60 },
      { headingDeg: 90, length: 2400, width: 45, along: 0, across: -260 },
      { headingDeg: 90, length: 2400, width: 45, along: 0, across: -520 },
      { headingDeg: 90, length: 2400, width: 45, along: 0, across: -780 },
    ],
  },
  {
    id: 'westport',
    code: 'FSWP',
    name: 'Westport',
    class: 'international',
    center: { x: -53250, z: -2500 },
    elevation: 31,
    runways: [
      { headingDeg: 0, length: 2900, width: 60 },
      { headingDeg: 0, length: 2400, width: 45, along: 0, across: -260 },
      { headingDeg: 0, length: 2400, width: 45, along: 0, across: -520 },
      { headingDeg: 0, length: 2400, width: 45, along: 0, across: -780 },
    ],
  },
  {
    id: 'southgate',
    code: 'FSSG',
    name: 'Southgate',
    class: 'international',
    center: { x: -10500, z: 45000 },
    elevation: 29,
    runways: [
      { headingDeg: 90, length: 2900, width: 60 },
      { headingDeg: 90, length: 2400, width: 45, along: 0, across: -260 },
      { headingDeg: 90, length: 2400, width: 45, along: 0, across: -520 },
      { headingDeg: 90, length: 2400, width: 45, along: 0, across: -780 },
    ],
  },
  {
    id: 'eastshore',
    code: 'FSES',
    name: 'Eastshore Military Airbase',
    class: 'military',
    center: { x: 48000, z: 16000 },
    elevation: 38,
    runways: [
      { headingDeg: 0, length: 2200, width: 45 },
      { headingDeg: 90, length: 1600, width: 30, along: -750, across: 0 },
    ],
  },
  {
    id: 'pineridge',
    code: 'FSPR',
    name: 'Pine Ridge',
    class: 'short',
    center: { x: -5500, z: -45750 },
    elevation: 28,
    runways: [
      { headingDeg: 0, length: 1600, width: 30 },
      { headingDeg: 90, length: 900, width: 23, along: -480, across: 0 },
    ],
  },
  {
    id: 'gull',
    code: 'FSGI',
    name: 'Gull Island',
    class: 'short',
    center: { x: -89000, z: -87500 },
    elevation: 35,
    runways: [
      { headingDeg: 0, length: 1600, width: 30 },
      { headingDeg: 90, length: 900, width: 23, along: 480, across: 0 },
    ],
  },
  {
    id: 'cedar',
    code: 'FSCV',
    name: 'Cedar Valley',
    class: 'short',
    center: { x: -50000, z: -25500 },
    elevation: 40,
    runways: [
      { headingDeg: 0, length: 1600, width: 30 },
      { headingDeg: 90, length: 900, width: 23, along: 480, across: 0 },
    ],
  },
  {
    id: 'tradewind',
    code: 'FSTW',
    name: 'Tradewind International',
    class: 'international',
    center: { x: -127500, z: 17500 },
    elevation: 48,
    runways: [
      { headingDeg: 90, length: 3600, width: 60 },
      { headingDeg: 90, length: 3050, width: 45, along: 0, across: -260 },
      { headingDeg: 90, length: 2900, width: 45, along: 0, across: -520 },
      { headingDeg: 90, length: 2750, width: 45, along: 0, across: -780 },
    ],
  },
  {
    id: 'coralcay',
    code: 'FSCC',
    name: 'Coral Cay Military Airbase',
    class: 'military',
    center: { x: 107500, z: -87500 },
    elevation: 37,
    runways: [
      { headingDeg: 0, length: 2200, width: 45 },
      { headingDeg: 90, length: 1600, width: 30, along: -600, across: 0 },
    ],
  },
  {
    id: 'easternisle',
    code: 'FSEI',
    name: 'Eastern Isle Military Airbase',
    class: 'military',
    center: { x: 87500, z: 80000 },
    elevation: 42,
    runways: [
      { headingDeg: 0, length: 2400, width: 45 },
      { headingDeg: 90, length: 1800, width: 30, along: -700, across: 0 },
    ],
  },
  {
    id: 'southwestisle',
    code: 'FSWI',
    name: 'Southwest Isle Military Airbase',
    class: 'military',
    center: { x: -91000, z: 72500 },
    elevation: 38,
    runways: [
      { headingDeg: 90, length: 2200, width: 45 },
      { headingDeg: 0, length: 1600, width: 30, along: -500, across: 0 },
    ],
  },
  {
    id: 'northcape',
    code: 'FSNC',
    name: 'North Cape Airfield',
    class: 'short',
    center: { x: 0, z: -127500 },
    elevation: 31,
    runways: [
      { headingDeg: 90, length: 1700, width: 30 },
      { headingDeg: 0, length: 900, width: 23, along: 480, across: 0 },
    ],
  },
  {
    id: 'capehaven',
    code: 'FSCH',
    name: 'Cape Haven International',
    class: 'international',
    center: { x: -39000, z: -40250 },
    elevation: 30,
    runways: [
      { headingDeg: 90, length: 3600, width: 60 },
      { headingDeg: 90, length: 3050, width: 45, along: 0, across: -260 },
      { headingDeg: 90, length: 2900, width: 45, along: 0, across: -520 },
      { headingDeg: 90, length: 2750, width: 45, along: 0, across: -780 },
      { headingDeg: 90, length: 2600, width: 45, along: 0, across: -1040 },
    ],
  },
  {
    id: 'highfield',
    code: 'FSHF',
    name: 'Highfield Military Airbase',
    class: 'military',
    center: { x: 29500, z: 5250 },
    elevation: 38,
    runways: [
      { headingDeg: 0, length: 2600, width: 45 },
      { headingDeg: 90, length: 2000, width: 45, along: 800, across: 0 },
    ],
  },
  {
    id: 'eastgate',
    code: 'FSEG',
    name: 'Eastgate Military Airbase',
    class: 'military',
    center: { x: 50250, z: -24500 },
    elevation: 30,
    runways: [
      { headingDeg: 90, length: 2600, width: 45 },
      { headingDeg: 0, length: 2000, width: 45, along: 800, across: 0 },
    ],
  },
  {
    id: 'bluewater',
    code: 'FSBW',
    name: 'Bluewater International',
    class: 'international',
    center: { x: 7000, z: 49500 },
    elevation: 38,
    runways: [
      { headingDeg: 0, length: 3600, width: 60 },
      { headingDeg: 0, length: 3050, width: 45, along: 0, across: -260 },
      { headingDeg: 0, length: 2900, width: 45, along: 0, across: -520 },
      { headingDeg: 0, length: 2750, width: 45, along: 0, across: -780 },
      { headingDeg: 0, length: 2600, width: 45, along: 0, across: -1040 },
    ],
  },
  {
    id: 'greenfields',
    code: 'FSGF',
    name: 'Greenfields International',
    class: 'international',
    center: { x: -26250, z: 49500 },
    elevation: 38,
    runways: [
      { headingDeg: 0, length: 3200, width: 60 },
      { headingDeg: 0, length: 2650, width: 45, along: 0, across: -260 },
      { headingDeg: 0, length: 2500, width: 45, along: 0, across: -520 },
      { headingDeg: 0, length: 2400, width: 45, along: 0, across: -780 },
    ],
  },
  {
    id: 'summitridge',
    code: 'FSSM',
    name: 'Summit Ridge International',
    class: 'international',
    center: { x: -32250, z: 15750 },
    elevation: 39,
    runways: [
      { headingDeg: 90, length: 3000, width: 60 },
      { headingDeg: 90, length: 2450, width: 45, along: 0, across: -260 },
      { headingDeg: 90, length: 2400, width: 45, along: 0, across: -520 },
      { headingDeg: 90, length: 2400, width: 45, along: 0, across: -780 },
    ],
  },
  {
    id: 'midland',
    code: 'FSML',
    name: 'Midland International',
    class: 'international',
    center: { x: 15250, z: 25750 },
    elevation: 37,
    runways: [
      { headingDeg: 0, length: 3000, width: 60 },
      { headingDeg: 0, length: 2450, width: 45, along: 0, across: -260 },
      { headingDeg: 0, length: 2400, width: 45, along: 0, across: -520 },
      { headingDeg: 0, length: 2400, width: 45, along: 0, across: -780 },
    ],
  },
  {
    id: 'timberline',
    code: 'FSTL',
    name: 'Timberline',
    class: 'short',
    center: { x: -4000, z: -28750 },
    elevation: 33,
    runways: [
      { headingDeg: 90, length: 1600, width: 30 },
      { headingDeg: 0, length: 900, width: 23, along: 480, across: 0 },
    ],
  },
  {
    id: 'lakeside',
    code: 'FSLS',
    name: 'Lakeside International',
    class: 'international',
    center: { x: -11250, z: 27750 },
    elevation: 31,
    runways: [
      { headingDeg: 0, length: 3200, width: 60 },
      { headingDeg: 0, length: 2650, width: 45, along: 0, across: -260 },
      { headingDeg: 0, length: 2500, width: 45, along: 0, across: -520 },
      { headingDeg: 0, length: 2400, width: 45, along: 0, across: -780 },
    ],
  },
  {
    id: 'seaport-saltmarsh',
    code: 'FSPA',
    name: 'Saltmarsh Seaport',
    class: 'seaport',
    center: { x: 58800, z: 33950 },
    elevation: 0,
    dock: { x: 58200, z: 33600 },
    runways: [{ headingDeg: 30, length: 1400, width: 120 }],
  },
  {
    id: 'seaport-southbay',
    code: 'FSPB',
    name: 'Southbay Seaport',
    class: 'seaport',
    center: { x: 0, z: 79600 },
    elevation: 0,
    dock: { x: 0, z: 78900 },
    runways: [{ headingDeg: 90, length: 1400, width: 120 }],
  },
  {
    id: 'seaport-westreach',
    code: 'FSPC',
    name: 'Westreach Seaport',
    class: 'seaport',
    center: { x: -56800, z: 32800 },
    elevation: 0,
    dock: { x: -56200, z: 32450 },
    runways: [{ headingDeg: 150, length: 1400, width: 120 }],
  },
  {
    id: 'seaport-capesail',
    code: 'FSPD',
    name: 'Cape Sail Seaport',
    class: 'seaport',
    center: { x: -64800, z: 0 },
    elevation: 0,
    dock: { x: -64100, z: 0 },
    runways: [{ headingDeg: 0, length: 1400, width: 120 }],
  },
  {
    id: 'seaport-northwind',
    code: 'FSPE',
    name: 'Northwind Seaport',
    class: 'seaport',
    center: { x: -32150, z: -55700 },
    elevation: 0,
    dock: { x: -31800, z: -55100 },
    runways: [{ headingDeg: 60, length: 1400, width: 120 }],
  },
  {
    id: 'seaport-eastmouth',
    code: 'FSPF',
    name: 'Eastmouth Seaport',
    class: 'seaport',
    center: { x: 31200, z: -54050 },
    elevation: 0,
    dock: { x: 30850, z: -53450 },
    runways: [{ headingDeg: 120, length: 1400, width: 120 }],
  },
]

const CARRIER_AIRPORTS: readonly AirportDef[] = CARRIER_SHIPS.map(
    (c): AirportDef => ({
      id: c.id,
      code: c.code,
      name: c.name,
      class: 'carrier',
      center: { x: c.deckCenter.x, z: c.deckCenter.z },
      elevation: CARRIER_DECK.height,
      runways: [{ headingDeg: c.headingDeg, length: CARRIER_DECK.length, width: CARRIER_DECK.width }],
    }),
  )

/** Runways are drawn and flown this much wider than the plain numbers above (a broad, forgiving strip); ships and seaports keep theirs. */
// The runways of the real city airport are drawn wider (a real runway is 60 m, but beside an A380 even that looks thin from the air).
const RUNWAY_WIDEN = WORLD_ID === 'delhi' ? 1.9 : WORLD_ID === 'barcelona' ? 1.15 : 1.35
const widen = (a: AirportDef): AirportDef => (a.class === 'seaport' ? a : { ...a, runways: a.runways.map((r) => ({ ...r, width: Math.round(r.width * RUNWAY_WIDEN) })) })

/** New Delhi's airport: Indira Gandhi International, with its real runways (from OpenStreetMap, see scripts/delhi). */
const DELHI_AIRPORTS: readonly AirportDef[] = [{ id: CITY_AIRPORT_ID, code: CITY_AIRPORT_CODE, name: CITY_AIRPORT_NAME, class: 'international', center: VIDP_CENTER, elevation: DELHI_GROUND_M, runways: VIDP_RUNWAYS }]

const LAND_AIRPORTS: readonly AirportDef[] = { main: MAIN_AIRPORTS, war: WAR_AIRPORTS, desert: DESERT_AIRPORTS, country: COUNTRY_AIRPORTS, naval: [], domination: DOMINATION_AIRPORTS, domsea: DOMSEA_AIRPORTS, domcity: DOMCITY_AIRPORTS, delhi: DELHI_AIRPORTS, barcelona: DELHI_AIRPORTS, snow: SNOW_AIRPORTS, red: RED_AIRPORTS, battlefield: BATTLE_AIRPORTS }[WORLD_ID].map(widen)

export const AIRPORTS: readonly AirportDef[] = [...(HAS_BASES ? ARENA_BASES[WORLD_ID as keyof typeof ARENA_BASES].map(widen) : LAND_AIRPORTS), ...CARRIER_AIRPORTS]

export function getAirport(id: string): AirportDef {
  // An arena's airfield is known on every page (the server, which runs the island's world, checks race runways by it).
  const a = AIRPORTS.find((x) => x.id === id) ?? Object.values(ARENA_FIELDS).flat().map(widen).find((x) => x.id === id)
  if (!a) throw new Error(`Unknown airport: ${id}`)
  return a
}
