// Builds the game's buildings (public/models/scenery/buildings.glb + buildings.json) from two CC0 packs in assets-src/scenery:
//   Kenney "City Kit" (glb): the downtown: skyscrapers, slender towers, mid-rise blocks and low-rise buildings
//   Quaternius "Buildings Pack - Jan 2019" (obj): European townhouses and two cottages, for the villages and towns
// Every building becomes one mesh (flat colours baked into the vertices, no textures), standing on y = 0 and centred on x/z, scaled
// to metres.
// Run: node scripts/prepare-buildings.mjs
import fs from 'node:fs'
import { Document, NodeIO } from '@gltf-transform/core'
import { MeshoptSimplifier } from 'meshoptimizer'

const SRC = 'assets-src/scenery/'
const OUT = 'public/models/scenery/'
await MeshoptSimplifier.ready

/** A building under construction: flat arrays, one entry per triangle corner. */
function emptyGeo() {
  return { pos: [], nor: [], col: [] }
}

// ---------------------------------------------------------------- Kenney (glb, material colours)
const io = new NodeIO()
async function readGlb(file) {
  const doc = await io.read(file)
  const g = emptyGeo()
  doc.getRoot().listScenes().forEach((scene) =>
    scene.traverse((n) => {
      const mesh = n.getMesh()
      if (!mesh) return
      const m = n.getWorldMatrix()
      for (const p of mesh.listPrimitives()) {
        const c = p.getMaterial()?.getBaseColorFactor() ?? [0.7, 0.7, 0.7, 1]
        const pos = p.getAttribute('POSITION')
        const nor = p.getAttribute('NORMAL')
        const idx = p.getIndices()
        const count = idx ? idx.getCount() : pos.getCount()
        const v = [0, 0, 0]
        const q = [0, 0, 0]
        for (let t = 0; t < count; t++) {
          const i = idx ? idx.getScalar(t) : t
          pos.getElement(i, v)
          g.pos.push(m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14])
          if (nor) {
            nor.getElement(i, q)
            g.nor.push(m[0] * q[0] + m[4] * q[1] + m[8] * q[2], m[1] * q[0] + m[5] * q[1] + m[9] * q[2], m[2] * q[0] + m[6] * q[1] + m[10] * q[2])
          } else g.nor.push(0, 1, 0)
          g.col.push(c[0], c[1], c[2])
        }
      }
    }),
  )
  return g
}

// ---------------------------------------------------------------- Quaternius (obj + mtl)
function readObj(file) {
  const dir = file.slice(0, file.lastIndexOf('/') + 1)
  const text = fs.readFileSync(file, 'utf8').split(/\r?\n/)
  const mtlName = text.find((l) => l.startsWith('mtllib '))?.slice(7).trim()
  const colours = {}
  if (mtlName && fs.existsSync(dir + mtlName)) {
    let cur = null
    for (const l of fs.readFileSync(dir + mtlName, 'utf8').split(/\r?\n/)) {
      if (l.startsWith('newmtl ')) cur = l.slice(7).trim()
      // Their colours are low linear values meant for a bright viewport: lifted here so they stand beside the Kenney ones.
      else if (l.startsWith('Kd ') && cur) colours[cur] = l.slice(3).trim().split(/\s+/).map((v) => Math.pow(Math.min(1, Number(v)), 0.5))
    }
  }
  const V = []
  const N = []
  const g = emptyGeo()
  let col = [0.7, 0.7, 0.7]
  for (const l of text) {
    if (l.startsWith('v ')) V.push(l.slice(2).trim().split(/\s+/).map(Number))
    else if (l.startsWith('vn ')) N.push(l.slice(3).trim().split(/\s+/).map(Number))
    else if (l.startsWith('usemtl ')) col = colours[l.slice(7).trim()] ?? col
    else if (l.startsWith('f ')) {
      const corners = l.slice(2).trim().split(/\s+/).map((s) => s.split('/').map((x) => (x === '' ? NaN : parseInt(x, 10))))
      for (let k = 1; k < corners.length - 1; k++) {
        for (const c of [corners[0], corners[k], corners[k + 1]]) {
          const v = V[c[0] - 1]
          const nIdx = c.length >= 3 ? c[2] : NaN
          const n = Number.isNaN(nIdx) ? [0, 1, 0] : N[nIdx - 1]
          g.pos.push(v[0], v[1], v[2])
          g.nor.push(n[0], n[1], n[2])
          g.col.push(col[0], col[1], col[2])
        }
      }
    }
  }
  return g
}

// ---------------------------------------------------------------- common processing
/** Index and merge identical corners. */
function weld(g) {
  const map = new Map()
  const pos = []
  const nor = []
  const col = []
  const idx = []
  const n = g.pos.length / 3
  for (let i = 0; i < n; i++) {
    const key = [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2], g.nor[i * 3], g.nor[i * 3 + 1], g.nor[i * 3 + 2], g.col[i * 3], g.col[i * 3 + 1], g.col[i * 3 + 2]].map((x) => Math.round(x * 2000)).join(',')
    let k = map.get(key)
    if (k === undefined) {
      k = pos.length / 3
      map.set(key, k)
      pos.push(g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2])
      nor.push(g.nor[i * 3], g.nor[i * 3 + 1], g.nor[i * 3 + 2])
      col.push(g.col[i * 3], g.col[i * 3 + 1], g.col[i * 3 + 2])
    }
    idx.push(k)
  }
  return { pos, nor, col, idx }
}

