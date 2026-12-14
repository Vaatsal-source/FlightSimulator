// Builds compact web models for the extra fleet (src/config/fleet.json) from the Sketchfab downloads in public/models/*.glb:
//   public/models/aircraft/<id>.glb
// Each source scene is flattened, welded, joined by material (few draw calls), simplified to a triangle budget and its textures shrunk to
// WebP. Specular-glossiness materials are converted to metal-rough (the viewer no longer reads the old extension) and the costly
// specular/transmission/clearcoat extensions are dropped. A wrapper node then turns the airframe nose-forward (-Z, up +Y), scales it to its
// real length and puts the nose tip, the lowest point and the centre line at the numbers the physics geometry uses (nose at -0.53 L,
// wheels' bottoms at y = -groundY, centred sideways). Prints each model's measured size so it can be checked against the published one.
// Credits and licences: see the Credits section of the README and public/models/aircraft/LICENSE-fleet.md.
// Run: node scripts/prepare-fleet.mjs [id]
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { KHRONOS_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, flatten, join, metalRough, prune, simplify, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

/** Smooth normals on an indexed mesh: the average of the faces that share each vertex. */
const smoothNormals = () => (doc) => {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      const idx = prim.getIndices()
      if (!pos || !idx) continue
      const n = new Float32Array(pos.getCount() * 3)
      const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0]
      for (let i = 0; i < idx.getCount(); i += 3) {
        const i0 = idx.getScalar(i), i1 = idx.getScalar(i + 1), i2 = idx.getScalar(i + 2)
        pos.getElement(i0, a); pos.getElement(i1, b); pos.getElement(i2, c)
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx // area-weighted
        for (const k of [i0, i1, i2]) { n[k * 3] += nx; n[k * 3 + 1] += ny; n[k * 3 + 2] += nz }
      }
      for (let k = 0; k < n.length; k += 3) {
        const l = Math.hypot(n[k], n[k + 1], n[k + 2]) || 1
        n[k] /= l; n[k + 1] /= l; n[k + 2] /= l
      }
      prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(n).setBuffer(pos.getBuffer()))
    }
  }
}

/** Flat-shaded models give every triangle its own vertices, so nothing welds and nothing can be simplified: drop the normals first. */
const dropNormals = () => (d) => {
  for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) p.setAttribute('NORMAL', null)
}

const SRC = 'assets-src/fleet/'
const OUT = 'public/models/aircraft/'
const fleet = JSON.parse(fs.readFileSync('src/config/fleet.json', 'utf8'))
// Not new aircraft: the Global 8000's model is replaced by this Global 7500 (the same airframe family and size).
const EXTRA = [{ id: 'global8000', file: 'bombardier_global_7500.glb', length: 33.8, groundY: 2.75, tris: 90000, texture: 2048, wheelRadius: 0.45, gear: { areaMax: 1, boxes: { nose: [[-0.9, 0.9, -16.6, -14.4]], ml: [[-3.0, -1.4, -2.0, 0.4]], mr: [[1.4, 3.0, -2.0, 0.4]] } } }]
const MODELS = [...fleet, ...EXTRA]

await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS)
const only = process.argv[2]

function worldVerts(doc) {
  const out = []
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    const m = node.getWorldMatrix()
    const v = [0, 0, 0]
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      for (let i = 0; i < pos.getCount(); i += 3) {
        pos.getElement(i, v)
        out.push([m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]])
      }
    }
  }
  return out
}

