/**
 * Pure render plan for one airport (no three.js). Everything is expressed in
 * the airport's local frame: origin = primary runway centre at field
 * elevation, x = across (right of its heading), z = -along (so heading 0 is
 * -Z, exactly like the world). The renderer rotates the group by -headingDeg.
 * Each runway's markings and lights are built in that runway's own frame and
 * mapped into the airport frame (other runways are parallel or at 90 degrees,
 * so axis-aligned quads stay axis-aligned).
 */

import type { AirportDef } from '../../config/airports'
import { CITY_AIRPORT_ID } from '../../config/cityWorld'
import { buildAirportDetail, GATE_PITCH, type AirportDetail } from './airportDetail'
import {
  airportFrame,
  airportLayout,
  airportRunways,
  endsOf,
  headingVector,
  toLocal,
  type OrientedRect,
  type Runway,
} from '../../game/airportGeometry'

export type Rgb = readonly [number, number, number]

export const WHITE: Rgb = [0.92, 0.92, 0.9]
export const YELLOW: Rgb = [0.9, 0.7, 0.1]

/** Vertical layering above the field (m): apron < taxiway < connector < runway < markings < numbers. */
// A few centimetres apart: with a logarithmic depth buffer polygon offset does nothing, so the layers are separated in height.
export const Y_APRON = 0.045
export const Y_TAXI = 0.055
export const Y_CONNECTOR = 0.06
export const Y_RUNWAY = 0.065
export const Y_MARK = 0.085
export const Y_TAXI_MARK = 0.075
export const Y_NUMBER = 0.092

export interface PavementPatch {
  kind: 'runway' | 'taxiway' | 'connector' | 'apron'
  /** Centre, local frame. */
  x: number
  z: number
  /** Rotation about Y relative to the runway frame (deg, heading difference). */
  relHeadingDeg: number
  /** Extent across the patch's own heading. */
  width: number
  /** Extent along the patch's own heading. */
  length: number
  y: number
  color: Rgb
}

export interface MarkingQuad {
  x: number
  z: number
  /** Across (x) and along (z) extents; markings are axis-aligned in the local frame. */
  width: number
  length: number
  y: number
  color: Rgb
  /** Rotation about Y (rad), for the markings of a runway at an angle to the primary; absent (0) otherwise. */
  rot?: number
}

export interface DesignatorPlacement {
  text: string
  x: number
  z: number
  /** Rotation about Y (rad): 0 for the lower-numbered end, PI for the reciprocal. */
  rotY: number
  width: number
  height: number
}

export type LightColor = 'white' | 'green' | 'red' | 'blue' | 'amber'

export interface LightPlacement {
  x: number
  z: number
  y: number
  color: LightColor
}

export interface PapiPlan {
  designator: string
  /** Four lights, index 0 nearest the runway. */
  lights: { x: number; z: number }[]
  /** Bar centre (local). */
  cx: number
  cz: number
}

export type BuildingKind = 'terminal' | 'gate' | 'bridge' | 'tower' | 'tower-cab' | 'hangar' | 'shelter' | 'control'

export interface BuildingPlacement {
  kind: BuildingKind
  /** Footprint centre, local frame. */
  x: number
  z: number
  /** Footprint extent across (x) and along (z), axis-aligned in the local frame. */
  width: number
  depth: number
  /** Wall height; gable shapes add `ridge` on top. */
  height: number
  shape: 'box' | 'gable'
  ridge: number
  /** Elevation of the base above the field (tower cabs sit on the tower shaft). */
  base: number
  color: Rgb
}

export interface AirportPlan {
  airport: AirportDef
  pavement: PavementPatch[]
  /** Rounded corners where the connectors meet the runways and the taxiway: paving polygons, local frame, y and colour of a connector. */
  fillets: { pts: { x: number; z: number }[]; y: number; color: Rgb }[]
  markings: MarkingQuad[]
  designators: DesignatorPlacement[]
  lights: LightPlacement[]
  papi: PapiPlan[]
  buildings: BuildingPlacement[]
  windsock: { x: number; z: number }
  /** Architecture, markings, props and parked-aircraft slots. */
  detail: AirportDetail
}

