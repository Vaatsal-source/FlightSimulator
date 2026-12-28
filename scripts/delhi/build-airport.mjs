/**
 * Indira Gandhi International's taxiway network and stands, from the OpenStreetMap airport file (fetch-osm.mjs), as src/config/delhiTaxi.ts:
 *   - the taxiways as a graph (nodes in metres in the game's frame, edges between them), for the route from a stand to a runway and back,
 *   - the stands that have a jet bridge: where the aircraft's nose stops, which way it faces (at the terminal), and where the bridge is rooted.
 *
 *   node scripts/delhi/build-airport.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CITY } from './cities.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const el = JSON.parse(readFileSync(join(ROOT, 'assets-src', CITY.dir, 'osm', 'airport.json'), 'utf8')).elements
const ORIGIN = CITY.origin
const M_LAT = 110574
const M_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180)
const P = (p) => [(p.lon - ORIGIN.lon) * M_LON, -(p.lat - ORIGIN.lat) * M_LAT]
const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const hdg = (a, b) => ((Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180) / Math.PI + 360) % 360

// ---- the taxiway graph
const ids = new Map()
const nodes = []
const id = (p) => {
  const k = `${p[0].toFixed(1)},${p[1].toFixed(1)}`
  if (!ids.has(k)) { ids.set(k, nodes.length); nodes.push(p) }
  return ids.get(k)
}
const edges = new Set()
for (const e of el) {
  if (e.type !== 'way' || e.tags?.aeroway !== 'taxiway' || !e.geometry) continue
  const pts = e.geometry.map(P)
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = id(pts[i]), b = id(pts[i + 1])
    if (a !== b) edges.add(a < b ? `${a},${b}` : `${b},${a}`)
  }
}
// Nodes of different ways that nearly touch are joined (the ways of OpenStreetMap share nodes, but the geometry we have does not say which).
const adj = nodes.map(() => [])
const list = [...edges].map((s) => s.split(',').map(Number))
for (const [a, b] of list) { adj[a].push(b); adj[b].push(a) }
// Join dead ends to a node of another way within 6 m.
for (let a = 0; a < nodes.length; a++) {
  if (adj[a].length !== 1) continue
  let best = -1, bd = 6
  for (let b = 0; b < nodes.length; b++) {
    if (b === a || adj[a].includes(b)) continue
    const dd = d(nodes[a], nodes[b])
    if (dd < bd) { bd = dd; best = b }
  }
  if (best >= 0) { list.push([a, best]); adj[a].push(best); adj[best].push(a) }
}
// The biggest connected piece.
const comp = new Array(nodes.length).fill(-1)
let sizes = []
for (let s = 0; s < nodes.length; s++) {
  if (comp[s] >= 0) continue
  const c = sizes.length
  let n = 0
  const stack = [s]
  comp[s] = c
  while (stack.length) {
    const u = stack.pop(); n++
    for (const w of adj[u]) if (comp[w] < 0) { comp[w] = c; stack.push(w) }
  }
  sizes.push(n)
}
const main = sizes.indexOf(Math.max(...sizes))
const remap = new Map()
const keep = []
nodes.forEach((p, i) => { if (comp[i] === main) { remap.set(i, keep.length); keep.push(p) } })
const keepEdges = list.filter(([a, b]) => remap.has(a) && remap.has(b)).map(([a, b]) => [remap.get(a), remap.get(b)])
console.log('taxi nodes', keep.length, 'of', nodes.length, 'edges', keepEdges.length, 'components', sizes.length)

// Barcelona: the gates on the north side of Terminal 2B have the terminals behind them to the south and no mapped taxiway to the north. They get an apron lane of their
// own: straight along behind their tails and on to the first taxiway it meets. It is part of the taxi graph (and drawn by build-ground.mjs from collector.json).
if (CITY.id === 'barcelona') {
  const gates = JSON.parse(readFileSync(join(ROOT, 'scripts', 'barcelona', 'model-gates.json'), 'utf8')).filter(([, z, h]) => h === 156 && z < -500)
  const back = gates.map(([x, z, h]) => [x - Math.sin((h * Math.PI) / 180) * 75, z + Math.cos((h * Math.PI) / 180) * 75]).sort((a, b) => a[0] - b[0])
  const from = back[0], last = back[back.length - 1]
  const len = d(from, last), dx = (last[0] - from[0]) / len, dz = (last[1] - from[1]) / len
  let hit = null
  keepEdges.forEach(([a, b], i) => {
    const A = keep[a], B = keep[b], ex = B[0] - A[0], ez = B[1] - A[1]
    const den = dx * ez - dz * ex
    if (Math.abs(den) < 1e-6) return
    const t = ((A[0] - from[0]) * ez - (A[1] - from[1]) * ex) / den, u = ((A[0] - from[0]) * dz - (A[1] - from[1]) * dx) / den
    if (u >= 0 && u <= 1 && t > len && (!hit || t < hit.t)) hit = { t, i }
  })
  if (!hit) throw new Error('the apron lane of Terminal 2B meets no taxiway')
  const end = [from[0] + dx * hit.t, from[1] + dz * hit.t]
  const n = Math.ceil(hit.t / 40)
  let prev = -1
  for (let j = 0; j <= n; j++) {
    const at = keep.push([from[0] + (dx * hit.t * j) / n, from[1] + (dz * hit.t * j) / n]) - 1
    if (prev >= 0) keepEdges.push([prev, at])
    prev = at
  }
  const [a, b] = keepEdges[hit.i]
  keepEdges[hit.i] = [a, prev]
  keepEdges.push([prev, b])
  writeFileSync(join(ROOT, 'scripts', 'barcelona', 'collector.json'), JSON.stringify([from, end].map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10])))
  console.log('apron lane', gates.length, 'gates, length', Math.round(hit.t))
}

// Barcelona: the taxilane of each gate (none is mapped): straight out behind the tail to the first taxiway or apron lane it meets. Part of the taxi graph, so that
// routes follow it and nothing is parked on it, and drawn by build-ground.mjs from lanes.json.
if (CITY.id === 'barcelona') {
  const lanes = []
  for (const [x, z, h] of JSON.parse(readFileSync(join(ROOT, 'scripts', 'barcelona', 'model-gates.json'), 'utf8'))) {
    const dx = -Math.sin((h * Math.PI) / 180), dz = Math.cos((h * Math.PI) / 180)
    const from = [x + dx * 8, z + dz * 8]
    let hit = null
    keepEdges.forEach(([a, b], i) => {
      const A = keep[a], B = keep[b], ex = B[0] - A[0], ez = B[1] - A[1]
      const den = dx * ez - dz * ex
      if (Math.abs(den) < 1e-6) return
      const t = ((A[0] - from[0]) * ez - (A[1] - from[1]) * ex) / den, u = ((A[0] - from[0]) * dz - (A[1] - from[1]) * dx) / den
      if (u >= 0 && u <= 1 && t > 40 && t <= 900 && (!hit || t < hit.t)) hit = { t, i }
    })
    if (!hit) { console.log('no lane at', x, z); continue }
    const to = [from[0] + dx * hit.t, from[1] + dz * hit.t]
    const [a, b] = keepEdges[hit.i]
    const first = keep.push(from) - 1
    const n = Math.ceil(hit.t / 40)
    let prev = first
    for (let j = 1; j <= n; j++) {
      const at = keep.push([from[0] + (dx * hit.t * j) / n, from[1] + (dz * hit.t * j) / n]) - 1
      keepEdges.push([prev, at])
      prev = at
    }
    keepEdges[hit.i] = [a, prev]
    keepEdges.push([prev, b])
    lanes.push([from, to])
  }
  const [a, b] = JSON.parse(readFileSync(join(ROOT, 'scripts', 'barcelona', 'collector.json'), 'utf8'))
  lanes.push([a, b])
  writeFileSync(join(ROOT, 'scripts', 'barcelona', 'lanes.json'), JSON.stringify(lanes.map((l) => l.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]))))
  console.log('taxilanes', lanes.length)
}

// ---- the stands with a jet bridge
let terminals = el.filter((e) => e.type === 'way' && e.tags?.aeroway === 'terminal' && e.geometry).map((e) => e.geometry.map(P))
if (CITY.id === 'barcelona') {
  // Barcelona's terminals are the author's models set on these rectangles (keep in step with BCN_TERMINALS in src/world/barcelona/barcelonaFrame.ts):
  // the bridges are rooted on their edges, where the models stand.
  const RECTS = [[-727, 818, 155, 800, 230], [-477, -575, 156, 484, 176], [-837, -415, 156, 307, 181], [-112, -738, 148, 315, 168], [-130, 735, 155, 300, 100]]
  terminals = RECTS.map(([cx, cz, ang, L, W]) => {
    const a = (ang * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
    return [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([su, sv]) => [cx + (su * L / 2) * c - (sv * W / 2) * s, cz + (su * L / 2) * s + (sv * W / 2) * c])
  })
}
function nearestOnTerminal(p) {
  let best = null
  for (const poly of terminals) {
    for (let i = 0; i < poly.length - 1; i++) {
      const a = poly[i], b = poly[i + 1]
      const abx = b[0] - a[0], abz = b[1] - a[1]
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * abx + (p[1] - a[1]) * abz) / (abx * abx + abz * abz || 1)))
      const q = [a[0] + abx * t, a[1] + abz * t]
      const dd = d(p, q)
      if (!best || dd < best.dd) best = { dd, q }
    }
  }
  return best
}
const bridges = el.filter((e) => e.type === 'way' && e.tags?.aeroway === 'jet_bridge' && e.geometry).map((e) => [P(e.geometry[0]), P(e.geometry[e.geometry.length - 1])])
const stands = []
// Where no jet bridge is mapped (Barcelona's), the stands are the parking positions drawn as lines: the end nearer the terminal is where the nose stops, the line
// gives the heading, and a bridge is put from the terminal's edge to a door 13 m behind the nose.
const r1 = (v) => Math.round(v * 10) / 10
const synthBridges = []
const extraParking = []
const GEN = false // (the gates are the map's own parking lines, set against the terminal models; the generator below is kept for reference)
if (CITY.id === 'barcelona') {
  // Gates are laid out along the long sides of the terminal models (BCN_TERMINALS): every 58 m, the nose 52 m out facing the terminal, the bridge from the model's edge to
  // the door. A gate is kept only where it lies on an apron of the map and the whole aircraft (nose to tail) keeps clear of the taxiways.
  const RECTS = [[-727, 818, 155, 800, 230], [-477, -575, 156, 484, 176], [-837, -415, 156, 307, 181], [-112, -738, 148, 315, 168], [-130, 735, 155, 300, 100]]
  const aprons = el.filter((e) => e.type === 'way' && e.tags?.aeroway === 'apron' && e.geometry).map((e) => e.geometry.map(P))
  const inPoly = (p, poly) => {
    let c = false
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i], [xj, zj] = poly[j]
      if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) c = !c
    }
    return c
  }
  const taxiDist = (p) => {
    let m = 1e9
    for (const [a, b] of keepEdges) {
      const A = keep[a], B = keep[b]
      const abx = B[0] - A[0], abz = B[1] - A[1]
      const tt = Math.max(0, Math.min(1, ((p[0] - A[0]) * abx + (p[1] - A[1]) * abz) / (abx * abx + abz * abz || 1)))
      m = Math.min(m, d(p, [A[0] + abx * tt, A[1] + abz * tt]))
    }
    return m
  }
  const inRect = (p, [cx, cz, ang, L, W], margin) => {
    const a = (ang * Math.PI) / 180
    const dx = p[0] - cx, dz = p[1] - cz
    return Math.abs(dx * Math.cos(a) + dz * Math.sin(a)) < L / 2 + margin && Math.abs(-dx * Math.sin(a) + dz * Math.cos(a)) < W / 2 + margin
  }
  for (const r of GEN ? RECTS : []) {
    const [cx, cz, ang, L, W] = r
    const a = (ang * Math.PI) / 180
    const u = [Math.cos(a), Math.sin(a)], v = [-Math.sin(a), Math.cos(a)]
    for (const s of [1, -1]) {
      for (let uu = -L / 2 + 45; uu <= L / 2 - 45; uu += 58) {
        const q = [cx + u[0] * uu + v[0] * s * (W / 2), cz + u[1] * uu + v[1] * s * (W / 2)]
        const n = [v[0] * s, v[1] * s]
        const nose = [q[0] + n[0] * 52, q[1] + n[1] * 52]
        let ok = true
        for (let k = 0; k <= 3 && ok; k++) {
          const p = [nose[0] + n[0] * k * 6, nose[1] + n[1] * k * 6]
          if (taxiDist(p) < 22 || RECTS.some((rr) => rr !== r && inRect(p, rr, 12))) ok = false
        }
        if (!ok || stands.some((st) => d([st.x, st.z], nose) < 40)) continue
        const f = [-n[0], -n[1]] // facing the terminal
        const h = hdg(nose, [nose[0] + f[0], nose[1] + f[1]])
        const left = [f[1], -f[0]]
        stands.push({ ref: 'G' + stands.length, x: nose[0], z: nose[1], heading: h, rx: q[0], rz: q[1] })
        synthBridges.push([q, [nose[0] - f[0] * 13 + left[0] * 5, nose[1] - f[1] * 13 + left[1] * 5]])
      }
    }
  }
  // Remote stands: the parking lines of the map that are far from every terminal (an aircraft stands on each, nose to the mapped end).
  for (const e of el) {
    if (e.type !== 'way' || e.tags?.aeroway !== 'parking_position' || !e.geometry || e.geometry.length < 2) continue
    const pts = e.geometry.map(P)
    const mid = [(pts[0][0] + pts[pts.length - 1][0]) / 2, (pts[0][1] + pts[pts.length - 1][1]) / 2]
    if (RECTS.some((rr) => inRect(mid, rr, 130)) || d(pts[0], pts[pts.length - 1]) < 8) continue
    if (extraParking.some((x) => d([x[0], x[1]], mid) < 30) || taxiDist(mid) < 45) continue
    extraParking.push([r1(mid[0]), r1(mid[1]), Math.round(hdg(pts[0], pts[pts.length - 1]))])
  }
  // Every other apron of the map is filled with parked aircraft too: a staggered grid of 64 x 58 m inside it, clear of taxiways, terminals and gates.
  const gateNoses = stands.map((st) => [st.x, st.z])
  let filled = 0
  for (const poly of aprons) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9
    for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
    if ((x1 - x0) * (z1 - z0) < 6000) continue
    for (let gz = z0, row = 0; gz < z1; gz += 58, row++) for (let gx = x0 + (row % 2) * 32; gx < x1; gx += 64) {
      const p = [gx, gz]
      if (!inPoly(p, poly) || filled > 220) continue
      // the whole footprint of the aircraft (a 36 m circle) must be on this apron and clear of the lanes
      if ([[18, 0], [-18, 0], [0, 18], [0, -18]].some(([dx, dz]) => !inPoly([gx + dx, gz + dz], poly))) continue
      if (taxiDist(p) < 45 || RECTS.some((rr) => inRect(p, rr, 40)) || gateNoses.some((g) => d(g, p) < 70) || extraParking.some((x) => d([x[0], x[1]], p) < 50)) continue
      extraParking.push([r1(gx), r1(gz), 66 + (row % 2) * 90 === 66 ? 66 : 156])
      filled++
    }
  }
  console.log('parked on empty aprons', filled)
}
const MODEL_GATES = CITY.id === 'barcelona' ? JSON.parse(readFileSync(join(ROOT, 'scripts', 'barcelona', 'model-gates.json'), 'utf8')) : []
// Barcelona: the terminal models carry their own jet bridges (found from the models, see model-gates.json: where each aircraft stands: nose x, z, heading); no bridges of ours.
MODEL_GATES.forEach(([x, z, h], i) => {
  const f = [Math.sin((h * Math.PI) / 180), -Math.cos((h * Math.PI) / 180)]
  stands.push({ ref: 'G' + (i + 1), x, z, heading: h, rx: x + f[0] * 8, rz: z + f[1] * 8 })
})
if (bridges.length === 0 && !GEN && MODEL_GATES.length === 0) {
  const seen = []
  for (const e of el) {
    if (e.type !== 'way' || e.tags?.aeroway !== 'parking_position' || !e.geometry || e.geometry.length < 2) continue
    const pts = e.geometry.map(P)
    const ta = nearestOnTerminal(pts[0]), tb = nearestOnTerminal(pts[pts.length - 1])
    if (!ta || !tb) continue
    const [nose, tail, t] = ta.dd < tb.dd ? [pts[0], pts[pts.length - 1], ta] : [pts[pts.length - 1], pts[0], tb]
    if (t.dd > 75 || t.dd < 6 || d(nose, tail) < 8) continue
    const h = hdg(tail, nose)
    const f = [Math.sin((h * Math.PI) / 180), -Math.cos((h * Math.PI) / 180)]
    const to = [t.q[0] - nose[0], t.q[1] - nose[1]]
    const tl = Math.hypot(to[0], to[1]) || 1
    if ((f[0] * to[0] + f[1] * to[1]) / tl < 0.8) continue
    if (seen.some((s) => d(s, nose) < 14)) continue
    seen.push(nose)
    stands.push({ ref: e.tags.ref ?? '', x: nose[0], z: nose[1], heading: h, rx: t.q[0], rz: t.q[1] })
    const left = [f[1], -f[0]]
    synthBridges.push([t.q, [nose[0] - f[0] * 13 + left[0] * 5, nose[1] - f[1] * 13 + left[1] * 5]])
  }
}
for (const e of el) {
  if (stands.length > 0 && bridges.length === 0) break
  if (e.type !== 'node' || e.tags?.aeroway !== 'parking_position') continue
  const n = P(e)
  let best = null
  for (const [a, b] of bridges) for (const [far, near] of [[a, b], [b, a]]) {
    const dd = d(n, far)
    if (dd < 40 && (!best || dd < best.dd)) best = { dd, door: far, root: near }
  }
  const t = nearestOnTerminal(n)
  if (!best || !t || t.dd > 90) continue
  // Which of the bridge's ends is at the terminal: the one nearer to it.
  let { door, root } = best
  if (nearestOnTerminal(door).dd < nearestOnTerminal(root).dd) [door, root] = [root, door]
  stands.push({ ref: e.tags.ref ?? '', x: n[0], z: n[1], heading: hdg(n, t.q), rx: root[0], rz: root[1] })
}
console.log('stands with a bridge', stands.length)
writeFileSync(
  join(ROOT, 'src', 'config', CITY.prefix + 'Taxi.ts'),
  `// Generated by scripts/delhi/build-airport.mjs from OpenStreetMap (c) OpenStreetMap contributors, ODbL. Do not edit by hand.

/** The taxiways of Indira Gandhi International as a graph: node coordinates x, z (m, the game's frame) in pairs, and the edges as pairs of node numbers. */
export const VIDP_TAXI_NODES: readonly number[] = ${JSON.stringify(keep.flatMap((p) => [r1(p[0]), r1(p[1])]))}
export const VIDP_TAXI_EDGES: readonly number[] = ${JSON.stringify(keepEdges.flat())}