/** The nose-forward turn, scale and offsets that put an airframe at the physics numbers (see the header). */
function frame(doc, cfg) {
    // ---- orientation: the length axis is the one whose two ends differ most in height (the fin stands at the tail)
    const vs = worldVerts(doc)
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
    for (const v of vs) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]) }
    const endHeight = (axis) => {
      const a = lo[axis], b = hi[axis], q = (b - a) / 4
      let hA = -1e9, hB = -1e9
      for (const v of vs) { if (v[axis] < a + q) hA = Math.max(hA, v[1]); if (v[axis] > b - q) hB = Math.max(hB, v[1]) }
      return { hA: hA - lo[1], hB: hB - lo[1] }
    }
    const ex = endHeight(0), ez = endHeight(2)
    const dx = Math.abs(ex.hA - ex.hB), dz = Math.abs(ez.hA - ez.hB)
    const axis = dx > dz ? 0 : 2
    const e = axis === 0 ? ex : ez
    const tailAtHigh = e.hB > e.hA // the tail is at the high end of the axis
    // Nose-forward means the nose points to -Z: rotate about Y so the nose end goes to -Z.
    let rotY
    if (axis === 2) rotY = tailAtHigh ? 0 : Math.PI // tail at +z already
    else rotY = tailAtHigh ? -Math.PI / 2 : Math.PI / 2 // x axis -> z: a tail at +x has to end up at +z (z' = -sin(rotY) x)
    if (cfg.flip) rotY += Math.PI
    const c = Math.cos(rotY), s = Math.sin(rotY)
    const rot = ([x, y, z]) => [c * x + s * z, y, -s * x + c * z]
    const r0 = [1e9, 1e9, 1e9], r1 = [-1e9, -1e9, -1e9]
    for (const v of vs) { const p = rot(v); for (let k = 0; k < 3; k++) { r0[k] = Math.min(r0[k], p[k]); r1[k] = Math.max(r1[k], p[k]) } }
    const len = r1[2] - r0[2], span = r1[0] - r0[0], height = r1[1] - r0[1]
    const k = cfg.length / len
    // After scaling: nose tip at z = -0.53 L, lowest point at y = -groundY, centred in x.
    const tx = -((r0[0] + r1[0]) / 2) * k
    // A model modelled with its gear up sits `lift` m above the wheels' ground (the game draws simple legs under it).
    const ty = -(cfg.groundY - (cfg.noGear ? cfg.lift : 0)) - r0[1] * k
    const tz = -0.53 * cfg.length - r0[2] * k
  return { rotY, k, tx, ty, tz, rot, span, height, axis, tailAtHigh }
}

const GROUPS_RE = /^gear:([a-z0-9]+):/

/**
 * Landing gear parts found by node NAME (before the parts are joined): each matching node's material is cloned per leg group
 * (gear:<group>:<name>), so the join keeps the gear apart from the airframe. The group comes from where the node is: ahead of
 * `noseZ` it is the nose leg, otherwise the left (ml) or the right (mr) main legs.
 */
function markGearByName(doc, cfg) {
  const { rot, k, tx, tz, rotY: r_, ty: ty_ } = frame(doc, cfg)
  if (process.env.FRAMEDBG) console.log('FRAME early', cfg.id, r_, k, tx, ty_, tz)
  const re = new RegExp(cfg.gear.names, 'i')
  const made = new Map()
  for (const node of doc.getRoot().listNodes()) {
    if (!node.getMesh() || !re.test(node.getName())) continue
    // Wheels are often one mesh shared by many nodes (instances): give this node its own, so its group does not leak onto the others.
    const mesh = node.getMesh().clone()
    node.setMesh(mesh)
    const m = node.getWorldMatrix()
    let cx = 0, cz = 0, n = 0
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9
    const v = [0, 0, 0]
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      for (let i = 0; i < pos.getCount(); i += 3) {
        pos.getElement(i, v)
        const p = rot([m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]])
        cx += p[0] * k + tx; cz += p[2] * k + tz; n++
        x0 = Math.min(x0, p[0] * k + tx); x1 = Math.max(x1, p[0] * k + tx); z0 = Math.min(z0, p[2] * k + tz); z1 = Math.max(z1, p[2] * k + tz)
      }
    }
    // A part as wide as a wing or as long as a wheel bay is a door or a fairing, and one out on the wing is a light, not a leg.
    if (!n || x1 - x0 > (cfg.gear.maxSize ?? 7) || z1 - z0 > (cfg.gear.maxSize ?? 7) || Math.abs(cx / n) > (cfg.gear.maxX ?? 8)) continue
    if (process.env.GEARDBG && (Math.abs(x0) > 8 || Math.abs(x1) > 8)) console.log('WIDE', node.getName(), x0.toFixed(1), x1.toFixed(1), z0.toFixed(1), z1.toFixed(1), n)
    const group = cz / n < cfg.gear.noseZ ? 'nose' : cx / n < 0 ? 'ml' : 'mr'
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial()
      const key = `${group}:${mat ? mat.getName() : ''}`
      if (!made.has(key)) made.set(key, mat ? mat.clone().setName(`gear:${group}:${mat.getName()}`) : doc.createMaterial(`gear:${group}:`))
      prim.setMaterial(made.get(key))
    }
  }
}

