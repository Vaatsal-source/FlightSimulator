/**
 * Barcelona-El Prat from the author's 3ds Max OBJ export (assets-src/barcelona/obj/Barcelona+International+Airport+Spain_3ds+Max+2017_OBJ): a photographic mesh of the
 * airport and its surroundings, 276,000 triangles in some 64 big ground tiles, each with its own aerial-photo texture (2048 x 1024). It is cut into one mesh per
 * material, scaled to metres (the export is in inches), turned from Z-up to Y-up, and written as a glTF with WebP textures: public/models/barcelona/airport.glb.
 * The 2.8 GB source is left where it is (it is not in the repository: see .gitignore).
 *
 *   node --max-old-space-size=8000 scripts/barcelona/convert-obj.mjs [unit-scale]
 */
import { createReadStream, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Document, NodeIO } from '@gltf-transform/core'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIR = join(ROOT, 'assets-src', 'barcelona', 'obj', 'Barcelona+International+Airport+Spain_3ds+Max+2017_OBJ')
const NAME = 'Barcelona International Airport Spain'
const OUT = join(ROOT, 'public', 'models', 'barcelona')
mkdirSync(OUT, { recursive: true })
const SCALE = Number(process.argv[2] ?? 0.0254)
const TEX = Number(process.env.TEX ?? 2048)

/** An uncompressed true-colour TGA (what the export has) as RGBA, top row first. */
function readTga(file) {
  const b = readFileSync(file)
  const idLen = b[0], type = b[2], w = b.readUInt16LE(12), h = b.readUInt16LE(14), bpp = b[16], desc = b[17]
  if (type !== 2) throw new Error('TGA type ' + type)
  const bytes = bpp / 8
  const out = Buffer.alloc(w * h * 4)
  const top = (desc & 0x20) !== 0
  let o = 18 + idLen
  for (let y = 0; y < h; y++) {
    const row = top ? y : h - 1 - y
    for (let x = 0; x < w; x++) {
      const d = (row * w + x) * 4
      out[d] = b[o + 2]; out[d + 1] = b[o + 1]; out[d + 2] = b[o]; out[d + 3] = bytes === 4 ? b[o + 3] : 255
      o += bytes
    }
  }
  return { data: out, w, h }
}

// The materials: which texture each has.
const mtl = readFileSync(join(DIR, NAME + '.mtl'), 'utf8')
const texOf = new Map()
let curM = ''
for (const line of mtl.split(/\r?\n/)) {
  if (line.startsWith('newmtl ')) curM = line.slice(7).trim()
  else if (line.startsWith('map_Kd ')) texOf.set(curM, line.slice(7).trim())
}

// The OBJ, one pass: vertices, texture coordinates and normals, then the faces by material.
const V = new Float32Array(15_000_000 * 3)
const VT = new Float32Array(400_000 * 2)
const VN = new Float32Array(400_000 * 3)
let nv = 0, nvt = 0, nvn = 0
const byMat = new Map()
let mat = ''
const rl = createInterface({ input: createReadStream(join(DIR, NAME + '.obj'), { highWaterMark: 1 << 22 }), crlfDelay: Infinity })
for await (const line of rl) {
  const c = line.charCodeAt(0)
  if (c === 118) {
    const t = line.charCodeAt(1)
    const p = line.split(' ')
    if (t === 32) { V[nv * 3] = +p[1]; V[nv * 3 + 1] = +p[2]; V[nv * 3 + 2] = +p[3]; nv++ }
    else if (t === 116) { VT[nvt * 2] = +p[1]; VT[nvt * 2 + 1] = +p[2]; nvt++ }
    else if (t === 110) { VN[nvn * 3] = +p[1]; VN[nvn * 3 + 1] = +p[2]; VN[nvn * 3 + 2] = +p[3]; nvn++ }
  } else if (c === 117 && line.startsWith('usemtl')) {
    mat = line.slice(7).trim()
    if (!byMat.has(mat)) byMat.set(mat, { keys: new Map(), pos: [], uv: [], nrm: [], idx: [] })
  } else if (c === 102 && mat) {
    const m = byMat.get(mat)
    const p = line.trim().split(' ').slice(1)
    const ids = p.map((tok) => {
      const key = tok
      let id = m.keys.get(key)
      if (id === undefined) {
        const s = tok.split('/')
        const vi = parseInt(s[0]) - 1, ti = s[1] ? parseInt(s[1]) - 1 : -1, ni = s[2] ? parseInt(s[2]) - 1 : -1
        id = m.pos.length / 3
        m.keys.set(key, id)
        // Max is Z-up with X east, Y north; the game is Y-up: (x, y, z) -> (x, z, -y), in metres.
        m.pos.push(V[vi * 3] * SCALE, V[vi * 3 + 2] * SCALE, -V[vi * 3 + 1] * SCALE)
        m.uv.push(ti >= 0 ? VT[ti * 2] : 0, ti >= 0 ? 1 - VT[ti * 2 + 1] : 0)
        m.nrm.push(ni >= 0 ? VN[ni * 3] : 0, ni >= 0 ? VN[ni * 3 + 2] : 1, ni >= 0 ? -VN[ni * 3 + 1] : 0)
      }
      return id
    })
    for (let k = 1; k + 1 < ids.length; k++) m.idx.push(ids[0], ids[k], ids[k + 1])
  }
}
console.log('read', nv, 'vertices;', byMat.size, 'materials')

const doc = new Document()
const buf = doc.createBuffer()
const scene = doc.createScene('barcelona')
let totalTris = 0
for (const [name, m] of byMat) {
  if (m.idx.length === 0) continue
  const tf = texOf.get(name)
  const material = doc.createMaterial(name).setRoughnessFactor(0.95).setMetallicFactor(0)
  if (tf) {
    const { data, w, h } = readTga(join(DIR, tf))
    const webp = await sharp(data, { raw: { width: w, height: h, channels: 4 } }).resize(Math.min(w, TEX)).removeAlpha().webp({ quality: 80 }).toBuffer()
    material.setBaseColorTexture(doc.createTexture(name).setImage(webp).setMimeType('image/webp'))
  }
  const prim = doc.createPrimitive().setMaterial(material)
  prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(m.pos)).setBuffer(buf))
  prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(m.uv)).setBuffer(buf))
  prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(m.nrm)).setBuffer(buf))
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(m.idx)).setBuffer(buf))
  const mesh = doc.createMesh(name).addPrimitive(prim)
  scene.addChild(doc.createNode(name).setMesh(mesh))
  totalTris += m.idx.length / 3
}
doc.getRoot().getAsset().generator = 'scripts/barcelona/convert-obj.mjs'
await new NodeIO().registerExtensions([]).write(join(OUT, 'airport.glb'), doc)
console.log('airport.glb', Math.round(totalTris), 'triangles')
