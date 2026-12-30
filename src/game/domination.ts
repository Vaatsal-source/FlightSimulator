/**
 * Domination: two teams, red and blue, spawn at their own base and fight to hold three airbases, one at a time. The match picks one
 * airbase at random to be live; a team that is alone in its zone (no pilot of the other team inside) fills the site's meter, the other
 * team's meter empties first, and when a team's meter is full the site is theirs for good: it is locked, scores a point a second for them,
 * and the next airbase goes live. When all three are taken the team that holds the most wins; a team that reaches the points first wins
 * sooner. Pure: the server steps it, the clients draw it.
 */

import { ARENA_BASES, DOMCITY_AIRPORTS, DOMINATION_AIRPORTS, DOMSEA_AIRPORTS } from '../config/arenas'
import { MAIN_AIRPORTS, type AirportDef } from '../config/airports'
import type { WorldId } from '../config/worldId'
import { HAS_BASES, WORLD_ID } from '../config/worldId'
import type { Team } from '../net/protocol'

export const DOMINATION_MAP_IDS = ['land', 'sea', 'city', 'desert', 'country', 'battlefield', 'snow', 'red', 'island'] as const
export type DominationMapId = (typeof DOMINATION_MAP_IDS)[number]

export interface DominationMap {
  id: DominationMapId
  name: string
  blurb: string
  /** The world (page) this map is. */
  world: WorldId
  /** An arena laid out with the airbases (config/worldId.ts, HAS_BASES). */
  withBases?: boolean
  /** The lobby's picture (public/maps). */
  image: string
  airports: readonly AirportDef[]
  /** Ids of the three airbases to hold, in the order the map lists them. */
  siteIds: readonly string[]
  /** Where each team spawns: an airbase, or a carrier (the runway end is the deck's heading). */
  bases: Record<Team, { airportId: string; runwayEnd: string }>
  /** What the top view of the map covers, for the lobby picture. */
  area: string
  /** The play zone: a circle round the middle of the map (m). Beyond it the aircraft has ten seconds to turn back. */
  playRadius: number
}

export const DOMINATION_MAPS: readonly DominationMap[] = [
  {
    id: 'land',
    image: 'maps/map-domination.png',
    name: 'Land',
    blurb: 'Rolling country between two military bases, with three airbases to hold.',
    area: '56 km across',
    world: 'domination',
    airports: DOMINATION_AIRPORTS,
    siteIds: ['alder', 'midway', 'cobalt'],
    bases: { red: { airportId: 'redwing', runwayEnd: '09' }, blue: { airportId: 'bluecrest', runwayEnd: '27' } },
    playRadius: 24_000,
  },
  {
    id: 'sea',
    image: 'maps/map-domsea.png',
    name: 'Naval',
    blurb: 'Open sea. Launch from your carrier by catapult and fight for the airbases on three small islands.',
    area: '60 km across',
    world: 'domsea',
    airports: DOMSEA_AIRPORTS,
    siteIds: ['isle-alpha', 'isle-bravo', 'isle-charlie'],
    bases: { red: { airportId: 'domsea-red', runwayEnd: '09' }, blue: { airportId: 'domsea-blue', runwayEnd: '27' } },
    playRadius: 26_000,
  },
  {
    id: 'city',
    image: 'maps/map-domcity.png',
    name: 'City',
    blurb: 'A city on every side: towers and blocks wherever you look, with the bases and airbases set in them.',
    area: '56 km across',
    world: 'domcity',
    airports: DOMCITY_AIRPORTS,
    siteIds: ['skyline', 'downtown', 'uptown'],
    bases: { red: { airportId: 'redmont', runwayEnd: '09' }, blue: { airportId: 'bluemont', runwayEnd: '27' } },
    playRadius: 22_000,
  },
  // The dogfight arenas, laid out with two team bases and three airbases between them.
  ...(
    [
      ['desert', 'Desert', 'War-torn towns and dry riverbeds in the sand between the two bases.'],
      ['country', 'Countryside', 'Forested peaks and winding mountain roads between the two bases.'],
      ['battlefield', 'Battlefield', 'A burnt-out city under a sky on fire: hold the airfields among the ruins.'],
      ['snow', 'Snow Mountains', 'White ridges, glaciers and snowbound valleys between the airbases.'],
      ['red', 'Red Mountains', 'Desert peaks and canyons of red rock between the airbases.'],
    ] as const
  ).map(([id, name, blurb]): DominationMap => ({
    id,
    name,
    blurb,
    area: '48 km across',
    world: id,
    withBases: true,
    image: `maps/map-${id}-bases.png`,
    airports: ARENA_BASES[id],
    siteIds: ['alder', 'midway', 'cobalt'],
    bases: { red: { airportId: 'redwing', runwayEnd: '09' }, blue: { airportId: 'bluecrest', runwayEnd: '27' } },
    playRadius: 22_000,
  })),
  {
    id: 'island',
    name: 'Island',
    blurb: 'The original island: take off from a base at each end and fight for Central and the airfields north and south of it.',
    area: 'the whole 300 km world',
    world: 'main',
    image: 'maps/map-main.png',
    airports: MAIN_AIRPORTS.filter((a) => ['summitridge', 'highfield', 'central', 'midland', 'timberline'].includes(a.id)),
    siteIds: ['central', 'midland', 'timberline'],
    bases: { red: { airportId: 'summitridge', runwayEnd: '09R' }, blue: { airportId: 'highfield', runwayEnd: '36' } },
    playRadius: 42_000,
  },
]

