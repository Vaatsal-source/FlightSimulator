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
