/**
 * The mountain arenas' relief and woods: the downloaded scenes laid out as config/arenaLayout.ts says, read from the baked grids
 * (scripts/prepare-arenas.mjs). Pure TypeScript with synchronous data: the physics, the terrain worker and the trees share it.
 */
import { placements, stampUv, warp, type LandWorld, type Placement } from '../../config/arenaLayout'
import { STAMP_SIZE, STAMP_WOODS_SIZE, STAMPS } from './stampData'

const decode = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

const grids = new Map<string, { relief: Uint8Array; woods: Uint8Array }>()
function gridsOf(stamp: string) {
  let g = grids.get(stamp)
  if (!g) grids.set(stamp, (g = { relief: decode(STAMPS[stamp].relief), woods: decode(STAMPS[stamp].woods) }))
  return g
}

function sample(grid: Uint8Array, size: number, u: number, v: number): number {
  const fx = Math.max(0, Math.min(size - 1.001, u * size - 0.5))
  const fz = Math.max(0, Math.min(size - 1.001, v * size - 0.5))
  const i = fx | 0
  const j = fz | 0
  const a = grid[j * size + i]
  const b = grid[j * size + i + 1]
  const c = grid[(j + 1) * size + i]
  const d = grid[(j + 1) * size + i + 1]
  const s = fx - i
  const t = fz - j
  return (a + (b - a) * s + (c - a + (a - b - c + d) * s) * t) / 255
}

// The scenes near a point, found through a coarse grid.
const CELL = 4000
const cells = new Map<LandWorld, Map<number, Placement[]>>()
const cellKey = (x: number, z: number): number => Math.floor(x / CELL) * 1000 + Math.floor(z / CELL)

function near(world: LandWorld, x: number, z: number): readonly Placement[] {
  let map = cells.get(world)
  if (!map) {
    map = new Map()
    for (const p of placements(world)) {
      for (let i = Math.floor((p.cx - p.half) / CELL); i <= Math.floor((p.cx + p.half) / CELL); i++) {
        for (let j = Math.floor((p.cz - p.half) / CELL); j <= Math.floor((p.cz + p.half) / CELL); j++) {
          const k = i * 1000 + j
          const list = map.get(k)
          if (list) list.push(p)
          else map.set(k, [p])
        }
      }
    }
    cells.set(world, map)
  }
  return map.get(cellKey(x, z)) ?? []
}

/** The relief the scenes add at a point (m). */
export function stampRelief(world: LandWorld, x: number, z: number): number {
  const [wx, wz] = warp(x, z)
  let h = 0
  for (const p of near(world, wx, wz)) {
    const s = stampUv(p, wx, wz)
    if (s) h = Math.max(h, s.w * p.amplitude * sample(gridsOf(p.stamp).relief, STAMP_SIZE, s.u, s.v))
  }
  return h
}

/** Forest cover 0..1 from the scenes. */
export function stampWoods(world: LandWorld, x: number, z: number): number {
  const [wx, wz] = warp(x, z)
  let f = 0
  for (const p of near(world, wx, wz)) {
    const s = stampUv(p, wx, wz)
    if (s) f = Math.max(f, Math.min(1, s.w * 2) * sample(gridsOf(p.stamp).woods, STAMP_WOODS_SIZE, s.u, s.v))
  }
  return f
}
