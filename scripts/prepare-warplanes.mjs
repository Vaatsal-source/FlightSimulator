// Builds compact web models for the Warzone aircraft from Sketchfab downloads (see public/models/aircraft/LICENSE-warplanes.md):
//   public/models/aircraft/<id>.glb
// Each source scene is flattened, welded, simplified to a triangle budget and its textures shrunk to WebP. A wrapper node then turns
// the airframe nose-forward (-Z, up +Y), scales it to its real length and puts the nose tip, the lowest point and the centre line at the
// numbers the physics geometry uses (nose at -0.53 L, wheels' bottoms at y = -groundY, centred sideways).
// Prints each model's measured size so the catalogue can be checked against it.
// Run: node scripts/prepare-warplanes.mjs [id]
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { KHRONOS_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, flatten, prune, simplify, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const SRC = 'assets-src/aircraft/'
const OUT = 'public/models/aircraft/'
// length: real overall length (m); groundY: how far below the CG the wheel bottoms are (m).
const MODELS = {
  // gear: how the landing gear is found so the game can retract it. `names` are whole meshes called gear_l.. / nose_gear..; `regions` are
  // boxes in the finished model's frame (x lateral, y up, z aft; the CG is the origin), tested on each triangle's centre.
  f18: { dir: 'mcdonnell_douglas_fa-18c_hornet', length: 17.07, groundY: 2.2, tris: 90000, texture: 2048, gear: { names: { nose: /^nose_gear/, ml: /^gear_l/, mr: /^gear_r/ } } },
  mig23: {
    dir: 'mig-23_mld', length: 16.71, groundY: 2.3, tris: 90000, texture: 2048,
    gear: { regions: { nose: [-0.6, 0.6, -2.4, -0.8, -4.9, -2.8], ml: [-1.6, -0.15, -2.4, -1.1, 0.8, 2.3], mr: [0.15, 1.6, -2.4, -1.1, 0.8, 2.3] } },
  },
  f35: {
    dir: 'f-35_lightning_modern_stealth_fighter_jet', length: 15.67, groundY: 2.1, tris: 90000, texture: 2048,
    gear: { regions: { nose: [-0.6, 0.6, -2.2, -0.95, -6.2, -3.8], ml: [-2.2, -0.7, -2.2, -0.95, -0.4, 2.4], mr: [0.7, 2.2, -2.2, -0.95, -0.4, 2.4] } },
  },
  // groundY 1.5, not 2.0: the model has no landing gear (warplaneModel.ts adds it), so its lowest point (a belly pylon) rides 0.5 m above the wheels' ground.
  // flip: the automatic nose/tail detection picks the wrong end of this model (its fin is at the end that is wrongly taken for the nose).
  rafale: { dir: 'dassault_rafale', length: 15.27, groundY: 1.5, tris: 90000, texture: 4096, flip: true },
  // The light aircraft: the floatplane (floats fixed, no gear to fold) and the glider (its one wheel stays down).
  seaplane: { src: 'assets-src/props/', dir: 'seaplane_cessna_172', length: 8.3, groundY: 1.9, tris: 40000, texture: 2048 },
  glider: { src: 'assets-src/props/', dir: 'ballerina_-_glider', length: 7.0, groundY: 1.0, tris: 30000, texture: 2048 },
  perlan: { src: 'assets-src/props/', dir: 'perlan_2_glider', length: 9.8, groundY: 1.4, tris: 30000, texture: 2048 },
  c17: {
    dir: 'c-17_globemaster_iii', length: 53.04, groundY: 5.2, tris: 135000, texture: 2048,
    gear: { regions: { nose: [-1.6, 1.6, -5.3, -2.6, -26.5, -17.0], ml: [-6.4, -1.4, -5.3, -3.15, -12.0, -1.5], mr: [1.4, 6.4, -5.3, -3.15, -12.0, -1.5] } },
  },
}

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

/** Moves the landing gear into meshes named gear_nose*, gear_ml* and gear_mr*, by mesh name or by triangle region. */
function splitGear(doc, cfg, toCanon) {
  const groups = ['nose', 'ml', 'mr']
  const counts = { nose: 0, ml: 0, mr: 0 }
  const g = cfg.gear
  if (!g) return counts
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    if (g.names) {
      const hit = groups.find((k) => g.names[k].test(node.getName()))
      if (hit) { node.setName(`gear_${hit}_${counts[hit]++}`); continue }
    }
    if (!g.regions) continue
    const m = node.getWorldMatrix()
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices()
      const pos = prim.getAttribute('POSITION')
      if (!idx) continue
      const tri = idx.getArray()
      const keep = []
      const take = { nose: [], ml: [], mr: [] }
      const a = [0, 0, 0]
      for (let t = 0; t < tri.length; t += 3) {
        let cx = 0, cy = 0, cz = 0
        for (let k = 0; k < 3; k++) {
          pos.getElement(tri[t + k], a)
          cx += m[0] * a[0] + m[4] * a[1] + m[8] * a[2] + m[12]
          cy += m[1] * a[0] + m[5] * a[1] + m[9] * a[2] + m[13]
          cz += m[2] * a[0] + m[6] * a[1] + m[10] * a[2] + m[14]
        }
        const c = toCanon([cx / 3, cy / 3, cz / 3])
        const hit = groups.find((k) => { const r = g.regions[k]; return c[0] >= r[0] && c[0] <= r[1] && c[1] >= r[2] && c[1] <= r[3] && c[2] >= r[4] && c[2] <= r[5] })
        if (hit) take[hit].push(tri[t], tri[t + 1], tri[t + 2])
        else keep.push(tri[t], tri[t + 1], tri[t + 2])
      }
      if (keep.length === tri.length) continue
      const buf = idx.getBuffer()
      // Same vertex buffers, a different index list: each piece is a primitive of its own node (the vertices stay shared).
      idx.setArray(new Uint32Array(keep))
      for (const k of groups) {
        if (!take[k].length) continue
        const piece = doc.createPrimitive().setMaterial(prim.getMaterial()).setMode(prim.getMode())
        for (const sem of prim.listSemantics()) piece.setAttribute(sem, prim.getAttribute(sem))
        piece.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(take[k])).setBuffer(buf))
        const gm = doc.createMesh(`gear_${k}_${counts[k]}`).addPrimitive(piece)
        const gn = doc.createNode(`gear_${k}_${counts[k]++}`).setMesh(gm)
        gn.setMatrix(m)
        doc.getRoot().listScenes()[0].addChild(gn)
      }
    }
  }
  return counts
}

