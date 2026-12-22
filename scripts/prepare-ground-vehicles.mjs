// Builds the gate vehicles of the guided departure from the models in assets-src/ground-vehicles (all CC BY 4.0): the pushback tug (flightmaster177), the
// catering truck (spot1studios), the fuel truck (Belmihoub) and the jet bridge (Bora.YLD). Each is turned so that its front points to -z, thinned, has its textures resized and its
// material made metal-rough, and is written to public/models/props/.
// Run: node scripts/prepare-ground-vehicles.mjs
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, flatten, getBounds, join, metalRough, prune, quantize, simplify, textureCompress, transformMesh, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const ONLY = process.env.ONLY
const JOBS = [
  { src: 'airport_tug', out: 'ground-tug', turnDeg: 90, ratio: 0.15, tex: 1024, drop: [] },
  { src: 'airport_catering_truck', out: 'ground-catering', turnDeg: 0, ratio: 1, tex: 1024, drop: [] },
  { src: 'airport_jetway', out: 'ground-jetway', turnDeg: 0, ratio: 0.25, tex: 1024, drop: [] },
  { src: 'naftal_truck_algeria', out: 'ground-fuel', turnDeg: -90, ratio: 0.1, tex: 1024, drop: [] },
]
for (const j of JOBS.filter((x) => !ONLY || x.out === ONLY)) {
  const doc = await io.read(`assets-src/ground-vehicles/${j.src}.glb`)
  await doc.transform(metalRough())
  const scene = doc.getRoot().listScenes()[0]
  const th = (j.turnDeg * Math.PI) / 180
  // Turn about y by th: x -> (cos, 0, -sin).
  const c = Math.cos(th)
  const s = Math.sin(th)
  const rot = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]
  const mul = (a, b) => {
    const o = new Array(16)
    for (let col = 0; col < 4; col++) for (let r = 0; r < 4; r++) o[col * 4 + r] = a[r] * b[col * 4] + a[4 + r] * b[col * 4 + 1] + a[8 + r] * b[col * 4 + 2] + a[12 + r] * b[col * 4 + 3]
    return o
  }
  for (const n of doc.getRoot().listNodes()) {
    const mesh = n.getMesh()
    if (!mesh) continue
    transformMesh(mesh, mul(rot, n.getWorldMatrix()))
    n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
    n.getParentNode()?.removeChild(n)
    scene.removeChild(n)
    scene.addChild(n)
  }
  // The model's origin goes to the middle of its footprint, on the ground.
  const bb = getBounds(scene)
  const move = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -(bb.min[0] + bb.max[0]) / 2, -bb.min[1], -(bb.min[2] + bb.max[2]) / 2, 1]
  for (const n of scene.listChildren()) if (n.getMesh()) transformMesh(n.getMesh(), move)
  for (const a of doc.getRoot().listAnimations()) a.dispose()
  for (const m of doc.getRoot().listMaterials()) {
    m.setExtension('KHR_materials_transmission', null)
    if (m.getAlphaMode() === 'BLEND') m.setAlphaMode('OPAQUE')
  }
  await doc.transform(prune(), dedup(), flatten(), join({ keepMeshes: false, keepNamed: false }), weld(), prune())
  if (j.ratio < 1) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: j.ratio, error: 0.01 }))
  await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [j.tex, j.tex], quality: 82 }), quantize({ quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }))
  const out = `public/models/props/${j.out}.glb`
  await io.write(out, doc)
  let tris = 0
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3
  console.log(j.out, 'tris', Math.round(tris), (fs.statSync(out).size / 1048576).toFixed(1) + ' MB')
}
