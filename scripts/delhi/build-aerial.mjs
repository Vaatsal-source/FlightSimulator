/**
 * The aerial picture of New Delhi (public/delhi/aerial-9.webp): the whole mapped region, 4 m to the pixel, painted from the tiles' own data (the ground:
 * lawn, forest, water, aprons and roads; the buildings: each footprint in a roof colour). The terrain shows it under the 3D city, so that land the 3D city
 * has not reached yet (the far tiles) looks like the city and not like bare ground. Run after build-delhi.mjs and build-ground.mjs:
 *
 *   node --import tsx scripts/delhi/build-aerial.mjs
 */
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
import { CITY } from './cities.mjs'
const DIR = join(ROOT, 'public', CITY.dir)
const index = JSON.parse(readFileSync(join(DIR, 'index.json'), 'utf8'))
const X0 = -11000, Z0 = -10000, W_M = 22000, H_M = 20000, PX = 4
const W = W_M / PX, H = H_M / PX
const img = new Uint8Array(W * H * 3)
/** The city's lights at night (windows and streets), painted beside the picture and saved as its own, half-size, image. */
const lightsImg = new Uint8Array(W * H * 3)
let tgt = img
const ab = (p) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }
const hash = (n) => { let h = (Math.imul(n | 0, 2654435761) ^ 0x9e3779b9) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296 }
// The airport's boundary: inside it there is only lawn (and the terminals), whatever the map has there.
const BOUNDARY = JSON.parse(/VIDP_BOUNDARY[^=]*=\s*(\[\[[\s\S]*?\]\])\n/.exec(readFileSync(join(ROOT, 'src', 'config', CITY.prefix + 'Taxi.ts'), 'utf8'))[1])
const TAXI = readFileSync(join(ROOT, 'src', 'config', CITY.prefix + 'Taxi.ts'), 'utf8')
const arr = (name) => JSON.parse(new RegExp(`${name}[^=]*=\\s*(\\[[\\s\\S]*?\\])\\n`).exec(TAXI)[1])
const NODES = arr('VIDP_TAXI_NODES'), EDGES = arr('VIDP_TAXI_EDGES'), PARKING = arr('VIDP_PARKING')
const AIRPORT_TS = readFileSync(join(ROOT, 'src', 'config', CITY.prefix + 'Airport.ts'), 'utf8')
const RUNWAYS = JSON.parse(/VIDP_RUNWAYS[^=]*=\s*(\[[\s\S]*?\n\])/.exec(AIRPORT_TS)[1])
const CEN = { x: -1223, z: 1519 }
const runwayRects = RUNWAYS.map((r) => { const h = (r.headingDeg * Math.PI) / 180; const d = { x: Math.sin(h), z: -Math.cos(h) }; const p0 = (RUNWAYS[0].headingDeg * Math.PI) / 180; const d0 = { x: Math.sin(p0), z: -Math.cos(p0) }; const rt = { x: -d0.z, z: d0.x }; return { cx: CEN.x + d0.x * (r.along ?? 0) + rt.x * (r.across ?? 0), cz: CEN.z + d0.z * (r.along ?? 0) + rt.z * (r.across ?? 0), d, L: r.length, W: r.width } })
const nearRunway = (x, z, m) => runwayRects.some((r) => { const dx = x - r.cx, dz = z - r.cz; const al = dx * r.d.x + dz * r.d.z, ac = -dx * r.d.z + dz * r.d.x; return Math.abs(al) < r.L / 2 + m && Math.abs(ac) < r.W / 2 + m })
const nearTaxi = (x, z, d) => { for (let e = 0; e < EDGES.length; e += 2) { const a = EDGES[e] * 2, b = EDGES[e + 1] * 2; const abx = NODES[b] - NODES[a], abz = NODES[b + 1] - NODES[a + 1]; const t = Math.max(0, Math.min(1, ((x - NODES[a]) * abx + (z - NODES[a + 1]) * abz) / (abx * abx + abz * abz || 1))); if (Math.hypot(x - NODES[a] - abx * t, z - NODES[a + 1] - abz * t) < d) return true } for (const [px, pz] of PARKING) if (Math.hypot(px - x, pz - z) < d) return true; return false }
const inPolygon = (x, z) => { let c = false; for (let i = 0, j = BOUNDARY.length - 1; i < BOUNDARY.length; j = i++) { const [xi, zi] = BOUNDARY[i], [xj, zj] = BOUNDARY[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c } return c }
// The game's own airport zone (src/world/delhi/airportZone.ts): the aerial picture shows nothing there that the 3D city leaves out.
globalThis.__FLYSIM_WORLD__ = CITY.id
const { runwayZone } = await import('../../src/world/delhi/airportZone.ts')
const inAirportZone = (x, z) => runwayZone(x, z)
const centre = (pts, ox, oz) => { let x = 0, z = 0; const n = pts.length / 2; for (let i = 0; i < n; i++) { x += pts[i * 2]; z += pts[i * 2 + 1] } return [ox + x / n, oz + z / n] }
const LAWN = [66, 108, 44], FOREST = [38, 72, 30], DRY = [82, 120, 54], BROWN = [150, 116, 74]
// Open land is dry olive-tan (as the real land is), and the trees stand in it in green patches; the airport's lawns are green.
for (let i = 0; i < W * H; i++) { const n = (hash(i) - 0.5) * 16; img[i * 3] = DRY[0] + n; img[i * 3 + 1] = DRY[1] + n; img[i * 3 + 2] = DRY[2] + n * 0.6 }
const vnoise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi; const s = (t) => t * t * (3 - 2 * t); const a = hash(xi * 7919 + yi * 104729), b = hash((xi + 1) * 7919 + yi * 104729), c = hash(xi * 7919 + (yi + 1) * 104729), d = hash((xi + 1) * 7919 + (yi + 1) * 104729); return a + (b - a) * s(fx) + (c - a) * s(fy) + (a - b - c + d) * s(fx) * s(fy) }
/** Open land with woodland on it: green canopy in blotches and speckle over the tan. */
const woodland = (x, y) => { const n = 0.6 * vnoise(x * 0.035, y * 0.035) + 0.3 * vnoise(x * 0.11, y * 0.11) + 0.35 * hash(x * 4099 + y * 131); if (n > 0.66) { const v = (hash(x * 31 + y * 17) - 0.5) * 22; return [FOREST[0] + 8 + v * 0.5, FOREST[1] + 12 + v, FOREST[2] + 6 + v * 0.4] } const brown = vnoise(x * 0.006 + 40, y * 0.006 + 17) > 0.7; const B = brown ? BROWN : DRY; return [B[0] + (hash(x * 13 + y * 7) - 0.5) * 16, B[1] + (hash(x * 13 + y * 7) - 0.5) * 16, B[2] + (hash(x * 13 + y * 7) - 0.5) * 10] }

