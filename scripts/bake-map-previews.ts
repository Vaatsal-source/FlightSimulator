/**
 * Bakes the top-down map picture of one world for the dogfight lobby (public/maps/map-<world>.png): the shaded relief of its terrain with
 * the airfields, runways, cities and ships drawn on it. Run once per world, e.g.
 *
 *   node --import tsx scripts/bake-map-previews.ts urban
 *
 * The world is chosen before anything loads (the same way the terrain worker does), so the pictures come from the game's own terrain code.
 */

import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'

const world = process.argv[2]
if (!['main', 'war', 'desert', 'country', 'naval', 'domination', 'domsea', 'domcity'].includes(world)) throw new Error('usage: bake-map-previews.ts <main|urban|country|naval|domination|domsea|domcity>')
;(globalThis as { __FLYSIM_WORLD__?: string }).__FLYSIM_WORLD__ = world

const [{ reliefPixels }, { naturalHeightAt }, { AIRPORTS }, { CITIES }, { CARRIER_SHIPS }, { runwayEnds }] = await Promise.all([
  import('../src/components/mapData'),
  import('../src/world/terrain/heightField'),
  import('../src/config/airports'),
  import('../src/config/city'),
  import('../src/config/carrier'),
  import('../src/game/airportGeometry'),
])

/** Metres across the picture, per world: the arenas show their 30 to 40 km of action, the island all of it. */
const EXTENT: Record<string, number> = { main: 300_000, war: 300_000, desert: 44_000, country: 36_000, naval: 30_000, domination: 56_000, domsea: 60_000, domcity: 56_000 }
const PX = world === 'main' || world === 'war' ? 640 : 768
const size = EXTENT[world]
const rgb = reliefPixels(size, PX, naturalHeightAt)
const scale = PX / size
const toPx = (x: number, z: number): [number, number] => [(x + size / 2) * scale, (z + size / 2) * scale]

function put(x: number, y: number, c: readonly [number, number, number], a = 1): void {
  const i = Math.round(x)
  const j = Math.round(y)
  if (i < 0 || j < 0 || i >= PX || j >= PX) return
  const o = (j * PX + i) * 3
  rgb[o] = rgb[o] * (1 - a) + c[0] * a
  rgb[o + 1] = rgb[o + 1] * (1 - a) + c[1] * a
  rgb[o + 2] = rgb[o + 2] * (1 - a) + c[2] * a
}

function disc(cx: number, cy: number, r: number, c: readonly [number, number, number], a = 1): void {
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r) put(cx + i, cy + j, c, a)
}

function line(x0: number, y0: number, x1: number, y1: number, w: number, c: readonly [number, number, number], a = 1): void {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)))
  for (let k = 0; k <= n; k++) disc(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, w, c, a)
}

/** A rotated square (a city's street grid). */
function square(cx: number, cy: number, half: number, yaw: number, c: readonly [number, number, number], a: number): void {
  const cs = Math.cos(yaw)
  const sn = Math.sin(yaw)
  const r = Math.ceil(half * Math.SQRT2)
  for (let j = -r; j <= r; j++) {
    for (let i = -r; i <= r; i++) {
      const u = i * cs + j * sn
      const v = -i * sn + j * cs
      if (Math.abs(u) <= half && Math.abs(v) <= half) put(cx + i, cy + j, c, a)
    }
  }
}

// Cities (the desert arena): the street grids as grey blocks with a lighter street pattern.
for (const c of CITIES) {
  const [cx, cy] = toPx(c.x, c.z)
  const half = ((c.blocks * c.pitch) / 2) * scale
  square(cx, cy, half, c.yaw, [124, 124, 132], 0.92)
  square(cx, cy, half * 0.8, c.yaw, [96, 96, 108], 0.55)
  // The streets: a grid of lines, one per row of lots.
  const cs = Math.cos(c.yaw)
  const sn = Math.sin(c.yaw)
  const step = c.pitch * scale
  for (let k = -c.blocks / 2; k <= c.blocks / 2; k++) {
    const o = k * step
    line(cx + o * cs - half * sn, cy + o * sn + half * cs, cx + o * cs + half * sn, cy + o * sn - half * cs, 0, [60, 60, 74], 0.7)
    line(cx - half * cs - o * sn, cy - half * sn + o * cs, cx + half * cs - o * sn, cy + half * sn + o * cs, 0, [60, 60, 74], 0.7)
  }
}

