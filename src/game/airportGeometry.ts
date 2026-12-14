/**
 * Pure runway and airport geometry shared by terrain, rendering, spawns,
 * challenges and navigation. Owned by the orchestrator. No three.js.
 */

import { AIRPORTS, getAirport, type AirportDef, type RunwayDef } from '../config/airports'

const DEG = Math.PI / 180

/** Unit vector along a heading in the world x/z plane (0 = north = -Z). */
export function headingVector(headingDeg: number): { x: number; z: number } {
  return { x: Math.sin(headingDeg * DEG), z: -Math.cos(headingDeg * DEG) }
}

/** Heading (0..360) from one point to another. */
export function bearingDeg(fromX: number, fromZ: number, toX: number, toZ: number): number {
  const b = Math.atan2(toX - fromX, -(toZ - fromZ)) / DEG
  return (b + 360) % 360
}

/** A rectangle rotated to a heading: `length` along the heading, `width` across it. */
export interface OrientedRect {
  cx: number
  cz: number
  headingDeg: number
  length: number
  width: number
}

/** Coordinates of (x, z) in a rect's frame: `along` the heading, `across` to the right. */
export function toLocal(r: OrientedRect, x: number, z: number): { along: number; across: number } {
  const d = headingVector(r.headingDeg)
  const dx = x - r.cx
  const dz = z - r.cz
  // Right of heading h is heading h + 90: (cos h, sin h) in x/z.
  return { along: dx * d.x + dz * d.z, across: dx * -d.z + dz * d.x }
}

export function inRect(r: OrientedRect, x: number, z: number, margin = 0): boolean {
  const { along, across } = toLocal(r, x, z)
  return Math.abs(along) <= r.length / 2 + margin && Math.abs(across) <= r.width / 2 + margin
}

/** One runway of an airport, with its world rectangle. */
export interface Runway {
  airport: AirportDef
  /** Index in `airport.runways` (0 = primary). */
  index: number
  def: RunwayDef
  rect: OrientedRect
}

const runwayCache = new Map<string, readonly Runway[]>()

/** Every runway of an airport, primary first. */
export function airportRunways(a: AirportDef): readonly Runway[] {
  const cached = runwayCache.get(a.id)
  if (cached) return cached
  const d = headingVector(a.runways[0].headingDeg)
  const right = { x: -d.z, z: d.x }
  const list = a.runways.map((def, index): Runway => {
    const along = def.along ?? 0
    const across = def.across ?? 0
    return {
      airport: a,
      index,
      def,
      rect: {
        cx: a.center.x + d.x * along + right.x * across,
        cz: a.center.z + d.z * along + right.z * across,
        headingDeg: def.headingDeg,
        length: def.length,
        width: def.width,
      },
    }
  })
  runwayCache.set(a.id, list)
  return list
}

/** The primary runway's rectangle: the frame the airport's layout and buildings use. */
export function airportFrame(a: AirportDef): OrientedRect {
  return airportRunways(a)[0].rect
}

/** The longest runway of an airport (m). */
export function longestRunway(a: AirportDef): number {
  return Math.max(...a.runways.map((r) => r.length))
}

/** Runway designator for a direction of travel, e.g. 87 deg -> "09", 360 -> "36". */
export function designator(headingDeg: number): string {
  const n = Math.round((((headingDeg % 360) + 360) % 360) / 10)
  return String(n === 0 ? 36 : n).padStart(2, '0')
}

export interface RunwayEnd {
  airport: AirportDef
  runway: Runway
  /** e.g. "09", or "09L" where parallel runways share the number. */
  designator: string
  /** Direction of travel when landing/taking off from this end. */
  headingDeg: number
  /** Centre of the threshold line at this end. */
  threshold: { x: number; z: number }
  /** Touchdown aiming point, 300 m (or 1/5 of the length) past the threshold. */
  aimPoint: { x: number; z: number }
}

/**
 * Letter for a runway among the parallels that share its number, as seen in
 * the direction of travel: left to right L, (C,) R. Empty when it is alone.
 */
