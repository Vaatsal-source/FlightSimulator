/**
 * The city: a downtown grid of towers and blocks on the flat, low coast south-east of Harbor International (found by probing the
 * terrain for a site about 1.1 km across that varies by less than 20 m in height, well clear of every airport and approach path).
 * Pure constants, shared by the tree placement (no trees in the city), the scenery plan and the renderer.
 */

export const CITY = {
  x: -25750,
  z: 20959,
  /** Rotation of the street grid (rad). */
  yaw: 0.35,
  /** Lots per side, the distance between lot centres, and the size of a lot (m); the rest is street. */
  blocks: 7,
  pitch: 150,
  lot: 118,
} as const

/** Half the width of the square that holds the whole grid, whatever its rotation (m). */
export const CITY_HALF_EXTENT = (CITY.blocks * CITY.pitch) / 2 * Math.SQRT2

/** How many of each kind of building the library (public/models/scenery/buildings.glb) has: names are `${kind}-${nn}`. */
export const BUILDING_VARIANTS = { skyscraper: 6, tower: 9, midrise: 7, lowrise: 6, townhouse: 4 } as const
export type BuildingKind = keyof typeof BUILDING_VARIANTS

export const buildingName = (kind: BuildingKind, n: number): string => `${kind}-${String(n).padStart(2, '0')}`
