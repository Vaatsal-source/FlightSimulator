/**
 * What stands on each city-like arena: the desert's towns and the battlefield's wrecked apartments. Everything is scattered at
 * random (never in rows or columns), nothing overlaps, and open ground is left between. Deterministic and pure (a cell always
 * holds the same things), so it can be worked out as the camera reaches it.
 */
import { ARENA_HALF, desertTownAt } from '../../config/arenaLayout'
import { treesExcludedAt } from '../terrain/treePlacement'

export type PropKind = 'damascus' | 'aleppo' | 'village' | 'hamlet' | 'block' | 'flats' | 'mansion' | 'tower' | 'house-a' | 'house-b' | 'ruins' | 'street' | 'inn' | 'tank'

export interface Prop {
  kind: PropKind
  x: number
  z: number
  yaw: number
  /** Size, and a further stretch of the height. */
  s: number
  sy: number
}

export interface PropWorld {
  /** Side of a cell (m). */
  cell: number
  kinds: readonly PropKind[]
  /** The detailed models within this distance of the camera, the distant ones out to `far` (m). */
  near: number
  far: number
  at(i: number, j: number): Prop[]
}

const hash = (a: number, b: number): number => {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Smooth random patches, about `size` m across. */
function noise(x: number, z: number, size: number): number {
  const i = Math.floor(x / size), j = Math.floor(z / size)
  const u = x / size - i, v = z / size - j
  const s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v)
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
  return a + (b - a) * s + (c - a + (a - b - c + d) * s) * t
}

/** How much ground each thing takes (a radius, m). */
export const PROP_RADIUS: Record<PropKind, number> = { damascus: 240, aleppo: 110, village: 150, hamlet: 135, block: 105, flats: 40, mansion: 50, tower: 32, 'house-a': 26, 'house-b': 26, ruins: 105, street: 75, inn: 55, tank: 12 }

/** Is the ground a thing of radius `r` stands on clear of every airfield and its approaches? */
function clearOfFields(x: number, z: number, r: number): boolean {
  for (const dx of [-r, 0, r]) for (const dz of [-r, 0, r]) if (treesExcludedAt(x + dx, z + dz)) return false
  return true
}

interface Spot extends Prop {
  r: number
  /** Which of two that overlap stays. */
  rank: number
}

/**
 * One thing may stand anywhere in each cell (picked by `choose` from where it fell). Of two that would overlap only the one of
 * higher rank stays, so what is left is spread at random with gaps: no lines show, whatever the cell size.
 */
function scatter(cell: number, choose: (x: number, z: number, roll: number) => PropKind | null, biggest: number): PropWorld['at'] {
  const made = new Map<string, Spot | null>()
  const spot = (i: number, j: number): Spot | null => {
    const key = `${i},${j}`
    let out = made.get(key)
    if (out !== undefined) return out
    const x = (i + hash(i, j + 71)) * cell
    const z = (j + hash(i + 37, j)) * cell
    const kind = Math.max(Math.abs(x), Math.abs(z)) > ARENA_HALF ? null : choose(x, z, hash(i + 5, j + 9))
    const s = 0.9 + 0.3 * hash(i + 2, j)
    out = kind && clearOfFields(x, z, PROP_RADIUS[kind] * s) ? { kind, x, z, yaw: hash(i + 17, j + 3) * Math.PI * 2, s, sy: 0.95 + 0.2 * hash(i + 9, j), r: PROP_RADIUS[kind] * s, rank: hash(i + 23, j + 41) } : null
    made.set(key, out)
    return out
  }
  const reach = Math.ceil((2 * biggest * 1.2) / cell)
  return (i, j) => {
    const mine = spot(i, j)
    if (!mine) return []
    for (let di = -reach; di <= reach; di++) {
      for (let dj = -reach; dj <= reach; dj++) {
        const other = (di || dj) && spot(i + di, j + dj)
        if (other && other.rank > mine.rank && Math.hypot(other.x - mine.x, other.z - mine.z) < other.r + mine.r) return []
      }
    }
    const { r: _r, rank: _rank, ...prop } = mine
    return [prop]
  }
}

/** Pick by shares that add up to at most 1; what is left over is empty ground. */
const pick = (roll: number, shares: readonly (readonly [PropKind, number])[]): PropKind | null => shares.find(([, share]) => (roll -= share) < 0)?.[0] ?? null

const DESERT: PropWorld = {
  cell: 230,
  kinds: ['damascus', 'aleppo', 'village', 'hamlet', 'tank'],
  near: 1100,
  far: 6500,
  at: scatter(230, (x, z, roll) => {
    if (desertTownAt(x, z) > 0.3) return pick(roll, [['damascus', 0.2], ['aleppo', 0.24], ['village', 0.26], ['hamlet', 0.26], ['tank', 0.04]])
    // Out on the sand: a lone house, wreck or hamlet now and then.
    return pick(roll, [['tank', 0.008], ['hamlet', 0.006]])
  }, 240),
}

const BATTLE: PropWorld = {
  cell: 170,
  kinds: ['block', 'flats', 'mansion', 'tower', 'house-a', 'house-b', 'ruins', 'street', 'inn', 'tank'],
  near: 800,
  far: 4500,
  at: scatter(170, (x, z, roll) => {
    // Whole districts flattened or never built on.
    if (noise(x, z, 800) < 0.34) return roll < 0.03 ? 'tank' : null
    return pick(roll, [['block', 0.19], ['flats', 0.16], ['mansion', 0.12], ['tower', 0.06], ['house-a', 0.11], ['house-b', 0.11], ['ruins', 0.1], ['street', 0.07], ['inn', 0.06], ['tank', 0.02]])
  }, 140),
}

export const PROP_WORLDS: Partial<Record<string, PropWorld>> = { desert: DESERT, battlefield: BATTLE }
