/**
 * The city: a downtown grid of towers and blocks on the flat, low coast south-east of Harbor International (found by probing the
 * terrain for a site about 1.1 km across that varies by less than 20 m in height, well clear of every airport and approach path).
 * Pure constants, shared by the tree placement (no trees in the city), the scenery plan and the renderer.
 */

import { DOMCITY_CITIES, URBAN_CITIES } from './arenas'
import { WORLD_ID } from './worldId'

export const CITY = {
  x: -38500,
  z: 31500,
  /** Rotation of the street grid (rad). */
  yaw: 0.35,
  /** Lots per side, the distance between lot centres, and the size of a lot (m); the rest is street. */
  blocks: 7,
  pitch: 150,
  lot: 118,
  tall: 1.2,
} as const

export interface CitySite {
  readonly x: number
  readonly z: number
  readonly yaw: number
  readonly blocks: number
  readonly pitch: number
  readonly lot: number
  /** Multiplier on the height of the towers (default 1). */
  readonly tall?: number
}

/** Big cities beside the international airports, on flat low ground found by probing the terrain (clear of every airport and approach path). */
const BIG = { blocks: 15, pitch: 150, lot: 118, tall: 1.7 } as const
const MAIN_CITIES: readonly CitySite[] = [
  CITY,
  { x: 3000, z: 50000, yaw: 0.2, ...BIG }, // Bluewater
  { x: -36750, z: -43750, yaw: 0.6, ...BIG }, // Cape Haven
  { x: -128250, z: 14000, yaw: 0.1, ...BIG }, // Tradewind
  { x: 12500, z: -51500, yaw: 0.45, ...BIG }, // North Bay
  { x: -11000, z: 48000, yaw: 0.3, blocks: 11, pitch: 150, lot: 118, tall: 1.4 }, // Southgate
  { x: -49750, z: -5000, yaw: 0.7, blocks: 11, pitch: 150, lot: 118, tall: 1.4 }, // Westport
]

/** The cities of this world: the main island's, the urban arena's, or none (the other worlds have no cities). */
export const CITIES: readonly CitySite[] = WORLD_ID === 'main' ? MAIN_CITIES : WORLD_ID === 'urban' ? URBAN_CITIES : WORLD_ID === 'domcity' ? DOMCITY_CITIES : []

/** Half the width of the square that holds a city's whole grid, whatever its rotation (m). */
export const cityHalfExtent = (c: CitySite): number => ((c.blocks * c.pitch) / 2) * Math.SQRT2

/** Half the width of the square that holds the whole grid, whatever its rotation (m). */
export const CITY_HALF_EXTENT = (CITY.blocks * CITY.pitch) / 2 * Math.SQRT2

/** How many of each kind of building the library (public/models/scenery/buildings.glb) has: names are `${kind}-${nn}`. */
export const BUILDING_VARIANTS = { skyscraper: 6, tower: 9, midrise: 7, lowrise: 6, townhouse: 4 } as const
export type BuildingKind = keyof typeof BUILDING_VARIANTS

export const buildingName = (kind: BuildingKind, n: number): string => `${kind}-${String(n).padStart(2, '0')}`

/**
 * International airports that have a city all round them: behind the wall (and a road's width of clear ground) a band of buildings runs right round the
 * airport, low-rise and mid-rise next to it and taller blocks further out. Cape Haven and Bluewater.
 */
export const AIRPORT_RING_IDS: readonly string[] = WORLD_ID === 'main' ? ['capehaven', 'bluewater'] : WORLD_ID === 'urban' ? ['metro', 'harbourside'] : []
/** Clear ground between the airport's flat site and its ring of buildings, and the depth of the ring (m). */
export const RING_GAP = 150
export const RING_BAND = 560
