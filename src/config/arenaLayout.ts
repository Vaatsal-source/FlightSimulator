/**
 * Where everything stands on the dogfight arenas: the terrain stamps of the mountain and desert maps and the towns of the desert.
 * No imports: the game (main thread and terrain workers) and the bake script (scripts/prepare-arenas.mjs, run by Node) read the same numbers.
 */

/** The painted ground of an arena covers this square, centred on the origin (m from the centre to an edge). */
export const ARENA_HALF = 24000

export interface Placement {
  /** Name of the stamp (one downloaded terrain scene, baked). */
  stamp: string
  cx: number
  cz: number
  half: number
  /** Quarter turns. */
  turn: number
  /** Relief it adds at its highest (m). */
  amplitude: number
}

/** Each mountain map's scenes and how tall each stands (m). */
export const LAND_STAMPS = {
  country: [['mountain-road', 620], ['peak-cliff', 1100], ['hiking-trail', 700]],
  snow: [['snow-terrain', 1500], ['snow-scan', 1300], ['snow-road', 850]],
  red: [['red-mountains', 1100], ['red-canyon', 700], ['bryce', 450]],
  desert: [['dunes', 190], ['bryce', 230]],
} as const satisfies Record<string, readonly (readonly [string, number])[]>
export type LandWorld = keyof typeof LAND_STAMPS

const hash = (a: number, b: number): number => {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const SPACING = 5600
const RINGS = 4

/** A grid of overlapping scenes all over the map: each cell takes one of the map's scenes, turned and nudged. */
export function placements(world: LandWorld): Placement[] {
  const list = LAND_STAMPS[world]
  const out: Placement[] = []
  for (let i = -RINGS; i <= RINGS; i++) {
    for (let j = -RINGS; j <= RINGS; j++) {
      // Scenes are dealt at random, so no pattern shows from above.
      const k = Math.floor(hash(i + 101, j + 57) * list.length)
      const [stamp, amplitude] = list[k]
      out.push({
        stamp,
        cx: i * SPACING + (hash(i, j) - 0.5) * 2400,
        cz: j * SPACING + (hash(j + 17, i - 5) - 0.5) * 2400,
        half: 4300 + hash(i + 31, j + 7) * 2600,
        turn: Math.floor(hash(i - 11, j + 23) * 4),
        amplitude: amplitude * (0.75 + 0.45 * hash(i + 3, j + 41)),
      })
    }
  }
  return out
}

/** Bends the grid of scenes out of shape: a point is looked up this far from where it is, so ridges and roads wander. */
export function warp(x: number, z: number): [number, number] {
  return [
    x + 420 * Math.sin(z / 2300 + 1.3) + 130 * Math.sin((x + z) / 970),
    z + 420 * Math.sin(x / 2700 - 0.7) + 130 * Math.sin((x - z) / 1130),
  ]
}

/** A stamp's local coordinates (0..1) at a world point, with its strength (0 outside, 1 well inside); null outside it. */
export function stampUv(p: Placement, x: number, z: number): { u: number; v: number; w: number } | null {
  const dx = (x - p.cx) / p.half
  const dz = (z - p.cz) / p.half
  const r = Math.max(Math.abs(dx), Math.abs(dz))
  if (r >= 1) return null
  const [a, b] = p.turn === 0 ? [dx, dz] : p.turn === 1 ? [dz, -dx] : p.turn === 2 ? [-dx, -dz] : [-dz, dx]
  // A rounded falloff over the outer half, so no scene shows its square edge.
  const q = Math.min(1, Math.hypot(dx, dz) * 0.35 + r * 0.65)
  const t = Math.min(1, (1 - q) / 0.55)
  return { u: (a + 1) / 2, v: (b + 1) / 2, w: t * t * (3 - 2 * t) }
}

/** The desert map's towns: scattered at random with open sand between them, clear of the airfields. The dunes lie flat inside one. */
export const DESERT_TOWNS: readonly { x: number; z: number; r: number }[] = (() => {
  const out: { x: number; z: number; r: number }[] = []
  const fields = [[0, 0], [-9000, -7000], [-15000, 0], [15000, 0], [-8500, -4500], [0, 3200], [8500, -4500]]
  for (let n = 0; out.length < 80 && n < 1500; n++) {
    const x = (hash(n, 1) - 0.5) * 2 * 22000
    const z = (hash(n, 2) - 0.5) * 2 * 22000
    const r = 550 + hash(n, 3) * hash(n, 4) * 1500
    if (fields.every(([ax, az]) => Math.hypot(x - ax, z - az) > 2200 + r) && out.every((t) => Math.hypot(x - t.x, z - t.z) > t.r + r + 450)) out.push({ x, z, r })
  }
  return out
})()

/** How far inside a desert town a point is: 0 out on the sand, 1 well inside. */
export function desertTownAt(x: number, z: number): number {
  let f = 0
  for (const t of DESERT_TOWNS) {
    if (Math.abs(x - t.x) > 1.4 * t.r || Math.abs(z - t.z) > 1.4 * t.r) continue
    const d = Math.hypot(x - t.x, z - t.z) / t.r
    if (d < 1.4) f = Math.max(f, Math.min(1, Math.max(0, (1.2 - d + 0.18 * Math.sin(x / 230) * Math.sin(z / 270)) / 0.35)))
  }
  return f
}
