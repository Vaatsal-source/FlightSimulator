/**
 * The routes of Indira Gandhi International (VIDP): from a real stand at the terminal along the real taxiways to the runway the controller gave, and back.
 * The stands and the taxiway graph come from OpenStreetMap (scripts/delhi/build-airport.mjs). Pure: given the airport, the runway end and the aircraft's door,
 * it answers with the same TaxiRoute the game's own airports have.
 */

import { VIDP_STANDS, VIDP_TAXI_EDGES, VIDP_TAXI_NODES } from '../config/delhiTaxi'
import { getRunwayEnd, headingVector } from './airportGeometry'
import type { Pt, TaxiRoute } from './groundOps'

interface Graph {
  nodes: Pt[]
  adj: { to: number; w: number }[][]
}

let graph: Graph | null = null
function getGraph(): Graph {
  if (graph) return graph
  const nodes: Pt[] = []
  for (let i = 0; i < VIDP_TAXI_NODES.length; i += 2) nodes.push({ x: VIDP_TAXI_NODES[i], z: VIDP_TAXI_NODES[i + 1] })
  const adj: { to: number; w: number }[][] = nodes.map(() => [])
  for (let i = 0; i < VIDP_TAXI_EDGES.length; i += 2) {
    const a = VIDP_TAXI_EDGES[i], b = VIDP_TAXI_EDGES[i + 1]
    const w = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z)
    adj[a].push({ to: b, w })
    adj[b].push({ to: a, w })
  }
  graph = { nodes, adj }
  return graph
}

/** The node nearest to a point (optionally only among those the filter allows). */
export function nearestTaxiNode(p: Pt, allow?: (n: Pt) => boolean): number {
  const { nodes } = getGraph()
  let best = -1
  let bd = Infinity
  for (let i = 0; i < nodes.length; i++) {
    if (allow && !allow(nodes[i])) continue
    const d = Math.hypot(nodes[i].x - p.x, nodes[i].z - p.z)
    if (d < bd) { bd = d; best = i }
  }
  return best
}

/** The shortest way along the taxiways between two nodes (Dijkstra), as node numbers; empty if there is none. */
export function taxiPath(from: number, to: number): number[] {
  const { nodes, adj } = getGraph()
  const dist = new Float64Array(nodes.length).fill(Infinity)
  const prev = new Int32Array(nodes.length).fill(-1)
  // A binary heap of [distance, node].
  const heap: [number, number][] = [[0, from]]
  dist[from] = 0
  const push = (e: [number, number]): void => {
    heap.push(e)
    let i = heap.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (heap[p][0] <= heap[i][0]) break
      ;[heap[p], heap[i]] = [heap[i], heap[p]]
      i = p
    }
  }
  const pop = (): [number, number] => {
    const top = heap[0]
    const last = heap.pop()!
    if (heap.length > 0) {
      heap[0] = last
      let i = 0
      for (;;) {
        const l = i * 2 + 1, r = l + 1
        let m = i
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r
        if (m === i) break
        ;[heap[m], heap[i]] = [heap[i], heap[m]]
        i = m
      }
    }
    return top
  }
  while (heap.length > 0) {
    const [d, u] = pop()
    if (d > dist[u]) continue
    if (u === to) break
    for (const { to: v, w } of adj[u]) {
      if (d + w < dist[v]) {
        dist[v] = d + w
        prev[v] = u
        push([dist[v], v])
      }
    }
  }
  if (!Number.isFinite(dist[to])) return []
  const path: number[] = []
  for (let u = to; u >= 0; u = prev[u]) path.unshift(u)
  return path
}

export interface Door {
  /** Metres from the centre of gravity: x right, y up, z aft. */
  x: number
  y: number
  z: number
}