/** Local frame -> world x/z for an airport. */
export function planToWorld(a: AirportDef, x: number, z: number): { x: number; z: number } {
  const d = headingVector(airportFrame(a).headingDeg)
  const right = { x: -d.z, z: d.x }
  const along = -z
  return { x: a.center.x + d.x * along + right.x * x, z: a.center.z + d.z * along + right.z * x }
}

// ---------------------------------------------------------------- PAPI

/** Elevation-angle thresholds (deg) of the four PAPI units, innermost first. */
export const PAPI_THRESHOLDS_DEG: readonly number[] = [2.5, 2.83, 3.17, 3.5]

/**
 * Which PAPI lights show white for an eye at `angleDeg` above the units
 * (index 0 = nearest the runway). 2 white + 2 red = on the 3 degree path;
 * all white = too high; all red = too low.
 */
export function papiColors(angleDeg: number): boolean[] {
  return PAPI_THRESHOLDS_DEG.map((t) => angleDeg >= t)
}

// ---------------------------------------------------------------- plan

const rectLocal = (base: OrientedRect, r: OrientedRect) => {
  const p = toLocal(base, r.cx, r.cz)
  return { x: p.across, z: -p.along }
}

function pushKeys(out: MarkingQuad[], width: number, thrAlong: number, u: number): void {
  const n = width <= 30 ? 8 : width <= 45 ? 12 : 16
  const margin = 3
  const usable = width - 2 * margin
  const slot = usable / (n + 1)
  const stripe = slot * 0.55
  const keyLen = 30
  for (let i = 0; i <= n; i++) {
    if (i === n / 2) continue
    const x = -usable / 2 + slot * (i + 0.5)
    out.push({ x, z: -(thrAlong + u * (6 + keyLen / 2)), width: stripe, length: keyLen, y: Y_MARK, color: WHITE })
  }
}

/**
 * Maps a runway's own local frame (x across, z = -along, origin its centre)
 * into the airport frame `base`: points, axis-aligned quads (extents swap at
 * 90 degrees) and rotations about Y.
 */
interface FrameMap {
  point(x: number, z: number): { x: number; z: number }
  quad(q: MarkingQuad): MarkingQuad
  /** Rotation about Y to add (rad), as the renderer turns patches by -relHeadingDeg. */
  rotY: number
}

function frameMap(base: OrientedRect, rw: OrientedRect): FrameMap {
  const rel = (((rw.headingDeg - base.headingDeg) % 360) + 360) % 360
  const d = headingVector(rw.headingDeg)
  const point = (x: number, z: number) => {
    const along = -z
    const p = toLocal(base, rw.cx + d.x * along - d.z * x, rw.cz + d.z * along + d.x * x)
    return { x: p.across, z: -p.along }
  }
  const swap = rel % 180 !== 0
  // A runway that is neither parallel to the primary nor across it (New Delhi's) has its markings turned to its own heading.
  const square = rel % 90 === 0
  return {
    point,
    quad: (q) => (square ? (swap && q.rot ? { ...q, ...point(q.x, q.z), width: 0, length: 0 } : { ...q, ...point(q.x, q.z), width: swap ? q.length : q.width, length: swap ? q.width : q.length }) : { ...q, ...point(q.x, q.z), rot: (q.rot ?? 0) - (rel * Math.PI) / 180 }),
    rotY: (-rel * Math.PI) / 180,
  }
}