function parallelSuffix(rw: Runway, headingDeg: number): string {
  const same = airportRunways(rw.airport).filter((o) => (o.def.headingDeg - rw.def.headingDeg) % 180 === 0)
  if (same.length < 2) return ''
  const d = headingVector(headingDeg)
  const lateral = (o: Runway) => o.rect.cx * -d.z + o.rect.cz * d.x
  const rank = same
    .map(lateral)
    .sort((p, q) => p - q)
    .indexOf(lateral(rw))
  // Up to five parallels: L, R for two; L, C, R for three; L, C, M, R for four (M the second middle one); L, C, M, N, R for five.
  const letters = same.length === 2 ? ['L', 'R'] : same.length === 3 ? ['L', 'C', 'R'] : same.length === 4 ? ['L', 'C', 'M', 'R'] : ['L', 'C', 'M', 'N', 'R']
  return letters[Math.min(rank, letters.length - 1)]
}

/** Both ends of one runway: [lower-numbered, higher-numbered]. */
export function endsOf(rw: Runway): [RunwayEnd, RunwayEnd] {
  const make = (headingDeg: number): RunwayEnd => {
    const d = headingVector(headingDeg)
    const half = rw.def.length / 2
    const aim = Math.min(300, rw.def.length / 5)
    const { cx, cz } = rw.rect
    return {
      airport: rw.airport,
      runway: rw,
      designator: designator(headingDeg) + parallelSuffix(rw, headingDeg),
      headingDeg,
      threshold: { x: cx - d.x * half, z: cz - d.z * half },
      aimPoint: { x: cx - d.x * (half - aim), z: cz - d.z * (half - aim) },
    }
  }
  return [make(rw.def.headingDeg), make((rw.def.headingDeg + 180) % 360)]
}

/** Every runway end of an airport: the primary's two ends first, then each other runway's. */
const endsCache = new Map<string, RunwayEnd[]>()
export function runwayEnds(a: AirportDef): RunwayEnd[] {
  let ends = endsCache.get(a.id)
  if (!ends) {
    ends = airportRunways(a).flatMap(endsOf)
    endsCache.set(a.id, ends)
  }
  return ends
}

/**
 * The runway end with this designator. A bare number from before an airport
 * had parallel runways ("27") finds its first lettered end ("27L"); anything
 * else unknown falls back to the primary runway's lower-numbered end.
 */
export function getRunwayEnd(airportId: string, endDesignator: string): RunwayEnd {
  const ends = runwayEnds(getAirport(airportId))
  return (
    ends.find((e) => e.designator === endDesignator) ??
    ends.find((e) => e.designator.slice(0, 2) === endDesignator) ??
    ends[0]
  )
}

/**
 * Paved surfaces of an airport, generated from its runways: the runways, a
 * parallel taxiway on the right of the primary's lower-numbered direction, a
 * connector at each end and in the middle, an apron beyond the taxiway, and
 * connectors across to a parallel runway (a crossing runway crosses the
 * taxiway). Terrain (surfaceAt 'paved', flattening) and rendering both use this.
 */
export interface AirportLayout {
  runways: OrientedRect[]
  taxiway: OrientedRect
  connectors: OrientedRect[]
  /** Rounded corners where each connector meets the strip at either end: polygons in world x/z. */
  fillets: { x: number; z: number }[][]
  apron: OrientedRect
  /** Everything paved, for point tests. */
  paved: OrientedRect[]
  /** International airports: the taxiway of each parallel runway of its own (by runway index), on the side towards the primary runway. */
  runwayTaxiways: Record<number, OrientedRect>
  /**
   * Areas flattened to the field elevation: first the primary zone (its paved
   * areas plus margin for buildings), then one around each other runway.
   */
  flatZones: OrientedRect[]
}

const layoutCache = new Map<string, AirportLayout>()

/** How far a rectangle's centre lies across the field from `origin`, along `right`. */
function toAcross(r: OrientedRect, origin: { cx: number; cz: number }, right: { x: number; z: number }): number {
  return (r.cx - origin.cx) * right.x + (r.cz - origin.cz) * right.z
}

