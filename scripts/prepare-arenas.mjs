/**
 * Bakes the dogfight arenas from the downloaded models (all CC-BY-4.0 except the abandoned street, Sketchfab Standard; see
 * public/models/arenas/CREDITS.md). The raw files (800 MB) are moved from public/models to assets-src/arenas (not in the repository).
 *   public/terrain/arena-<map>.webp     the painted ground of each arena, seen from above
 *   src/world/terrain/stampData.ts      relief and woods of each mountain scene (the height function is synchronous)
 *   public/models/arenas/*.glb          the city block and the ruins, reduced, with a distant version of each
 *   public/textures/sky-battlefield.webp
 * Run: node --experimental-strip-types scripts/prepare-arenas.mjs [stamps|ground|props]
 */
import { existsSync, mkdirSync, renameSync, writeFileSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions'
import { compactPrimitive, dedup, flatten, join as joinPrims, prune, simplify, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import { ARENA_HALF, LAND_STAMPS, placements, stampUv, DESERT_TOWNS, desertTownAt, warp } from '../src/config/arenaLayout.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const RAW = join(ROOT, 'assets-src', 'arenas')
const CACHE = join(RAW, 'baked')
const MODELS = join(ROOT, 'public', 'models', 'arenas')
for (const d of [RAW, CACHE, MODELS, join(ROOT, 'public', 'textures')]) mkdirSync(d, { recursive: true })
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
await MeshoptSimplifier.ready

const SOURCES = {
  'mountain-road': 'mountain_road', 'peak-cliff': 'peak_cliff_mountain_rock', 'hiking-trail': 'peak_mountain_hiking_trail',
  'snow-terrain': 'snowy_mountain_-_terrain', 'snow-scan': 'snowy_mountains_realistic_photoscan', 'snow-road': 'snow_mountain_road',
  'red-mountains': 'red_desert_mountains', 'red-canyon': 'red_sand_desert_canyon', bryce: 'sunset_point_-_bryce_canyon_national_park_utah',
  dunes: 'battlefield_1_-_desert_map', aleppo: 'aleppo_syria_-_city_block', damascus: 'damascus_syria',
  flats: 'postapocalyptic_building', block: 'ukrainewar_destroyed_building_block', mansion: '3d_destroyed_buildings.', tower: 'tower_1_d',
  building: 'destroyed_building_5', ruins: 'city_ruins_environment', street: 'abandoned_city_street_for_games',
  inn: 'worlds_end_inn', tank: 'destroyed_russian_tank_t-72b', sky: 'destroyed_city_skybox_8k',
}
function raw(key) {
  const name = SOURCES[key] + '.glb'
  const from = join(ROOT, 'public', 'models', name)
  const kept = join(RAW, name)
  if (existsSync(from)) renameSync(from, kept)
  return kept
}

/** Every triangle of a model in world space, with its texture coordinates and the texture it uses. */
async function triangles(doc) {
  const images = new Map()
  const out = []
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    const m = node.getWorldMatrix()
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      const uv = prim.getAttribute('TEXCOORD_0')
      const mat = prim.getMaterial()
      const tex = mat?.getBaseColorTexture() ?? mat?.getEmissiveTexture() ?? null
      if (tex && !images.has(tex)) {
        const { data, info } = await sharp(tex.getImage(), { limitInputPixels: false }).resize(2048, 2048, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
        images.set(tex, { data, w: info.width, h: info.height, c: info.channels })
      }
      const factor = mat?.getBaseColorFactor() ?? [0.6, 0.6, 0.6, 1]
      const paint = tex ? null : prim.getAttribute('COLOR_0')
      const srgb = (c) => Math.pow(Math.max(0, Math.min(1, c)), 1 / 2.2)
      const idx = prim.getIndices()
      const n = idx ? idx.getCount() : pos.getCount()
      const P = new Float32Array(pos.getCount() * 3)
      const p = [0, 0, 0]
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, p)
        P[i * 3] = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]
        P[i * 3 + 1] = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]
        P[i * 3 + 2] = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]
      }
      const t = [0, 0]
      for (let f = 0; f + 2 < n; f += 3) {
        const v = [0, 1, 2].map((k) => (idx ? idx.getScalar(f + k) : f + k))
        out.push({
          p: v.map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]),
          uv: uv ? v.map((i) => [...uv.getElement(i, t)]) : null,
          img: tex ? images.get(tex) : null,
          factor,
          paint: paint ? v.map((i) => paint.getElement(i, []).slice(0, 3).map(srgb)) : null,
        })
      }
    }
  }
  return out
}

// ---------------------------------------------------------------- terrain stamps

const N = 768
const GRID = 160
const WOODS = 64

