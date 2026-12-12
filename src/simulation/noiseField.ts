/** Lattice cells across one tile; the texture repeats every NOISE_CELLS noise units. */
export const NOISE_CELLS = 256
export const TEXELS_PER_CELL = 4

function hash(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2147483647)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967295
}

/** The tile's bytes: smoothstep-interpolated value noise on a wrapping NOISE_CELLS x NOISE_CELLS lattice. Pure, so it can be tested. */
export function bakeNoise(cells = NOISE_CELLS, texelsPerCell = TEXELS_PER_CELL, seed = 7): Uint8Array {
  const size = cells * texelsPerCell
  const lattice = new Float32Array(cells * cells)
  for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) lattice[y * cells + x] = hash(x, y, seed)
  const out = new Uint8Array(size * size)
  const smooth = (t: number) => t * t * (3 - 2 * t)
  for (let ty = 0; ty < size; ty++) {
    const fy = ty / texelsPerCell
    const y0 = Math.floor(fy)
    const v = smooth(fy - y0)
    const y1 = (y0 + 1) % cells
    for (let tx = 0; tx < size; tx++) {
      const fx = tx / texelsPerCell
      const x0 = Math.floor(fx)
      const u = smooth(fx - x0)
      const x1 = (x0 + 1) % cells
      const a = lattice[y0 * cells + x0]
      const b = lattice[y0 * cells + x1]
      const c = lattice[y1 * cells + x0]
      const d = lattice[y1 * cells + x1]
      out[ty * size + tx] = Math.round((a + (b - a) * u + (c + (d - c) * u - (a + (b - a) * u)) * v) * 255)
    }
  }
  return out
}


let bytes: Uint8Array | undefined
export function noiseBytes(): Uint8Array {
  return bytes ??= bakeNoise()
}

// Match the GPU's repeating, bilinear level-zero sample, including the half-texel offset.
export function noiseAt(x: number, z: number): number {
  const data = noiseBytes()
  const size = NOISE_CELLS * TEXELS_PER_CELL
  const u = x * TEXELS_PER_CELL - 0.5
  const v = z * TEXELS_PER_CELL - 0.5
  const ix = Math.floor(u)
  const iz = Math.floor(v)
  const left = ix & (size - 1)
  const right = (ix + 1) & (size - 1)
  const top = (iz & (size - 1)) * size
  const bottom = ((iz + 1) & (size - 1)) * size
  const a = data[top + left] + (data[top + right] - data[top + left]) * (u - ix)
  const b = data[bottom + left] + (data[bottom + right] - data[bottom + left]) * (u - ix)
  return (a + (b - a) * (v - iz)) / 255
}