/** Flat ground kept beside a secondary runway (m, each side of its edge). */
const SECONDARY_FLAT_SIDE = 70
/** Flat ground kept beyond each runway end (m). */
const FLAT_END = 220

/**
 * The rounded corners of every connector: where it meets a runway or taxiway edge, at both ends and on both sides, an arc of radius `r`
 * swept between the connector's side and the strip's edge (a polygon filling the gap, drawn as paving).
 */
function connectorFillets(a: AirportDef, connectors: OrientedRect[], r: number, strips: OrientedRect[]): { x: number; z: number }[][] {
  const out: { x: number; z: number }[][] = []
  for (const c of connectors) {
    const along = headingVector(c.headingDeg) // the connector's own length direction
    const side = { x: -along.z, z: along.x } // across the connector
    for (const end of [-1, 1]) {
      // The strip this end of the connector joins: the one whose middle line it crosses (not the connector itself, and not a parallel one).
      const tip = { x: c.cx + along.x * end * (c.length / 2), z: c.cz + along.z * end * (c.length / 2) }
      const strip = strips.find((st) => st !== c && st.headingDeg !== c.headingDeg && Math.abs(((st.headingDeg - c.headingDeg + 540) % 180) - 90) < 1 && inRect(st, tip.x, tip.z, 1))
      for (const s of [-1, 1]) {
        // The corner: the connector's side meets the strip's edge.
        const corner = { x: tip.x + side.x * s * (c.width / 2), z: tip.z + side.z * s * (c.width / 2) }
        // A connector often runs on into the strip it joins (to its middle line): the rounded corner belongs where its side meets the strip's
        // near edge, not at the connector's tip inside the strip (there the curve would start inside the pavement and leave a sliver outside it).
        if (strip) {
          const u = { x: along.x * end, z: along.z * end }
          const toMiddle = (strip.cx - tip.x) * u.x + (strip.cz - tip.z) * u.z
          const shift = toMiddle - strip.width / 2
          corner.x += u.x * shift
          corner.z += u.z * shift
        }
        // Out along the strip (away from the connector's side) and back along the connector's side.
        const alongStrip = { x: side.x * s, z: side.z * s }
        const alongConn = { x: -along.x * end, z: -along.z * end }
        // The rounded corner only exists where the strip's edge does: near the end of a runway or taxiway there is less than `r` of edge to
        // round into (past the end there is no strip, and a full-size curve would be a stray crescent).
        let room = Math.min(r, c.length * 0.4)
        if (strip) {
          const axis = headingVector(strip.headingDeg)
          const t = (corner.x - strip.cx) * axis.x + (corner.z - strip.cz) * axis.z
          const dir = alongStrip.x * axis.x + alongStrip.z * axis.z
          const available = strip.length / 2 - (dir > 0 ? t : -t)
          room = Math.min(room, available)
        }
        if (room < 3) continue
        const pts = [corner]
        const steps = 8
        for (let i = 0; i <= steps; i++) {
          // Quarter circle centred `room` out along the strip and `room` back along the connector.
          const t = (i / steps) * (Math.PI / 2)
          pts.push({
            x: corner.x + alongStrip.x * room * (1 - Math.sin(t)) + alongConn.x * room * (1 - Math.cos(t)),
            z: corner.z + alongStrip.z * room * (1 - Math.sin(t)) + alongConn.z * room * (1 - Math.cos(t)),
          })
        }
        out.push(pts)
      }
    }
  }
  void a
  return out
}