/** A scene seen from above: its height (0..1) and colour in an N x N square, the holes of a ragged scan filled from their edges. */
async function stamp(key) {
  const tris = await triangles(await io.read(raw(key)))
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (const t of tris) for (const [x, , z] of t.p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
  // The middle of the scene: its ragged border is left out.
  // (The desert scene lies at an angle in its box: only its middle is all ground.)
  const cut = key === 'dunes' ? 0.4 : 0.08
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  const half = (Math.min(x1 - x0, z1 - z0) / 2) * (1 - cut)
  const h = new Float32Array(N * N).fill(-Infinity)
  const rgb = new Uint8Array(N * N * 3)
  const px = (x) => ((x - (cx - half)) / (2 * half)) * N
  const pz = (z) => ((z - (cz - half)) / (2 * half)) * N
  for (const t of tris) {
    const [ax, bx, ccx] = t.p.map((p) => px(p[0]))
    const [az, bz, ccz] = t.p.map((p) => pz(p[2]))
    const i0 = Math.max(0, Math.floor(Math.min(ax, bx, ccx))), i1 = Math.min(N - 1, Math.ceil(Math.max(ax, bx, ccx)))
    const j0 = Math.max(0, Math.floor(Math.min(az, bz, ccz))), j1 = Math.min(N - 1, Math.ceil(Math.max(az, bz, ccz)))
    const den = (bz - ccz) * (ax - ccx) + (ccx - bx) * (az - ccz)
    if (i0 > i1 || j0 > j1 || Math.abs(den) < 1e-12) continue
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = i + 0.5, y = j + 0.5
        const l1 = ((bz - ccz) * (x - ccx) + (ccx - bx) * (y - ccz)) / den
        const l2 = ((ccz - az) * (x - ccx) + (ax - ccx) * (y - ccz)) / den
        const l3 = 1 - l1 - l2
        if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue
        const height = l1 * t.p[0][1] + l2 * t.p[1][1] + l3 * t.p[2][1]
        const k = j * N + i
        if (height <= h[k]) continue
        h[k] = height
        let c = [t.factor[0] * 255, t.factor[1] * 255, t.factor[2] * 255]
        if (t.img && t.uv) {
          const u = l1 * t.uv[0][0] + l2 * t.uv[1][0] + l3 * t.uv[2][0]
          const v = l1 * t.uv[0][1] + l2 * t.uv[1][1] + l3 * t.uv[2][1]
          const tx = Math.floor((u - Math.floor(u)) * t.img.w), ty = Math.floor((v - Math.floor(v)) * t.img.h)
          const o = (Math.min(t.img.h - 1, ty) * t.img.w + Math.min(t.img.w - 1, tx)) * t.img.c
          c = [t.img.data[o], t.img.data[o + 1], t.img.data[o + 2]]
        }
        else if (t.paint) c = [0, 1, 2].map((n) => 255 * (l1 * t.paint[0][n] + l2 * t.paint[1][n] + l3 * t.paint[2][n]))
        rgb[k * 3] = c[0]; rgb[k * 3 + 1] = c[1]; rgb[k * 3 + 2] = c[2]
      }
    }
  }
  // Fill what the scan does not cover from the neighbours.
  let holes = []
  for (let k = 0; k < N * N; k++) if (h[k] === -Infinity) holes.push(k)
  while (holes.length) {
    const next = [], fill = []
    for (const k of holes) {
      const i = k % N
      const from = [i > 0 ? k - 1 : -1, i < N - 1 ? k + 1 : -1, k - N, k + N].find((n) => n >= 0 && n < N * N && h[n] !== -Infinity)
      if (from === undefined) next.push(k)
      else fill.push([k, from])
    }
    for (const [k, n] of fill) { h[k] = h[n]; rgb.copyWithin(k * 3, n * 3, n * 3 + 3) }
    if (!fill.length) break
    holes = next
  }
  // A scan of a slope is mostly one tilted plane: take most of the tilt out, leaving its ridges and gullies.
  let sx = 0, sz = 0, sxx = 0
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = i - N / 2, b = j - N / 2, v = h[j * N + i]; sx += a * v; sz += b * v; sxx += a * a }
  const gx = sx / sxx, gz = sz / sxx
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] -= 0.85 * (gx * (i - N / 2) + gz * (j - N / 2))
  const sorted = Float32Array.from(h).sort()
  const lo = sorted[Math.floor(N * N * 0.02)], hi = sorted[Math.floor(N * N * 0.998)]
  for (let k = 0; k < N * N; k++) h[k] = Math.max(0, Math.min(1, (h[k] - lo) / (hi - lo || 1)))
  const relief = await sharp(Buffer.from(Uint8Array.from(h, (v) => Math.round(v * 255))), { raw: { width: N, height: N, channels: 1 } }).blur(1.6).resize(GRID, GRID).raw().toBuffer()
  return { h, rgb, relief: relief.length === GRID * GRID ? relief : Buffer.from(relief.filter((_, i) => i % (relief.length / (GRID * GRID)) === 0)) }
}