/**
 * Moves the landing gear into nodes named gear_<leg>_<n>, which the game folds up (warplaneModel.ts): the primitives marked by
 * markGearByName, and the triangles whose centre lies in a box of cfg.gear.boxes (canonical frame: x sideways, y up, z aft, the CG at the
 * origin; a box is [x0, x1, z0, z1] or with a ground-up height as a fifth number). Only small triangles count (a wing or belly panel in the
 * box is not gear).
 */
function splitGear(doc, cfg, toCanon) {
  const counts = {}
  const scene = doc.getRoot().listScenes()[0]
  const add = (group, prim, m) => {
    const n = (counts[group] = (counts[group] ?? -1) + 1)
    const gm = doc.createMesh(`gear_${group}_${n}`).addPrimitive(prim)
    scene.addChild(doc.createNode(`gear_${group}_${n}`).setMesh(gm).setMatrix(m))
  }
  const boxes = cfg.gear?.boxes ?? {}
  const yLow = -cfg.groundY - 0.3
  const yTopDefault = -cfg.groundY + 4.4 * cfg.wheelRadius
  const areaMax = cfg.gear?.areaMax ?? 0.35
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh || node.getName().startsWith('gear_')) continue
    const m = node.getWorldMatrix()
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial()
      const hit = mat && GROUPS_RE.exec(mat.getName())
      if (hit) { mesh.removePrimitive(prim); add(hit[1], prim, m); continue }
      const idx = prim.getIndices()
      const pos = prim.getAttribute('POSITION')
      if (!idx || !Object.keys(boxes).length) continue
      const tri = idx.getArray()
      const keep = []
      const take = {}
      const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0]
      for (let t = 0; t < tri.length; t += 3) {
        pos.getElement(tri[t], a); pos.getElement(tri[t + 1], b); pos.getElement(tri[t + 2], c)
        const pa = toCanon(local2world(m, a)), pb = toCanon(local2world(m, b)), pc = toCanon(local2world(m, c))
        const cx = (pa[0] + pb[0] + pc[0]) / 3, cy = (pa[1] + pb[1] + pc[1]) / 3, cz = (pa[2] + pb[2] + pc[2]) / 3
        let group = null
        for (const [g, list] of Object.entries(boxes)) {
          if (list.some((r) => cx >= r[0] && cx <= r[1] && cz >= r[2] && cz <= r[3] && cy >= yLow && cy <= (r[4] !== undefined ? -cfg.groundY + r[4] : yTopDefault))) { group = g; break }
        }
        if (group) {
          const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]], w = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]]
          const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2
          if (area > areaMax) group = null
        }
        if (group) (take[group] ??= []).push(tri[t], tri[t + 1], tri[t + 2])
        else keep.push(tri[t], tri[t + 1], tri[t + 2])
      }
      if (keep.length === tri.length) continue
      const buf = idx.getBuffer()
      idx.setArray(new Uint32Array(keep))
      for (const [g, list] of Object.entries(take)) {
        const piece = doc.createPrimitive().setMaterial(prim.getMaterial()).setMode(prim.getMode())
        for (const sem of prim.listSemantics()) piece.setAttribute(sem, prim.getAttribute(sem))
        piece.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(list)).setBuffer(buf))
        add(g, piece, m)
      }
    }
  }
  return counts
}

