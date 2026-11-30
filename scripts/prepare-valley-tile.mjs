/**
 * Bakes the downloaded "river_valley" scene (assets-src/scenery/river_valley, CC-BY-4.0 by Kubocarte, about 2 M triangles) into
 * small runtime files, the same way prepare-terrain-tile.mjs does for the mountain tile:
 *   public/terrain/valley-colour.webp  the scene's painted ground (river beds, dry banks), with the river channels tinted water-blue
 *   src/world/terrain/valleyData.ts    embedded 256 x 256 relief grid and 128 x 128 forest mask (the height function is synchronous)
 * Run: node scripts/prepare-valley-tile.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import sharp from 'sharp'

const SRC = 'assets-src/scenery/river_valley/'
const OUT = 'public/terrain/'
const N = 1024
const COLOUR = 2048

const gltf = JSON.parse(readFileSync(SRC + 'scene.gltf', 'utf8'))
const bin = readFileSync(SRC + 'scene.bin')

function accessor(i) {
  const a = gltf.accessors[i]
  const v = gltf.bufferViews[a.bufferView]
  const off = (v.byteOffset ?? 0) + (a.byteOffset ?? 0)
  const nc = { VEC2: 2, VEC3: 3, VEC4: 4, SCALAR: 1 }[a.type]
  const Ctor = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType]
  const copy = new Uint8Array(a.count * nc * Ctor.BYTES_PER_ELEMENT)
  copy.set(bin.subarray(off, off + copy.length))
  return new Ctor(copy.buffer)
}

// Plan position is the mesh's local x/y, height its local z (the scene's own nodes only rotate and scale the whole thing).
const meshes = gltf.meshes.map((m) => ({ pos: accessor(m.primitives[0].attributes.POSITION), uv: accessor(m.primitives[0].attributes.TEXCOORD_0), idx: accessor(m.primitives[0].indices) }))
let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, lo = 1e9, hi = -1e9
for (const m of meshes)
  for (let i = 0; i < m.pos.length; i += 3) {
    minX = Math.min(minX, m.pos[i]); maxX = Math.max(maxX, m.pos[i])
    minY = Math.min(minY, m.pos[i + 1]); maxY = Math.max(maxY, m.pos[i + 1])
    lo = Math.min(lo, m.pos[i + 2]); hi = Math.max(hi, m.pos[i + 2])
  }
// How does the texture coordinate follow x/y? (decides whether the colour map needs flipping to match the height grid)
let same = 0, flipped = 0, n = 0
for (const m of meshes)
  for (let i = 0; i < m.pos.length / 3; i += 997) {
    const u = (m.pos[i * 3] - minX) / (maxX - minX)
    const v = (m.pos[i * 3 + 1] - minY) / (maxY - minY)
    same += Math.abs(v - m.uv[i * 2 + 1]); flipped += Math.abs(1 - v - m.uv[i * 2 + 1]); same += Math.abs(u - m.uv[i * 2]); n++
  }
console.log({ minX, maxX, minY, maxY, lo, hi, uvMismatch: { v: same / n, vFlipped: flipped / n } })

// ---- height grid by rasterising triangles. Row 0 = +y edge (north), like the image rows.
const h = new Float64Array(N * N).fill(NaN)
function raster(ax, ay, az, bx, by, bz, cx, cy, cz) {
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(N - 1, Math.ceil(Math.max(ax, bx, cx)))
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(N - 1, Math.ceil(Math.max(ay, by, cy)))
  const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
  if (Math.abs(den) < 1e-12) return
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5
      const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den
      const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den
      const l3 = 1 - l1 - l2
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue
      h[y * N + x] = l1 * az + l2 * bz + l3 * cz
    }
}
for (const m of meshes) {
  const g = (i) => [((m.pos[i * 3] - minX) / (maxX - minX)) * N, ((maxY - m.pos[i * 3 + 1]) / (maxY - minY)) * N, m.pos[i * 3 + 2]]
  for (let t = 0; t < m.idx.length; t += 3) {
    const a = g(m.idx[t]), b = g(m.idx[t + 1]), c = g(m.idx[t + 2])
    raster(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2])
  }
}
let holes = 0
for (const v of h) if (Number.isNaN(v)) holes++
console.log('uncovered cells', holes)

// ---- colour map: the scene's texture, with the river channels tinted blue.
const base = await sharp(SRC + 'textures/Material_baseColor.png').removeAlpha().resize(COLOUR, COLOUR, { kernel: 'lanczos3' }).flip().raw().toBuffer()
// The river threads are the pale, slightly blue-grey ground of the scene (b - r near -3 against -8 elsewhere, and bright).
const score8 = Buffer.alloc(COLOUR * COLOUR)
for (let i = 0; i < score8.length; i++) {
  const r = base[i * 3], g = base[i * 3 + 1], b = base[i * 3 + 2]
  const lum = r * 0.3 + g * 0.59 + b * 0.11
  score8[i] = Math.round(Math.max(0, Math.min(1, (lum - 80) / 50)) * 255)
}
// A little blur so single noisy pixels do not speckle the banks, then a hard-ish threshold.
const smooth8 = await sharp(score8, { raw: { width: COLOUR, height: COLOUR, channels: 1 } })
  .blur(1.6).toColourspace('b-w').raw().toBuffer()
const lum = Float32Array.from(smooth8, (v) => v / 255)
const blur = new Float32Array(lum.length)
const water = [0.12, 0.3, 0.4]
const out = Buffer.alloc(COLOUR * COLOUR * 3)
let wet = 0
for (let i = 0; i < lum.length; i++) {
  const t = Math.max(0, Math.min(1, (lum[i] - 0.38) / 0.26))
  const k = t * t * (3 - 2 * t)
  wet += k > 0.5 ? 1 : 0
  for (let c = 0; c < 3; c++) {
    // Slightly earthier and greener than the grey original, so the banks read as ground and the threads as water.
    const src = base[i * 3 + c] / 255
    const tint = c === 0 ? 1.02 : c === 1 ? 1.1 : 0.9
    out[i * 3 + c] = Math.round(Math.min(1, (src * tint) * (1 - k) + water[c] * k) * 255)
  }
}
console.log('river fraction', (wet / lum.length).toFixed(4))
mkdirSync(OUT, { recursive: true })
await sharp(out, { raw: { width: COLOUR, height: COLOUR, channels: 3 } }).webp({ quality: 84 }).toFile(OUT + 'valley-colour.webp')
await sharp(out, { raw: { width: COLOUR, height: COLOUR, channels: 3 } }).resize(700).png().toFile(process.argv[2] ? process.argv[2] + 'valley_baked.png' : OUT + '../_valley_preview.png')

// ---- embedded data: 256 x 256 relief (0..1, 16-bit) and 128 x 128 forest mask.
const G = 256
const rel = new Float32Array(G * G)
{
  const k = N / G
  for (let y = 0; y < G; y++)
    for (let x = 0; x < G; x++) {
      let sum = 0, c = 0
      for (let yy = y * k; yy < (y + 1) * k; yy++) for (let xx = x * k; xx < (x + 1) * k; xx++) { const v = h[yy * N + xx]; if (!Number.isNaN(v)) { sum += v; c++ } }
      rel[y * G + x] = c ? sum / c : lo
    }
}
const sorted = Float32Array.from(rel).sort()
const p02 = sorted[Math.floor(sorted.length * 0.02)]
const p99 = sorted[Math.floor(sorted.length * 0.995)]
const relBytes = Buffer.alloc(G * G * 2)
for (let i = 0; i < G * G; i++) relBytes.writeUInt16LE(Math.round(Math.max(0, Math.min(1, (rel[i] - p02) / (p99 - p02))) * 65535), i * 2)
const F = 128
const fm = await sharp(out, { raw: { width: COLOUR, height: COLOUR, channels: 3 } }).resize(F, F, { kernel: 'cubic' }).raw().toBuffer()
const forest = Buffer.alloc(F * F)
for (let i = 0; i < F * F; i++) {
  const r = fm[i * 3], g = fm[i * 3 + 1], b = fm[i * 3 + 2]
  // Woods grow on the darker, greener ground away from the river threads (which are blue-tinted here).
  const dark = 1 - (r * 0.3 + g * 0.59 + b * 0.11) / 255
  const green = g - Math.max(r, b)
  const wetness = Math.max(0, b - r)
  forest[i] = Math.max(0, Math.min(255, Math.round((dark - 0.62) * 900 + green * 8 - wetness * 6)))
}
writeFileSync(
  'src/world/terrain/valleyData.ts',
  `/* Generated by scripts/prepare-valley-tile.mjs from the CC-BY-4.0 scene "river_valley" by Kubocarte. Do not edit. */
export const VALLEY_RELIEF_SIZE = ${G}
export const VALLEY_FOREST_SIZE = ${F}
export const VALLEY_RELIEF_B64 = '${relBytes.toString('base64')}'
export const VALLEY_FOREST_B64 = '${forest.toString('base64')}'
`,
)
let fmin = 255, fmax = 0, fsum = 0
for (const v of forest) { fmin = Math.min(fmin, v); fmax = Math.max(fmax, v); fsum += v }
console.log('forest mask', { fmin, fmax, mean: (fsum / forest.length).toFixed(1) })