for (const [id, cfg] of Object.entries(MODELS)) {
  if (only && only !== id) continue
  const doc = await io.read(`${cfg.src ?? SRC}${cfg.dir}/scene.gltf`)
  await doc.transform(dedup(), flatten(), weld())
  const tris = () => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0)
  const before = tris()
  if (before > cfg.tris) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: cfg.tris / before, error: 0.01 }))
  await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [cfg.texture, cfg.texture], quality: 82 }))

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
  else rotY = tailAtHigh ? Math.PI / 2 : -Math.PI / 2 // x axis -> z
  if (cfg.flip) rotY += Math.PI
  const c = Math.cos(rotY), s = Math.sin(rotY)
  const rot = ([x, y, z]) => [c * x + s * z, y, -s * x + c * z]
  const r0 = [1e9, 1e9, 1e9], r1 = [-1e9, -1e9, -1e9]
  for (const v of vs) { const p = rot(v); for (let k = 0; k < 3; k++) { r0[k] = Math.min(r0[k], p[k]); r1[k] = Math.max(r1[k], p[k]) } }
  const len = r1[2] - r0[2], span = r1[0] - r0[0], height = r1[1] - r0[1]
  const k = cfg.length / len
  // After scaling: nose tip at z = -0.53 L, lowest point at y = -groundY, centred in x.
  const tx = -((r0[0] + r1[0]) / 2) * k
  const ty = -cfg.groundY - r0[1] * k
  const tz = -0.53 * cfg.length - r0[2] * k
  const scene = doc.getRoot().listScenes()[0]
  const toCanon = (p) => { const q = rot(p); return [q[0] * k + tx, q[1] * k + ty, q[2] * k + tz] }
  const gearCounts = splitGear(doc, cfg, toCanon)
  const wrapper = doc.createNode('airframe')
  wrapper.setRotation([0, Math.sin(rotY / 2), 0, Math.cos(rotY / 2)])
  // translation applies after rotation and scale in glTF (T * R * S): fold scale into the wrapper, the offset is already in scaled units.
  wrapper.setScale([k, k, k])
  wrapper.setTranslation([tx, ty, tz])
  for (const child of scene.listChildren()) { scene.removeChild(child); wrapper.addChild(child) }
  scene.addChild(wrapper)
  fs.mkdirSync(OUT, { recursive: true })
  await io.write(`${OUT}${id}.glb`, doc)
  const size = fs.statSync(`${OUT}${id}.glb`).size
  console.log(id, { trisBefore: Math.round(before), trisAfter: Math.round(tris()), MB: (size / 1e6).toFixed(2), axis: axis ? 'z' : 'x', tailAtHigh, rotYdeg: Math.round((rotY * 180) / Math.PI), modelLength: len.toFixed(2), span: (span * k).toFixed(2), height: (height * k).toFixed(2), scale: k.toFixed(3), gear: gearCounts })
}