/**
 * Propeller discs (blades and spinner) go into nodes named prop_<n>_<piece>, which the game spins about the aircraft's long axis
 * (warplaneModel.ts). cfg.props lists the discs as [hubX, hubY, zFront, zBack, radius] in the canonical frame (the CG at the origin).
 */
function splitProps(doc, cfg, toCanon) {
  const scene = doc.getRoot().listScenes()[0]
  const counts = {}
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh || /^(gear|prop)_/.test(node.getName())) continue
    const m = node.getWorldMatrix()
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices()
      const pos = prim.getAttribute('POSITION')
      if (!idx) continue
      const tri = idx.getArray()
      const keep = []
      const take = {}
      const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0]
      for (let t = 0; t < tri.length; t += 3) {
        pos.getElement(tri[t], a); pos.getElement(tri[t + 1], b); pos.getElement(tri[t + 2], c)
        const pa = toCanon(local2world(m, a)), pb = toCanon(local2world(m, b)), pc = toCanon(local2world(m, c))
        const cx = (pa[0] + pb[0] + pc[0]) / 3, cy = (pa[1] + pb[1] + pc[1]) / 3, cz = (pa[2] + pb[2] + pc[2]) / 3
        const hit = cfg.props.findIndex((h) => cz >= h[2] && cz <= h[3] && Math.hypot(cx - h[0], cy - h[1]) <= h[4])
        if (hit >= 0) (take[hit] ??= []).push(tri[t], tri[t + 1], tri[t + 2])
        else keep.push(tri[t], tri[t + 1], tri[t + 2])
      }
      if (keep.length === tri.length) continue
      const buf = idx.getBuffer()
      idx.setArray(new Uint32Array(keep))
      for (const [h, list] of Object.entries(take)) {
        const piece = doc.createPrimitive().setMaterial(prim.getMaterial()).setMode(prim.getMode())
        for (const sem of prim.listSemantics()) piece.setAttribute(sem, prim.getAttribute(sem))
        piece.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(list)).setBuffer(buf))
        const n = (counts[h] = (counts[h] ?? -1) + 1)
        const pm = doc.createMesh(`prop_${h}_${n}`).addPrimitive(piece)
        scene.addChild(doc.createNode(`prop_${h}_${n}`).setMesh(pm).setMatrix(m))
      }
    }
  }
  return counts
}

const local2world = (m, v) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]