export function airportLayout(a: AirportDef): AirportLayout {
  const cached = layoutCache.get(a.id)
  if (cached) return cached
  const rws = airportRunways(a)
  if (a.class === 'carrier' || a.class === 'seaport') {
    // A ship has a deck, nothing else: no taxiway, connectors or apron.
    const deck = rws[0].rect
    const only = { runways: [deck], taxiway: deck, connectors: [], fillets: [], apron: deck, paved: [deck], flatZones: [deck], runwayTaxiways: {} }
    layoutCache.set(a.id, only)
    return only
  }
  const primary = rws[0].def
  const h = primary.headingDeg
  const big = a.class === 'international'
  // Compact fields: the taxiway close beside the runway and the apron right behind it, with no wide empty grass between them.
  const taxiOffset = big ? 125 : 95
  const taxiWidth = big ? 34 : 27
  const apronDepth = big ? 300 : a.class === 'short' ? 120 : 200
  const apronLength = Math.min(primary.length * (big ? 0.55 : 0.45), big ? 1700 : 900)
  const d = headingVector(h)
  const right = { x: -d.z, z: d.x }
  const at = (along: number, across: number) => ({
    cx: a.center.x + d.x * along + right.x * across,
    cz: a.center.z + d.z * along + right.z * across,
  })
  const taxiway: OrientedRect = { ...at(0, taxiOffset), headingDeg: h, length: primary.length, width: taxiWidth }
  const connectorLen = taxiOffset - primary.width / 2
  const connectors: OrientedRect[] = [-0.5, 0, 0.5].map((f) => ({
    ...at(f * (primary.length - taxiWidth), primary.width / 2 + connectorLen / 2),
    headingDeg: (h + 90) % 360,
    length: connectorLen,
    width: taxiWidth,
  }))
  // An international airport gives each parallel runway a taxiway of its own, beside it on the side towards the primary runway, with connectors
  // between the two, and a link at each end of the primary that carries the apron taxiway across it to all of them.
  const runwayTaxiways: Record<number, OrientedRect> = {}
  const longTaxiways: OrientedRect[] = []
  const parallels = rws.slice(1).filter((rw) => (rw.def.headingDeg - h) % 180 === 0)
  if (big && parallels.length > 0) {
    for (const rw of parallels) {
      const across = rw.def.across ?? 0
      const side = Math.sign(across) || 1
      const tAcross = across - side * (rw.def.width / 2 + 62)
      const twy: OrientedRect = { ...at(0, tAcross), headingDeg: h, length: primary.length, width: taxiWidth }
      runwayTaxiways[rw.index] = twy
      longTaxiways.push(twy)
      const from = tAcross + side * (taxiWidth / 2)
      const to = across - side * (rw.def.width / 2)
      for (const f of [-0.45, 0, 0.45]) {
        connectors.push({
          ...at((rw.def.along ?? 0) + f * (rw.def.length - taxiWidth), (from + to) / 2),
          headingDeg: (h + 90) % 360,
          length: Math.abs(to - from),
          width: taxiWidth,
        })
      }
    }
    // The links run from the apron taxiway across the primary runway (at its ends) to the outermost parallel taxiway.
    const low = Math.min(taxiOffset, ...Object.values(runwayTaxiways).map((t) => toAcross(t, at(0, 0), right)))
    const high = Math.max(taxiOffset, ...Object.values(runwayTaxiways).map((t) => toAcross(t, at(0, 0), right)))
    for (const end of [-1, 1]) {
      connectors.push({
        ...at(end * 0.5 * (primary.length - taxiWidth), (low + high) / 2),
        headingDeg: (h + 90) % 360,
        length: high - low,
        width: taxiWidth,
      })
    }
  }
  // A parallel runway of a smaller airport gets connectors across from the primary's facing edge.
  for (const rw of rws.slice(1)) {
    if (big && parallels.length > 0) break
    if ((rw.def.headingDeg - h) % 180 !== 0) continue
    const across = rw.def.across ?? 0
    const side = Math.sign(across)
    const near = (side * primary.width) / 2
    const far = across - (side * rw.def.width) / 2
    for (const f of [-0.45, 0, 0.45]) {
      connectors.push({
        ...at((rw.def.along ?? 0) + f * (rw.def.length - taxiWidth), (near + far) / 2),
        headingDeg: (h + 90) % 360,
        length: Math.abs(far - near),
        width: taxiWidth,
      })
    }
  }
  const apron: OrientedRect = {
    ...at(0, taxiOffset + taxiWidth / 2 + apronDepth / 2),
    headingDeg: h,
    length: apronLength,
    width: apronDepth,
  }
  const runways = rws.map((r) => r.rect)
  const paved = [...runways, taxiway, ...longTaxiways, ...connectors, apron]
  // The main flat site holds the primary runway, the parallel runways beside it, the taxiway, the apron and room for the buildings behind it.
  // A runway crossing at 90 degrees has a flat zone of its own (the zones overlap where they meet).
  const frame = rws[0].rect
  let a0 = -primary.length / 2
  let a1 = primary.length / 2
  let c0 = -primary.width / 2
  let c1 = taxiOffset + taxiWidth / 2 + apronDepth
  for (const rw of rws.slice(1)) {
    if ((rw.def.headingDeg - h) % 180 !== 0) continue
    const al = rw.def.along ?? 0
    const ac = rw.def.across ?? 0
    a0 = Math.min(a0, al - rw.def.length / 2)
    a1 = Math.max(a1, al + rw.def.length / 2)
    c0 = Math.min(c0, ac - rw.def.width / 2)
    c1 = Math.max(c1, ac + rw.def.width / 2)
  }
  void frame
  const buildingsDepth = a.class === 'international' ? 150 : a.class === 'regional' ? 120 : 90
  a0 -= FLAT_END
  a1 += FLAT_END
  c0 -= 95 // room for the windsock beside the runway
  c1 += buildingsDepth
  const flatZones: OrientedRect[] = [{ ...at((a0 + a1) / 2, (c0 + c1) / 2), headingDeg: h, length: a1 - a0, width: c1 - c0 }]
  for (const rw of rws.slice(1)) {
    if ((rw.def.headingDeg - h) % 180 === 0) continue
    flatZones.push({ ...rw.rect, length: rw.def.length + 2 * FLAT_END, width: rw.def.width + 2 * SECONDARY_FLAT_SIDE })
  }
  // The long runway taxiways are drawn as plain strips: only the connectors (and links) get rounded corners.
  const layout = { runways, taxiway, connectors: [...connectors, ...longTaxiways], fillets: connectorFillets(a, connectors, big ? 70 : 50, [...runways, taxiway, apron, ...longTaxiways]), apron, paved, flatZones, runwayTaxiways }
  layoutCache.set(a.id, layout)
  return layout
}

