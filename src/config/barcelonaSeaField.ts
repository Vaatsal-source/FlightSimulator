import { SEA_GRID } from './barcelonaSea'

let grid: Int16Array | null = null
function data(): Int16Array {
  if (grid) return grid
  const s = atob(SEA_GRID.data)
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i)
  grid = new Int16Array(bytes.buffer)
  return grid
}

/** The distance (m) from a point to Barcelona's coast: positive on land, negative at sea (from the baked grid, beyond its edge the nearest value). */
export function seaDistance(x: number, z: number): number {
  const { step, half, n } = SEA_GRID
  const g = data()
  const fx = Math.max(0, Math.min(n - 1.001, (x + half) / step))
  const fz = Math.max(0, Math.min(n - 1.001, (z + half) / step))
  const i = Math.floor(fx), j = Math.floor(fz)
  const tx = fx - i, tz = fz - j
  const a = g[j * n + i], b = g[j * n + i + 1], c = g[(j + 1) * n + i], d = g[(j + 1) * n + i + 1]
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** The height of Barcelona's ground: level at the airport's height on land, falling away into the sea beyond the coast (a beach, then the shelf). */
export function barcelonaHeight(x: number, z: number, groundM: number): number {
  const s = -seaDistance(x, z)
  if (s <= 0) return groundM
  if (s < 140) return groundM - (groundM + 4) * smooth(0, 140, s)
  return -4 - 36 * smooth(140, 3200, s)
}