/** Where the trees of a scene grow, told by their colour. */
function woodsOf(s, world) {
  const out = Buffer.alloc(WOODS * WOODS)
  if (world === 'red' || world === 'desert') return out
  const step = N / WOODS
  for (let j = 0; j < WOODS; j++) {
    for (let i = 0; i < WOODS; i++) {
      let n = 0, all = 0
      for (let b = 0; b < step; b += 2) for (let a = 0; a < step; a += 2) {
        const k = (Math.floor(j * step + b) * N + Math.floor(i * step + a)) * 3
        const r = s.rgb[k], g = s.rgb[k + 1], bl = s.rgb[k + 2]
        const lum = (r + g + bl) / 3
        if (world === 'country' ? g >= r * 0.97 && g > bl && lum < 120 : lum < 95 && g >= r * 0.95) n++
        all++
      }
      out[j * WOODS + i] = Math.round(255 * Math.min(1, (n / all) * 1.5) * (world === 'snow' ? 0.6 : 1))
    }
  }
  return out
}

async function bakeStamps() {
  const data = {}
  for (const [world, list] of Object.entries(LAND_STAMPS)) {
    for (const [name] of list) {
      const s = await stamp(name)
      writeFileSync(join(CACHE, name + '.rgb'), s.rgb)
      writeFileSync(join(CACHE, name + '.h'), Buffer.from(s.h.buffer))
      data[name] = { relief: s.relief.toString('base64'), woods: woodsOf(s, world).toString('base64') }
      console.log('stamp', name)
    }
  }
  writeFileSync(
    join(ROOT, 'src', 'world', 'terrain', 'stampData.ts'),
    `// Generated by scripts/prepare-arenas.mjs. Do not edit.\nexport const STAMP_SIZE = ${GRID}\nexport const STAMP_WOODS_SIZE = ${WOODS}\nexport const STAMPS: Record<string, { relief: string; woods: string }> = ${JSON.stringify(data)}\n`,
  )
}

// ---------------------------------------------------------------- painted ground

const SIZE = 4096
const hash = (a, b) => { let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j
  const s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v)
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
  return a + (b - a) * s + (c - a + (a - b - c + d) * s) * t
}
const fbm = (x, y) => (noise(x, y) + noise(x * 2.1, y * 2.1) * 0.5 + noise(x * 4.3, y * 4.3) * 0.25) / 1.75
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** Distance to the nearest dirt track: each desert town is joined to its two nearest neighbours. */
const TRACKS = DESERT_TOWNS.flatMap((a) => [...DESERT_TOWNS].filter((b) => b !== a).sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z)).slice(0, 2).map((b) => [a.x, a.z, b.x - a.x, b.z - a.z]))
/** The tracks passing near each 500 m square, so a pixel only measures those. */
const NEAR_TRACKS = new Map()
function track(x, z) {
  const i = Math.floor(x / 500), j = Math.floor(z / 500), key = i * 4096 + j
  let list = NEAR_TRACKS.get(key)
  if (!list) NEAR_TRACKS.set(key, (list = TRACKS.filter((t) => distanceTo(t, (i + 0.5) * 500, (j + 0.5) * 500) < 400)))
  let best = Infinity
  for (const t of list) best = Math.min(best, distanceTo(t, x, z))
  return best
}
function distanceTo([ax, az, dx, dz], x, z) {
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
  return Math.hypot(x - ax - dx * t, z - az - dz * t)
}