for (const cfg of MODELS) {
  if (only && only !== cfg.id) continue
  const doc = await io.read(`${SRC}${cfg.file}`)
  // `fixWinding`: triangles whose winding contradicts their own vertex normals (a source with patches of inside-out faces, which show as
  // torn dark patches) are turned round, in each part's own space (the part's transform is applied later, by flatten).
  if (cfg.fixWinding) {
    let flipped = 0
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL'), ind = prim.getIndices()
        if (!pos || !nor || !ind) continue
        const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], n = [0, 0, 0]
        const arr = ind.getArray().slice()
        for (let t = 0; t < arr.length; t += 3) {
          pos.getElement(arr[t], a); pos.getElement(arr[t + 1], b); pos.getElement(arr[t + 2], c)
          const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
          const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx
          nor.getElement(arr[t], n)
          let d = gx * n[0] + gy * n[1] + gz * n[2]
          nor.getElement(arr[t + 1], n); d += gx * n[0] + gy * n[1] + gz * n[2]
          nor.getElement(arr[t + 2], n); d += gx * n[0] + gy * n[1] + gz * n[2]
          if (d < 0) { const tmp = arr[t + 1]; arr[t + 1] = arr[t + 2]; arr[t + 2] = tmp; flipped++ }
        }
        ind.setArray(arr)
      }
    }
    console.log(cfg.id, 'winding fixed on', flipped, 'triangles')
  }
  // Parts that should not be there (hanging weapons, an interior nobody sees): dropped by node name before anything else.
  for (const pattern of cfg.drop ?? []) {
    const re = new RegExp(pattern)
    for (const node of doc.getRoot().listNodes()) if (re.test(node.getName())) node.dispose()
  }
  for (const a of doc.getRoot().listAnimations()) a.dispose()
  if (doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'KHR_materials_pbrSpecularGlossiness')) await doc.transform(metalRough())
  // Specular, transmission and clearcoat make every pixel dearer for no visible gain on a small model.
  for (const ext of doc.getRoot().listExtensionsUsed()) if (/specular|transmission|clearcoat|volume|ior/i.test(ext.extensionName)) ext.dispose()
  if (cfg.flatNormals) await doc.transform(dropNormals())
  await doc.transform(dedup(), flatten(), weld())
  const tris = () => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0)
  if (cfg.gear?.names) markGearByName(doc, cfg)
  const before = tris()
  await doc.transform(join({ keepMeshes: false, keepNamed: false }), weld())
  // Up to three passes at a looser error: a first pass stops early on models with many small parts and shared borders.
  for (const error of [0.02, 0.05, 0.1, 0.3, 1]) {
    const now = tris()
    if (now <= cfg.tris * 1.1) break
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: cfg.tris / now, error, lockBorder: false }), weld())
  }
  if (cfg.flatNormals) await doc.transform(smoothNormals())
  // Per-model material fixes: thin or translucent parts that the bake left see-through (`opaque`, a regex on material names) and
  // single-sided skins that show holes from the back (`doubleSided`).
  for (const mat of doc.getRoot().listMaterials()) {
    if (cfg.opaque && new RegExp(cfg.opaque).test(mat.getName())) mat.setAlphaMode('OPAQUE')
    if (cfg.doubleSided) mat.setDoubleSided(true)
  }
  await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [cfg.texture, cfg.texture], quality: 85 }))

  const { rotY, k, tx, ty, tz, rot, span, height, axis, tailAtHigh } = frame(doc, cfg)
  if (process.env.FRAMEDBG) console.log('FRAME late', cfg.id, rotY, k, tx, ty, tz)
  const scene = doc.getRoot().listScenes()[0]
  // The model's own span can differ from the published one (the physics wing tips and the lights use the published span): stretch the
  // wings sideways to it, in a parent node so the fit stays exact on the centre line.
  const sx = cfg.span ? cfg.span / (span * k) : 1
  const fit = doc.createNode('span-fit').setScale([sx, 1, 1])
  // The windows are measured on the finished model, which is span-fitted: the same transform here.
  const toCanon = (p) => { const q = rot(p); return [(q[0] * k + tx) * sx, q[1] * k + ty, q[2] * k + tz] }
  const gearCounts = cfg.gear ? splitGear(doc, cfg, toCanon) : undefined
  const propCounts = cfg.props ? splitProps(doc, cfg, toCanon) : undefined
  const wrapper = doc.createNode('airframe')
  wrapper.setRotation([0, Math.sin(rotY / 2), 0, Math.cos(rotY / 2)])
  // translation applies after rotation and scale in glTF (T * R * S): fold scale into the wrapper, the offset is already in scaled units.
  wrapper.setScale([k, k, k])
  wrapper.setTranslation([tx, ty, tz])
  for (const child of scene.listChildren()) { scene.removeChild(child); wrapper.addChild(child) }
  fit.addChild(wrapper)
  scene.addChild(fit)
  fs.mkdirSync(OUT, { recursive: true })
  await io.write(`${OUT}${cfg.id}.glb`, doc)
  const size = fs.statSync(`${OUT}${cfg.id}.glb`).size
  const pub = cfg.span ? ` (published span ${cfg.span}, height ${cfg.height})` : ''
  console.log(cfg.id, { trisBefore: Math.round(before), trisAfter: Math.round(tris()), MB: (size / 1e6).toFixed(2), axis: axis ? 'z' : 'x', tailAtHigh, rotYdeg: Math.round((rotY * 180) / Math.PI), span: (span * k).toFixed(2), height: (height * k).toFixed(2), scale: k.toFixed(4), spanFit: sx.toFixed(3), gear: gearCounts, props: propCounts }, pub)
}
