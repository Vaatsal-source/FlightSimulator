/**
 * The New Delhi buildings of public/delhi/t_<ix>_<iz>.bin (see scripts/delhi/build-delhi.mjs) as 3D geometry: each footprint is extruded to its height. Small
 * houses get a hipped roof (a ridge along the long side), the rest a flat roof; the walls carry windows (UVs in floors and bays, for a repeating texture) and the
 * roofs a tile or gravel pattern. A tile at a time and a few buildings per call, so loading one never stalls a frame.
 * Pure (no rendering): the component in DelhiBuildings.tsx feeds it the bytes and puts the result on screen.
 */

import { ShapeUtils, Vector2 } from 'three'

export const TILE_SIZE = 1000

export interface UvMesh {
  positions: Float32Array
  colors: Float32Array
  uvs: Float32Array
  indices: Uint32Array
}

export interface TileGeometry {
  /** Walls with a plastered, tiled facade; with a glass curtain wall; with brick. */
  facade: UvMesh
  glass: UvMesh
  brick: UvMesh
  /** Pitched roofs with tiles; flat roofs. */
  tiles: UvMesh
  flat: UvMesh
  buildings: number
  /** The walls of the terminals: copies of the airport kit's terminal piece, side by side along the outline and stacked. */
  models: KitPlacement[]
  /** The buildings drawn by the city models (public/models/city): x, z, yaw, length, width, height, pick, tint for each, in metres from the tile's corner. */
  city: Float32Array
  /** The ground under each building: paving a little larger than its footprint. */
  pad: UvMesh
  /** In a far tile: the main terminals, built in full (the rest of the tile is plain boxes). */
  extra?: TileGeometry
  /** The same buildings that the city models stand on, extruded from their outline: shown beyond the models' distance. */
  alt?: TileGeometry
}

/** One copy of the kit's terminal piece: where its middle stands (x, z), its height above the ground, its yaw and its stretch along the wall. */
export interface KitPlacement {
  x: number
  z: number
  y: number
  yaw: number
  stretch: number
}

/** The kit's terminal piece is 26 m long, 7.5 m high and 12.5 m deep (4.8 m behind its origin, 7.7 m in front of it). */
/** Size of one tile of the glass curtain wall's picture (m). */
const GLASS_W = 90
const GLASS_H = 60
export const KIT_LENGTH = 28.5
export const KIT_HEIGHT = 7.5
export const KIT_BACK = 4.6

/** Wall colours by kind of building (0 other, 1 homes, 2 offices and shops, 3 industry, 4 terminals and public buildings), before the variation. */
const WALL: readonly (readonly [number, number, number])[] = [
  [0.92, 0.86, 0.74],
  [0.96, 0.84, 0.66],
  [0.64, 0.72, 0.82],
  [0.78, 0.78, 0.76],
  [0.9, 0.9, 0.9],
]
/** Roof colours of the pitched roofs: terracotta tiles, grey tiles and slate. */
const TILES: readonly (readonly [number, number, number])[] = [
  [1, 0.93, 0.86],
  [0.9, 0.78, 0.7],
  [0.78, 0.8, 0.84],
  [0.62, 0.64, 0.68],
]
const FLAT_ROOF: readonly (readonly [number, number, number])[] = [
  [0.85, 0.83, 0.8],
  [1, 0.97, 0.92],
  [0.7, 0.72, 0.74],
]
const FLAT_TEXEL = 6
/** The plasters of the houses: cream, pink, pale green, white, ochre, blue-grey. */
const PASTELS: readonly (readonly [number, number, number])[] = [
  [0.96, 0.9, 0.72],
  [0.95, 0.8, 0.78],
  [0.85, 0.9, 0.8],
  [0.97, 0.95, 0.9],
  [0.94, 0.76, 0.6],
  [0.8, 0.86, 0.92],
  [0.92, 0.86, 0.78],
]
/** The green metal roofs of the terminals. */
const TERMINAL_ROOF: readonly [number, number, number] = [0.55, 0.72, 0.62]

/** The smallest rectangle round a footprint (along its longest edge), as four points. */
function obbOf(pts: number[], nv: number): number[] {
  let ax = 1, az = 0, best = -1
  let cx = 0, cz = 0
  for (let i = 0; i < nv; i++) {
    const j = (i + 1) % nv
    const dx = pts[j * 2] - pts[i * 2], dz = pts[j * 2 + 1] - pts[i * 2 + 1]
    const l = Math.hypot(dx, dz)
    if (l > best) { best = l; ax = dx / l; az = dz / l }
    cx += pts[i * 2] / nv
    cz += pts[i * 2 + 1] / nv
  }
  let a0 = Infinity, a1 = -Infinity, c0 = Infinity, c1 = -Infinity
  for (let i = 0; i < nv; i++) {
    const al = (pts[i * 2] - cx) * ax + (pts[i * 2 + 1] - cz) * az
    const cr = -(pts[i * 2] - cx) * az + (pts[i * 2 + 1] - cz) * ax
    a0 = Math.min(a0, al); a1 = Math.max(a1, al); c0 = Math.min(c0, cr); c1 = Math.max(c1, cr)
  }
  const at = (al: number, cr: number): [number, number] => [cx + ax * al - az * cr, cz + az * al + ax * cr]
  return [...at(a0, c0), ...at(a1, c0), ...at(a1, c1), ...at(a0, c1)]
}