/** The ground between (or instead of) the scenes, at a world point. */
function baseColour(world, x, z) {
  const big = fbm(x / 2600 + 11, z / 2600 - 7), small = fbm(x / 140, z / 140), grain = hash(Math.round(x / 12), Math.round(z / 12))
  const speck = 0.9 + 0.2 * grain
  let c
  if (world === 'country') c = mix([74, 98, 52], [124, 128, 72], Math.min(1, Math.max(0, (big - 0.35) * 2.4)))
  else if (world === 'snow') c = mix([222, 228, 236], [188, 196, 206], Math.min(1, Math.max(0, (big - 0.4) * 2)))
  else if (world === 'red') c = mix([150, 74, 46], [184, 118, 70], Math.min(1, Math.max(0, (big - 0.35) * 2.4)))
  else if (world === 'battlefield') {
    c = mix([92, 80, 66], [60, 56, 52], Math.min(1, Math.max(0, (big - 0.4) * 3)))
    // A few broken roads wandering at odd angles: a grid of them would read as rows and columns from above.
    const wx = x + 900 * fbm(x / 2100, z / 2100), wz = z + 900 * fbm(x / 2100 + 31, z / 2100 + 17)
    if ([[0.62, 0.78, 1730], [0.93, -0.36, 2410], [-0.21, 0.98, 3190]].some(([ax, az, gap]) => Math.abs((((wx * ax + wz * az) % gap) + gap) % gap - gap / 2) < 9) && small > 0.3) c = [52, 50, 49]
    // Craters: a black hole with a pale rim of thrown earth.
    const ci = Math.floor(x / 260), cj = Math.floor(z / 260)
    if (hash(ci, cj + 9) < 0.6) {
      const d = Math.hypot(x - (ci + 0.25 + 0.5 * hash(ci + 3, cj)) * 260, z - (cj + 0.25 + 0.5 * hash(ci, cj + 3)) * 260) / (14 + 46 * hash(ci + 5, cj + 5) ** 2)
      if (d < 1) c = mix([28, 24, 22], c, d * d)
      else if (d < 1.6) c = mix([134, 116, 92], c, (d - 1) / 0.6)
    }
    if (fbm(x / 700 - 3, z / 700 + 9) > 0.66) c = mix(c, [30, 28, 27], 0.6)
  } else {
    // The desert: pale sand, darker gravel flats, wind ripples, dry riverbeds, dirt tracks and the worn ground of the towns.
    c = mix([196, 166, 118], [214, 188, 142], small)
    c = mix(c, [158, 132, 98], Math.min(1, Math.max(0, (big - 0.5) * 3.5)))
    const ripple = Math.sin((x * 0.8 + z * 0.6) / 38 + 5 * fbm(x / 420, z / 420))
    c = mix(c, [232, 208, 164], Math.max(0, ripple) * 0.25)
    const wadi = Math.abs(fbm(x / 3400 + 5, z / 3400 + 9) - 0.5)
    if (wadi < 0.012) c = mix([136, 112, 84], c, wadi / 0.012)
    if (track(x + 350 * fbm(x / 900, z / 900), z + 350 * fbm(x / 900 + 7, z / 900)) < 11) c = [150, 126, 96]
    const town = desertTownAt(x, z)
    if (town > 0) c = mix(c, mix([148, 134, 112], [176, 160, 134], fbm(x / 45, z / 45)), town * 0.85)
  }
  return [c[0] * speck, c[1] * speck, c[2] * speck]
}

async function bakeGround(world) {
  const list = LAND_STAMPS[world] ? placements(world) : []
  const scenes = new Map(list.map((p) => [p.stamp, readFileSync(join(CACHE, p.stamp + '.rgb'))]))
  const sum = new Float32Array(SIZE * SIZE * 3), weight = new Float32Array(SIZE * SIZE), top = new Float32Array(SIZE * SIZE)
  const step = (2 * ARENA_HALF) / SIZE
  for (const p of list) {
    const rgb = scenes.get(p.stamp)
    const i0 = Math.max(0, Math.floor((p.cx - p.half + ARENA_HALF) / step)), i1 = Math.min(SIZE - 1, Math.ceil((p.cx + p.half + ARENA_HALF) / step))
    const j0 = Math.max(0, Math.floor((p.cz - p.half + ARENA_HALF) / step)), j1 = Math.min(SIZE - 1, Math.ceil((p.cz + p.half + ARENA_HALF) / step))
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const [wx, wz] = warp(-ARENA_HALF + (i + 0.5) * step, -ARENA_HALF + (j + 0.5) * step)
        const s = stampUv(p, wx, wz)
        if (!s || s.w <= 0) continue
        const o = (Math.min(N - 1, Math.floor(s.v * N)) * N + Math.min(N - 1, Math.floor(s.u * N))) * 3
        const k = j * SIZE + i, w = s.w ** 3
        sum[k * 3] += rgb[o] * w; sum[k * 3 + 1] += rgb[o + 1] * w; sum[k * 3 + 2] += rgb[o + 2] * w
        weight[k] += w
        top[k] = Math.max(top[k], s.w)
      }
    }
  }
  const out = Buffer.alloc(SIZE * SIZE * 3)
  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++) {
      const k = j * SIZE + i
      let c = baseColour(world, -ARENA_HALF + (i + 0.5) * step, -ARENA_HALF + (j + 0.5) * step)
      if (weight[k] > 0) c = mix(c, [sum[k * 3] / weight[k], sum[k * 3 + 1] / weight[k], sum[k * 3 + 2] / weight[k]], Math.min(world === 'desert' ? 0.4 : 0.78, top[k]))
      out[k * 3] = c[0]; out[k * 3 + 1] = c[1]; out[k * 3 + 2] = c[2]
    }
  }
  await sharp(out, { raw: { width: SIZE, height: SIZE, channels: 3 } }).webp({ quality: 82 }).toFile(join(ROOT, 'public', 'terrain', `arena-${world}.webp`))
  // The lobby's picture of the map: the same ground, with the airfields marked.
  const PX = 768, at = (v) => ((v + ARENA_HALF) / (2 * ARENA_HALF)) * PX
  const second = world === 'desert' ? [-9000, -7000, true] : world === 'battlefield' ? [-9000, -7000, true] : [9000, -6500, true]
  const marks = [[0, 0, false], second].map(([x, z, across]) => `<rect x="${at(x) - (across ? 22 : 4)}" y="${at(z) - (across ? 4 : 22)}" width="${across ? 44 : 8}" height="${across ? 8 : 44}" fill="#fff" stroke="#000"/>`).join('')
  await sharp(out, { raw: { width: SIZE, height: SIZE, channels: 3 } }).resize(PX, PX).composite([{ input: Buffer.from(`<svg width="${PX}" height="${PX}">${marks}</svg>`) }]).png({ palette: true }).toFile(join(ROOT, 'public', 'maps', `map-${world}.png`))
  // The same picture with Domination's two bases and three airbases.
  const five = [[-15000, 0, true], [15000, 0, true], [-8500, -4500, false], [0, 3200, true], [8500, -4500, false]]
  const marks5 = five.map(([x, z, across]) => `<rect x="${at(x) - (across ? 22 : 4)}" y="${at(z) - (across ? 4 : 22)}" width="${across ? 44 : 8}" height="${across ? 8 : 44}" fill="#fff" stroke="#000"/>`).join('')
  await sharp(out, { raw: { width: SIZE, height: SIZE, channels: 3 } }).resize(PX, PX).composite([{ input: Buffer.from(`<svg width="${PX}" height="${PX}">${marks5}</svg>`) }]).png({ palette: true }).toFile(join(ROOT, 'public', 'maps', `map-${world}-bases.png`))
  console.log('ground', world)
}

