/**
 * The ground of the New Delhi map (public/delhi/g_<ix>_<iz>.bin, see scripts/delhi/build-ground.mjs): land cover as flat coloured patches, roads, taxiways,
 * railways and rivers as ribbons (the main roads with a dashed centre line), and the trees scattered over woods, parks, gardens and the streets' yards.
 * Pure: bytes in, typed arrays out.
 */

import { ShapeUtils, Vector2 } from 'three'
import { IS_BARCELONA } from '../../config/cityWorld'
import { TILE_SIZE, type UvMesh } from './delhiTiles'

export interface Mesh3 {
  positions: Float32Array
  colors: Float32Array
  indices: Uint32Array
}

export interface GroundResult {
  /** Land cover and ribbons, a mesh for each material (each at its own height, so they never fight). */
  grass: UvMesh
  concrete: UvMesh
  asphalt: UvMesh
  /** Water, the railways and the road markings: no texture. */
  plain: UvMesh
  /** Where the trees are wanted: x, z, size, seed for each, in metres from the tile's corner. */
  trees: Float32Array
  /** The concrete edges of the roads (plain). */
  pave: UvMesh
  /** The forest on the open land (grass, farmland, bare ground): x, z, size, seed for each. */
  forest: Float32Array
  /** The lamps for the night: x, y, z (m above the ground), r, g, b for each, in metres from the tile's corner. */
  lights: Float32Array
  /** The apron floodlight masts (the lamp model stands at each): x, z in metres from the tile's corner. */
  masts: Float32Array
}

/** Colours (linear) of the kinds of land: homes, commercial and industry, grass, woods, farmland, water, bare ground, cemetery, apron. */
const AREA_COLOUR: readonly (readonly [number, number, number])[] = [
  [0.96, 0.9, 0.72],
  [0.85, 0.85, 0.86],
  [1.05, 1.02, 0.78],
  [0.56, 0.68, 0.46],
  [1.2, 1.1, 0.62],
  [0.08, 0.2, 0.3],
  [1.25, 1.02, 0.74],
  [0.9, 0.98, 0.78],
  [1.1, 1.08, 1.02],
]
/** The concrete border of an apron. */
const APRON_EDGE: readonly [number, number, number] = [0.62, 0.6, 0.56]
/** The concrete of the roads' edges and of the ground under the houses. */
const PAVE: readonly [number, number, number] = [0.5, 0.49, 0.46]
/** The green of the airport's lawns. */
const LAWN: readonly [number, number, number] = [0.3, 0.46, 0.22]
/** Open land outside the airport: grass: a natural green, with an occasional brown patch (about one in six) and brown fields among it and the trees (green) on it. */
const DRY: readonly [number, number, number] = [0.42, 0.66, 0.26]
/** Ploughed and fallow fields, wheat and young crop (the farmland of the map). */
const FIELDS: readonly (readonly [number, number, number])[] = [[0.78, 0.5, 0.26], [1.0, 0.86, 0.46], [0.6, 0.44, 0.24], [0.6, 0.78, 0.32], [0.88, 0.68, 0.36]]
/** Bare ground. */
const BARE: readonly [number, number, number] = [0.85, 0.62, 0.4]
/** The floor of a mapped wood. */
const WOODS: readonly [number, number, number] = [0.26, 0.4, 0.2]
/** Which texture each kind of land has: 0 grass, 1 concrete, 2 none (water). */
const AREA_MATERIAL = [0, 1, 0, 0, 0, 2, 1, 0, 1]
/** Metres per repeat of the grass, concrete and road textures. */
const TEXEL = { grass: 9, concrete: 24, asphalt: 8 }
/** Height above the ground of each kind of land (m): water over woods over grass, and the aprons over all of them. All of it stays under the runways' pavement (0.065 m), whose markings and lights are above it, so no patch of land or taxiway ever shows through a runway. */
/** Height of the lamp on the floodlight model (m), scaled by LAMP_SCALE. */
export const LAMP_SCALE = 1.35
const AREA_LIFT = [0.004, 0.005, 0.007, 0.009, 0.006, 0.016, 0.005, 0.008, 0.02]
/** Trees to the square metre by kind of land (0 for none). */
const TREE_DENSITY = [1 / 1400, 1 / 4000, 1 / 900, 1 / 150, 0, 0, 1 / 6000, 1 / 700, 0]
const TREE_CAP_PER_TILE = 2800
/** The forest: one tree to this many square metres of open land, and at most this many to a tile. */
const FOREST_AREA = 190
const FOREST_CAP = 2000