/** A ring pushed outwards by `d` metres (each corner along the bisector of its two edges, kept from spiking). `ccw`: the ring's orientation in x, z (shoelace sum > 0). */
function offsetRing(pts: number[], nv: number, d: number, ccw: boolean): number[] {
  const out: number[] = []
  for (let i = 0; i < nv; i++) {
    const p = (i + nv - 1) % nv, n = (i + 1) % nv
    const e1x = pts[i * 2] - pts[p * 2], e1z = pts[i * 2 + 1] - pts[p * 2 + 1]
    const e2x = pts[n * 2] - pts[i * 2], e2z = pts[n * 2 + 1] - pts[i * 2 + 1]
    const l1 = Math.hypot(e1x, e1z) || 1, l2 = Math.hypot(e2x, e2z) || 1
    // Outward normals of the two edges (to the right of the travel for a ring that is counter-clockwise in x, z with z up; the shoelace sign decides).
    const s = ccw ? 1 : -1
    const n1x = (e1z / l1) * s, n1z = (-e1x / l1) * s
    const n2x = (e2z / l2) * s, n2z = (-e2x / l2) * s
    let bx = n1x + n2x, bz = n1z + n2z
    const bl = Math.hypot(bx, bz)
    if (bl < 1e-6) { bx = n1x; bz = n1z } else { bx /= bl; bz /= bl }
    const cos = Math.max(0.55, bx * n1x + bz * n1z)
    out.push(pts[i * 2] + (bx * d) / cos, pts[i * 2 + 1] + (bz * d) / cos)
  }
  return out
}

/** One floor in height and one window bay in width (m): the texture repeats with them. */
const FLOOR = 3.2
const BAY = 3.4
const ROOF_TEXEL = 2.2

class Acc {
  /** Far tiles: every vertex takes the same plain spot of the texture, so that distant walls and roofs are a flat colour (no windows to shimmer). */
  constructor(private readonly flatUv = false) {}
  pos: number[] = []
  col: number[] = []
  uv: number[] = []
  idx: number[] = []
  v(x: number, y: number, z: number, r: number, g: number, b: number, u: number, w: number): number {
    this.pos.push(x, y, z)
    // Far tiles keep the buildings' own colours (the plain spot of the texture is pale and the materials brighten it: scaled so the colours do not turn white).
    if (this.flatUv) this.col.push(r * 0.5, g * 0.5, b * 0.5)
    else this.col.push(r, g, b)
    if (this.flatUv) this.uv.push(0.09, 0.91)
    else this.uv.push(u, w)
    return this.pos.length / 3 - 1
  }
  mesh(): UvMesh {
    return { positions: new Float32Array(this.pos), colors: new Float32Array(this.col), uvs: new Float32Array(this.uv), indices: new Uint32Array(this.idx) }
  }
}

/** The count of buildings in a tile. */
export function measureTile(data: ArrayBuffer): { buildings: number } {
  return { buildings: new DataView(data).getUint32(0, true) }
}

/** Builds a tile's geometry a few buildings at a time. */
export class TileBuilder {
  private readonly view: DataView
  private o = 4
  private done = 0
  private readonly count: number
  private readonly facade: Acc
  private readonly glass: Acc
  private readonly brick: Acc
  private readonly tiles: Acc
  private readonly flat: Acc
  private readonly contour: Vector2[] = []
  private out: TileGeometry | null = null
  private readonly models: KitPlacement[] = []
  private readonly city: number[] = []
  private readonly pad = new Acc(false)
  /** In a far tile the main terminals are still built in full, by a builder of their own. */
  private big: TileBuilder | null = null
  private alt: TileBuilder | null = null