function fill(pts, ox, oz, rgb, alpha = 1) {
  // Scanline even-odd fill of a polygon (points in metres, tile-local; ox, oz the tile's corner).
  const n = pts.length / 2
  const px = new Float64Array(n), pz = new Float64Array(n)
  let zmin = Infinity, zmax = -Infinity
  for (let i = 0; i < n; i++) { px[i] = (ox + pts[i * 2] - X0) / PX; pz[i] = (oz + pts[i * 2 + 1] - Z0) / PX; zmin = Math.min(zmin, pz[i]); zmax = Math.max(zmax, pz[i]) }
  for (let y = Math.max(0, Math.floor(zmin)); y <= Math.min(H - 1, Math.ceil(zmax)); y++) {
    const yc = y + 0.5
    const xs = []
    for (let i = 0, j = n - 1; i < n; j = i++) if ((pz[i] > yc) !== (pz[j] > yc)) xs.push(px[i] + ((yc - pz[i]) * (px[j] - px[i])) / (pz[j] - pz[i]))
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x < Math.min(W, Math.ceil(xs[k + 1] - 0.5)); x++) { const o = (y * W + x) * 3; const c = typeof rgb === 'function' ? rgb(x, y) : rgb; if (alpha >= 1) { tgt[o] = c[0]; tgt[o + 1] = c[1]; tgt[o + 2] = c[2] } else { tgt[o] = tgt[o] * (1 - alpha) + c[0] * alpha; tgt[o + 1] = tgt[o + 1] * (1 - alpha) + c[1] * alpha; tgt[o + 2] = tgt[o + 2] * (1 - alpha) + c[2] * alpha } }
    }
  }
}
function line(pts, ox, oz, rgb, half) {
  const n = pts.length / 2
  for (let i = 0; i + 1 < n; i++) {
    const x0 = (ox + pts[i * 2] - X0) / PX, z0 = (oz + pts[i * 2 + 1] - Z0) / PX, x1 = (ox + pts[i * 2 + 2] - X0) / PX, z1 = (oz + pts[i * 2 + 3] - Z0) / PX
    const len = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) * 1.5))
    for (let s = 0; s <= len; s++) {
      const cx = x0 + ((x1 - x0) * s) / len, cz = z0 + ((z1 - z0) * s) / len
      for (let dz = -half; dz <= half; dz++) for (let dx = -half; dx <= half; dx++) {
        const x = Math.round(cx) + dx, y = Math.round(cz) + dz
        if (x < 0 || y < 0 || x >= W || y >= H) continue
        const o = (y * W + x) * 3; tgt[o] = rgb[0]; tgt[o + 1] = rgb[1]; tgt[o + 2] = rgb[2]
      }
    }
  }
}
const ROOFS = [[181, 87, 58], [164, 69, 47], [200, 105, 63], [112, 117, 124], [169, 165, 156], [214, 205, 188], [122, 82, 56], [226, 220, 206], [90, 120, 150], [181, 87, 58]]
// Land the map has no landcover for (large parts of the countryside) is woodland and fields too, not bare ground.
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = woodland(x, y); const o = (y * W + x) * 3; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2] }
// Barcelona: the Mediterranean (and its beach), from the baked coast grid.
if (CITY.id === 'barcelona') {
  const { seaDistance } = await import('../../src/config/barcelonaSeaField.ts')
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = seaDistance(X0 + x * PX, Z0 + y * PX)
    if (d > 45) continue
    const o = (y * W + x) * 3
    let c
    if (d > 0) c = [214, 196, 150] // the beach
    else { const t = Math.min(1, -d / 2500); c = [28 - 14 * t, 105 - 55 * t, 118 - 52 * t] }
    img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]
  }
}
// The airport zone first: green lawn over its boundary, its runways and a margin round its taxiways.
const { VIDP_BOUNDARY: BND, VIDP_TAXI_NODES: TN, VIDP_TAXI_EDGES: TE } = await import('../../src/config/cityTaxi.ts')
const { AIRPORT_HULL } = await import('../../src/world/delhi/airportZone.ts')
const { airportRunways } = await import('../../src/game/airportGeometry.ts')
const { getAirport } = await import('../../src/config/airports.ts')
const lawn = (x, y) => { const v = (hash(x * 31 + y * 17) - 0.5) * 14; return [LAWN[0] + v, LAWN[1] + v, LAWN[2] + v * 0.6] }
fill(BND.flat(), 0, 0, lawn)
fill(AIRPORT_HULL.flat(), 0, 0, lawn)
for (const r of airportRunways(getAirport(CITY.code === 'LEBL' ? 'lebl' : 'vidp'))) {
  const h = (r.rect.headingDeg * Math.PI) / 180, d = [Math.sin(h), -Math.cos(h)], n = [-d[1], d[0]]
  const hl = r.rect.length / 2 + 140, hw = r.rect.width / 2 + 140
  fill([[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b]) => [r.rect.cx + d[0] * hl * a + n[0] * hw * b, r.rect.cz + d[1] * hl * a + n[1] * hw * b]), 0, 0, lawn)
}
for (let e = 0; e < TE.length; e += 2) { const a = TE[e] * 2, b = TE[e + 1] * 2; const dx = TN[b] - TN[a], dz = TN[b + 1] - TN[a + 1], l = Math.hypot(dx, dz) || 1; const nx = (-dz / l) * 150, nz = (dx / l) * 150; fill([TN[a] + nx, TN[a + 1] + nz, TN[b] + nx, TN[b + 1] + nz, TN[b] - nx, TN[b + 1] - nz, TN[a] - nx, TN[a + 1] - nz], 0, 0, lawn) }
let nb = 0
for (const [i, j] of index.tiles) {
  const ox = i * 1000, oz = j * 1000
  const gp = join(DIR, `g_${i}_${j}.bin`)
  const tp = join(DIR, `t_${i}_${j}.bin`)
  if (existsSync(gp)) {
    const v = new DataView(ab(gp))
    // (readFileSync's buffer may be pooled: the slice above copies it.)
    let o = 0
    const na = v.getUint32(o, true); o += 4
    const areas = []
    for (let a = 0; a < na; a++) { const kind = v.getUint8(o), n = v.getUint16(o + 2, true); o += 4; const pts = []; for (let k = 0; k < n; k++) { pts.push(v.getInt16(o, true) / 10, v.getInt16(o + 2, true) / 10); o += 4 } areas.push({ kind, pts }) }
    const nl = v.getUint32(o, true); o += 4
    const lines = []
    for (let l = 0; l < nl; l++) { const cls = v.getUint8(o), half = v.getUint8(o + 1) / 10, n = v.getUint16(o + 2, true); o += 4; const pts = []; for (let k = 0; k < n; k++) { pts.push(v.getInt16(o, true) / 10, v.getInt16(o + 2, true) / 10); o += 4 } lines.push({ cls, half, pts }) }
    for (const a of areas) {
      const [ax, az] = centre(a.pts, ox, oz)
      if (a.kind !== 8 && inAirportZone(ax, az)) continue // lawn
      if (a.kind === 5) fill(a.pts, ox, oz, [44, 68, 84])
      else if (a.kind === 8) fill(a.pts, ox, oz, [150, 146, 138])
      else if (a.kind === 3) fill(a.pts, ox, oz, (x, y) => { const v = (hash(x * 31 + y * 17) - 0.5) * 20; return [FOREST[0] + v * 0.5, FOREST[1] + v, FOREST[2] + v * 0.4] })
      // Everything else that is not built on is forest, as in the 3D city: houses, roads and water are painted over it.
      else if (a.kind === 4) { const FL = [[160, 110, 70], [215, 190, 115], [140, 105, 65], [130, 165, 80], [190, 155, 95]][Math.floor(hash(Math.round(ax) * 31 + Math.round(az)) * 5)]; fill(a.pts, ox, oz, (x, y) => { const v = (hash(x * 7 + y * 3) - 0.5) * 14; return [FL[0] + v, FL[1] + v, FL[2] + v * 0.6] }) }
      else if (a.kind === 6) fill(a.pts, ox, oz, (x, y) => { const v = (hash(x * 7 + y * 3) - 0.5) * 14; return [190 + v, 150 + v, 105 + v * 0.6] })
      else fill(a.pts, ox, oz, woodland)
    }
    for (const l of lines) {
      if (l.cls === 9) line(l.pts, ox, oz, [120, 120, 124], 3)
      else if (l.cls <= 5) {
        line(l.pts, ox, oz, l.cls <= 1 ? [128, 126, 122] : [112, 110, 104], l.cls <= 2 ? 1 : 0)
        if (!l.pts.some((_, q) => q % 2 === 0 && inAirportZone(ox + l.pts[q], oz + l.pts[q + 1]))) { tgt = lightsImg; line(l.pts, ox, oz, l.cls <= 2 ? [255, 190, 110] : [150, 105, 60], 0); tgt = img }
      }
    }
  }
  if (existsSync(tp)) {
    const v = new DataView(ab(tp))
    const nbld = v.getUint32(0, true); let o = 4
    for (let b = 0; b < nbld; b++) {
      const o0 = o
      const nv = v.getUint16(o, true), kind = Math.min(4, v.getUint8(o + 6)), seed = v.getUint8(o + 7); o += 8
      const pts = []
      for (let k = 0; k < nv; k++) { pts.push(v.getInt16(o, true) / 10, v.getInt16(o + 2, true) / 10); o += 4 }
      const [bx, bz] = centre(pts, ox, oz)
      if (kind !== 4 && inAirportZone(bx, bz)) continue
      const roof = kind === 4 ? [205, 205, 205] : kind === 2 ? [150, 156, 162] : ROOFS[seed % ROOFS.length]
      // A shadow to the south-east of the building, as long as it is tall: the city has relief from the air.
      const top = v.getUint16(o0 + 2, true) / 10
      const sh = Math.min(top, 45)
      if (sh > 4) fill(pts.map((q, qi) => q + (qi % 2 === 0 ? sh * 0.42 : sh * 0.3)), ox, oz, [34, 30, 24], 0.5)
      fill(pts, ox, oz, roof)
      { const g = 0.35 + 0.65 * hash(Math.round(bx) * 31 + Math.round(bz)); tgt = lightsImg; fill(pts, ox, oz, [255 * g, 185 * g, 105 * g]); tgt = img }
      nb++
    }
  }
}
console.log('buildings', nb)
await sharp(Buffer.from(img.buffer), { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 80 }).toFile(join(DIR, 'aerial-9.webp'))
console.log('aerial-9.webp', W, 'x', H)
await sharp(Buffer.from(lightsImg.buffer), { raw: { width: W, height: H, channels: 3 } }).resize(W / 2, H / 2).webp({ quality: 70 }).toFile(join(DIR, 'aerial-lights-1.webp'))
console.log('aerial-lights-1.webp')
