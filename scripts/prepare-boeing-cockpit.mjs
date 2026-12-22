// Builds public/models/aircraft/cockpit-boeing.glb from the Boeing 737-800 Cockpit by hakai315 (CC BY 4.0) in assets-src/boeing-cockpit: the whole
// flight deck (panels, overhead, pedestal, yokes, seats, windscreen frame, the nose shell round it), turned nose to -z (the file has it at +z).
// The file is 1.75 million triangles in 2,300 loose parts: the stray 32 m line is dropped, the over-dense knobs and dials are thinned (their
// silhouettes stay round), and the parts are merged by material so the deck draws in about a hundred calls. The displays are plain black in the file: the
// game draws them live.
// Run: node scripts/prepare-boeing-cockpit.mjs
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { KHRONOS_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, flatten, getBounds, join, prune, quantize, transformMesh, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'

const SRC = 'assets-src/boeing-cockpit/scene.gltf'
const OUT = process.env.OUT ?? 'public/models/aircraft/cockpit-boeing.glb'
/** What is part of the deck: the box round the pilots (m, in the file's frame: nose at +z). */
const BOX = { x: [-1.2, 1.2], y: [0.7, 3.05], z: [-1.3, 2.45] }
const KEEP_TRIS_ABOVE = Number(process.env.THIN_ABOVE ?? 150)
const RATIO = Number(process.env.RATIO ?? 0.15)
const TEXT_RATIO = Number(process.env.TEXT_RATIO ?? 0.5)

await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS)
const doc = await io.read(SRC)
const scene = doc.getRoot().listScenes()[0]
// A half turn about Y: x -> -x, z -> -z.
const rot = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]
const mul = (a, b) => {
  const o = new Array(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  return o
}
let kept = 0
let dropped = 0
const used = new Set()
for (const n of doc.getRoot().listNodes()) {
  const mesh = n.getMesh()
  if (!mesh) continue
  const b = getBounds(n)
  const inside = b.min[0] >= BOX.x[0] && b.max[0] <= BOX.x[1] && b.min[1] >= BOX.y[0] && b.max[1] <= BOX.y[1] && b.min[2] >= BOX.z[0] && b.max[2] <= BOX.z[1]
  if (!inside) {
    n.dispose()
    dropped++
    continue
  }
  // A mesh shared by several nodes is copied first, so each node's transform can be baked into its own vertices.
  let m = mesh
  if (used.has(m)) {
    m = mesh.clone()
    n.setMesh(m)
  }
  used.add(m)
  transformMesh(m, mul(rot, n.getWorldMatrix()))
  n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  n.getParentNode()?.removeChild(n)
  scene.removeChild(n)
  scene.addChild(n)
  kept++
}
console.log('kept', kept, 'dropped', dropped)

// Long thin slivers on the glare-shield (a fan of triangles whose points run out past its edge, Cube.1060 and Cube.1061) are dropped: they are
// triangulation leftovers that show as dark spikes sticking out over the sill.
{
  let spikes = 0
  for (const n of scene.listChildren()) {
    if (!/^Cube\.(1060|1061)_/.test(n.getName()) || !n.getMesh()) continue
    for (const prim of n.getMesh().listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      const idx = prim.getIndices()
      const src = idx.getArray()
      const out = []
      const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0]
      for (let t = 0; t < src.length; t += 3) {
        pos.getElement(src[t], a); pos.getElement(src[t + 1], b); pos.getElement(src[t + 2], c)
        const e = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2])
        const L = Math.max(e(a, b), e(b, c), e(c, a))
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
        const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
        if (L > 0.12 && (2 * area) / (L * L) < 0.05) spikes++
        else out.push(src[t], src[t + 1], src[t + 2])
      }
      idx.setArray(src instanceof Uint16Array ? new Uint16Array(out) : new Uint32Array(out))
    }
  }
  console.log('glare-shield spike triangles removed', spikes)
}

