/**
 * The baked terrain tiles: square patches of the map whose relief and ground cover come from downloaded scenes (see
 * scripts/prepare-terrain-tile.mjs and scripts/prepare-valley-tile.mjs):
 *   TILE    a 20 km mountain range in the south-east highlands ("terrain with mountains, rivers and forest" by n-malmberg, CC-BY-4.0)
 *   VALLEY  a river valley in the south-west lowlands ("river_valley" by Kubocarte, CC-BY-4.0)
 * Pure TypeScript with synchronous data, because the physics sampler, the terrain worker and the tree placement all need the same numbers.
 */

import { TILE_FOREST_B64, TILE_FOREST_SIZE, TILE_RELIEF_B64, TILE_RELIEF_SIZE } from './tileData'
import { VALLEY_FOREST_B64, VALLEY_FOREST_SIZE, VALLEY_RELIEF_B64, VALLEY_RELIEF_SIZE } from './valleyData'
import { smoothstep } from './noise'

export interface TileDef {
  /** Centre of the tile (m, world frame). */
  readonly cx: number
  readonly cz: number
  /** Half the side length (m). */
  readonly half: number
  /** Width of the soft edge, in which the tile blends into the procedural terrain (m). */
  readonly fade: number
  /** Peak relief it adds (m). */
  readonly amplitude: number
}

export const TILE: TileDef = { cx: 30000, cz: 33000, half: 10000, fade: 3500, amplitude: 820 }
export const VALLEY: TileDef = { cx: -38000, cz: -28000, half: 8500, fade: 3000, amplitude: 230 }

function decode(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function sample<T extends ArrayLike<number>>(def: TileDef, grid: T, size: number, x: number, z: number, scale: number): number {
  const fx = ((x - (def.cx - def.half)) / (2 * def.half)) * size - 0.5
  const fz = ((z - (def.cz - def.half)) / (2 * def.half)) * size - 0.5
  const i = Math.max(0, Math.min(size - 2, Math.floor(fx)))
  const j = Math.max(0, Math.min(size - 2, Math.floor(fz)))
  const u = Math.max(0, Math.min(1, fx - i))
  const v = Math.max(0, Math.min(1, fz - j))
  const a = grid[j * size + i]
  const b = grid[j * size + i + 1]
  const c = grid[(j + 1) * size + i]
  const d = grid[(j + 1) * size + i + 1]
  return (a + (b - a) * u + (c - a + (a - b - c + d) * u) * v) * scale
}

/** 0 outside a tile, rising to 1 over its `fade` from its edge. */
export function weightOf(def: TileDef, x: number, z: number): number {
  const dx = def.half - Math.abs(x - def.cx)
  const dz = def.half - Math.abs(z - def.cz)
  const d = dx < dz ? dx : dz
  if (d <= 0) return 0
  return smoothstep(0, def.fade, d)
}

interface TileGrids {
  relief(x: number, z: number): number
  forest(x: number, z: number): number
}

/** A tile's data, decoded on first use. */
function grids(def: TileDef, reliefB64: string, reliefSize: number, forestB64: string, forestSize: number): TileGrids {
  let relief: Uint16Array | null = null
  let forest: Uint8Array | null = null
  return {
    relief(x, z) {
      if (!relief) {
        const bytes = decode(reliefB64)
        relief = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1)
      }
      return sample(def, relief, reliefSize, x, z, 1 / 65535)
    },
    forest(x, z) {
      forest ??= decode(forestB64)
      return sample(def, forest, forestSize, x, z, 1 / 255)
    },
  }
}

const mountain = grids(TILE, TILE_RELIEF_B64, TILE_RELIEF_SIZE, TILE_FOREST_B64, TILE_FOREST_SIZE)
const valley = grids(VALLEY, VALLEY_RELIEF_B64, VALLEY_RELIEF_SIZE, VALLEY_FOREST_B64, VALLEY_FOREST_SIZE)

/** 0 outside the mountain tile, rising to 1 over TILE.fade from its edge. */
export const tileWeight = (x: number, z: number): number => weightOf(TILE, x, z)
/** The mountain scene's relief at (x, z), 0..1 (valleys low, crests high). */
export const tileRelief01 = (x: number, z: number): number => mountain.relief(x, z)
/** Forest cover 0..1 from the mountain scene's colour map (0 on rock and snow). */
export const tileForest = (x: number, z: number): number => mountain.forest(x, z)

export const valleyWeight = (x: number, z: number): number => weightOf(VALLEY, x, z)
/** The river valley's relief at (x, z), 0..1 (river beds low, ridges high). */
export const valleyRelief01 = (x: number, z: number): number => valley.relief(x, z)
/** Woodland cover 0..1 in the valley (0 on the river beds and bare banks). */
export const valleyForest = (x: number, z: number): number => valley.forest(x, z)