export interface DelhiRouteInputs {
  airportId: string
  runwayEnd: string
  door: Door
  /** Height of the wheels' foot below the centre of gravity (m), and the distance from the nose to the centre of gravity (m). */
  gearDrop: number
  noseReach: number
  /** The aircraft's wingspan and length (m): a big one is given a stand with room for it. */
  wingspan?: number
  length?: number
  /** Which stand (default: one at random among those with room). */
  stand?: number
  /** Choose a new random stand instead of the one chosen last (the start of a gate departure); every other plan of the run uses the same stand. */
  reroll?: boolean
}

const CAB_REACH = 2.7
const PUSH_BACK = 50
const HOLD_SIDE = 32

const rightOf = (f: Pt): Pt => ({ x: -f.z, z: f.x })

/** The stand, the bridge to its door and the line the aircraft takes into it. */
/** How far the aircraft's centre of gravity, standing nose-in on stand `k`, is from the nearest taxiway (m). */
function clearance(k: number, noseReach: number): number {
  const s = VIDP_STANDS[k]
  const f = headingVector(s.headingDeg)
  const cx = s.x - f.x * noseReach, cz = s.z - f.z * noseReach
  const { nodes } = getGraph()
  let best = Infinity
  for (let e = 0; e < VIDP_TAXI_EDGES.length; e += 2) {
    const a = nodes[VIDP_TAXI_EDGES[e]], b = nodes[VIDP_TAXI_EDGES[e + 1]]
    const abx = b.x - a.x, abz = b.z - a.z
    const t = Math.max(0, Math.min(1, ((cx - a.x) * abx + (cz - a.z) * abz) / (abx * abx + abz * abz || 1)))
    best = Math.min(best, Math.hypot(cx - (a.x + abx * t), cz - (a.z + abz * t)))
  }
  return best
}

/** A stand with room for the aircraft: its wings clear of the taxiway beside the stand. A big aircraft on a small stand stood across the taxiway. */
let lastPick: { key: string; stand: number } | null = null

function pickStand(i: DelhiRouteInputs): number {
  if (i.stand !== undefined) return i.stand
  // The spawn, the route and the ground crew each plan the route: they must all agree on the stand.
  const key = `${i.noseReach.toFixed(2)}|${(i.wingspan ?? 36).toFixed(2)}`
  if (!i.reroll && lastPick?.key === key) return lastPick.stand
  const need = (i.wingspan ?? 36) / 2 + 12
  const ok: number[] = []
  let widest = 0
  let widestAt = 0
  for (let k = 0; k < VIDP_STANDS.length; k++) {
    const c = clearance(k, i.noseReach)
    if (c >= need) ok.push(k)
    if (c > widest) { widest = c; widestAt = k }
  }
  const stand = ok.length > 0 ? ok[Math.floor(Math.random() * ok.length)] : widestAt
  lastPick = { key, stand }
  return stand
}

function standGeometry(i: DelhiRouteInputs) {
  const s = VIDP_STANDS[pickStand(i)]
  const fwd = headingVector(s.headingDeg)
  const right = rightOf(fwd)
  const left: Pt = { x: -right.x, z: -right.z }
  const cg: Pt = { x: s.x - fwd.x * i.noseReach, z: s.z - fwd.z * i.noseReach }
  const doorFwd = -i.door.z
  const doorWorld: Pt = { x: cg.x + fwd.x * doorFwd + left.x * Math.abs(i.door.x), z: cg.z + fwd.z * doorFwd + left.z * Math.abs(i.door.x) }
  const cab: Pt = { x: doorWorld.x + left.x * CAB_REACH, z: doorWorld.z + left.z * CAB_REACH }
  const base: Pt = { x: s.rootX, z: s.rootZ }
  const length = Math.hypot(cab.x - base.x, cab.z - base.z)
  return {
    fwd,
    cg,
    standHeading: s.headingDeg,
    bridge: {
      base,
      dir: { x: (cab.x - base.x) / length, z: (cab.z - base.z) / length },
      length,
      floorY: i.gearDrop + i.door.y - 0.9,
      doorWorld,
      side: right,
    },
  }
}