// Runways and airfields.
for (const a of AIRPORTS) {
  if (a.class === 'carrier') continue
  for (const e of runwayEnds(a).filter((_, i) => i % 2 === 0)) {
    const [x0, y0] = toPx(e.threshold.x, e.threshold.z)
    const rad = (e.headingDeg * Math.PI) / 180
    const len = e.runway.def.length
    const x1 = x0 + Math.sin(rad) * len * scale
    const y1 = y0 - Math.cos(rad) * len * scale
    line(x0, y0, x1, y1, world === 'main' ? 1 : 2, [250, 250, 250], 1)
  }
  const [cx, cy] = toPx(a.center.x, a.center.z)
  disc(cx, cy, world === 'main' ? 4 : 6, [20, 20, 28], 1)
  disc(cx, cy, world === 'main' ? 3 : 4, [255, 255, 255], 1)
}

// Ships (the naval arena): each carrier as a long grey hull with a white mark, and its escorts as dots.
if (world === 'naval') {
  for (const s of CARRIER_SHIPS) {
    const [cx, cy] = toPx(s.deckCenter.x, s.deckCenter.z)
    const rad = (s.headingDeg * Math.PI) / 180
    const dx = Math.sin(rad) * 14
    const dy = -Math.cos(rad) * 14
    line(cx - dx, cy - dy, cx + dx, cy + dy, 4, [28, 32, 40], 1)
    line(cx - dx, cy - dy, cx + dx, cy + dy, 3, [214, 218, 224], 1)
    disc(cx + dx, cy + dy, 3, [255, 255, 255], 1)
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2
      disc(cx + Math.cos(a) * 34, cy + Math.sin(a) * 34, 3, [240, 240, 240], 0.95)
    }
  }
}

// The Domination maps: each team's base in its colour, the three airbases with the zone that holds each, and the edge of the play zone.
if (world.startsWith('dom')) {
  const { dominationMapForWorld, sitesOf } = await import('../src/game/domination')
  const map = dominationMapForWorld(world as 'domination' | 'domsea' | 'domcity')!
  const ring = (cx: number, cy: number, r: number, w: number, c: readonly [number, number, number], a: number, dash = 0): void => {
    const n = Math.ceil(2 * Math.PI * r)
    for (let k = 0; k < n; k++) {
      if (dash && Math.floor(k / dash) % 2) continue
      const t = (k / n) * Math.PI * 2
      disc(cx + Math.cos(t) * r, cy + Math.sin(t) * r, w, c, a)
    }
  }
  const [mx, my] = toPx(0, 0)
  ring(mx, my, map.playRadius * scale, 1, [255, 90, 74], 0.9, 9)
  for (const s of sitesOf(map)) {
    const [cx, cy] = toPx(s.x, s.z)
    ring(cx, cy, s.radius * scale, 1, [255, 255, 255], 0.9)
    disc(cx, cy, 7, [255, 214, 74], 1)
  }
  for (const [team, colour] of [['red', [255, 74, 74]], ['blue', [74, 140, 255]]] as const) {
    const base = map.bases[team]
    const airport = map.airports.find((a) => a.id === base.airportId)
    const ship = CARRIER_SHIPS.find((c) => c.id === base.airportId)
    const at = airport?.center ?? ship?.deckCenter
    if (!at) continue
    const [cx, cy] = toPx(at.x, at.z)
    disc(cx, cy, 9, [20, 20, 28], 1)
    disc(cx, cy, 7, colour, 1)
  }
}

// North arrow and a scale bar (5 km on the arenas).
const bar = world === 'main' || world === 'war' ? 50_000 : 5_000
line(28, PX - 24, 28 + bar * scale, PX - 24, 2, [255, 255, 255], 1)
line(28, PX - 30, 28, PX - 18, 1, [255, 255, 255], 1)
line(28 + bar * scale, PX - 30, 28 + bar * scale, PX - 18, 1, [255, 255, 255], 1)
line(PX - 28, 44, PX - 28, 18, 1, [255, 255, 255], 1)
line(PX - 28, 18, PX - 34, 30, 1, [255, 255, 255], 1)
line(PX - 28, 18, PX - 22, 30, 1, [255, 255, 255], 1)

// PNG encoder (truecolour, no filter): a few lines, so no image library is needed.
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf: Buffer): number => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type: string, data: Buffer): Buffer => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(PX, 0)
ihdr.writeUInt32BE(PX, 4)
ihdr[8] = 8
ihdr[9] = 2
const raw = Buffer.alloc((PX * 3 + 1) * PX)
for (let j = 0; j < PX; j++) {
  raw[j * (PX * 3 + 1)] = 0
  Buffer.from(rgb.buffer, j * PX * 3, PX * 3).copy(raw, j * (PX * 3 + 1) + 1)
}
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
mkdirSync('public/maps', { recursive: true })
writeFileSync(`public/maps/map-${world}.png`, png)
console.log(`public/maps/map-${world}.png`, png.length, 'bytes')