  /** `ground` is the height of the ground the buildings stand on (m); the geometry is local to the tile's corner. `mark` is told each footprint's box. */
  constructor(
    data: ArrayBuffer,
    private readonly ground: number,
    private readonly mark?: (x0: number, z0: number, x1: number, z1: number) => void,
    /** Far tiles: each building a plain box (its smallest enclosing rectangle), to keep the distance cheap. */
    private readonly low = false,
    /** Buildings that are not built (their centre and kind): the homes and shops that stand where the airport is. */
    private readonly skip?: (x: number, z: number, kind: number) => boolean,
    /** The bigger buildings are the city models rather than extrusions. */
    private readonly useModels = false,
  ) {
    this.view = new DataView(data)
    this.count = this.view.getUint32(0, true)
    this.facade = new Acc(low)
    this.glass = new Acc(low)
    this.brick = new Acc(low)
    this.tiles = new Acc(low)
    this.flat = new Acc(low)
  }

  get finished(): boolean {
    return this.done >= this.count
  }

  get geometry(): TileGeometry {
    if (!this.out) this.out = { models: this.models, facade: this.facade.mesh(), glass: this.glass.mesh(), brick: this.brick.mesh(), tiles: this.tiles.mesh(), flat: this.flat.mesh(), buildings: this.count, city: new Float32Array(this.city), pad: this.pad.mesh(), extra: this.big?.geometry, alt: this.alt?.geometry }
    return this.out
  }