// The glare-shield skin (Body.020) has two outer wings whose triangulation includes long thin slivers running out past the edge of the plate: from the seat
// they show as dark spikes that seem to overshoot it. Only those slivers are removed; the plate itself (its broad triangles) stays.
{
  let wings = 0
  for (const n of scene.listChildren()) {
    if (!/^Body\.020/.test(n.getName()) || !n.getMesh()) continue
    for (const prim of n.getMesh().listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      const idx = prim.getIndices()
      const src = idx.getArray()
      const out = []
      const p0 = [0, 0, 0], p1 = [0, 0, 0], p2 = [0, 0, 0]
      for (let t = 0; t < src.length; t += 3) {
        pos.getElement(src[t], p0); pos.getElement(src[t + 1], p1); pos.getElement(src[t + 2], p2)
        const e = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2])
        const L = Math.max(e(p0, p1), e(p1, p2), e(p2, p0))
        const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2]
        const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
        const wing = p0[2] <= -1.28 && p1[2] <= -1.28 && p2[2] <= -1.28 && Math.max(p0[1], p1[1], p2[1]) <= Number(process.env.WING_Y ?? 2.12) && Math.min(Math.abs(p0[0]), Math.abs(p1[0]), Math.abs(p2[0])) >= 0.25
        if (wing && (2 * area) / (L * L) < Number(process.env.SLIVER ?? 0.12)) wings++
        else out.push(src[t], src[t + 1], src[t + 2])
      }
      idx.setArray(src instanceof Uint16Array ? new Uint16Array(out) : new Uint32Array(out))
    }
  }
  console.log('glare-shield sliver triangles removed', wings)
}

// A few plates of the shell jut in from the left side-window frame just ahead of the captain's eye: from the seat the sloping face reads as a pale plate floating
// over the roof at the top left of the view. Their inward-facing triangles are taken out; the frame behind them is left as it is.
{
  const SHELF = { x: [-0.7, -0.3], y: [2.1, 2.35], z: [-1.4, -0.9] }
  let shelf = 0
  for (const n of scene.listChildren()) {
    if (!n.getMesh()) continue
    for (const prim of n.getMesh().listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      const idx = prim.getIndices()
      if (!idx) continue
      const src = idx.getArray()
      const out = []
      const q = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
      for (let t = 0; t < src.length; t += 3) {
        for (let k = 0; k < 3; k++) pos.getElement(src[t + k], q[k])
        const c = [0, 1, 2].map((k) => (q[0][k] + q[1][k] + q[2][k]) / 3)
        const u = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]]
        const w = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]]
        const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
        const nl = Math.hypot(...nn) || 1
        const inBox = c[0] >= SHELF.x[0] && c[0] <= SHELF.x[1] && c[1] >= SHELF.y[0] && c[1] <= SHELF.y[1] && c[2] >= SHELF.z[0] && c[2] <= SHELF.z[1] && Math.abs(nn[0] / nl) > 0.6 && Math.abs(nn[1] / nl) < 0.45
        if (inBox) shelf++
        else out.push(src[t], src[t + 1], src[t + 2])
      }
      idx.setArray(src instanceof Uint16Array ? new Uint16Array(out) : new Uint32Array(out))
    }
  }
  console.log('shelf triangles removed', shelf)
}

// The side-window trim (Body.020, part of the glare-shield) is triangulated across the window with a gap left beside it: from the seat a thin sliver of
// sky shows between the trim and the wall below it, at both sides. Each sliver is closed with triangles of the shell's own material (a hair larger than the
// gap, so they overlap the trim and the wall), both faces drawn.
{
  const shell = doc.getRoot().listMaterials().find((m) => m.getName() === 'Material.014')
  const buf = doc.getRoot().listBuffers()[0] ?? doc.createBuffer()
  const gap = [[-0.598, 2.148, -0.878], [-0.633, 2.092, -0.893], [-0.55, 2.012, -1.21]]
  const grow = (tri, k) => {
    const c = tri.reduce((a, v) => [a[0] + v[0] / 3, a[1] + v[1] / 3, a[2] + v[2] / 3], [0, 0, 0])
    return tri.map((v) => [c[0] + (v[0] - c[0]) * k, c[1] + (v[1] - c[1]) * k, c[2] + (v[2] - c[2]) * k])
  }
  // The right side is not a mirror of the left: its gap is a thin quad further aft, closed with two triangles.
  const right = [[0.538, 2.213, -0.891], [0.556, 2.218, -0.863], [0.6, 2.148, -0.846], [0.612, 2.1, -0.882]]
  const rc = right.reduce((a, v) => [a[0] + v[0] / 4, a[1] + v[1] / 4, a[2] + v[2] / 4], [0, 0, 0])
  const rg = right.map((v) => [rc[0] + (v[0] - rc[0]) * 1.15, rc[1] + (v[1] - rc[1]) * 1.15, rc[2] + (v[2] - rc[2]) * 1.15])
  const verts = []
  const both = (a, b, c) => verts.push(...a, ...b, ...c, ...a, ...c, ...b)
  { const t = grow(gap, 1.12); both(t[0], t[1], t[2]) }
  both(rg[0], rg[1], rg[2])
  both(rg[0], rg[2], rg[3])
  const prim = doc
    .createPrimitive()
    .setMaterial(shell)
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(verts)).setBuffer(buf))
  scene.addChild(doc.createNode('Body.020 gap fill').setMesh(doc.createMesh('Body.020 gap fill').addPrimitive(prim)))
}


