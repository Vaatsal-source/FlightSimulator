/**
 * Single-player dogfight maps. Each is a world of its own (see config/worldId.ts), with no coast or island edge:
 *   desert    dunes and war-torn towns
 *   country   valleys, ridges and mountains all round
 *   naval     open ocean with a carrier group
 * The island is the original world, where any airport can be the start.
 */

import { getAircraft, isFighter, type AircraftId } from '../config/aircraftCatalog'
import type { WorldId } from '../config/worldId'

export type DogfightMapId = 'island' | 'desert' | 'country' | 'naval' | 'battlefield' | 'snow' | 'red'

/** The maps that are worlds of their own: online, each has its own dogfight skies (the island is the default sky). */
export const ARENA_MAP_IDS = ['desert', 'country', 'naval', 'battlefield', 'snow', 'red'] as const
export type ArenaMapId = (typeof ARENA_MAP_IDS)[number]
export const arenaMapId = (world: string): ArenaMapId | undefined => ARENA_MAP_IDS.find((id) => id === world)

export interface DogfightMap {
  id: DogfightMapId
  name: string
  blurb: string
  world: WorldId
  /** A top-down picture of the map (public/maps, baked from the world's own terrain by scripts/bake-map-previews.ts), and how much ground it shows. */
  image: string
  area: string
  /** The start when the map is chosen (the island lets you pick any airport). */
  airportId: string
  /** Only some aircraft can start here (a carrier takes the carrier-capable fighters). */
  allows?(id: AircraftId): boolean
}

export const DOGFIGHT_MAPS: readonly DogfightMap[] = [
  {
    id: 'desert',
    name: 'Desert',
    blurb: 'Dunes, dry riverbeds and war-torn towns scattered across the sand, under a hazy sky. Little cover between the towns.',
    world: 'desert',
    image: 'maps/map-desert.png',
    area: '48 km across',
    airportId: 'palmyra',
  },
  {
    id: 'country',
    name: 'Countryside',
    blurb: 'Forested peaks, cliffs and winding mountain roads on every side. The mountains hide you, and the ground is close.',
    world: 'country',
    image: 'maps/map-country.png',
    area: '48 km across',
    airportId: 'highland',
  },
  {
    id: 'naval',
    name: 'Naval',
    blurb: 'Open ocean and nothing else: a carrier group of three carriers with escorts. You launch off a deck by catapult (F-22, F/A-18C or F-35).',
    world: 'naval',
    image: 'maps/map-naval.png',
    area: '30 km across',
    airportId: 'arena-carrier',
    allows: (id) => isFighter(id) && getAircraft(id).minDeck !== undefined,
  },
  {
    id: 'battlefield',
    name: 'Battlefield',
    blurb: 'A burnt-out city under a sky on fire: ruined blocks, craters and wrecked tanks as far as you can see.',
    world: 'battlefield',
    image: 'maps/map-battlefield.png',
    area: '48 km across',
    airportId: 'frontline',
  },
  {
    id: 'snow',
    name: 'Snow Mountains',
    blurb: 'White ridges, glaciers and snowbound valleys with dark woods. Hard to judge your height, so watch it.',
    world: 'snow',
    image: 'maps/map-snow.png',
    area: '48 km across',
    airportId: 'frostvale',
  },
  {
    id: 'red',
    name: 'Red Mountains',
    blurb: 'Desert peaks, canyons and pinnacles of red rock. No cover but the ground itself.',
    world: 'red',
    image: 'maps/map-red.png',
    area: '48 km across',
    airportId: 'redrock',
  },
  {
    id: 'island',
    name: 'Island',
    blurb: 'The original island world: pick any airport, runway or carrier on the map.',
    world: 'main',
    image: 'maps/map-main.png',
    area: 'the whole 300 km world',
    airportId: 'central',
  },
]

export const getDogfightMap = (id: DogfightMapId): DogfightMap | undefined => DOGFIGHT_MAPS.find((m) => m.id === id)
/** The map for the world this page is running. */
export const mapForWorld = (world: WorldId): DogfightMap | undefined => DOGFIGHT_MAPS.find((m) => m.world === world)