/** The stands with a jet bridge: where the nose stops (x, z), the heading it faces (at the terminal), and where the bridge is rooted on the terminal. */
export const VIDP_STANDS: readonly { ref: string; x: number; z: number; headingDeg: number; rootX: number; rootZ: number }[] = ${JSON.stringify(stands.map((s) => ({ ref: s.ref, x: r1(s.x), z: r1(s.z), headingDeg: Math.round(s.heading), rootX: r1(s.rx), rootZ: r1(s.rz) })))}
`,
)

// ---- the rest of the airfield: every parking position, every jet bridge and the airport's boundary
const aerodrome = el.find((e) => e.type === 'way' && e.tags?.aeroway === 'aerodrome' && e.geometry)
const boundary = aerodrome ? aerodrome.geometry.map(P).map((p) => [r1(p[0]), r1(p[1])]) : []
const parking = []
for (const e of el) {
  if (e.type !== 'node' || e.tags?.aeroway !== 'parking_position') continue
  const n = P(e)
  if (CITY.id === 'barcelona') continue // (Barcelona's parking is laid out above)
  const t = nearestOnTerminal(n)
  // Facing the terminal when it is near; otherwise along the nearest taxiway (a remote stand).
  let heading
  if (t && t.dd < 120) heading = hdg(n, t.q)
  else {
    let best = null
    for (const [a, b] of keepEdges) {
      const A = keep[a], B = keep[b]
      const abx = B[0] - A[0], abz = B[1] - A[1]
      const tt = Math.max(0, Math.min(1, ((n[0] - A[0]) * abx + (n[1] - A[1]) * abz) / (abx * abx + abz * abz || 1)))
      const q = [A[0] + abx * tt, A[1] + abz * tt]
      const dd = d(n, q)
      if (!best || dd < best.dd) best = { dd, dir: hdg(A, B) }
    }
    heading = best ? best.dir + 90 : 0
  }
  parking.push([r1(n[0]), r1(n[1]), Math.round(heading) % 360])
}
if (MODEL_GATES.length > 0) stands.forEach((s, i) => { if (i % 5 !== 1 && i % 5 !== 3) parking.push([r1(s.x), r1(s.z), Math.round(s.heading) % 360]) }) // (about 3 gates in 5 have an aircraft: not every bridge is filled)
else if (synthBridges.length > 0) for (const s of stands) parking.push([r1(s.x), r1(s.z), Math.round(s.heading) % 360])
parking.push(...extraParking.filter((x) => !stands.some((st) => d([st.x, st.z], [x[0], x[1]]) < 35)))
const jet = [...bridges, ...synthBridges].map(([a, b]) => {
  // The end at the terminal is the root.
  const [door, root] = nearestOnTerminal(a).dd < nearestOnTerminal(b).dd ? [b, a] : [a, b]
  return [r1(root[0]), r1(root[1]), r1(door[0]), r1(door[1])]
})
console.log('parking positions', parking.length, 'jet bridges', jet.length, 'boundary points', boundary.length)
writeFileSync(
  join(ROOT, 'src', 'config', CITY.prefix + 'Taxi.ts'),
  readFileSync(join(ROOT, 'src', 'config', CITY.prefix + 'Taxi.ts'), 'utf8') +
    `
/** Every parking position (x, z, heading in degrees) of the airport: aircraft stand on them. */
export const VIDP_PARKING: readonly (readonly [number, number, number])[] = ${JSON.stringify(parking)}

/** Every jet bridge: where it is rooted on the terminal (x, z) and where it meets the aircraft's door (x, z). */
export const VIDP_BRIDGES: readonly (readonly [number, number, number, number])[] = ${JSON.stringify(jet)}

/** The airport's boundary (the aerodrome area of OpenStreetMap), as x, z points. */
export const VIDP_BOUNDARY: readonly (readonly [number, number])[] = ${JSON.stringify(boundary)}
`,
)