  /** Builds up to `n` more buildings. */
  step(n: number): void {
    const v = this.view
    for (let k = 0; k < n && this.done < this.count; k++, this.done++) {
      const nv = v.getUint16(this.o, true)
      const top = v.getUint16(this.o + 2, true) / 10
      const base = v.getUint16(this.o + 4, true) / 10
      const kind = Math.min(4, v.getUint8(this.o + 6))
      const seed = v.getUint8(this.o + 7)
      this.o += 8
      const pts: number[] = []
      for (let i = 0; i < nv; i++) {
        pts.push(v.getInt16(this.o, true) / 10, v.getInt16(this.o + 2, true) / 10)
        this.o += 4
      }
      if (this.skip) {
        let cx = 0, cz = 0
        for (let i = 0; i < nv; i++) { cx += pts[i * 2]; cz += pts[i * 2 + 1] }
        if (this.skip(cx / nv, cz / nv, kind)) continue
      }
      // A main terminal (a big public building) is never reduced to a box, however far the tile is.
      if (this.low && kind === 4) {
        let sh = 0
        for (let i = 0; i < nv; i++) { const j = (i + 1) % nv; sh += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1] }
        if (Math.abs(sh) / 2 > 600) {
          this.big ??= new TileBuilder(new ArrayBuffer(4), this.ground, undefined, false)
          this.big.building(pts, nv, Math.max(top, base + 1) * 2.1, base, kind, seed)
          continue
        }
      }
      if (this.low) {
        const box = obbOf(pts, nv)
        this.building(box, 4, Math.max(top, base + 1) * (kind === 4 ? 2.1 : 1), base, kind, seed)
      } else this.building(pts, nv, Math.max(top, base + 1) * (kind === 4 ? 2.1 : 1), base, kind, seed)
    }
  }

  private building(pts: number[], nv: number, top: number, base: number, kind: number, seed: number): void {
    // Orientation, so that the walls face outwards, and the box round the footprint.
    let shoelace = 0
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
    let cx = 0, cz = 0
    for (let i = 0; i < nv; i++) {
      const j = (i + 1) % nv
      shoelace += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1]
      minX = Math.min(minX, pts[i * 2]); maxX = Math.max(maxX, pts[i * 2])
      minZ = Math.min(minZ, pts[i * 2 + 1]); maxZ = Math.max(maxZ, pts[i * 2 + 1])
      cx += pts[i * 2] / nv
      cz += pts[i * 2 + 1] / nv
    }
    this.mark?.(minX, minZ, maxX, maxZ)
    const area = Math.abs(shoelace) / 2

    // The long axis (along the longest edge) and the extents along it and across it.
    let axx = 1, axz = 0, best = -1
    for (let i = 0; i < nv; i++) {
      const j = (i + 1) % nv
      const dx = pts[j * 2] - pts[i * 2], dz = pts[j * 2 + 1] - pts[i * 2 + 1]
      const l = Math.hypot(dx, dz)
      if (l > best) { best = l; axx = dx / l; axz = dz / l }
    }
    let a0 = Infinity, a1 = -Infinity, c0 = Infinity, c1 = -Infinity
    for (let i = 0; i < nv; i++) {
      const al = (pts[i * 2] - cx) * axx + (pts[i * 2 + 1] - cz) * axz
      const cr = -(pts[i * 2] - cx) * axz + (pts[i * 2 + 1] - cz) * axx
      a0 = Math.min(a0, al); a1 = Math.max(a1, al); c0 = Math.min(c0, cr); c1 = Math.max(c1, cr)
    }
    const L = a1 - a0, W = c1 - c0
    const boxArea = L * W
    // Concrete under the building (not grass): its footprint box and two metres more, a hair above the ground.
    if (kind !== 4 && boxArea > 20) {
      const ex = 7
      const px = (al: number, cr: number): [number, number] => [cx + axx * al - axz * cr, cz + axz * al + axx * cr]
      const mx = (a0 + a1) / 2, mz = (c0 + c1) / 2
      const cs = [px(mx - L / 2 - ex, mz - W / 2 - ex), px(mx + L / 2 + ex, mz - W / 2 - ex), px(mx + L / 2 + ex, mz + W / 2 + ex), px(mx - L / 2 - ex, mz + W / 2 + ex)]
      const q = cs.map(([x, z]) => this.pad.v(x, this.ground + 0.02, z, 0.5, 0.49, 0.46, 0, 0))
      this.pad.idx.push(q[0], q[2], q[1], q[0], q[3], q[2])
    }
    // The bigger buildings of the map are the author's city models (stood on the mapped footprint, at the mapped height); the rest are built from their outline.
    if (this.useModels && !this.low && kind !== 4 && area > 420 && area < 2800 && nv <= 12 && boxArea > 0 && area / boxArea > 0.62 && top - base >= 7 && Math.min(L, W) >= 7) {
      this.city.push(cx, cz, Math.atan2(-axz, axx), L, W, top - base, ((seed * 37 + Math.floor(cx * 3 + cz * 7)) % 100) / 100, (seed % 16) / 16)
      // The extruded building too, for the far view (the models are drawn only near the camera: a thousand of them were most of the frame's triangles).
      this.alt ??= new TileBuilder(new ArrayBuffer(4), this.ground, undefined, false)
      this.alt.building(pts, nv, top, base, kind, seed)
      return
    }
    const pitched = (kind === 0 || kind === 1) && top - base <= 15 && area <= 700 && nv <= 12 && boxArea > 0 && area / boxArea > 0.55 && Math.min(L, W) >= 3.5
    // A terminal's walls: the kit's terminal piece, repeated along the outline and stacked for the lowest storeys; above them leans an inclined glass wall.
    const kitWalls = !this.low && kind === 4 && area > 600
    const storeysAll = Math.max(1, Math.min(6, Math.round((top - base) / KIT_HEIGHT)))
    // The ground storey is an opaque wall; the one above it (when the terminal has one) is the lounge behind its glass front; then the leaning glass.
    const loungeStoreys = storeysAll >= 2 ? 1 : 0
    const kitStoreys = 1 + loungeStoreys
    if (kitWalls) {
      const s = shoelace > 0 ? 1 : -1
      for (let i = 0; i < nv; i++) {
        const j = (i + 1) % nv
        const ex = pts[j * 2] - pts[i * 2], ez = pts[j * 2 + 1] - pts[i * 2 + 1]
        const len = Math.hypot(ex, ez)
        if (len < 8) continue
        const n = Math.max(1, Math.round(len / KIT_LENGTH))
        // The piece's depth runs inwards from the outline: its local +z points into the building when the outline is counter-clockwise (turned about when not).
        const yaw = Math.atan2(-ez, ex) + (s > 0 ? Math.PI : 0)
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n
          const mx = pts[i * 2] + ex * t, mz = pts[i * 2 + 1] + ez * t
          // The origin is 4.8 m in from the face of the piece.
          const inx = (-ez / len) * s, inz = (ex / len) * s
          for (let st = 1; st <= loungeStoreys; st++) this.models.push({ x: mx + inx * KIT_BACK, z: mz + inz * KIT_BACK, y: this.ground + base + st * KIT_HEIGHT, yaw, stretch: (len / n / KIT_LENGTH) * 1.04 })
        }
      }
    }
    const ridgeH = pitched ? Math.max(1, Math.min(3.4, Math.min(L, W) * 0.3)) : 0
    const eave = this.ground + (pitched ? top - ridgeH : top)
    const y0 = this.ground + base

    const tint = 0.9 + (seed / 255) * 0.2
    const hue = (((seed >> 3) & 7) / 7 - 0.5) * 0.08
    const wc = WALL[kind]
    const tall = top > 28
    const glassy = tall || kind === 2 || kind === 4
    const bricky = !glassy && kind === 1 && (seed & 3) === 0
    // The plastered houses of the city: pastels, a different one for nearly every house.
    const pastel = PASTELS[(seed >> 2) % PASTELS.length]
    const plain = !glassy && !bricky && (kind === 0 || kind === 1)
    const wr = (glassy ? 0.78 : bricky ? 1 : plain ? pastel[0] : wc[0]) * tint + (plain ? 0 : hue)
    const wg = (glassy ? 0.88 : bricky ? 0.97 : plain ? pastel[1] : wc[1]) * tint
    const wb = (glassy ? 1 : bricky ? 0.93 : plain ? pastel[2] : wc[2]) * tint - (plain ? 0 : hue)

    // Walls: one quad per edge, the texture repeating once per floor and bay: glass for towers and offices, brick for some homes, a tiled facade for the rest.
    const w = glassy ? this.glass : bricky ? this.brick : this.facade
    let run = 0
    for (let i = 0; i < (kitWalls ? 0 : nv); i++) {
      const j = (i + 1) % nv
      const x0 = pts[i * 2], z0 = pts[i * 2 + 1], x1 = pts[j * 2], z1 = pts[j * 2 + 1]
      const len = Math.hypot(x1 - x0, z1 - z0)
      // The big glass bays of a terminal are twice the size of a house's windows.
      const bay = kind === 4 ? BAY * 2.4 : BAY
      const gl = w === this.glass
      const u0 = run / (gl ? GLASS_W : bay)
      const u1 = (run + len) / (gl ? GLASS_W : bay)
      run += len
      const hv = (eave - y0) / (w === this.glass ? GLASS_H : kind === 4 ? FLOOR * 2.4 : FLOOR)
      const flip = shoelace > 0
      const a = w.v(x0, y0, z0, wr * 0.8, wg * 0.8, wb * 0.8, u0, 0)
      const b = w.v(x1, y0, z1, wr * 0.8, wg * 0.8, wb * 0.8, u1, 0)
      const c = w.v(x0, eave, z0, wr, wg, wb, u0, hv)
      const d = w.v(x1, eave, z1, wr, wg, wb, u1, hv)
      if (flip) w.idx.push(a, c, b, b, c, d)
      else w.idx.push(a, b, c, b, d, c)
    }

    // The opaque wall of the ground storey: plain pale concrete, a little behind the lounge's face.
    if (kitWalls) {
      const yw = y0 + KIT_HEIGHT
      const sgn = shoelace > 0 ? 1 : -1
      for (let i = 0; i < nv; i++) {
        const j = (i + 1) % nv
        const ex = pts[j * 2] - pts[i * 2], ez = pts[j * 2 + 1] - pts[i * 2 + 1]
        const len = Math.hypot(ex, ez)
        if (len < 0.5) continue
        const ux = ex / len, uz = ez / len
        const nx = -uz * sgn * 0.15, nz = ux * sgn * 0.15
        const x0 = pts[i * 2] + nx - ux * 0.2, z0 = pts[i * 2 + 1] + nz - uz * 0.2
        const x1 = pts[j * 2] + nx + ux * 0.2, z1 = pts[j * 2 + 1] + nz + uz * 0.2
        const f = this.flat
        const a = f.v(x0, y0, z0, 2.0, 1.95, 1.85, x0 / 12, y0 / 12)
        const b = f.v(x1, y0, z1, 2.0, 1.95, 1.85, x1 / 12, y0 / 12)
        const c = f.v(x0, yw, z0, 2.3, 2.25, 2.15, x0 / 12, yw / 12)
        const d = f.v(x1, yw, z1, 2.3, 2.25, 2.15, x1 / 12, yw / 12)
        f.idx.push(a, b, c, b, d, c)
      }
    }
    // The floor of the level under the glass: a dark carpet, so the lounge has a floor to stand on.
    if (kitWalls && eave - (y0 + kitStoreys * KIT_HEIGHT) > 3) {
      const yf = y0 + kitStoreys * KIT_HEIGHT + 0.05
      const fb = this.flat.pos.length / 3
      for (let i = 0; i < nv; i++) this.flat.v(pts[i * 2], yf, pts[i * 2 + 1], 0.2, 0.24, 0.32, pts[i * 2] / 4, pts[i * 2 + 1] / 4)
      this.contour.length = 0
      for (let i = 0; i < nv; i++) this.contour.push(new Vector2(pts[i * 2], pts[i * 2 + 1]))
      let fcs: number[][] = []
      try {
        fcs = ShapeUtils.triangulateShape(this.contour, [])
      } catch {
        fcs = []
      }
      for (const [p, q, s] of fcs) this.flat.idx.push(fb + p, fb + q, fb + s)
    }
    // The inclined glass above the kit's storeys: it leans outwards as it rises, a tan-framed curtain wall of big panes.
    if (kitWalls && eave - (y0 + kitStoreys * KIT_HEIGHT) > 3) {
      const yk = y0 + kitStoreys * KIT_HEIGHT
      const rise = eave - yk
      const lean = Math.min(rise * 0.5, 9)
      const s = shoelace > 0 ? 1 : -1
      const flip = shoelace > 0
      // The top of the wall at every corner is pushed out along the corner's bisector (a mitre), so the walls of two edges meet without a gap.
      const nx: number[] = [], nz: number[] = []
      for (let i = 0; i < nv; i++) {
        const j = (i + 1) % nv
        const ex = pts[j * 2] - pts[i * 2], ez = pts[j * 2 + 1] - pts[i * 2 + 1]
        const l = Math.hypot(ex, ez) || 1
        nx.push((ez / l) * s)
        nz.push((-ex / l) * s)
      }
      const off = (v: number): [number, number] => {
        const p = (v + nv - 1) % nv
        const mx = nx[p] + nx[v], mz = nz[p] + nz[v]
        const k = Math.min(3, 1 / Math.max(0.01, 1 + nx[p] * nx[v] + nz[p] * nz[v])) * lean
        return [mx * k, mz * k]
      }
      let gr = 0
      for (let i = 0; i < nv; i++) {
        const j = (i + 1) % nv
        const x0 = pts[i * 2], z0 = pts[i * 2 + 1], x1 = pts[j * 2], z1 = pts[j * 2 + 1]
        const len = Math.hypot(x1 - x0, z1 - z0)
        if (len < 0.5) continue
        const [o0x, o0z] = off(i), [o1x, o1z] = off(j)
        const u0 = gr / GLASS_W, u1 = (gr + len) / GLASS_W
        gr += len
        const hv = Math.hypot(rise, lean) / GLASS_H
        const a = this.glass.v(x0, yk, z0, 0.9, 0.97, 1, u0, 0)
        const b = this.glass.v(x1, yk, z1, 0.9, 0.97, 1, u1, 0)
        const c = this.glass.v(x0 + o0x, eave, z0 + o0z, 1, 1, 1, u0, hv)
        const d = this.glass.v(x1 + o1x, eave, z1 + o1z, 1, 1, 1, u1, hv)
        if (flip) this.glass.idx.push(a, c, b, b, c, d)
        else this.glass.idx.push(a, b, c, b, d, c)
      }
    }

    // Roof.
    const r = pitched ? this.tiles : this.flat
    if (pitched) {
      const tc = TILES[(seed >> 1) & 3]
      const rr = tc[0] * tint, rg = tc[1] * tint, rb = tc[2] * tint
      // A hipped roof: the ridge runs along the long axis, as long as the house is longer than it is wide.
      const half = Math.max(0, (L - W) / 2)
      const mx = cx + axx * ((a0 + a1) / 2) - axz * ((c0 + c1) / 2)
      const mz = cz + axz * ((a0 + a1) / 2) + axx * ((c0 + c1) / 2)
      const ax = mx - axx * half, az = mz - axz * half
      const bx = mx + axx * half, bz = mz + axz * half
      const ry = eave + ridgeH
      const ia = r.v(ax, ry, az, rr, rg, rb, ax / ROOF_TEXEL, az / ROOF_TEXEL)
      const ib = r.v(bx, ry, bz, rr, rg, rb, bx / ROOF_TEXEL, bz / ROOF_TEXEL)
      const ring: number[] = []
      for (let i = 0; i < nv; i++) ring.push(r.v(pts[i * 2], eave, pts[i * 2 + 1], rr * 0.8, rg * 0.8, rb * 0.8, pts[i * 2] / ROOF_TEXEL, pts[i * 2 + 1] / ROOF_TEXEL))
      const along = (x: number, z: number): number => (x - mx) * axx + (z - mz) * axz
      const toB = (i: number): boolean => {
        const j = (i + 1) % nv
        return along((pts[i * 2] + pts[j * 2]) / 2, (pts[i * 2 + 1] + pts[j * 2 + 1]) / 2) > 0
      }
      const tri = (p: number, q: number, s: number): void => {
        // Up-facing winding, whichever way round the outline is.
        const px = r.pos[p * 3], pz = r.pos[p * 3 + 2], qx = r.pos[q * 3], qz = r.pos[q * 3 + 2], sx = r.pos[s * 3], sz = r.pos[s * 3 + 2]
        const cross = (qz - pz) * (sx - px) - (qx - px) * (sz - pz)
        if (cross < 0) r.idx.push(p, q, s)
        else r.idx.push(p, s, q)
      }
      for (let i = 0; i < nv; i++) {
        const j = (i + 1) % nv
        const ridgeEnd = toB(i) ? ib : ia
        tri(ring[i], ring[j], ridgeEnd)
        // Where the edges change from one end of the ridge to the other, the corner between them closes the slope.
        if (toB(i) !== toB(j)) tri(ring[j], ia, ib)
      }
    } else {
      const fc = kind === 4 ? TERMINAL_ROOF : FLAT_ROOF[seed % 3]
      const rr = fc[0] * tint, rg = fc[1] * tint, rb = fc[2] * tint
      const y = this.ground + top
      const base0 = r.pos.length / 3
      for (let i = 0; i < nv; i++) r.v(pts[i * 2], y, pts[i * 2 + 1], rr, rg, rb, pts[i * 2] / FLAT_TEXEL, pts[i * 2 + 1] / FLAT_TEXEL)
      this.contour.length = 0
      for (let i = 0; i < nv; i++) this.contour.push(new Vector2(pts[i * 2], pts[i * 2 + 1]))
      let faces: number[][]
      try {
        faces = ShapeUtils.triangulateShape(this.contour, [])
      } catch {
        faces = []
      }
      for (const t of faces) {
        const [p, q, s] = t
        const cross = (pts[q * 2 + 1] - pts[p * 2 + 1]) * (pts[s * 2] - pts[p * 2]) - (pts[q * 2] - pts[p * 2]) * (pts[s * 2 + 1] - pts[p * 2 + 1])
        if (cross < 0) r.idx.push(base0 + p, base0 + q, base0 + s)
        else r.idx.push(base0 + p, base0 + s, base0 + q)
      }
      // A terminal's roof: a white metal slab that overhangs the glass walls (with the shaded soffit under it), as the terminals of Delhi's airport have.
      if (!this.low && kind === 4 && area > 600) this.terminalRoof(pts, nv, top, shoelace > 0)
      // The roofs of the city carry a stair head and black water tanks.
      if (!this.low && (kind === 0 || kind === 1) && area > 70 && (seed & 1) === 0) {
        const along = (L / 2 - 2.2) * 0.8
        const sx = cx + axx * ((a0 + a1) / 2) - axz * ((c0 + c1) / 2) + axx * along * 0.5
        const sz = cz + axz * ((a0 + a1) / 2) + axx * ((c0 + c1) / 2) + axz * along * 0.5
        this.roofBox(r, sx, sz, y, axx, axz, 2.8, 2.6, 2.5, [0.86, 0.84, 0.8])
        this.roofBox(r, sx - axx * 4.2, sz - axz * 4.2, y, axx, axz, 1.7, 1.7, 1.6, [0.1, 0.11, 0.13])
      }
    }
  }

  private terminalRoof(pts: number[], nv: number, top: number, ccw: boolean): void {
    const r = this.flat
    const EAVE = 11
    const out = offsetRing(pts, nv, EAVE, ccw)
    const y0 = this.ground + top
    const y1 = y0 + 1.1
    const base = r.pos.length / 3
    // Soffit: the strip between the wall and the edge of the slab, at the eave, facing down; fascia: the edge; top: the slab.
    for (let i = 0; i < nv; i++) {
      r.v(pts[i * 2], y0 - 0.05, pts[i * 2 + 1], 0.45, 0.46, 0.48, pts[i * 2] / 6, pts[i * 2 + 1] / 6)
      r.v(out[i * 2], y0 - 0.05, out[i * 2 + 1], 0.55, 0.56, 0.58, out[i * 2] / 6, out[i * 2 + 1] / 6)
      r.v(out[i * 2], y0, out[i * 2 + 1], 0.95, 0.96, 0.97, out[i * 2] / 6, out[i * 2 + 1] / 6)
      r.v(out[i * 2], y1, out[i * 2 + 1], 0.95, 0.96, 0.97, out[i * 2] / 6, out[i * 2 + 1] / 6)
    }
    const at = (i: number, k: number): number => base + (i % nv) * 4 + k
    for (let i = 0; i < nv; i++) {
      // Both windings: the material is double-sided, and the order of the outline varies.
      r.idx.push(at(i, 0), at(i, 1), at(i + 1, 0), at(i + 1, 0), at(i, 1), at(i + 1, 1))
      r.idx.push(at(i, 2), at(i, 3), at(i + 1, 2), at(i + 1, 2), at(i, 3), at(i + 1, 3))
    }
    // The slab's top: the offset outline, triangulated, in the green-white of the terminal roofs.
    const top0 = r.pos.length / 3
    for (let i = 0; i < nv; i++) r.v(out[i * 2], y1, out[i * 2 + 1], 0.8, 0.9, 0.84, out[i * 2] / 5, out[i * 2 + 1] / 5)
    this.contour.length = 0
    for (let i = 0; i < nv; i++) this.contour.push(new Vector2(out[i * 2], out[i * 2 + 1]))
    let faces: number[][]
    try {
      faces = ShapeUtils.triangulateShape(this.contour, [])
    } catch {
      faces = []
    }
    for (const t of faces) {
      const [p, q, s] = t
      const cross = (out[q * 2 + 1] - out[p * 2 + 1]) * (out[s * 2] - out[p * 2]) - (out[q * 2] - out[p * 2]) * (out[s * 2 + 1] - out[p * 2 + 1])
      if (cross < 0) r.idx.push(top0 + p, top0 + q, top0 + s)
      else r.idx.push(top0 + p, top0 + s, top0 + q)
    }
  }

  /** A box on a roof (a stair head, a tank): four walls and a top, in the roof's mesh. */
  private roofBox(r: Acc, x: number, z: number, y: number, ax: number, az: number, w: number, d: number, h: number, c: readonly [number, number, number]): void {
    const px = -az, pz = ax
    const corner = (a: number, b: number, top: boolean): number => r.v(x + ax * a + px * b, y + (top ? h : 0), z + az * a + pz * b, c[0], c[1], c[2], 0, 0)
    const hw = w / 2, hd = d / 2
    const lo = [corner(-hw, -hd, false), corner(hw, -hd, false), corner(hw, hd, false), corner(-hw, hd, false)]
    const hi = [corner(-hw, -hd, true), corner(hw, -hd, true), corner(hw, hd, true), corner(-hw, hd, true)]
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      r.idx.push(lo[i], lo[j], hi[i], lo[j], hi[j], hi[i], lo[i], hi[i], lo[j], lo[j], hi[i], hi[j])
    }
    r.idx.push(hi[0], hi[1], hi[2], hi[0], hi[2], hi[3], hi[0], hi[2], hi[1], hi[0], hi[3], hi[2])
  }
}