/** Line classes: motorway, primary, secondary, tertiary, residential, service, river, canal, railway, taxiway. */
const LINE_COLOUR: readonly (readonly [number, number, number])[] = [
  [0.62, 0.62, 0.64],
  [0.7, 0.7, 0.72],
  [0.78, 0.78, 0.8],
  [0.85, 0.85, 0.86],
  [0.95, 0.94, 0.92],
  [1, 0.98, 0.94],
  [0.09, 0.22, 0.32],
  [0.1, 0.22, 0.28],
  [0.3, 0.27, 0.24],
  [0.4, 0.4, 0.42],
]
const LINE_LIFT = [0.03, 0.03, 0.03, 0.03, 0.03, 0.028, 0.012, 0.012, 0.024, 0.036]

/** Smooth value noise over the lattice (for woods in patches). */
function vnoise(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi
  const s = (t: number): number => t * t * (3 - 2 * t)
  const a = hash(xi * 7919 + yi * 104729), b = hash((xi + 1) * 7919 + yi * 104729), c = hash(xi * 7919 + (yi + 1) * 104729), d = hash((xi + 1) * 7919 + (yi + 1) * 104729)
  return a + (b - a) * s(fx) + (c - a) * s(fy) + (a - b - c + d) * s(fx) * s(fy)
}
const hash = (n: number): number => {
  let h = (n * 2654435761) >>> 0
  h ^= h >>> 15
  h = Math.imul(h, 2246822519) >>> 0
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}

/** Rounds the corners of a polyline (Chaikin's corner cutting), keeping its two ends: the taxiways of the map are straight pieces between a few nodes. */
export function roundPolyline(p: number[], times: number): number[] {
  let q = p
  for (let t = 0; t < times; t++) {
    const n = q.length / 2
    if (n < 3) return q
    const r: number[] = [q[0], q[1]]
    for (let i = 0; i + 1 < n; i++) {
      const x0 = q[i * 2], z0 = q[i * 2 + 1], x1 = q[i * 2 + 2], z1 = q[i * 2 + 3]
      if (i > 0) r.push(0.75 * x0 + 0.25 * x1, 0.75 * z0 + 0.25 * z1)
      if (i + 2 < n) r.push(0.25 * x0 + 0.75 * x1, 0.25 * z0 + 0.75 * z1)
    }
    r.push(q[q.length - 2], q[q.length - 1])
    q = r
  }
  return q
}

class Builder {
  pos: number[] = []
  col: number[] = []
  uv: number[] = []
  idx: number[] = []
  /** `texel`: metres per texture repeat (the coordinates are the world's, so a texture runs on across a tile's edge). */
  constructor(private readonly ox: number, private readonly oz: number, private readonly texel: number) {}
  vertex(x: number, y: number, z: number, c: readonly number[], k = 1): number {
    this.pos.push(x, y, z)
    this.col.push(c[0] * k, c[1] * k, c[2] * k)
    this.uv.push((x + this.ox) / this.texel, (z + this.oz) / this.texel)
    return this.pos.length / 3 - 1
  }
  finish(): UvMesh {
    return { positions: new Float32Array(this.pos), colors: new Float32Array(this.col), uvs: new Float32Array(this.uv), indices: new Uint32Array(this.idx) }
  }
}

function inPolygon(pts: number[], x: number, z: number): boolean {
  let c = false
  const n = pts.length / 2
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2], zi = pts[i * 2 + 1], xj = pts[j * 2], zj = pts[j * 2 + 1]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c
  }
  return c
}

/** The grid of 8 m cells of a tile that something stands on (a building, a road): no tree is planted in them. */
export const CELL = 8
export const CELLS = Math.ceil((TILE_SIZE + 40) / CELL)
export const newOccupancy = (): Uint8Array => new Uint8Array(CELLS * CELLS)
export function markBox(grid: Uint8Array, x0: number, z0: number, x1: number, z1: number): void {
  const i0 = Math.max(0, Math.floor((x0 + 20) / CELL)), i1 = Math.min(CELLS - 1, Math.floor((x1 + 20) / CELL))
  const j0 = Math.max(0, Math.floor((z0 + 20) / CELL)), j1 = Math.min(CELLS - 1, Math.floor((z1 + 20) / CELL))
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) grid[j * CELLS + i] = 1
}
const occupiedByBuilding = (grid: Uint8Array, x: number, z: number): boolean => occupied(grid, x, z)
const occupied = (grid: Uint8Array | undefined, x: number, z: number): boolean => {
  if (!grid) return false
  const i = Math.floor((x + 20) / CELL), j = Math.floor((z + 20) / CELL)
  return i < 0 || j < 0 || i >= CELLS || j >= CELLS || grid[j * CELLS + i] === 1
}

