// Builds public/models/weapons/missile.glb, the in-flight missile, from the Sketchfab download "AIM-120 AMRAAM missile" (CC BY 4.0, by RickSlash)
// kept in assets-src/replacements/missile.glb. The textures are baked into vertex colours, all parts become one welded mesh, laid
// nose along -Z, centred and scaled to LENGTH metres.
// Run: node scripts/prepare-missile.mjs
import fs from 'node:fs'
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { weld, simplify } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const SRC = 'assets-src/replacements/missile.glb'
const OUT = 'public/models/weapons/missile.glb'
const LENGTH = 6
const TRIS = 4000

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc = await io.read(SRC)
const root = doc.getRoot()
const images = new Map()
async function image(tex) {
  if (!images.has(tex)) {
    const { data, info } = await sharp(Buffer.from(tex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    images.set(tex, { data, w: info.width, h: info.height })
  }
  return images.get(tex)
}

const pos = []
const col = []
const idx = []
for (const node of root.listNodes()) {
  const mesh = node.getMesh()
  if (!mesh) continue
  const m = node.getWorldMatrix()
  for (const prim of mesh.listPrimitives()) {
    if (prim.getMode() !== 4) continue
    const mat = prim.getMaterial()
    const factor = mat?.getBaseColorFactor() ?? [1, 1, 1, 1]
    const tex = mat?.getBaseColorTexture() ? await image(mat.getBaseColorTexture()) : null
    const uv = prim.getAttribute(`TEXCOORD_${mat?.getBaseColorTextureInfo()?.getTexCoord() ?? 0}`)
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
        // The texture is sRGB; the game's vertex colours are used as they are, like the rest of its palette.
        c = [tex.data[o] / 255, tex.data[o + 1] / 255, tex.data[o + 2] / 255]
      }
      col.push(c[0] * factor[0], c[1] * factor[1], c[2] * factor[2])
    }
    const ind = prim.getIndices()
    for (let i = 0; i < ind.getCount(); i++) idx.push(base + ind.getScalar(i))
  }
}

// The long axis becomes Z, with the nose (the narrower end: the tail carries the fins) towards -Z; centred, scaled to LENGTH.
const mn = [Infinity, Infinity, Infinity]
const mx = [-Infinity, -Infinity, -Infinity]
for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pos[i + k]); mx[k] = Math.max(mx[k], pos[i + k]) }
const size = mx.map((a, k) => a - mn[k])
const a = size.indexOf(Math.max(...size))
const others = [0, 1, 2].filter((k) => k !== a)
const spreadAt = (lo) => {
  let lo1 = Infinity, hi1 = -Infinity, lo2 = Infinity, hi2 = -Infinity
  for (let i = 0; i < pos.length; i += 3) {
    const t = (pos[i + a] - mn[a]) / size[a]
    if (lo ? t > 0.1 : t < 0.9) continue
    lo1 = Math.min(lo1, pos[i + others[0]]); hi1 = Math.max(hi1, pos[i + others[0]])
    lo2 = Math.min(lo2, pos[i + others[1]]); hi2 = Math.max(hi2, pos[i + others[1]])
  }
  return Math.max(hi1 - lo1, hi2 - lo2)
}
const noseAtLow = spreadAt(true) < spreadAt(false)
const s = LENGTH / size[a]
const c = mn.map((v, k) => (v + mx[k]) / 2)
// z' = along (nose negative); x', y' = the other two axes in an order that keeps the handedness (a proper rotation, so faces stay outward).
const sign = noseAtLow ? 1 : -1
const [b1, b2] = others
// Permutation parity of (b1, b2, a) as (x, y, z): even keeps the winding, odd needs one axis flipped.
const parity = ([b1, b2, a].join() === '0,1,2' || [b1, b2, a].join() === '1,2,0' || [b1, b2, a].join() === '2,0,1') ? 1 : -1
for (let i = 0; i < pos.length; i += 3) {
  const along = (pos[i + a] - c[a]) * s * sign
  const x = (pos[i + b1] - c[b1]) * s
  const y = (pos[i + b2] - c[b2]) * s
  pos[i] = parity * sign < 0 ? -x : x
  pos[i + 1] = y
  pos[i + 2] = along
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
const x = root.getAsset().extras ?? {}
fs.writeFileSync('public/models/weapons/missile-LICENSE.txt', `This work is based on "${x.title}" (${x.source}) by ${x.author}, licensed under ${x.license}.\n`)
const q = out.getRoot().listMeshes()[0].listPrimitives()[0]
console.log('nose at low end of axis', 'xyz'[a], noseAtLow, 'tris', q.getIndices().getCount() / 3, 'bytes', fs.statSync(OUT).size, 'size', size.map((v) => (v * s).toFixed(2)))