// ---------------------------------------------------------------- buildings

/** The scans of Syria come tilted: stand the ground of a flat scene level (walls cancel out, so the faces' sum points up). */
async function level(doc) {
  let n = [0, 0, 0]
  for (const { p: [a, b, c] } of await triangles(doc)) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    n = [n[0] + u[1] * v[2] - u[2] * v[1], n[1] + u[2] * v[0] - u[0] * v[2], n[2] + u[0] * v[1] - u[1] * v[0]]
  }
  const l = Math.hypot(...n), [x, y, z] = n.map((v) => v / l)
  // The shortest turn that takes (x, y, z) to straight up.
  const q = [-z, 0, x, 1 + y], m = Math.hypot(...q)
  const scene = doc.getRoot().listScenes()[0]
  const holder = doc.createNode('level').setRotation(q.map((v) => v / m))
  for (const child of scene.listChildren()) holder.addChild(child)
  scene.addChild(holder)
  console.log('levelled by', Math.round((Math.acos(y) * 180) / Math.PI), 'degrees')
}

/** Keep the triangles inside an ellipse on the ground, placed relative to the middle of the model (cuts one village out of a scene). */
async function crop(doc, [dx, dz, rx, rz]) {
  const all = await triangles(doc)
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (const t of all) for (const [x, , z] of t.p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
  const cx = (x0 + x1) / 2 + dx, cz = (z0 + z1) / 2 + dz
  for (const node of doc.getRoot().listNodes()) {
    const m = node.getWorldMatrix()
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const pos = prim.getAttribute('POSITION'), idx = prim.getIndices()
      const kept = [], e = [0, 0, 0]
      for (let f = 0; f + 2 < idx.getCount(); f += 3) {
        const v = [0, 1, 2].map((k) => idx.getScalar(f + k))
        let x = 0, z = 0
        for (const i of v) { pos.getElement(i, e); x += (m[0] * e[0] + m[4] * e[1] + m[8] * e[2] + m[12]) / 3; z += (m[2] * e[0] + m[6] * e[1] + m[10] * e[2] + m[14]) / 3 }
        if (((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2 < 1) kept.push(...v)
      }
      prim.setIndices(idx.clone().setArray(Uint32Array.from(kept)))
      compactPrimitive(prim)
    }
  }
}

/** Fewer triangles whatever the seams, then only the corners still used. */
function sloppy(prim, ratio) {
  // Only triangles: a scan may carry stray points or lines.
  if (prim.getMode() !== 4 || !prim.getIndices() || prim.getIndices().getCount() % 3 || prim.getIndices().getCount() < 3) return void prim.dispose()
  const position = prim.getAttribute('POSITION')
  const xyz = new Float32Array(position.getCount() * 3)
  const p = [0, 0, 0]
  for (let i = 0; i < position.getCount(); i++) xyz.set(position.getElement(i, p), i * 3)
  const indices = Uint32Array.from(prim.getIndices().getArray())
  const [kept] = MeshoptSimplifier.simplifySloppy(indices, xyz, 3, null, Math.max(3, Math.floor((indices.length * ratio) / 3) * 3), 1)
  prim.setIndices(prim.getIndices().clone().setArray(Uint32Array.from(kept)))
  compactPrimitive(prim)
}

/** A ruin reduced to `count` triangles, its foot at the origin, `metres` long (its longest side on the ground). */
async function ruin(key, file, metres, count, texture, { tilted = false, cut = null } = {}) {
  const doc = await io.read(raw(key))
  await doc.transform(flatten(), joinPrims(), weld())
  if (cut) await crop(doc, cut)
  if (tilted) await level(doc)
  const tris = () => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices() ?? p.getAttribute('POSITION')).getCount() / 3, 0)
  const before = tris()
  if (before > count) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: count / before, error: 1 }))
  // A photogrammetry mesh is all seams, which the careful simplifier keeps: force what is still too big.
  const ratio = count / tris()
  if (ratio < 0.7) for (const prim of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) sloppy(prim, ratio)
  const all = await triangles(doc)
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, z0 = Infinity, z1 = -Infinity
  for (const t of all) for (const [x, y, z] of t.p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
  const s = metres / Math.max(x1 - x0, z1 - z0)
  // A scan's ground is uneven underneath: sit it on the level that most of it is above.
  if (tilted || cut) y0 = all.flatMap((t) => t.p.map((p) => p[1])).sort((a, b) => a - b)[Math.floor(all.length * 3 * 0.08)]
  const scene = doc.getRoot().listScenes()[0]
  const holder = doc.createNode('holder').setScale([s, s, s]).setTranslation([-((x0 + x1) / 2) * s, -y0 * s, -((z0 + z1) / 2) * s])
  for (const child of scene.listChildren()) holder.addChild(child)
  scene.addChild(holder)
  for (const m of doc.getRoot().listMaterials()) m.setMetallicFactor(0).setRoughnessFactor(1).setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null)
  await doc.transform(prune(), dedup(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [texture, texture] }))
  await io.write(join(MODELS, file), doc)
  console.log(file, Math.round(before), '->', Math.round(tris()))
}