function buildMarkings(rw: Runway, out: MarkingQuad[], designators: DesignatorPlacement[]): void {
  const { length: L, width: W } = rw.def
  const ends = endsOf(rw)
  const rr = rw.rect
  // edge lines
  const edgeX = W / 2 - 0.9
  out.push({ x: -edgeX, z: 0, width: 0.45, length: L - 4, y: Y_MARK, color: WHITE })
  out.push({ x: edgeX, z: 0, width: 0.45, length: L - 4, y: Y_MARK, color: WHITE })
  // dashed centreline (30 m dashes, 20 m gaps), clear of the threshold areas
  const clear = 80
  const dashW = Math.max(0.5, W * 0.02)
  for (let s = -L / 2 + clear; s + 30 <= L / 2 - clear; s += 50) {
    out.push({ x: 0, z: -(s + 15), width: dashW, length: 30, y: Y_MARK, color: WHITE })
  }
  const charH = Math.min(12, W * 0.22)
  for (const e of ends) {
    const thr = toLocal(rr, e.threshold.x, e.threshold.z)
    const aim = toLocal(rr, e.aimPoint.x, e.aimPoint.z)
    const u = Math.sign(aim.along - thr.along) || 1
    // threshold bar across the very end
    out.push({ x: 0, z: -(thr.along + u * 1.2), width: W - 2, length: 1.2, y: Y_MARK, color: WHITE })
    pushKeys(out, W, thr.along, u)
    const dh = charH * 1.35
    designators.push({
      text: e.designator,
      x: 0,
      z: -(thr.along + u * (6 + 30 + 10 + dh / 2)),
      rotY: u > 0 ? 0 : Math.PI,
      width: charH * 1.8,
      height: dh,
    })
    // aiming point: two broad bars centred on the end's aimPoint
    const aimDist = Math.abs(aim.along - thr.along)
    const sc = W / 45
    const aimLen = Math.min(45 * Math.min(sc, 1.3), aimDist * 0.25)
    const aimW = Math.max(2.4, 6 * Math.min(sc, 1.3))
    for (const side of [-1, 1]) {
      out.push({ x: side * W * 0.18, z: -(aim.along + u * aimLen * 0.5), width: aimW, length: aimLen, y: Y_MARK, color: WHITE })
    }
    // touchdown zone bars: groups of 3, 2, 2, 1 pairs beyond the aim point
    const tdzLen = aimLen * 0.5
    const groups: [number, number][] = [
      [-aimDist * 0.5, 3],
      [aimDist * 0.5, 2],
      [aimDist * 1.0, 2],
      [aimDist * 1.5, 1],
    ]
    for (const [dist, count] of groups) {
      const along0 = aim.along + u * dist
      if (Math.abs(along0) > L / 2 - 120) continue
      if (dist < 0 && -dist > aimDist - 40) continue
      for (let k = 0; k < count; k++) {
        for (const side of [-1, 1]) {
          out.push({
            x: side * (W * 0.18 + 3 + k * 2.2 * Math.min(sc, 1.3) + aimW * 0.5),
            z: -along0,
            width: 1.6 * Math.min(Math.max(sc, 0.8), 1.3),
            length: tdzLen,
            y: Y_MARK,
            color: WHITE,
          })
        }
      }
    }
  }
}

function buildRunwayLights(rw: Runway, lights: LightPlacement[], papi: PapiPlan[]): void {
  const { length: L, width: W } = rw.def
  const ends = endsOf(rw)
  const rr = rw.rect
  // edge lights every 60 m
  const n = Math.floor(L / 60)
  for (let i = 0; i <= n; i++) {
    const along = -L / 2 + (i * L) / n
    // White edge lights; amber over the last 600 m of the runway (the caution zone).
    const amber = Math.min(along + L / 2, L / 2 - along) < 600
    for (const side of [-1, 1]) lights.push({ x: side * (W / 2 + 1.2), z: -along, y: 0.3, color: amber ? 'amber' : 'white' })
  }
  // The centreline lights every 30 m: white, all red over the last 300 m (a plain pattern, readable from the cockpit).
  for (let along = -L / 2 + 30; along < L / 2; along += 30) {
    const toEnd = Math.min(along + L / 2, L / 2 - along)
    const color: LightColor = toEnd < 300 ? 'red' : 'white'
    lights.push({ x: 0, z: -along, y: 0.12, color })
  }
  const count = Math.round(W / 3) + 1
  for (const e of ends) {
    const thr = toLocal(rr, e.threshold.x, e.threshold.z)
    const aim = toLocal(rr, e.aimPoint.x, e.aimPoint.z)
    const u = Math.sign(aim.along - thr.along) || 1
    for (let i = 0; i < count; i++) {
      const x = -W / 2 + (i * W) / (count - 1)
      lights.push({ x, z: -(thr.along - u * 1.0), y: 0.3, color: 'green' })
    }
    // The approach lights: three rows of white lights going out from the threshold along the extended centreline, with two cross bars.
    for (let d = 30; d <= 420; d += 30) {
      for (const x of [-3, 0, 3]) lights.push({ x, z: -(thr.along - u * d), y: 0.3, color: 'white' })
    }
    for (const d of [150, 300]) for (let x = -15; x <= 15; x += 3) if (Math.abs(x) > 3) lights.push({ x, z: -(thr.along - u * d), y: 0.3, color: 'white' })
    // PAPI: 4 units on the left of the landing direction, abeam the aim point
    const leftSign = -u
    const plights = [0, 1, 2, 3].map((k) => ({ x: leftSign * (W / 2 + 14 + k * 9), z: -aim.along }))
    const cx = plights.reduce((s, p) => s + p.x, 0) / 4
    papi.push({ designator: e.designator, lights: plights, cx, cz: -aim.along })
  }
}

