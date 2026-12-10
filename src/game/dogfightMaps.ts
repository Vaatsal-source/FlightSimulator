/**
 * Single-player dogfight maps. Each is a world of its own (see config/worldId.ts), with no coast or island edge:
 *   urban     a city that fills the horizon
 *   country   valleys, ridges and mountains all round
 *   naval     open ocean with a carrier group
 * The island is the original world, where any airport can be the start.
 */

import { getAircraft, isFighter, type AircraftId } from '../config/aircraftCatalog'
import type { WorldId } from '../config/worldId'

export type DogfightMapId = 'island' | 'urban' | 'country' | 'naval'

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
    id: 'urban',
    name: 'Urban',
    blurb: 'A city on every side: towers, blocks and low-rise as far as you can see, with the runway in the middle of it. Fast and low between the buildings.',
    world: 'urban',
    image: 'maps/map-urban.png',
    area: '44 km across',
    airportId: 'metro',
  },
  {
    id: 'country',
    name: 'Countryside',
    blurb: 'Broad valleys between ridge lines and mountains, with forests, villages and rough ground on every side. The mountains hide you, and the ground is close.',
    world: 'country',
    image: 'maps/map-country.png',
    area: '36 km across',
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