/** Centre on x/z, stand on y = 0, scale to `height` metres (or by `scale`), drop degenerate triangles, simplify to about `targetTris`. */
function finish(g, { height, scale, targetTris }) {
  let lo = [1e9, 1e9, 1e9]
  let hi = [-1e9, -1e9, -1e9]
  for (let i = 0; i < g.pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], g.pos[i + k]); hi[k] = Math.max(hi[k], g.pos[i + k]) }
  const s = scale ?? height / (hi[1] - lo[1])
  const cx = (lo[0] + hi[0]) / 2
  const cz = (lo[2] + hi[2]) / 2
  for (let i = 0; i < g.pos.length; i += 3) {
    g.pos[i] = (g.pos[i] - cx) * s
    g.pos[i + 1] = (g.pos[i + 1] - lo[1]) * s
    g.pos[i + 2] = (g.pos[i + 2] - cz) * s
  }
  const w = weld(g)
  let indices = Uint32Array.from(w.idx)
  const positions = Float32Array.from(w.pos)
  if (targetTris && indices.length / 3 > targetTris) {
    // Reduce to the target keeping the shape (colours and normals ride along with the vertices that survive).
    for (const err of [0.003, 0.006, 0.012, 0.025, 0.05, 0.1]) {
      const [out] = MeshoptSimplifier.simplify(indices, positions, 3, targetTris * 3, err, [])
      indices = out
      if (indices.length / 3 <= targetTris * 1.25) break
    }
  }
  // Keep only the vertices still used.
  const remap = new Map()
  const P = []
  const N = []
  const C = []
  const I = []
  for (const i of indices) {
    let k = remap.get(i)
    if (k === undefined) {
      k = P.length / 3
      remap.set(i, k)
      P.push(w.pos[i * 3], w.pos[i * 3 + 1], w.pos[i * 3 + 2])
      N.push(w.nor[i * 3], w.nor[i * 3 + 1], w.nor[i * 3 + 2])
      C.push(w.col[i * 3], w.col[i * 3 + 1], w.col[i * 3 + 2])
    }
    I.push(k)
  }
  let size = [0, 0, 0]
  let mx = [-1e9, -1e9, -1e9]
  let mn = [1e9, 1e9, 1e9]
  for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], P[i + k]); mx[k] = Math.max(mx[k], P[i + k]) }
  size = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]]
  return { P, N, C, I, size, tris: I.length / 3 }
}

// ---------------------------------------------------------------- the list
const KENNEY = SRC + 'City Kit-glb/'
const kenneyFiles = fs.readdirSync(KENNEY).filter((f) => f.endsWith('.glb'))
const list = []
// Metres per model unit for each Kenney group, chosen so the footprints and heights read as real buildings.
for (const f of kenneyFiles) {
  const base = f.replace(/\.glb$/, '')
  if (/^Sign|^Low Wide/.test(base)) continue
  const kind = /^Skyscraper/.test(base) ? 'skyscraper' : /^Low Building/.test(base) ? 'tower' : /^Large Building/.test(base) ? 'midrise' : 'lowrise'
  const unit = { skyscraper: 38, tower: 38, midrise: 30, lowrise: 22 }[kind]
  list.push({ kind, source: base, load: () => readGlb(KENNEY + f), opts: { scale: unit, targetTris: 0 } })
}
const QT = SRC + 'Quaternius/Buildings Pack - Jan 2019/OBJ/'
// Only the four lighter Quaternius townhouses (3,000 to 6,000 triangles): they are built from many separate pieces that cannot be
// simplified without wrecking them, and the cottages and the big townhouses run to 10,000 to 30,000 triangles. They are the town-centre
// landmarks, drawn only close up.
const quaternius = [
  ['townhouse', 'Building2_Small', 11, 0],
  ['townhouse', 'Building3_Big', 15, 0],
  ['townhouse', 'Building3_Small', 11, 0],
  ['townhouse', 'Building4', 13, 0],
]
for (const [kind, name, height, targetTris] of quaternius) list.push({ kind, source: name, load: async () => readObj(QT + name + '.obj'), opts: { height, targetTris } })

// ---------------------------------------------------------------- write
const doc = new Document()
const buffer = doc.createBuffer()
const material = doc.createMaterial('buildings').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.9).setMetallicFactor(0)
const scene = doc.createScene('buildings')
const manifest = []
const counters = {}
for (const item of list) {
  const r = finish(await item.load(), item.opts)
  const n = (counters[item.kind] = (counters[item.kind] ?? 0) + 1)
  const name = `${item.kind}-${String(n).padStart(2, '0')}`
  const attr = (type, arr, Ctor = Float32Array) => doc.createAccessor().setType(type).setArray(new Ctor(arr)).setBuffer(buffer)
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', attr('VEC3', r.P))
    .setAttribute('NORMAL', attr('VEC3', r.N))
    .setAttribute('COLOR_0', attr('VEC3', r.C))
    .setIndices(attr('SCALAR', r.I, Uint32Array))
    .setMaterial(material)
  const mesh = doc.createMesh(name).addPrimitive(prim)
  scene.addChild(doc.createNode(name).setMesh(mesh))
  manifest.push({ name, kind: item.kind, source: item.source, w: +r.size[0].toFixed(2), d: +r.size[2].toFixed(2), h: +r.size[1].toFixed(2), tris: r.tris })
}
fs.mkdirSync(OUT, { recursive: true })
await io.write(OUT + 'buildings.glb', doc)
fs.writeFileSync(OUT + 'buildings.json', JSON.stringify(manifest, null, 1))
const byKind = {}
for (const m of manifest) byKind[m.kind] = (byKind[m.kind] ?? 0) + 1
console.log(byKind, 'total tris', manifest.reduce((s, m) => s + m.tris, 0), (fs.statSync(OUT + 'buildings.glb').size / 1024).toFixed(0) + ' kB')
for (const m of manifest) console.log(m.name.padEnd(16), m.source.padEnd(28), `${m.w} x ${m.d} x ${m.h} m`, m.tris, 'tris')
