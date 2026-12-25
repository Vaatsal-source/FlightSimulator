/**
 * The ground of the New Delhi map from the OpenStreetMap files of fetch-osm.mjs: land cover (woods, grass, farmland, water, built-up land, the airport's
 * aprons) and the linear things on it (roads by class, taxiways, railways, rivers and canals), cut into the same 1 km tiles as the buildings.
 *   public/delhi/g_<ix>_<iz>.bin     read by src/world/delhi/groundTiles.ts
 *
 * Format (little endian), every coordinate an int16 in 0.1 m from the tile's corner (ix * 1000, iz * 1000):
 *   uint32 areas, then per area:  uint8 kind, uint8 0, uint16 vertices, the vertices (x, z)
 *   uint32 lines, then per line:  uint8 class, uint8 half-width (0.1 m), uint16 vertices, the vertices (x, z)
 * Areas are clipped to their tile; lines are cut into the pieces that lie in it.
 *
 *   node scripts/delhi/build-ground.mjs
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const IN = join(ROOT, 'assets-src', 'delhi', 'osm')
const OUT = join(ROOT, 'public', 'delhi')
const ORIGIN = { lat: 28.5562, lon: 77.1 }
const M_LAT = 110574
const M_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180)
const TILE = 1000
const px = (p) => (p.lon - ORIGIN.lon) * M_LON
const pz = (p) => -(p.lat - ORIGIN.lat) * M_LAT

// Area kinds: 0 homes, 1 commercial and industry, 2 grass and parks, 3 woods, 4 farmland, 5 water, 6 bare ground, 7 cemetery, 8 apron
const areaKind = (t) => {
  const l = t.landuse, n = t.natural, le = t.leisure
  if (t.aeroway === 'apron') return 8
  if (n === 'water' || n === 'wetland') return 5
  if (n === 'wood' || n === 'scrub' || l === 'forest' || l === 'orchard' || le === 'nature_reserve') return 3
  if (n === 'sand' || n === 'bare_rock' || l === 'construction' || l === 'brownfield' || l === 'railway') return 6
  if (l === 'farmland' || l === 'farmyard') return 4
  if (l === 'cemetery') return 7
  if (l === 'residential') return 0
  if (l === 'commercial' || l === 'industrial' || l === 'retail' || l === 'military' || le === 'stadium' || le === 'sports_centre') return 1
  if (l === 'grass' || l === 'meadow' || l === 'greenfield' || l === 'recreation_ground' || l === 'village_green' || n === 'grassland' || le === 'park' || le === 'garden' || le === 'golf_course' || le === 'pitch' || le === 'playground') return 2
  return -1
}
// Line classes: 0 motorway and trunk, 1 primary, 2 secondary, 3 tertiary, 4 residential, 5 service, 6 river, 7 canal and drain, 8 railway, 9 taxiway
const LINE = {
  motorway: [0, 16], trunk: [0, 14], motorway_link: [1, 7], trunk_link: [1, 7], primary: [1, 11], primary_link: [1, 6], secondary: [2, 9], secondary_link: [2, 6],
  tertiary: [3, 7], tertiary_link: [3, 6], unclassified: [4, 5.5], residential: [4, 5.5], living_street: [4, 4.5], service: [5, 3.5],
}
const lineKind = (t) => {
  if (t.aeroway === 'taxiway') return [9, 24]
  if (t.aeroway === 'taxilane') return [9, 15]
  if (t.highway && LINE[t.highway]) return LINE[t.highway]
  if (t.waterway === 'river') return [6, 30]
  if (t.waterway === 'canal') return [7, 12]
  if (t.waterway === 'stream' || t.waterway === 'drain') return [7, 4]
  if (t.railway) return [8, 5]
  return null
}

const area = (v) => {
  let s = 0
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length]
    s += a[0] * b[1] - b[0] * a[1]
  }
  return Math.abs(s) / 2
}
/** Sutherland-Hodgman against one side of a rectangle. */
function clipSide(poly, inside, cut) {
  const out = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const ia = inside(a), ib = inside(b)
    if (ia) out.push(a)
    if (ia !== ib) out.push(cut(a, b))
  }
  return out
}
function clipRect(poly, x0, z0, x1, z1) {
  let p = poly
  const sides = [
    [(q) => q[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(q) => q[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(q) => q[1] >= z0, (a, b) => [a[0] + ((b[0] - a[0]) * (z0 - a[1])) / (b[1] - a[1]), z0]],
    [(q) => q[1] <= z1, (a, b) => [a[0] + ((b[0] - a[0]) * (z1 - a[1])) / (b[1] - a[1]), z1]],
  ]
  for (const [inside, cut] of sides) {
    p = clipSide(p, inside, cut)
    if (p.length < 3) return []
  }
  return p
}

const tiles = new Map()
const tile = (ix, iz) => {
  const k = `${ix}_${iz}`
  if (!tiles.has(k)) tiles.set(k, { ix, iz, areas: [], lines: [] })
  return tiles.get(k)
}
const seen = new Set()
const files = readdirSync(IN).filter((f) => f.startsWith('ground-') || f === 'airport.json')
let nAreas = 0, nLines = 0
for (const f of files) {
  for (const e of JSON.parse(readFileSync(join(IN, f), 'utf8')).elements) {
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 2 || seen.has(e.id)) continue
    const t = e.tags ?? {}
    const pts = e.geometry.map((p) => [px(p), pz(p)])
    const closed = pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]
    const lk = closed && !t.highway ? null : lineKind(t)
    if (lk && !(t.aeroway && closed)) {
      seen.add(e.id)
      nLines++
      // Cut the line into the pieces of each tile (a segment belongs to the tile of its middle).
      let cur = null
      let curKey = ''
      const flush = () => {
        if (cur && cur.pts.length >= 2) tile(cur.ix, cur.iz).lines.push({ cls: lk[0], half: lk[1] / 2, pts: cur.pts })
        cur = null
      }
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1]
        const ix = Math.floor((a[0] + b[0]) / 2 / TILE), iz = Math.floor((a[1] + b[1]) / 2 / TILE)
        const key = `${ix}_${iz}`
        if (key !== curKey) {
          flush()
          cur = { ix, iz, pts: [a] }
          curKey = key
        }
        cur.pts.push(b)
      }
      flush()
      continue
    }
    const kind = areaKind(t)
    if (kind < 0 || !closed) continue
    seen.add(e.id)
    const ring = pts.slice(0, -1)
    const a = area(ring)
    if (a < (kind === 5 ? 80 : 300)) continue
    nAreas++
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
    for (let ix = Math.floor(x0 / TILE); ix <= Math.floor(x1 / TILE); ix++) {
      for (let iz = Math.floor(z0 / TILE); iz <= Math.floor(z1 / TILE); iz++) {
        const c = ring.length > 600 ? ring : clipRect(ring, ix * TILE - 15, iz * TILE - 15, (ix + 1) * TILE + 15, (iz + 1) * TILE + 15)
        if (c.length >= 3 && area(c) > 40) tile(ix, iz).areas.push({ kind, pts: c })
      }
    }
  }
}
let bytes = 0
const index = JSON.parse(readFileSync(join(OUT, 'index.json'), 'utf8'))
index.ground = []
for (const { ix, iz, areas, lines } of tiles.values()) {
  let size = 8
  for (const a of areas) size += 4 + a.pts.length * 4
  for (const l of lines) size += 4 + l.pts.length * 4
  const buf = Buffer.alloc(size)
  let o = 0
  const q = (v, base) => Math.max(-32768, Math.min(32767, Math.round((v - base) * 10)))
  buf.writeUInt32LE(areas.length, o); o += 4
  for (const a of areas) {
    buf.writeUInt8(a.kind, o); buf.writeUInt8(0, o + 1); buf.writeUInt16LE(a.pts.length, o + 2); o += 4
    for (const [x, z] of a.pts) { buf.writeInt16LE(q(x, ix * TILE), o); buf.writeInt16LE(q(z, iz * TILE), o + 2); o += 4 }
  }
  buf.writeUInt32LE(lines.length, o); o += 4
  for (const l of lines) {
    buf.writeUInt8(l.cls, o); buf.writeUInt8(Math.min(255, Math.round(l.half * 10)), o + 1); buf.writeUInt16LE(l.pts.length, o + 2); o += 4
    for (const [x, z] of l.pts) { buf.writeInt16LE(q(x, ix * TILE), o); buf.writeInt16LE(q(z, iz * TILE), o + 2); o += 4 }
  }
  writeFileSync(join(OUT, `g_${ix}_${iz}.bin`), buf)
  index.ground.push([ix, iz])
  bytes += size
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index))
console.log('areas', nAreas, 'lines', nLines, 'tiles', tiles.size, Math.round(bytes / 1024) + ' KB')