// Thin the over-dense parts (knobs and dials of eight thousand triangles, letters, bolts) with a bound on how far the shape may move.
let before = 0
let after = 0
for (const n of scene.listChildren()) {
  const mesh = n.getMesh()
  if (!mesh) continue
  const text = /^Text/i.test(n.getName())
  for (const prim of mesh.listPrimitives()) {
    const idx = prim.getIndices()
    const pos = prim.getAttribute('POSITION')
    if (!idx || !pos) continue
    const src = idx.getArray()
    before += src.length / 3
    if (src.length / 3 > KEEP_TRIS_ABOVE) {
      const target = Math.max(36, Math.floor((src.length * (text ? TEXT_RATIO : RATIO)) / 3) * 3)
      const [out] = MeshoptSimplifier.simplify(new Uint32Array(src), pos.getArray(), 3, target, text ? Number(process.env.ERR_TEXT ?? 0.04) : Number(process.env.ERR ?? 0.1), [])
      idx.setArray(src instanceof Uint16Array ? new Uint16Array(out) : out)
    }
    after += idx.getCount() / 3
  }
}
console.log('triangles', Math.round(before), '->', Math.round(after))

// Panel and instrument outlines. The file's flat colours leave the deck bland: a thin dark line is drawn along every sharp edge and every open edge of
// the larger parts (panel plates, bezels, switch bodies, the seats and the nose shell), the way a technical drawing would. The lettering and the tiny
// parts are left out. Each line is lifted a hair off the surface along its faces' normals so that it is not half-buried in it.
const EDGE_ANGLE = Number(process.env.EDGE_ANGLE ?? 38)
const EDGE_MIN_SIZE = Number(process.env.EDGE_MIN ?? 0.012)
const LIFT = 0.0004
const MAX_EDGE = Number(process.env.MAX_EDGE ?? 0.14)
const cosLimit = Math.cos((EDGE_ANGLE * Math.PI) / 180)
const lineVerts = []
for (const n of scene.listChildren()) {
  const mesh = n.getMesh()
  // The nose shell and the glare-shield skin (Body.*) are big smooth plates: lines along their rims read as stray spikes at a grazing angle, so they get none.
  if (!mesh || /^(Text|Body)/i.test(n.getName())) continue
  const b = getBounds(n)
  if (Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) < EDGE_MIN_SIZE) continue
  for (const prim of mesh.listPrimitives()) {
    const idx = prim.getIndices()?.getArray()
    const pos = prim.getAttribute('POSITION')
    if (!idx || !pos) continue
    const P = pos.getArray()
    const key = (i) => `${Math.round(P[i * 3] * 20000)},${Math.round(P[i * 3 + 1] * 20000)},${Math.round(P[i * 3 + 2] * 20000)}`
    const ids = new Map()
    const vid = (i) => {
      const k = key(i)
      let v = ids.get(k)
      if (v === undefined) ids.set(k, (v = ids.size))
      return v
    }
    const edges = new Map()
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], c = idx[t + 1], d = idx[t + 2]
      const ax = P[c * 3] - P[a * 3], ay = P[c * 3 + 1] - P[a * 3 + 1], az = P[c * 3 + 2] - P[a * 3 + 2]
      const bx = P[d * 3] - P[a * 3], by = P[d * 3 + 1] - P[a * 3 + 1], bz = P[d * 3 + 2] - P[a * 3 + 2]
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx
      const l = Math.hypot(nx, ny, nz)
      if (l < 1e-12) continue
      nx /= l; ny /= l; nz /= l
      for (const [u, w] of [[a, c], [c, d], [d, a]]) {
        const U = vid(u), W = vid(w)
        const k = U < W ? `${U}_${W}` : `${W}_${U}`
        let e = edges.get(k)
        if (!e) edges.set(k, (e = { u, w, n: [] }))
        e.n.push([nx, ny, nz])
      }
    }
    for (const e of edges.values()) {
      let sharp = e.n.length === 1 // an open edge: the rim of a plate
      if (e.n.length === 2) sharp = e.n[0][0] * e.n[1][0] + e.n[0][1] * e.n[1][1] + e.n[0][2] * e.n[1][2] < cosLimit
      if (!sharp) continue
      const mx = e.n.reduce((s, v) => s + v[0], 0), my = e.n.reduce((s, v) => s + v[1], 0), mz = e.n.reduce((s, v) => s + v[2], 0)
      const ml = Math.hypot(mx, my, mz) || 1
      // A long line is the rim of a big shell panel, not a detail: it would cut across the view.
      if (Math.hypot(P[e.u * 3] - P[e.w * 3], P[e.u * 3 + 1] - P[e.w * 3 + 1], P[e.u * 3 + 2] - P[e.w * 3 + 2]) > MAX_EDGE) continue
      for (const i of [e.u, e.w]) lineVerts.push(P[i * 3] + (mx / ml) * LIFT, P[i * 3 + 1] + (my / ml) * LIFT, P[i * 3 + 2] + (mz / ml) * LIFT)
    }
  }
}
console.log('outline segments', lineVerts.length / 6)
const lineMat = doc.createMaterial('outline').setBaseColorFactor([0.02, 0.02, 0.025, 1]).setDoubleSided(true)
const lineBuf = doc.getRoot().listBuffers()[0] ?? doc.createBuffer()
const linePrim = doc
  .createPrimitive()
  .setMode(1)
  .setMaterial(lineMat)
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(lineVerts)).setBuffer(lineBuf))
scene.addChild(doc.createNode('outlines').setMesh(doc.createMesh('outlines').addPrimitive(linePrim)))
// The file's flat colours are bright (the shell is near white), which looks washed out in the cockpit light. Pale materials are darkened towards the dark
// steel of the other decks; the dark ones, the black screens and the lettering stay as they are.
for (const m of doc.getRoot().listMaterials()) {
  const c = m.getBaseColorFactor()
  const lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]
  const k = lum > 0.7 ? 0.1 : lum > 0.45 ? 0.2 : lum > 0.14 ? 0.42 : lum > 0.06 ? 0.65 : 1
  // The panel faces and their lettering are vertex-coloured on one shared material: that one is dimmed as a whole.
  if (m.getName() === 'Merged_materials') m.setBaseColorFactor([0.27, 0.27, 0.285, c[3]])
  else if (k < 1) m.setBaseColorFactor([c[0] * k, c[1] * k, c[2] * k * 1.04, c[3]])
  // Metal and gloss by what the part is, judged by its original colour: the pale parts (shell, trim) get a soft sheen, the greys (bezels, knobs, switch
  // bodies, panel plates) a brushed-metal one, and the blacks (yokes, knob caps, screens' surrounds) a glossy plastic one.
  if (m.getName() !== 'Merged_materials') {
    const [metal, rough] = lum > 0.45 ? [0.3, 0.5] : lum > 0.14 ? [0.7, 0.32] : lum > 0.06 ? [0.5, 0.4] : [0.1, 0.42]
    m.setMetallicFactor(metal).setRoughnessFactor(rough)
  } else m.setMetallicFactor(0.35).setRoughnessFactor(0.5)
  // The window and glare-shield trim (Material.008) is polished metal in the file: at the left front window it mirrors the bright sky off a broad sloping face, so
  // from the seat it reads as a pale plate with a glaring edge floating over the roof. It is made a matte dark like the roof lining it sits against.
  if (m.getName() === 'Material.008') m.setBaseColorFactor([0.07, 0.07, 0.075, c[3]]).setMetallicFactor(0.2).setRoughnessFactor(0.6)
}
await doc.transform(prune(), dedup(), flatten(), join({ keepMeshes: false, keepNamed: false, filter: (n) => n.getName() !== 'outlines' }), weld(), prune(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeColor: 8 }))
await io.write(OUT, doc)
let tris = 0
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3
console.log('meshes', doc.getRoot().listMeshes().length, 'materials', doc.getRoot().listMaterials().length, 'tris', Math.round(tris), (fs.statSync(OUT).size / 1048576).toFixed(1) + ' MB')