// A photo scan cannot be cut to a few hundred triangles without shredding its texture. These stand-ins are clean instead: pictures of
// the full model on a box (a tall building), or draped over a grid of heights (anything flat). No triangle of the scan is kept.

/** The full model, in metres: its longest side on the ground `metres`, its foot at y = 0, centred. */
async function inMetres(key, metres, { tilted = false, cut = null, whole = false } = {}) {
  const doc = await io.read(raw(key))
  await doc.transform(flatten(), joinPrims(), weld())
  if (cut) await crop(doc, cut)
  if (tilted) await level(doc)
  const all = await triangles(doc)
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, z0 = Infinity, z1 = -Infinity
  for (const t of all) for (const [x, y, z] of t.p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
  // (A building cut out on its own keeps its lowest point as its foot.)
  if (tilted || (cut && !whole)) y0 = all.flatMap((t) => t.p.map((p) => p[1])).sort((a, b) => a - b)[Math.floor(all.length * 3 * 0.08)]
  const s = metres / Math.max(x1 - x0, z1 - z0)
  for (const t of all) t.p = t.p.map(([x, y, z]) => [(x - (x0 + x1) / 2) * s, (y - y0) * s, (z - (z0 + z1) / 2) * s])
  return all
}

/** A picture of the model from one side: `map` takes a point to [across 0..1, down 0..1, nearness]. */
function picture(tris, size, map) {
  const rgba = Buffer.alloc(size * size * 4), depth = new Float32Array(size * size).fill(-Infinity)
  for (const t of tris) {
    const q = t.p.map(map)
    const [ax, bx, cx] = q.map((p) => p[0] * size), [ay, by, cy] = q.map((p) => p[1] * size)
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (Math.abs(den) < 1e-12) continue
    for (let j = Math.max(0, Math.floor(Math.min(ay, by, cy))); j <= Math.min(size - 1, Math.ceil(Math.max(ay, by, cy))); j++) {
      for (let i = Math.max(0, Math.floor(Math.min(ax, bx, cx))); i <= Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx))); i++) {
        const l1 = ((by - cy) * (i + 0.5 - cx) + (cx - bx) * (j + 0.5 - cy)) / den
        const l2 = ((cy - ay) * (i + 0.5 - cx) + (ax - cx) * (j + 0.5 - cy)) / den
        const l3 = 1 - l1 - l2
        if (l1 < -0.01 || l2 < -0.01 || l3 < -0.01) continue
        const near = l1 * q[0][2] + l2 * q[1][2] + l3 * q[2][2], k = j * size + i
        if (near <= depth[k]) continue
        let c = [t.factor[0] * 255, t.factor[1] * 255, t.factor[2] * 255]
        if (t.img && t.uv) {
          const u = l1 * t.uv[0][0] + l2 * t.uv[1][0] + l3 * t.uv[2][0], v = l1 * t.uv[0][1] + l2 * t.uv[1][1] + l3 * t.uv[2][1]
          const o = (Math.min(t.img.h - 1, Math.floor((v - Math.floor(v)) * t.img.h)) * t.img.w + Math.min(t.img.w - 1, Math.floor((u - Math.floor(u)) * t.img.w))) * t.img.c
          c = [t.img.data[o], t.img.data[o + 1], t.img.data[o + 2]]
        }
        depth[k] = near
        rgba.set([c[0], c[1], c[2], 255], k * 4)
      }
    }
  }
  return { rgba, depth }
}

