import { VIDP_BRIDGES, VIDP_PARKING, VIDP_TAXI_EDGES, VIDP_TAXI_NODES } from '../../config/delhiTaxi'

/**
 * Where the airport's working ground is: near its taxiways, stands and jet bridges. Nothing grows there (no trees on the aprons, beside the runways'
 * links or at the gates). The edges are put in a grid of 120 m cells once.
 */
const CELL = 120
const cells = new Map<string, number[]>()
const add = (cx: number, cz: number, e: number): void => {
  const k = `${cx},${cz}`
  const l = cells.get(k)
  if (l) l.push(e)
  else cells.set(k, [e])
}
const nodes = VIDP_TAXI_NODES
for (let e = 0; e < VIDP_TAXI_EDGES.length; e += 2) {
  const a = VIDP_TAXI_EDGES[e] * 2, b = VIDP_TAXI_EDGES[e + 1] * 2
  const x0 = Math.min(nodes[a], nodes[b]), x1 = Math.max(nodes[a], nodes[b]), z0 = Math.min(nodes[a + 1], nodes[b + 1]), z1 = Math.max(nodes[a + 1], nodes[b + 1])
  for (let cx = Math.floor((x0 - CELL) / CELL); cx <= Math.floor((x1 + CELL) / CELL); cx++) for (let cz = Math.floor((z0 - CELL) / CELL); cz <= Math.floor((z1 + CELL) / CELL); cz++) add(cx, cz, e)
}

/** Is (x, z) within `d` metres (at most 120) of a taxiway, a stand or a jet bridge? */
export function nearAirside(x: number, z: number, d = 110): boolean {
  for (const e of cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) {
    const a = VIDP_TAXI_EDGES[e] * 2, b = VIDP_TAXI_EDGES[e + 1] * 2
    const abx = nodes[b] - nodes[a], abz = nodes[b + 1] - nodes[a + 1]
    const t = Math.max(0, Math.min(1, ((x - nodes[a]) * abx + (z - nodes[a + 1]) * abz) / (abx * abx + abz * abz || 1)))
    if (Math.hypot(x - nodes[a] - abx * t, z - nodes[a + 1] - abz * t) < d) return true
  }
  for (const [px, pz] of VIDP_PARKING) if (Math.abs(px - x) < d && Math.abs(pz - z) < d && Math.hypot(px - x, pz - z) < d) return true
  for (const [, , ex, ez] of VIDP_BRIDGES) if (Math.abs(ex - x) < d && Math.abs(ez - z) < d && Math.hypot(ex - x, ez - z) < d) return true
  return false
}