function buildTaxiwayLights(a: AirportDef, lights: LightPlacement[]): void {
  const lay = airportLayout(a)
  const rr = airportFrame(a)
  // blue taxiway edge lights every 80 m, skipping connector and runway crossings
  const tw = lay.taxiway
  const t = rectLocal(rr, tw)
  // Things that cross the taxiway: its connectors, and any runway crossing it at 90 degrees.
  const crossing = [...lay.connectors, ...lay.runways.slice(1)]
    // (The long taxiways of the parallel runways lie beside this one, they do not cross it.)
    .filter((r) => ((((r.headingDeg - tw.headingDeg) % 180) + 180) % 180) !== 0)
    .filter((r) => Math.abs(rectLocal(rr, r).x - t.x) <= r.length / 2)
    .map((r) => ({ along: -rectLocal(rr, r).z, half: r.width / 2 }))
  for (let along = -tw.length / 2 + 20; along <= tw.length / 2 - 20; along += 80) {
    if (crossing.some((c) => Math.abs(c.along - along) < c.half + 6)) continue
    for (const side of [-1, 1]) lights.push({ x: t.x + side * (tw.width / 2 + 1), z: -along, y: 0.3, color: 'blue' })
  }
}

const CONCRETE: Rgb = [0.62, 0.62, 0.6]
const TERMINAL: Rgb = [0.72, 0.74, 0.78]
const GLASS: Rgb = [0.18, 0.26, 0.34]
const HANGAR: Rgb = [0.55, 0.58, 0.6]
const SHELTER: Rgb = [0.42, 0.44, 0.38]
const TOWER: Rgb = [0.78, 0.78, 0.76]