/** One textured mesh, written as a model. `cutOut`: the see-through parts of the picture are holes. */
async function writeTextured(file, positions, uvs, png, cutOut) {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(Float32Array.from(arr)).setBuffer(buffer)
  const normals = []
  for (let i = 0; i < positions.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.slice(i, i + 9)
    const n = [(by - ay) * (cz - az) - (bz - az) * (cy - ay), (bz - az) * (cx - ax) - (bx - ax) * (cz - az), (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)]
    const l = Math.hypot(...n) || 1
    for (let k = 0; k < 3; k++) normals.push(n[0] / l, n[1] / l, n[2] / l)
  }
  const texture = doc.createTexture('t').setMimeType('image/webp').setImage(await sharp(png.data, { raw: { width: png.width, height: png.height, channels: 4 } }).webp({ quality: 85 }).toBuffer())
  const material = doc.createMaterial('m').setBaseColorTexture(texture).setRoughnessFactor(1).setMetallicFactor(0).setDoubleSided(true)
  if (cutOut) material.setAlphaMode('MASK').setAlphaCutoff(0.5)
  const prim = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', positions)).setAttribute('NORMAL', acc('VEC3', normals)).setAttribute('TEXCOORD_0', acc('VEC2', uvs)).setMaterial(material)
  doc.createScene().addChild(doc.createNode('n').setMesh(doc.createMesh().addPrimitive(prim)))
  doc.createExtension(EXTTextureWebP).setRequired(true)
  await io.write(join(MODELS, file), doc)
  console.log(file, positions.length / 9, 'triangles')
}

/** A tall building as a box wearing its four sides and its roof. */
async function box(file, tris, size) {
  const corners = tris.flatMap((t) => t.p)
  const least = (list, i) => list.reduce((m, p) => Math.min(m, p[i]), Infinity), most = (list, i) => list.reduce((m, p) => Math.max(m, p[i]), -Infinity)
  const H = most(corners, 1)
  // The building itself, not the rubble lying round its foot.
  const high = corners.filter((p) => p[1] > H * 0.18)
  const [x0, x1, z0, z1] = [least(high, 0), most(high, 0), least(high, 2), most(high, 2)]
  const w = x1 - x0, d = z1 - z0, down = (y) => 1 - y / H
  const faces = [
    { map: ([x, y, z]) => [(x - x0) / w, down(y), z], q: [[x0, H, z1], [x1, H, z1], [x1, 0, z1], [x0, 0, z1]] },
    { map: ([x, y, z]) => [(x1 - x) / w, down(y), -z], q: [[x1, H, z0], [x0, H, z0], [x0, 0, z0], [x1, 0, z0]] },
    { map: ([x, y, z]) => [(z1 - z) / d, down(y), x], q: [[x1, H, z1], [x1, H, z0], [x1, 0, z0], [x1, 0, z1]] },
    { map: ([x, y, z]) => [(z - z0) / d, down(y), -x], q: [[x0, H, z0], [x0, H, z1], [x0, 0, z1], [x0, 0, z0]] },
    // The roof sits a little down, inside the broken tops of the walls.
    { map: ([x, y, z]) => [(x - x0) / w, (z - z0) / d, y], q: [[x0, H * 0.82, z0], [x1, H * 0.82, z0], [x1, H * 0.82, z1], [x0, H * 0.82, z1]] },
  ]
  const atlas = { data: Buffer.alloc(size * 3 * size * 2 * 4), width: size * 3, height: size * 2 }
  const positions = [], uvs = []
  faces.forEach((f, n) => {
    const { rgba } = picture(tris, size, f.map)
    const col = n % 3, row = Math.floor(n / 3)
    for (let j = 0; j < size; j++) rgba.copy(atlas.data, ((row * size + j) * size * 3 + col * size) * 4, j * size * 4, (j + 1) * size * 4)
    const e = 0.5 / size
    const uv = [[e, e], [1 - e, e], [1 - e, 1 - e], [e, 1 - e]].map(([u, v]) => [(col + u) / 3, (row + v) / 2])
    for (const i of [0, 3, 2, 0, 2, 1]) { positions.push(...f.q[i]); uvs.push(...uv[i]) }
  })
  await writeTextured(file, positions, uvs, atlas, true)
}