/** A gate departure at VIDP: out of the stand, back off it, along the taxiways to the hold short of the runway, onto it and to the line-up point. */
export function planDelhiDeparture(i: DelhiRouteInputs): TaxiRoute {
  const st = standGeometry(i)
  const end = getRunwayEnd(i.airportId, i.runwayEnd)
  const dir = headingVector(end.headingDeg)
  const right = rightOf(dir)
  const thr = end.threshold
  const along = (p: Pt): number => (p.x - thr.x) * dir.x + (p.z - thr.z) * dir.z
  const across = (p: Pt): number => (p.x - thr.x) * right.x + (p.z - thr.z) * right.z
  const half = end.runway.def.width / 2
  // The hold-short node: the taxiway node near the threshold, outside the runway strip.
  const goal = { x: thr.x + dir.x * 120, z: thr.z + dir.z * 120 }
  const holdNode = nearestTaxiNode(goal, (n) => Math.abs(across(n)) > half + HOLD_SIDE && Math.abs(across(n)) < half + 500 && along(n) > -150 && along(n) < 900)
  const { nodes } = getGraph()
  const pushed: Pt = { x: st.cg.x - st.fwd.x * PUSH_BACK, z: st.cg.z - st.fwd.z * PUSH_BACK }
  const first = nearestTaxiNode(pushed)
  const path = taxiPath(first, holdNode).map((n) => nodes[n])
  const hold = nodes[holdNode]
  // On the runway: straight across from the hold node, then to the line-up point just inside the threshold (or where the taxiway meets it).
  const aHold = Math.max(90, Math.min(700, along(hold)))
  const onRunway = (a: number): Pt => ({ x: thr.x + dir.x * a, z: thr.z + dir.z * a })
  const points: Pt[] = [st.cg, pushed, ...path]
  const holdIndex = points.length - 1
  points.push(onRunway(aHold))
  if (aHold > 100) points.push(onRunway(90))
  return {
    airportId: i.airportId,
    kind: 'departure',
    stand: { ...st.cg, headingDeg: st.standHeading },
    points,
    holdIndex,
    lineUpIndex: points.length - 1,
    end,
    bridge: st.bridge,
  }
}

/** A gate arrival at VIDP: off the runway at an exit, along the taxiways and straight into a stand. */
export function planDelhiArrival(i: DelhiRouteInputs): TaxiRoute {
  const st = standGeometry(i)
  const end = getRunwayEnd(i.airportId, i.runwayEnd)
  const dir = headingVector(end.headingDeg)
  const right = rightOf(dir)
  const thr = end.threshold
  const along = (p: Pt): number => (p.x - thr.x) * dir.x + (p.z - thr.z) * dir.z
  const across = (p: Pt): number => (p.x - thr.x) * right.x + (p.z - thr.z) * right.z
  const half = end.runway.def.width / 2
  const { nodes } = getGraph()
  // The landing runs towards the far end: leave it at an exit about two thirds of the way along.
  const exitAt = Math.min(2200, end.runway.def.length * 0.62)
  const exitNode = nearestTaxiNode({ x: thr.x + dir.x * exitAt, z: thr.z + dir.z * exitAt }, (n) => Math.abs(across(n)) > half + HOLD_SIDE && Math.abs(across(n)) < half + 400 && along(n) > 600)
  const exit = nodes[exitNode]
  const onCentre: Pt = { x: thr.x + dir.x * along(exit), z: thr.z + dir.z * along(exit) }
  const approach: Pt = { x: st.cg.x - st.fwd.x * 60, z: st.cg.z - st.fwd.z * 60 }
  const standNode = nearestTaxiNode(approach)
  const path = taxiPath(exitNode, standNode).map((n) => nodes[n])
  const points: Pt[] = [onCentre, ...path, approach, { x: st.cg.x - st.fwd.x * 22, z: st.cg.z - st.fwd.z * 22 }, st.cg]
  return {
    airportId: i.airportId,
    kind: 'arrival',
    stand: { ...st.cg, headingDeg: st.standHeading },
    points,
    holdIndex: 1,
    lineUpIndex: points.length - 1,
    end,
    bridge: st.bridge,
  }
}