/** A whole tile at once (for tests and small tiles). */
export function buildTile(data: ArrayBuffer, ground: number, mark?: (x0: number, z0: number, x1: number, z1: number) => void, low = false): TileGeometry {
  const b = new TileBuilder(data, ground, mark, low)
  b.step(Number.MAX_SAFE_INTEGER)
  return b.geometry
}

/**
 * Beyond the edge of the mapped region: sparse, irregular villages (not a street grid). Most tiles are empty (fields and forest show there); about a third hold
 * one hamlet whose houses are scattered round a centre, thinning out with distance, at slightly different angles and sizes, never closer than 14 m to each
 * other. Same format as the mapped tiles, so the same builder makes it. Always the same for a tile.
 */
export function proceduralTile(i: number, j: number): ArrayBuffer {
  const hash = (n: number): number => {
    let h = (Math.imul(n | 0, 2654435761) ^ 0x9e3779b9) >>> 0
    h ^= h >>> 15
    h = Math.imul(h, 2246822519) >>> 0
    h ^= h >>> 13
    return (h >>> 0) / 4294967296
  }
  const seed = (i * 73856093) ^ (j * 19349663)
  const list: number[][] = []
  const placed: number[][] = []
  if (hash(seed + 7) < 0.35) {
    const cx = TILE_SIZE * (0.25 + hash(seed + 11) * 0.5), cz = TILE_SIZE * (0.25 + hash(seed + 13) * 0.5)
    const radius = 70 + hash(seed + 17) * 150
    const base = hash(seed + 19) * Math.PI
    const n = Math.round(radius / 5)
    for (let k = 0; k < n * 3 && placed.length < n; k++) {
      const r = (q: number): number => hash(seed + k * 131 + q * 31)
      const rr = radius * Math.sqrt(r(0)) * (0.35 + 0.65 * r(1))
      const ang = r(2) * Math.PI * 2
      const x = cx + Math.cos(ang) * rr, z = cz + Math.sin(ang) * rr
      if (x < 12 || z < 12 || x > TILE_SIZE - 12 || z > TILE_SIZE - 12) continue
      if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < 14 + (p[2] + 5))) continue
      const w = 7 + r(3) * 7, d = 7 + r(4) * 6
      placed.push([x, z, Math.max(w, d) / 2])
      const rot = base + (r(5) - 0.5) * 0.9
      const c = Math.cos(rot), sn = Math.sin(rot)
      const pts = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => [x + u * c - v * sn, z + u * sn + v * c])
      list.push([...pts.flat(), 3 + r(6) * 4, 1, Math.floor(r(7) * 255)])
    }
  }
  const buf = new ArrayBuffer(4 + list.length * (8 + 16))
  const v = new DataView(buf)
  v.setUint32(0, list.length, true)
  let o = 4
  for (const [ax, az, bx, bz, cx2, cz2, dx2, dz2, top, kind, seed] of list) {
    v.setUint16(o, 4, true)
    v.setUint16(o + 2, Math.round(top * 10), true)
    v.setUint16(o + 4, 0, true)
    v.setUint8(o + 6, kind)
    v.setUint8(o + 7, seed)
    o += 8
    for (const [x, z] of [[ax, az], [bx, bz], [cx2, cz2], [dx2, dz2]]) {
      v.setInt16(o, Math.round(x * 10), true)
      v.setInt16(o + 2, Math.round(z * 10), true)
      o += 4
    }
  }
  return buf
}