export const getDominationMap = (id: DominationMapId): DominationMap => DOMINATION_MAPS.find((m) => m.id === id)!
export const dominationMapForWorld = (world: WorldId, withBases: boolean = HAS_BASES): DominationMap | undefined => DOMINATION_MAPS.find((m) => m.world === world && (m.withBases ?? false) === withBases)
/** The map this page is running (the land map when the page is not a Domination one). */
export const currentDominationMap = (): DominationMap => dominationMapForWorld(WORLD_ID) ?? DOMINATION_MAPS[0]

export interface DominationSite {
  id: string
  name: string
  x: number
  z: number
  /** The zone is a cylinder this wide (m): huge, so a pilot can hold it while flying at speed. */
  radius: number
  /** ... and this high above sea level (m). */
  ceiling: number
}

export const SITE_RADIUS_M = 3200
export const SITE_CEILING_M = 5000
/** Seconds a lone team needs to take a site (and to wear down the other team's hold on it). */
export const CAPTURE_S = 30
/** Points a team needs to win the match; every site held scores one a second. */
export const POINTS_TO_WIN = 400
/** Seconds a pilot has to get back inside the play zone before the aircraft is destroyed. */
export const ZONE_WARNING_S = 10

export function sitesOf(map: DominationMap): DominationSite[] {
  return map.siteIds.map((id) => {
    const a = map.airports.find((x) => x.id === id)!
    return { id, name: a.name, x: a.center.x, z: a.center.z, radius: SITE_RADIUS_M, ceiling: SITE_CEILING_M + a.elevation }
  })
}

export interface SiteState {
  id: string
  /** The team that holds it, or null while nobody does. */
  owner: Team | null
  /** How full each team's meter is (0..1). */
  red: number
  blue: number
  /** Pilots of both teams are inside: nothing changes until one team is alone. */
  contested: boolean
  /** The airbase that is live now: only this one can be taken. */
  active: boolean
  /** Taken for good (it scores for its owner and nobody can contest it). */
  locked: boolean
}

export interface DominationState {
  sites: SiteState[]
  points: { red: number; blue: number }
  /** The order the airbases go live in (site ids), picked at random for each match, and how many have been taken. */
  order: string[]
  taken: number
}

export function freshDomination(map: DominationMap = DOMINATION_MAPS[0], rng: () => number = Math.random): DominationState {
  const order = [...map.siteIds]
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return {
    sites: map.siteIds.map((id) => ({ id, owner: null, red: 0, blue: 0, contested: false, active: id === order[0], locked: false })),
    points: { red: 0, blue: 0 },
    order,
    taken: 0,
  }
}

/** Whether an aircraft at (x, y, z) is inside a site's zone. */
export function inZone(site: DominationSite, p: { x: number; y: number; z: number }): boolean {
  return Math.hypot(p.x - site.x, p.z - site.z) <= site.radius && p.y <= site.ceiling
}

const other = (t: Team): Team => (t === 'red' ? 'blue' : 'red')

/**
 * One step of `dt` seconds. `present[site id]` says which teams have a pilot inside. Returns the team that has won the match, if any:
 * the first to the point target, or when all three airbases are taken the one that holds the most.
 */
export function stepDomination(state: DominationState, present: Record<string, { red: boolean; blue: boolean }>, dt: number): Team | null {
  for (const site of state.sites) {
    const here = present[site.id] ?? { red: false, blue: false }
    site.contested = site.active && here.red && here.blue
    const lone: Team | null = here.red && !here.blue ? 'red' : here.blue && !here.red ? 'blue' : null
    if (site.active && lone) {
      const foe = other(lone)
      const rate = dt / CAPTURE_S
      // The other team's hold wears down first; only then does the lone team start to fill its own meter.
      if (site[foe] > 0) {
        site[foe] = Math.max(0, site[foe] - rate)
        if (site[foe] === 0 && site.owner === foe) site.owner = null
      } else {
        site[lone] = Math.min(1, site[lone] + rate)
        if (site[lone] >= 1) {
          // Taken: it stays theirs, and the next airbase goes live.
          site.owner = lone
          site.locked = true
          site.active = false
          state.taken++
          const next = state.order[state.taken]
          for (const s of state.sites) s.active = s.id === next
        }
      }
    }
    if (site.owner) state.points[site.owner] += dt
  }
  for (const t of ['red', 'blue'] as const) if (state.points[t] >= POINTS_TO_WIN) return t
  if (state.taken >= state.sites.length) {
    const red = state.sites.filter((s) => s.owner === 'red').length
    return red * 2 > state.sites.length ? 'red' : 'blue'
  }
  return null
}