function buildBuildings(a: AirportDef, out: BuildingPlacement[]): void {
  const lay = airportLayout(a)
  const rr = airportFrame(a)
  const ap = toLocal(rr, lay.apron.cx, lay.apron.cz)
  const apronFar = ap.across + lay.apron.width / 2
  const apronAlong = ap.along
  const apronHalf = lay.apron.length / 2
  // buildings are placed by (along, across-distance-from-apron-far-edge, ...)
  const put = (b: Omit<BuildingPlacement, 'x' | 'z' | 'base' | 'ridge' | 'shape'> & { along: number; off: number; base?: number; ridge?: number; shape?: 'box' | 'gable' }) => {
    out.push({
      kind: b.kind,
      x: apronFar + b.off,
      z: -(apronAlong + b.along),
      width: b.width,
      depth: b.depth,
      height: b.height,
      shape: b.shape ?? 'box',
      ridge: b.ridge ?? 0,
      base: b.base ?? 0,
      color: b.color,
    })
  }
  const towerAt = (along: number, off: number, h: number, size: number) => {
    out.push(
      { kind: 'tower', x: apronFar + off, z: -(apronAlong + along), width: size, depth: size, height: h, shape: 'box', ridge: 0, base: 0, color: TOWER },
      { kind: 'tower-cab', x: apronFar + off, z: -(apronAlong + along), width: size * 1.7, depth: size * 1.7, height: size * 0.6, shape: 'box', ridge: 0, base: h, color: GLASS },
    )
  }
  // Gates: a pod on the terminal's apron face and a retracted jet bridge reaching towards the apron, every 60 m.
  // The player's stand has the pod only: its working bridge, which moves, is drawn by JetBridge.
  const standAlong = -0.22 * lay.apron.length
  const gates = (from: number, to: number) => {
    for (let k = from; k <= to; k++) {
      const along = standAlong + k * GATE_PITCH
      put({ kind: 'gate', along, off: 20.5, width: 11, depth: 17, height: 9.6, color: GLASS })
      // The player's stand has the pod too (its working bridge is fixed to it, see JetBridge), but not the retracted one.
      if (k === 0) continue
      put({ kind: 'bridge', along, off: 8, width: 12, depth: 2.9, height: 2.7, base: 4.1, color: TERMINAL })
    }
  }
  switch (a.class) {
    case 'international': {
      // A long terminal with a glass face, two piers at its ends, and eleven gates.
      put({ kind: 'terminal', along: standAlong + 3 * GATE_PITCH, off: 26 + 30, width: 60, depth: 11 * GATE_PITCH, height: 15, color: TERMINAL })
      put({ kind: 'terminal', along: standAlong + 3 * GATE_PITCH, off: 26 + 30 + 52, width: 40, depth: 9 * GATE_PITCH, height: 11, color: CONCRETE })
      for (const s of [-1, 1]) {
        put({ kind: 'terminal', along: standAlong + 3 * GATE_PITCH + s * 5.8 * GATE_PITCH, off: 26 + 16, width: 32, depth: 60, height: 12, color: TERMINAL })
      }
      gates(-2, 8)
      towerAt(Math.min(apronHalf + 50, 700), 60, 44, 9)
      for (const s of [-1, 1]) {
        put({ kind: 'hangar', along: s * 560, off: 20 + 27.5, width: 55, depth: 90, height: 14, shape: 'gable', ridge: 4, color: HANGAR })
      }
      break
    }
    case 'regional': {
      // The same style as the big fields, smaller: a glass terminal, a second concourse, five gates, one finger pier.
      put({ kind: 'terminal', along: standAlong + 1 * GATE_PITCH, off: 26 + 22, width: 44, depth: 5 * GATE_PITCH, height: 15, color: TERMINAL })
      put({ kind: 'terminal', along: standAlong + 1 * GATE_PITCH, off: 26 + 22 + 40, width: 28, depth: 4 * GATE_PITCH, height: 11, color: CONCRETE })
      gates(-1, 3)
      towerAt(standAlong + 340, 55, 32, 7)
      put({ kind: 'hangar', along: standAlong - 340, off: 20 + 24, width: 44, depth: 70, height: 12, shape: 'gable', ridge: 3.5, color: HANGAR })
      break
    }
    case 'short': {
      for (const s of [-1, 1]) {
        put({ kind: 'hangar', along: s * 45, off: 20 + 14, width: 28, depth: 24, height: 7, shape: 'gable', ridge: 3, color: HANGAR })
      }
      break
    }
    case 'military': {
      for (const along of [-240, -80, 80, 240]) {
        put({ kind: 'shelter', along, off: 20 + 17, width: 24, depth: 34, height: 5, shape: 'gable', ridge: 4, color: SHELTER })
      }
      towerAt(360, 50, 22, 7)
      put({ kind: 'control', along: 0, off: 20 + 8, width: 15, depth: 40, height: 6, color: CONCRETE })
      break
    }
  }
}

