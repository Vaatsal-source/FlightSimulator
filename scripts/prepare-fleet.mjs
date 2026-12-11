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
const EXTRA = [{ id: 'global8000', file: 'bombardier_global_7500.glb', length: 33.8, groundY: 2.75, tris: 60000, texture: 2048 }]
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

for (const cfg of MODELS) {
  if (only && only !== cfg.id) continue
  const doc = await io.read(`${SRC}${cfg.file}`)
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
  const before = tris()
  await doc.transform(join({ keepMeshes: false, keepNamed: false }), weld())
  // Up to three passes at a looser error: a first pass stops early on models with many small parts and shared borders.
  for (const error of [0.02, 0.05, 0.1, 0.3, 1]) {
    const now = tris()
    if (now <= cfg.tris * 1.1) break
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: cfg.tris / now, error, lockBorder: false }), weld())
  }
  if (cfg.flatNormals) await doc.transform(smoothNormals())
  await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [cfg.texture, cfg.texture], quality: 85 }))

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
  const scene = doc.getRoot().listScenes()[0]
  const wrapper = doc.createNode('airframe')
  wrapper.setRotation([0, Math.sin(rotY / 2), 0, Math.cos(rotY / 2)])
  // translation applies after rotation and scale in glTF (T * R * S): fold scale into the wrapper, the offset is already in scaled units.
  wrapper.setScale([k, k, k])
  wrapper.setTranslation([tx, ty, tz])
  for (const child of scene.listChildren()) { scene.removeChild(child); wrapper.addChild(child) }
  scene.addChild(wrapper)
  fs.mkdirSync(OUT, { recursive: true })
  await io.write(`${OUT}${cfg.id}.glb`, doc)
  const size = fs.statSync(`${OUT}${cfg.id}.glb`).size
  const pub = cfg.span ? ` (published span ${cfg.span}, height ${cfg.height})` : ''
  console.log(cfg.id, { trisBefore: Math.round(before), trisAfter: Math.round(tris()), MB: (size / 1e6).toFixed(2), axis: axis ? 'z' : 'x', tailAtHigh, rotYdeg: Math.round((rotY * 180) / Math.PI), span: (span * k).toFixed(2), height: (height * k).toFixed(2), scale: k.toFixed(4) }, pub)
}