/** The flat zones of an airport pulled in a little from their edge: the walls run along their outline, so every wall stands on level ground. */
export function airportWallRects(a: AirportDef): OrientedRect[] {
  const inset = 25
  return airportLayout(a).flatZones.map((z) => ({ ...z, length: z.length - 2 * inset, width: z.width - 2 * inset }))
}

/**
 * Whether a point is inside the walls of any airport (its flat site) or within `margin` metres of them. Nothing but the airport's own
 * buildings may stand there: the city and town plans keep their lots out of it.
 */
export function insideAirportSite(x: number, z: number, margin = 0): boolean {
  for (const a of AIRPORTS) {
    if (a.class === 'carrier' || a.class === 'seaport') continue
    // Cheap reject: every zone lies within this distance of the airport's centre.
    const reach = 6000 + margin
    if (Math.abs(x - a.center.x) > reach || Math.abs(z - a.center.z) > reach) continue
    for (const f of airportLayout(a).flatZones) if (inRect(f, x, z, margin)) return true
  }
  return false
}

/**
 * The airport whose walls (flat site) contain the point, or null: a landing on the grass, the apron or a taxiway inside the fence is
 * still a landing at that airport (the pilot can taxi on), even though it is not on a runway.
 */
export function airportSiteAt(x: number, z: number, margin = 0): AirportDef | null {
  for (const a of AIRPORTS) {
    if (a.class === 'carrier' || a.class === 'seaport') continue
    if (Math.abs(x - a.center.x) > 6000 + margin || Math.abs(z - a.center.z) > 6000 + margin) continue
    for (const f of airportLayout(a).flatZones) if (inRect(f, x, z, margin)) return a
  }
  return null
}