/** Anything low: a grid of its heights, with the view from above draped over it. */
async function grid(file, tris, cells, size) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (const t of tris) for (const [x, , z] of t.p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
  const { rgba, depth } = picture(tris, size, ([x, y, z]) => [(x - x0) / (x1 - x0), (z - z0) / (z1 - z0), y])
  const at = (i, j) => {
    const k = Math.min(size - 1, Math.round((j / cells) * size)) * size + Math.min(size - 1, Math.round((i / cells) * size))
    return depth[k] === -Infinity ? null : [x0 + ((x1 - x0) * i) / cells, Math.max(0, depth[k]), z0 + ((z1 - z0) * j) / cells]
  }
  const positions = [], uvs = []
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      const q = [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)]
      const uv = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]].map(([a, b]) => [a / cells, b / cells])
      for (const tri of [[0, 1, 2], [0, 2, 3]]) {
        if (tri.some((n) => !q[n])) continue
        for (const n of tri) { positions.push(...q[n]); uvs.push(...uv[n]) }
      }
    }
  }
  await writeTextured(file, positions, uvs, { data: rgba, width: size, height: size }, true)
}

/**
 * Each prop: the model and its length on the ground (m), then how it is drawn close by and far off:
 * a number keeps the scan's own triangles (that many), ['box', px] or ['grid', cells, px] make a stand-in.
 */
const PROPS = [
  // The two buildings of one scan, each on its own.
  ['house-a', 'building', 46, ['box', 512], ['box', 128], { cut: [-0.58, -0.03, 0.56, 0.42], whole: true }],
  ['house-b', 'building', 46, ['box', 512], ['box', 128], { cut: [0.58, 0, 0.56, 0.42], whole: true }],
  // Light enough to be used with every triangle they have.
  ['ruins', 'ruins', 280, 56000, ['grid', 48, 512]],
  ['street', 'street', 160, 16000, ['grid', 48, 512]],
  ['inn', 'inn', 115, ['grid', 96, 1024], ['grid', 28, 256]],
  ['block', 'block', 210, 22000, ['box', 256]],
  ['flats', 'flats', 68, ['box', 512], ['box', 128]],
  ['mansion', 'mansion', 95, 6984, ['box', 256]],
  ['tower', 'tower', 56, 40000, ['box', 256]],
  ['tank', 'tank', 18, ['grid', 48, 512], ['grid', 12, 128]],
  ['damascus', 'damascus', 540, 24000, ['grid', 40, 512], { tilted: true }],
  ['aleppo', 'aleppo', 250, 16000, ['grid', 36, 512], { tilted: true }],
  // The two villages of the desert scene, each cut out with a little of the sand round it.
  ['village', 'dunes', 340, 14000, ['grid', 40, 512], { cut: [8.5, -5.2, 7.6, 5.6] }],
  ['hamlet', 'dunes', 310, 14000, ['grid', 40, 512], { cut: [-7.6, 3.2, 6.8, 5.2] }],
]

async function bakeProps() {
  const some = process.argv[3]
  for (const [name, key, metres, near, far, how] of PROPS.filter(([n]) => !some || n === some)) {
    for (const [file, what, texture] of [[`${name}.glb`, near, 1024], [`${name}-far.glb`, far, 256]]) {
      if (typeof what === 'number') await ruin(key, file, metres, what, texture, how)
      else if (what[0] === 'box') await box(file, await inMetres(key, metres, how), what[1])
      else await grid(file, await inMetres(key, metres, how), what[1], what[2])
    }
  }
  if (!some || some === 'sky') await bakeSky()
}

/** The haze the battlefield's far ground fades into (the fog colour of FlightWorld). */
const HAZE = [0x8a, 0x66, 0x50]

/**
 * The battlefield's sky. The picture's own horizon lies some degrees above the true one and the far ground is one flat haze, which
 * showed as a hard line: the picture is brought down to the horizon and fades into that haze just above it.
 */
async function bakeSky() {
  const W = 4096, H = 2048, LOWER = 55
  const image = (await io.read(raw('sky'))).getRoot().listTextures()[0].getImage()
  const from = await sharp(image, { limitInputPixels: false }).resize(W, H, { fit: 'fill' }).removeAlpha().raw().toBuffer()
  const out = Buffer.alloc(from.length)
  // The file is upside down: row 0 is straight down, the middle row the horizon.
  for (let row = 0; row < H; row++) {
    const elevation = (row / H - 0.5) * 180
    const t = Math.max(0, Math.min(1, (elevation + 0.2) / 6))
    const clear = t * t * (3 - 2 * t)
    const source = Math.min(H - 1, row + LOWER) * W * 3
    for (let i = 0; i < W * 3; i++) out[row * W * 3 + i] = Math.round(HAZE[i % 3] + (from[source + i] - HAZE[i % 3]) * clear)
  }
  await sharp(out, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 90 }).toFile(join(ROOT, 'public', 'textures', 'sky-battlefield.webp'))
  console.log('sky')
}

const only = process.argv[2]
if (!only || only === 'stamps') await bakeStamps()
if (!only || only === 'ground') for (const w of ['desert', 'country', 'snow', 'red', 'battlefield'].filter((w) => !process.argv[3] || w === process.argv[3])) await bakeGround(w)
if (!only || only === 'props') await bakeProps()