/** Builds a ground tile. `occupancy` holds what the buildings and roads stand on (the roads are added here); `seed` varies the trees from tile to tile. */
export function buildGround(data: ArrayBuffer, ground: number, seed: number, occupancy?: Uint8Array, wantTrees = true, blocked?: (x: number, z: number) => boolean, origin = { x: 0, z: 0 }): GroundResult {
  const v = new DataView(data)
  let o = 0
  const grass = new Builder(origin.x, origin.z, TEXEL.grass)
  const concrete = new Builder(origin.x, origin.z, TEXEL.concrete)
  const asphalt = new Builder(origin.x, origin.z, TEXEL.asphalt)
  const plain = new Builder(origin.x, origin.z, 1)
  /** The concrete edge of the roads and under the houses: plain, not tiled. */
  const pave = new Builder(origin.x, origin.z, 1)
  const nAreas = v.getUint32(o, true)
  o += 4
  const areas: { kind: number; pts: number[] }[] = []
  for (let a = 0; a < nAreas; a++) {
    const kind = Math.min(8, v.getUint8(o))
    const n = v.getUint16(o + 2, true)
    o += 4
    const pts: number[] = []
    for (let i = 0; i < n; i++) {
      pts.push(v.getInt16(o, true) / 10, v.getInt16(o + 2, true) / 10)
      o += 4
    }
    areas.push({ kind, pts })
  }
  const nLines = v.getUint32(o, true)
  o += 4
  const lines: { cls: number; half: number; pts: number[] }[] = []
  for (let l = 0; l < nLines; l++) {
    const cls = Math.min(9, v.getUint8(o))
    // Taxiways are drawn a good deal wider than they are mapped: beside an airliner a real one looks like a lane.
    const half = (v.getUint8(o + 1) / 10) * (cls === 9 ? 1.45 : cls <= 5 ? 0.7 : 1)
    const n = v.getUint16(o + 2, true)
    o += 4
    const pts: number[] = []
    for (let i = 0; i < n; i++) {
      pts.push(v.getInt16(o, true) / 10, v.getInt16(o + 2, true) / 10)
      o += 4
    }
    lines.push({ cls, half, pts })
  }

  // Inside the airport and beside its runways and taxiways the land is one plain lawn: no farmland, bare ground or housing colours.
  const inField = (pts: number[]): boolean => {
    if (!blocked) return false
    let cx = 0, cz = 0
    for (let i = 0; i < pts.length; i += 2) { cx += pts[i]; cz += pts[i + 1] }
    return blocked((cx * 2) / pts.length, (cz * 2) / pts.length)
  }
  const plainLawn = new Set<number>()
  // Thin strips of water (drains and canals mapped as areas) are not drawn: only lakes and the river.
  const thin = (pts: number[]): boolean => {
    let area = 0, per = 0
    const n = pts.length / 2
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      area += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1]
      per += Math.hypot(pts[j * 2] - pts[i * 2], pts[j * 2 + 1] - pts[i * 2 + 1])
    }
    return per > 0 && (Math.abs(area) / per) < 14
  }
  for (let i = areas.length - 1; i >= 0; i--) if (areas[i].kind === 5 && thin(areas[i].pts)) areas.splice(i, 1)
  areas.forEach((a, ai) => {
    if ([0, 1, 3, 4, 6, 7].includes(a.kind) && inField(a.pts)) { a.kind = 2; plainLawn.add(ai) }
    else if (a.kind === 2 && inField(a.pts)) plainLawn.add(ai)
  })
  // Land cover: each patch triangulated, a little lighter or darker from one to the next.
  const contour: Vector2[] = []
  areas.forEach((a, ai) => {
    const n = a.pts.length / 2
    contour.length = 0
    for (let i = 0; i < n; i++) contour.push(new Vector2(a.pts[i * 2], a.pts[i * 2 + 1]))
    let faces: number[][]
    try {
      faces = ShapeUtils.triangulateShape(contour, [])
    } catch {
      return
    }
    const k = plainLawn.has(ai) ? 1 : 0.9 + 0.2 * hash(seed * 7919 + ai)
    if (occupancy && (a.kind === 5 || a.kind === 8)) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
      for (let i = 0; i < n; i++) { x0 = Math.min(x0, a.pts[i * 2]); x1 = Math.max(x1, a.pts[i * 2]); z0 = Math.min(z0, a.pts[i * 2 + 1]); z1 = Math.max(z1, a.pts[i * 2 + 1]) }
      for (let zz = z0; zz <= z1; zz += CELL) for (let xx = x0; xx <= x1; xx += CELL) if (inPolygon(a.pts, xx, zz)) markBox(occupancy, xx, zz, xx, zz)
    }
    // Homes, shops, farmland, bare ground and cemeteries are all the same lawn: no patchwork of colours anywhere.
    // The airport of Barcelona: no ponds or channels, and one green for all its grass (no pale dry or bare patches).
    let airport = false
    if (IS_BARCELONA && blocked) {
      let cx = 0, cz = 0
      for (let i = 0; i < n; i++) { cx += a.pts[i * 2]; cz += a.pts[i * 2 + 1] }
      airport = blocked(cx / n, cz / n)
      if (airport && a.kind === 5) return
    }
    // (inside Barcelona's airport the map's commercial areas are paving like the apron: painted plain they were white patches)
    const ck = airport && a.kind === 1 ? 8 : [0, 1, 4, 6, 7].includes(a.kind) ? 2 : a.kind
    const y = ground + AREA_LIFT[a.kind]
    const b = [grass, concrete, plain][AREA_MATERIAL[ck]]
    const base = b.pos.length / 3
    for (let i = 0; i < n; i++) b.vertex(a.pts[i * 2], y, a.pts[i * 2 + 1], ck === 2 || ck === 3 ? (plainLawn.has(ai) || airport ? LAWN : ck === 3 ? WOODS : a.kind === 4 ? FIELDS[Math.floor(hash(seed * 3 + ai * 7) * FIELDS.length)] : a.kind === 6 || hash(seed * 5 + ai * 11) < 0.16 ? BARE : DRY) : AREA_COLOUR[ck], ck === 8 || ck === 5 ? (IS_BARCELONA && ck === 8 ? 0.84 : k) : 1)
    for (const t of faces) {
      const [p, q, s] = t
      const cross = (a.pts[q * 2 + 1] - a.pts[p * 2 + 1]) * (a.pts[s * 2] - a.pts[p * 2]) - (a.pts[q * 2] - a.pts[p * 2]) * (a.pts[s * 2 + 1] - a.pts[p * 2 + 1])
      b.idx.push(base + p, cross < 0 ? base + s : base + q, cross < 0 ? base + q : base + s)
    }
  })

  // The lamps of the night: street lights along the roads, blue edge lights along the taxiways, floodlights over the aprons.
  const lamps: number[] = []
  const masts: number[] = []
  const lamp = (x: number, y: number, z: number, c: readonly number[]): void => {
    if (lamps.length < 6 * 9000) lamps.push(x, y, z, c[0], c[1], c[2])
  }
  // (No lamps on the aprons: the airport has no light poles.)
  for (const line of lines) {
    const step = line.cls === 9 ? 30 : line.cls <= 2 ? 32 : line.cls <= 5 ? 44 : 0
    if (step === 0) continue
    let run = 0
    for (let i = 0; i + 1 < line.pts.length / 2; i++) {
      const x0 = line.pts[i * 2], z0 = line.pts[i * 2 + 1], x1 = line.pts[i * 2 + 2], z1 = line.pts[i * 2 + 3]
      const len = Math.hypot(x1 - x0, z1 - z0)
      if (len < 0.01) continue
      const ux = (x1 - x0) / len, uz = (z1 - z0) / len
      for (let s = step - (run % step); s < len; s += step) {
        const x = x0 + ux * s, z = z0 + uz * s
        if (line.cls === 9) {
          // The green centreline lights.
          lamp(x, ground + 0.15, z, [0.05, 1, 0.2])
          // The blue edge lights: every other one, so the taxiway is not a haze of dots.
          if (Math.round((run + s) / step) % 2 === 0) {
            lamp(x - uz * line.half, ground + 0.5, z + ux * line.half, [0.05, 0.25, 1])
            lamp(x + uz * line.half, ground + 0.5, z - ux * line.half, [0.05, 0.25, 1])
          }
        } else if (!blocked?.(x, z)) lamp(x - uz * (line.half + 1), ground + 8, z + ux * (line.half + 1), [1, 0.72, 0.36])
      }
      run += len
    }
  }

  // Roads, canals and rivers do not run across the airport: a line is cut where it enters the airport's ground.
  const cut: typeof lines = []
  for (const line of lines) {
    // No canals, streams or drains drawn as blue lines anywhere.
    if (line.cls === 6 || line.cls === 7) continue
    // (Barcelona: the railway runs under the airport in a tunnel; drawn on top it was a pale stripe across the taxiways.)
    if (!blocked || line.cls === 9 || (line.cls === 8 && !IS_BARCELONA)) { cut.push(line); continue }
    let run: number[] = []
    const flush = (): void => { if (run.length >= 4) cut.push({ ...line, pts: run }); run = [] }
    const m = line.pts.length / 2
    for (let i = 0; i < m; i++) {
      const x = line.pts[i * 2], z = line.pts[i * 2 + 1]
      if (blocked(x, z)) { flush(); continue }
      if (i > 0 && run.length > 0) {
        const px = line.pts[i * 2 - 2], pz = line.pts[i * 2 - 1]
        const steps = Math.ceil(Math.hypot(x - px, z - pz) / 30)
        let hit = false
        for (let s = 1; s < steps && !hit; s++) hit = blocked(px + ((x - px) * s) / steps, pz + ((z - pz) * s) / steps)
        if (hit) flush()
      }
      run.push(x, z)
    }
    flush()
  }
  // The airport's aprons and taxiways are mapped in pieces, with gaps between them (grass where the real ground is paved): the pieces are joined here.
  // An apron has a concrete border 9 m wide all round; the end of a taxiway that stops short of another taxiway or an apron is carried on to it.
  {
    const strip = (b: Builder, x0: number, z0: number, x1: number, z1: number, hw: number, c: readonly number[], yy: number): void => {
      const len = Math.hypot(x1 - x0, z1 - z0)
      if (len < 0.5) return
      const nx = (-(z1 - z0) / len) * hw, nz = ((x1 - x0) / len) * hw
      const q = b.vertex(x0 + nx, yy, z0 + nz, c)
      b.vertex(x0 - nx, yy, z0 - nz, c)
      b.vertex(x1 + nx, yy, z1 + nz, c)
      b.vertex(x1 - nx, yy, z1 - nz, c)
      b.idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3)
    }
    const joints: number[] = []
    for (const a of areas) {
      if (a.kind !== 8) continue
      const n = a.pts.length / 2
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n
        // (Barcelona: no concrete border round the aprons)
        if (!IS_BARCELONA) strip(pave, a.pts[i * 2], a.pts[i * 2 + 1], a.pts[j * 2], a.pts[j * 2 + 1], 9, APRON_EDGE, ground + 0.01)
        joints.push(a.pts[i * 2], a.pts[i * 2 + 1], -1)
      }
    }
    const taxis = lines.filter((l) => l.cls === 9)
    taxis.forEach((l, ti) => { for (let i = 0; i < l.pts.length; i += 2) joints.push(l.pts[i], l.pts[i + 1], ti) })
    taxis.forEach((l, ti) => {
      const n = l.pts.length / 2
      if (n < 2) return
      // (the lanes of the gates, a shade narrower than a taxiway, end at the gate: nothing is carried on from them)
      if (l.half < 11.95 * 1.45) return // (the widths are read 1.45 times as wide, above)
      for (const [ex, ez] of [[l.pts[0], l.pts[1]], [l.pts[(n - 1) * 2], l.pts[(n - 1) * 2 + 1]]]) {
        let best = 46, bx = 0, bz = 0
        for (let k = 0; k < joints.length; k += 3) {
          if (joints[k + 2] === ti) continue
          const d = Math.hypot(joints[k] - ex, joints[k + 1] - ez)
          if (d > 2 && d < best) { best = d; bx = joints[k]; bz = joints[k + 1] }
        }
        if (best < 46) strip(asphalt, ex, ez, bx, bz, l.half, LINE_COLOUR[9], ground + LINE_LIFT[9])
      }
    })
  }
  // Lines: a ribbon along each, and a dashed (taxiways: solid yellow) centre line on the main ones.
  for (const line of cut) {
    const l = line.cls === 9 ? { ...line, pts: roundPolyline(line.pts, 3) } : line
    const n = l.pts.length / 2
    const y = ground + LINE_LIFT[l.cls]
    // The roads are drawn narrow and only a little darker than the ground, as on an aerial photograph.
    const colour = l.cls <= 5 ? (LINE_COLOUR[l.cls].map((q) => q * 1.55) as unknown as readonly number[]) : LINE_COLOUR[l.cls]
    const b = l.cls <= 5 || l.cls === 9 ? asphalt : plain
    const left: number[] = []
    for (let i = 0; i < n; i++) {
      const x = l.pts[i * 2], z = l.pts[i * 2 + 1]
      // The direction here: the average of the segment before and the one after.
      let dx = 0, dz = 0
      if (i > 0) { dx += x - l.pts[i * 2 - 2]; dz += z - l.pts[i * 2 - 1] }
      if (i < n - 1) { dx += l.pts[i * 2 + 2] - x; dz += l.pts[i * 2 + 3] - z }
      const len = Math.hypot(dx, dz) || 1
      left.push(-dz / len, dx / len)
    }
    // A road has an edge of concrete: a ribbon a little wider than the road, under it.
    if (l.cls <= 5) {
      const pb = pave.pos.length / 3
      const hw = l.half + 1.8
      for (let i = 0; i < n; i++) {
        const x = l.pts[i * 2], z = l.pts[i * 2 + 1]
        pave.vertex(x + left[i * 2] * hw, y, z + left[i * 2 + 1] * hw, PAVE)
        pave.vertex(x - left[i * 2] * hw, y, z - left[i * 2 + 1] * hw, PAVE)
      }
      for (let i = 0; i + 1 < n; i++) {
        const a = pb + i * 2
        pave.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
      }
    }
    const base = b.pos.length / 3
    for (let i = 0; i < n; i++) {
      const x = l.pts[i * 2], z = l.pts[i * 2 + 1]
      b.vertex(x + left[i * 2] * l.half, y, z + left[i * 2 + 1] * l.half, colour)
      b.vertex(x - left[i * 2] * l.half, y, z - left[i * 2 + 1] * l.half, colour)
      if (occupancy && (l.cls <= 5 || l.cls === 9 || l.cls === 8)) markBox(occupancy, x - l.half - 2, z - l.half - 2, x + l.half + 2, z + l.half + 2)
    }
    for (let i = 0; i + 1 < n; i++) {
      const a = base + i * 2
      b.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
    // A taxiway is a set of pieces of different ways and tiles: a round patch on every bend and end fills the notches between them, so that its edges run clean.
    if (l.cls === 9) {
      for (let i = 0; i < n; i++) {
        // (only where there is something to fill: at the ends and where the line turns)
        if (i > 0 && i < n - 1) {
          const ax = l.pts[i * 2] - l.pts[i * 2 - 2], az = l.pts[i * 2 + 1] - l.pts[i * 2 - 1], bx = l.pts[i * 2 + 2] - l.pts[i * 2], bz = l.pts[i * 2 + 3] - l.pts[i * 2 + 1]
          if (Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)) < 0.12) continue
        }
        const c0 = b.pos.length / 3
        const x = l.pts[i * 2], z = l.pts[i * 2 + 1]
        b.vertex(x, y, z, colour)
        for (let k = 0; k < 14; k++) b.vertex(x + Math.cos((k / 14) * Math.PI * 2) * l.half, y, z + Math.sin((k / 14) * Math.PI * 2) * l.half, colour)
        for (let k = 0; k < 14; k++) b.idx.push(c0, c0 + 1 + ((k + 1) % 14), c0 + 1 + k)
      }
    }
    // The centre line.
    const marked = l.cls <= 3 || l.cls === 9
    if (!marked) continue
    const mw = l.cls === 9 ? 0.18 : l.cls === 0 ? 0.22 : 0.15
    const mc = l.cls === 9 ? [0.85, 0.65, 0.1] : [0.8, 0.8, 0.78]
    const my = y + 0.008
    const dash = l.cls === 9 ? 1e9 : 3
    const period = l.cls === 9 ? 1e9 : 9
    let run = 0
    for (let i = 0; i + 1 < n; i++) {
      const x0 = l.pts[i * 2], z0 = l.pts[i * 2 + 1], x1 = l.pts[i * 2 + 2], z1 = l.pts[i * 2 + 3]
      const len = Math.hypot(x1 - x0, z1 - z0)
      if (len < 0.01) continue
      const ux = (x1 - x0) / len, uz = (z1 - z0) / len
      let s = 0
      while (s < len) {
        const phase = run % period
        const step = Math.min(len - s, phase < dash ? dash - phase : period - phase)
        if (phase < dash) {
          const ax = x0 + ux * s, az = z0 + uz * s, bx = x0 + ux * (s + step), bz = z0 + uz * (s + step)
          const nx = -uz * mw, nz = ux * mw
          const q = plain.vertex(ax + nx, my, az + nz, mc)
          plain.vertex(ax - nx, my, az - nz, mc)
          plain.vertex(bx + nx, my, bz + nz, mc)
          plain.vertex(bx - nx, my, bz - nz, mc)
          plain.idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3)
        }
        s += step
        run += step
      }
    }
  }

  // The forest: dense woodland over the open land (not the airport, the roads or the buildings).
  const forest: number[] = []
  if (wantTrees) {
    for (let ai = 0; ai < areas.length && forest.length / 4 < FOREST_CAP; ai++) {
      const a = areas[ai]
      // No trees on water, aprons, fields or bare ground.
      if (a.kind === 5 || a.kind === 8 || a.kind === 4 || a.kind === 6) continue
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
      for (let i = 0; i < a.pts.length; i += 2) {
        x0 = Math.min(x0, a.pts[i]); x1 = Math.max(x1, a.pts[i])
        z0 = Math.min(z0, a.pts[i + 1]); z1 = Math.max(z1, a.pts[i + 1])
      }
      const tries = Math.min(5000, Math.round((x1 - x0) * (z1 - z0) / FOREST_AREA))
      for (let t = 0; t < tries && forest.length / 4 < FOREST_CAP; t++) {
        const r1 = hash(seed * 7907 + ai * 613 + t * 2), r2 = hash(seed * 7907 + ai * 613 + t * 2 + 1)
        const x = x0 + (x1 - x0) * r1, z = z0 + (z1 - z0) * r2
        if (x < -10 || x > TILE_SIZE + 10 || z < -10 || z > TILE_SIZE + 10) continue
        if (!inPolygon(a.pts, x, z) || (blocked?.(x, z) ?? false) || occupied(occupancy, x, z)) continue
        // Woods in patches, with clearings between them (not a tree on every spare spot).
        const wx = (x + origin.x) / 70, wz = (z + origin.z) / 70
        if (vnoise(wx, wz) * 0.7 + vnoise(wx * 3.7 + 9, wz * 3.7 + 4) * 0.3 < 0.43) continue
        forest.push(x, z, 1.5 + 1.1 * hash(seed + ai * 17 + t * 5), hash(seed * 11 + ai + t * 3))
      }
    }
  }
  // Land with no landcover in the map (the countryside is often not mapped) is open land like the rest: woods in patches on it as well.
  if (wantTrees) {
    const CG = 25, NG = Math.ceil(TILE_SIZE / CG) + 2
    const covered = new Uint8Array(NG * NG)
    for (const a of areas) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
      for (let i = 0; i < a.pts.length; i += 2) { x0 = Math.min(x0, a.pts[i]); x1 = Math.max(x1, a.pts[i]); z0 = Math.min(z0, a.pts[i + 1]); z1 = Math.max(z1, a.pts[i + 1]) }
      for (let gz = Math.max(0, Math.floor(z0 / CG)); gz <= Math.min(NG - 1, Math.floor(z1 / CG)); gz++) {
        for (let gx = Math.max(0, Math.floor(x0 / CG)); gx <= Math.min(NG - 1, Math.floor(x1 / CG)); gx++) {
          if (!covered[gz * NG + gx] && inPolygon(a.pts, (gx + 0.5) * CG, (gz + 0.5) * CG)) covered[gz * NG + gx] = 1
        }
      }
    }
    const tries = Math.round((TILE_SIZE * TILE_SIZE) / FOREST_AREA)
    for (let t = 0; t < tries && forest.length / 4 < FOREST_CAP; t++) {
      const x = hash(seed * 4001 + t * 2) * TILE_SIZE, z = hash(seed * 4001 + t * 2 + 1) * TILE_SIZE
      if (covered[Math.floor(z / CG) * NG + Math.floor(x / CG)] || (blocked?.(x, z) ?? false) || occupied(occupancy, x, z)) continue
      const wx = (x + origin.x) / 70, wz = (z + origin.z) / 70
      if (vnoise(wx, wz) * 0.7 + vnoise(wx * 3.7 + 9, wz * 3.7 + 4) * 0.3 < 0.43) continue
      forest.push(x, z, 1.5 + 1.1 * hash(seed + t * 5), hash(seed * 11 + t * 3))
    }
  }
  // Trees: scattered over the land that has them, away from buildings and roads, thicker in woods.
  const trees: number[] = []
  const treeBlocked = (x: number, z: number): boolean => occupied(occupancy, x, z) || (blocked?.(x, z) ?? false)
  if (wantTrees) {
    for (let ai = 0; ai < areas.length && trees.length / 4 < TREE_CAP_PER_TILE; ai++) {
      const a = areas[ai]
      const density = TREE_DENSITY[a.kind]
      if (density === 0) continue
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
      for (let i = 0; i < a.pts.length; i += 2) {
        x0 = Math.min(x0, a.pts[i]); x1 = Math.max(x1, a.pts[i])
        z0 = Math.min(z0, a.pts[i + 1]); z1 = Math.max(z1, a.pts[i + 1])
      }
      const tries = Math.min(4000, Math.round(((x1 - x0) * (z1 - z0)) * density))
      for (let t = 0; t < tries; t++) {
        const r1 = hash(seed * 104729 + ai * 977 + t * 2), r2 = hash(seed * 104729 + ai * 977 + t * 2 + 1)
        const x = x0 + (x1 - x0) * r1, z = z0 + (z1 - z0) * r2
        if (x < -10 || x > TILE_SIZE + 10 || z < -10 || z > TILE_SIZE + 10) continue
        if (!inPolygon(a.pts, x, z) || treeBlocked(x, z)) continue
        trees.push(x, z, 0.75 + 0.7 * hash(seed + ai * 31 + t * 7), hash(seed * 13 + ai + t * 3))
      }
    }
  }
  if (wantTrees && occupancy) {
    // Street trees: along the streets, every so often, on either side.
    for (let li = 0; li < lines.length && trees.length / 4 < TREE_CAP_PER_TILE; li++) {
      const l = lines[li]
      if (l.cls < 2 || l.cls > 5) continue
      const n = l.pts.length / 2
      let run = 0
      for (let i = 0; i + 1 < n; i++) {
        const x0 = l.pts[i * 2], z0 = l.pts[i * 2 + 1], x1 = l.pts[i * 2 + 2], z1 = l.pts[i * 2 + 3]
        const len = Math.hypot(x1 - x0, z1 - z0)
        if (len < 0.1) continue
        const ux = (x1 - x0) / len, uz = (z1 - z0) / len
        for (let s = 14 - (run % 14); s < len; s += 14) {
          for (const side of [-1, 1]) {
            const r = hash(seed * 15485863 + li * 131 + i * 17 + s * 3 + side)
            if (r > 0.28) continue
            const off = (l.half + 3.2) * side
            const x = x0 + ux * s - uz * off, z = z0 + uz * s + ux * off
            if (x < -10 || x > TILE_SIZE + 10 || z < -10 || z > TILE_SIZE + 10 || (blocked?.(x, z) ?? false) || occupiedByBuilding(occupancy, x, z)) continue
            trees.push(x, z, 0.8 + 0.5 * r, hash(seed + li + s))
          }
        }
        run += len
      }
    }
    // Yard trees: in the free ground between the houses.
    const near = new Uint8Array(CELLS * CELLS)
    for (let j = 3; j < CELLS - 3; j++) {
      for (let i = 3; i < CELLS - 3; i++) {
        let c = 0
        for (let dj = -3; dj <= 3; dj += 2) for (let di = -3; di <= 3; di += 2) c += occupancy[(j + dj) * CELLS + i + di]
        near[j * CELLS + i] = c >= 3 ? 1 : 0
      }
    }
    for (let j = 0; j < CELLS && trees.length / 4 < TREE_CAP_PER_TILE; j++) {
      for (let i = 0; i < CELLS; i++) {
        if (!near[j * CELLS + i] || occupancy[j * CELLS + i]) continue
        const r = hash(seed * 7907 + j * 4999 + i)
        if (r > 0.05) continue
        const x = (i + 0.2 + 0.6 * hash(r * 91 + i)) * CELL - 20, z = (j + 0.2 + 0.6 * hash(r * 53 + j)) * CELL - 20
        if (x < -10 || x > TILE_SIZE + 10 || z < -10 || z > TILE_SIZE + 10 || (blocked?.(x, z) ?? false)) continue
        trees.push(x, z, 0.7 + 0.8 * hash(r * 7 + i * 3 + j), hash(r * 11 + j))
      }
    }
  }
  return { grass: grass.finish(), concrete: concrete.finish(), asphalt: asphalt.finish(), plain: plain.finish(), pave: pave.finish(), trees: new Float32Array(trees), forest: new Float32Array(forest), lights: new Float32Array(lamps), masts: new Float32Array(masts) }
}