export function isPavedAt(x: number, z: number): boolean {
  for (const a of AIRPORTS) {
    const l = airportLayout(a)
    if (!l.flatZones.some((f) => inRect(f, x, z))) continue
    for (const r of l.paved) if (inRect(r, x, z)) return true
    for (const f of l.fillets) if (inPolygon(f, x, z)) return true
  }
  return false
}

/** Whether (x, z) is inside a polygon (even-odd rule). */
function inPolygon(poly: readonly { x: number; z: number }[], x: number, z: number): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside
  }
  return inside
}

/** The runway (of any airport) that contains (x, z), or null. */
export function runwayAt(x: number, z: number, margin = 0): Runway | null {
  for (const a of AIRPORTS) {
    for (const rw of airportRunways(a)) if (inRect(rw.rect, x, z, margin)) return rw
  }
  return null
}

export interface NearestAirport {
  airport: AirportDef
  distance: number
  bearingDeg: number
}

export function nearestAirport(x: number, z: number): NearestAirport {
  let best: NearestAirport | null = null
  for (const a of AIRPORTS) {
    const distance = Math.hypot(a.center.x - x, a.center.z - z)
    if (!best || distance < best.distance) {
      best = { airport: a, distance, bearingDeg: bearingDeg(x, z, a.center.x, a.center.z) }
    }
  }
  return best!
}

export const GLIDE_SLOPE_DEG = 3
/** Approach guidance is offered within this distance of the threshold (m). */
export const APPROACH_RANGE = 15000

export interface ApproachGuidance {
  end: RunwayEnd
  /** Horizontal distance to the threshold, measured along the approach (m, + = before it). */
  distance: number
  /** Metres right (+) or left (-) of the extended centreline. */
  lateral: number
  /** Metres above (+) or below (-) the 3 degree glide path to the aiming point. */
  vertical: number
}

/** Guidance to one specific runway end (no alignment checks). */
export function guidanceTo(end: RunwayEnd, x: number, y: number, z: number): ApproachGuidance {
  const d = headingVector(end.headingDeg)
  const dx = x - end.threshold.x
  const dz = z - end.threshold.z
  const distance = -(dx * d.x + dz * d.z)
  const lateral = dx * -d.z + dz * d.x
  const toAim = distance + Math.hypot(end.aimPoint.x - end.threshold.x, end.aimPoint.z - end.threshold.z)
  const vertical = y - end.airport.elevation - Math.max(0, toAim) * Math.tan(GLIDE_SLOPE_DEG * DEG)
  return { end, distance, lateral, vertical }
}

export interface ApproachOptions {
  /** Take this runway end whenever it qualifies (the one the pilot chose). */
  prefer?: RunwayEnd
  /** Skip runways shorter than this (m). */
  minLength?: number
  /** The same for a ship's deck (m); a carrier is skipped when this is absent. */
  minDeckLength?: number
}

/**
 * The runway end the aircraft is most plausibly approaching: in front of it,
 * within range and roughly aligned. Null when there is none.
 */
export function approachGuidance(
  x: number,
  y: number,
  z: number,
  headingDeg: number,
  options: ApproachOptions = {},
): ApproachGuidance | null {
  let best: ApproachGuidance | null = null
  let bestScore = Infinity
  for (const a of AIRPORTS) {
    for (const end of runwayEnds(a)) {
      if (options.minLength !== undefined) {
        const need = end.airport.class === 'carrier' ? (options.minDeckLength ?? Infinity) : options.minLength
        if (end.runway.def.length < need) continue
      }
      const g = guidanceTo(end, x, y, z)
      if (g.distance < -end.runway.def.length || g.distance > APPROACH_RANGE) continue
      if (Math.abs(g.lateral) > Math.max(1500, g.distance * 0.25)) continue
      const headingError = Math.abs(((headingDeg - end.headingDeg + 540) % 360) - 180)
      if (headingError > 60) continue
      const p = options.prefer
      if (p && end.airport.id === p.airport.id && end.designator === p.designator) return g
      const score = Math.abs(g.lateral) + headingError * 20 + Math.max(0, g.distance) * 0.05
      if (score < bestScore) {
        bestScore = score
        best = g
      }
    }
  }
  return best
}
