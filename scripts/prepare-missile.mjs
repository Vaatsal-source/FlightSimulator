// Builds public/models/missile.glb, the in-flight missile, from the display model public/models/multipurpose_martlet_missile.glb
// (a 37 MB scene: the missile on a stand with labels). The stand, labels and glass are dropped, the textures are baked into vertex colours,
// all parts become one welded, simplified mesh, laid nose along -Z, centred and scaled to LENGTH metres.
// Run: node scripts/prepare-missile.mjs
import fs from 'node:fs'
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { weld, simplify } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const SRC = 'public/models/multipurpose_martlet_missile.glb'
const OUT = 'public/models/missile.glb'
const LENGTH = 6
const TRIS = 14000
/** Parts of the display that are not the missile (cradle, ground, name plates). */
const DROP = /^(Cube\.003_0|Cube\.005_1|Text_2|Text\.001_3|Cube_6|Plane_22)$/

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const raw = await io.readAsJSON(SRC)
const doc = await io.read(SRC)
const root = doc.getRoot()
const mats = root.listMaterials()
const texs = root.listTextures()
const images = new Map()
async function image(i) {
  if (!images.has(i)) {
    const { data, info } = await sharp(Buffer.from(texs[i].getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    images.set(i, { data, w: info.width, h: info.height })
  }
  return images.get(i)
}

const pos = []
const col = []
const idx = []
for (const node of root.listNodes()) {
  const mesh = node.getMesh()
  if (!mesh) continue
  let top = node
  while (top.getParentNode() && top.getParentNode().getName() && !/^(Sketchfab_model|root|GLTF_SceneRootNode)$/.test(top.getParentNode().getName())) top = top.getParentNode()
  if (DROP.test(top.getName()) || DROP.test(node.getName())) continue
  const m = node.getWorldMatrix()
  for (const prim of mesh.listPrimitives()) {
    const mi = mats.indexOf(prim.getMaterial())
    const ext = raw.json.materials[mi]?.extensions?.KHR_materials_pbrSpecularGlossiness ?? {}
    if ((ext.diffuseFactor?.[3] ?? 1) < 0.9) continue // glass
    const factor = ext.diffuseFactor ?? [1, 1, 1, 1]
    const ti = ext.diffuseTexture?.index
    const tex = ti === undefined ? null : await image(raw.json.textures[ti].source)
    const uv = prim.getAttribute(`TEXCOORD_${ext.diffuseTexture?.texCoord ?? 0}`)
    const p = prim.getAttribute('POSITION')
    const base = pos.length / 3
    const v = [0, 0, 0]
    const e = [0, 0]
    for (let i = 0; i < p.getCount(); i++) {
      p.getElement(i, v)
      pos.push(m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14])
      let c = [1, 1, 1]
      if (tex && uv) {
        uv.getElement(i, e)
        const x = Math.min(tex.w - 1, Math.max(0, Math.floor((((e[0] % 1) + 1) % 1) * tex.w)))
        const y = Math.min(tex.h - 1, Math.max(0, Math.floor((((e[1] % 1) + 1) % 1) * tex.h)))
        const o = (y * tex.w + x) * 4
        c = [tex.data[o] / 255, tex.data[o + 1] / 255, tex.data[o + 2] / 255]
      }
      col.push(c[0] * factor[0], c[1] * factor[1], c[2] * factor[2])
    }
    const ind = prim.getIndices()
    for (let i = 0; i < ind.getCount(); i++) idx.push(base + ind.getScalar(i))
  }
}

// Nose is +Z in the display; the game flies -Z. Centre on the bounding box, rotate half a turn about Y, scale to LENGTH.
let mn = [Infinity, Infinity, Infinity]
let mx = [-Infinity, -Infinity, -Infinity]
for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pos[i + k]); mx[k] = Math.max(mx[k], pos[i + k]) }
const s = LENGTH / (mx[2] - mn[2])
const c = mn.map((a, k) => (a + mx[k]) / 2)
for (let i = 0; i < pos.length; i += 3) {
  const x = (pos[i] - c[0]) * s
  const y = (pos[i + 1] - c[1]) * s
  const z = (pos[i + 2] - c[2]) * s
  pos[i] = -x
  pos[i + 1] = y
  pos[i + 2] = -z
}

const out = new Document()
const buf = out.createBuffer()
const prim = out
  .createPrimitive()
  .setAttribute('POSITION', out.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
  .setAttribute('COLOR_0', out.createAccessor().setType('VEC3').setArray(new Float32Array(col)).setBuffer(buf))
  .setIndices(out.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf))
  .setMaterial(out.createMaterial('missile'))
const mesh = out.createMesh('missile').addPrimitive(prim)
out.createScene('s').addChild(out.createNode('missile').setMesh(mesh))
await MeshoptSimplifier.ready
await out.transform(weld({ tolerance: 0.0005 }), simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, TRIS / (idx.length / 3)), error: 0.01, lockBorder: false }))
await io.write(OUT, out)
const q = out.getRoot().listMeshes()[0].listPrimitives()[0]
console.log('tris', q.getIndices().getCount() / 3, 'bytes', fs.statSync(OUT).size, 'size', mx.map((a, k) => ((a - mn[k]) * s).toFixed(2)))
