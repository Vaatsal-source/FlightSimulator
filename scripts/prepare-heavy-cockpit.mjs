// Builds public/models/aircraft/cockpit-heavy.glb from the C-17A Globemaster III cockpit (CC BY-NC-SA 4.0, by VTX) in
// assets-src/heavy-cockpit: the flight deck only (everything forward of the cargo floor), at full geometric detail, with the
// textures resized and re-encoded. The windscreen tint and the HUD combiner are taken out so the sky shows through.
// Run: node scripts/prepare-heavy-cockpit.mjs
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { KHRONOS_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, getBounds, prune, textureCompress, weld } from '@gltf-transform/functions'
import sharp from 'sharp'

const SRC = 'assets-src/heavy-cockpit/c17-cockpit-source.glb'
const OUT = 'public/models/aircraft/cockpit-heavy.glb'
/** Everything of the flight deck lies forward of this z (the nose points to -z). */
const DECK_MAX_Z = Number(process.env.DECK_MAX_Z ?? -6.4)
/** Window glass, windscreen tint and the HUD combiner. */
const DROP_MATERIALS = [/glasswindows/i, /hudgls/i]
const EXTRA_DROP = (process.env.DROP ?? '').split(',').filter(Boolean)
const EXTRA_KEEP = (process.env.KEEP ?? '').split(',').filter(Boolean)

const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS)
const doc = await io.read(SRC)
let kept = 0
let dropped = 0
for (const n of doc.getRoot().listNodes()) {
  const mesh = n.getMesh()
  if (!mesh) continue
  const b = getBounds(n)
  const glass = mesh.listPrimitives().some((p) => DROP_MATERIALS.some((re) => re.test(p.getMaterial()?.getName() ?? '')))
  const forward = b.max[2] <= DECK_MAX_Z
  if ((forward || EXTRA_KEEP.includes(n.getName())) && !glass && !EXTRA_DROP.includes(n.getName())) kept++
  else {
    n.dispose()
    dropped++
  }
}
console.log('kept', kept, 'dropped', dropped)

// The model is skinned (a rig that never moves). Skinning runs on the GPU in world coordinates, where a float loses millimetres far from the
// map's origin and the whole deck jitters. So the pose is baked into plain vertices, and the skin is removed.
const mul = (a, b) => {
  const o = new Array(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  return o
}
const scene = doc.getRoot().listScenes()[0]
let baked = 0
for (const n of doc.getRoot().listNodes()) {
  const skin = n.getSkin()
  const mesh = n.getMesh()
  if (!skin || !mesh) continue
  const joints = skin.listJoints()
  const ibm = skin.getInverseBindMatrices().getArray()
  const jm = joints.map((j, i) => mul(j.getWorldMatrix(), Array.from(ibm.subarray(i * 16, i * 16 + 16))))
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')
    const nor = prim.getAttribute('NORMAL')
    const ji = prim.getAttribute('JOINTS_0')
    const wi = prim.getAttribute('WEIGHTS_0')
    if (!ji || !wi) continue
    const p = [0, 0, 0]
    const q = [0, 0, 0]
    const jv = [0, 0, 0, 0]
    const wv = [0, 0, 0, 0]
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, p)
      if (nor) nor.getElement(i, q)
      ji.getElement(i, jv)
      wi.getElement(i, wv)
      const op = [0, 0, 0]
      const on = [0, 0, 0]
      let wsum = 0
      for (let k = 0; k < 4; k++) {
        const w = wv[k]
        if (!w) continue
        const m = jm[jv[k]]
        wsum += w
        op[0] += w * (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12])
        op[1] += w * (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13])
        op[2] += w * (m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14])
        on[0] += w * (m[0] * q[0] + m[4] * q[1] + m[8] * q[2])
        on[1] += w * (m[1] * q[0] + m[5] * q[1] + m[9] * q[2])
        on[2] += w * (m[2] * q[0] + m[6] * q[1] + m[10] * q[2])
      }
      if (wsum > 0) {
        pos.setElement(i, op)
        if (nor) {
          const l = Math.hypot(...on) || 1
          nor.setElement(i, [on[0] / l, on[1] / l, on[2] / l])
        }
      }
    }
    prim.setAttribute('JOINTS_0', null)
    prim.setAttribute('WEIGHTS_0', null)
    prim.setAttribute('TANGENT', null)
  }
  n.setSkin(null)
  // The vertices are in world space now: the node goes to the scene's root with no transform.
  n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  n.getParentNode()?.removeChild(n)
  scene.removeChild(n)
  scene.addChild(n)
  baked++
}
console.log('skinned meshes baked to static', baked)
await doc.transform(prune(), dedup(), weld(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 82 }), prune())
await io.write(OUT, doc)
let tris = 0
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3
console.log('tris', tris, 'materials', doc.getRoot().listMaterials().length, 'textures', doc.getRoot().listTextures().length, (fs.statSync(OUT).size / 1048576).toFixed(1) + ' MB')