/** Everything needed to draw one airport, in its local frame. Pure. */
export function buildAirportPlan(a: AirportDef): AirportPlan {
  const lay = airportLayout(a)
  const rr = airportFrame(a)
  const h = rr.headingDeg
  const pav = (kind: PavementPatch['kind'], r: OrientedRect, y: number, color: Rgb): PavementPatch => {
    const p = rectLocal(rr, r)
    return { kind, x: p.x, z: p.z, relHeadingDeg: r.headingDeg - h, width: r.width, length: r.length, y, color }
  }
  // Indira Gandhi International (VIDP) has its real taxiways, aprons and terminals (drawn from OpenStreetMap by the Delhi ground tiles and buildings): here only
  // its runways, their markings and lights are built.
  const real = a.id === CITY_AIRPORT_ID
  const pavement: PavementPatch[] = real ? lay.runways.map((r) => pav('runway', r, Y_RUNWAY, [0.13, 0.13, 0.14])) : [
    pav('apron', lay.apron, Y_APRON, [0.3, 0.3, 0.31]),
    pav('taxiway', lay.taxiway, Y_TAXI, [0.2, 0.2, 0.21]),
    ...lay.connectors.map((c) => pav('connector', c, Y_CONNECTOR, [0.2, 0.2, 0.21])),
    ...lay.runways.map((r) => pav('runway', r, Y_RUNWAY, [0.13, 0.13, 0.14])),
  ]
  const filletColor: Rgb = [0.2, 0.2, 0.21]
  const fillets = (real ? [] : lay.fillets).map((poly) => {
    const pts = poly.map((q) => rectLocal(rr, { cx: q.x, cz: q.z, headingDeg: 0, length: 0, width: 0 }))
    // Wound the way the paving quads are (negative area in x/z), so they face up. The first point is the corner and has to stay first: the
    // renderer fans the triangles out from it (a fan from any other point of this concave shape spills outside it, leaving crescents).
    let area = 0
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length]
      area += p.x * q.z - q.x * p.z
    }
    return { pts: area > 0 ? [pts[0], ...pts.slice(1).reverse()] : pts, y: Y_CONNECTOR + 0.004, color: filletColor }
  })
  const markings: MarkingQuad[] = []
  const designators: DesignatorPlacement[] = []
  const lights: LightPlacement[] = []
  const papi: PapiPlan[] = []
  for (const rw of airportRunways(a)) {
    // Built in the runway's own frame, then mapped into the airport frame.
    const m = frameMap(rr, rw.rect)
    const rm: MarkingQuad[] = []
    const rd: DesignatorPlacement[] = []
    const rl: LightPlacement[] = []
    const rp: PapiPlan[] = []
    buildMarkings(rw, rm, rd)
    buildRunwayLights(rw, rl, rp)
    for (const q of rm) markings.push(m.quad(q))
    for (const d of rd) designators.push({ ...d, ...m.point(d.x, d.z), rotY: d.rotY + m.rotY })
    for (const l of rl) lights.push({ ...l, ...m.point(l.x, l.z) })
    for (const p of rp) {
      const c = m.point(p.cx, p.cz)
      papi.push({ designator: p.designator, lights: p.lights.map((l) => m.point(l.x, l.z)), cx: c.x, cz: c.z })
    }
  }
  if (!real) buildTaxiwayLights(a, lights)
  // yellow taxi centrelines
  for (const r of real ? [] : [lay.taxiway, ...lay.connectors]) {
    const p = rectLocal(rr, r)
    const rel = (((r.headingDeg - h) % 360) + 360) % 360
    const across = rel === 90 || rel === 270
    markings.push({
      x: p.x,
      z: p.z,
      width: across ? r.length : 0.3,
      length: across ? 0.3 : r.length,
      y: Y_TAXI_MARK,
      color: YELLOW,
    })
  }
  const buildings: BuildingPlacement[] = []
  if (!real) buildBuildings(a, buildings)
  const windsock = { x: -(rr.width / 2 + 70), z: rr.length / 2 - 250 }
  const detail: AirportDetail = real ? { boxes: [], cylinders: [], props: [], parked: [], lights: [] } : buildAirportDetail(a, buildings)
  lights.push(...detail.lights)
  return { airport: a, pavement, fillets, markings, designators, lights, papi, buildings, windsock, detail }
}
