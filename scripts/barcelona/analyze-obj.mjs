/** Reads the Barcelona OBJ once (streaming) and prints what is in it: the objects, the materials, their sizes. */
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
const FILE = process.argv[2]
const rl = createInterface({ input: createReadStream(FILE, { highWaterMark: 1 << 22 }), crlfDelay: Infinity })
const V = new Float32Array(15_000_000 * 3)
let nv = 0, nvt = 0, nvn = 0
const objs = []
let cur = null, mat = ''
const mats = new Map()
for await (const line of rl) {
  const c = line.charCodeAt(0)
  if (c === 118 /* v */) {
    const t = line.charCodeAt(1)
    if (t === 32) { const p = line.split(' '); V[nv * 3] = +p[1]; V[nv * 3 + 1] = +p[2]; V[nv * 3 + 2] = +p[3]; nv++ }
    else if (t === 116) nvt++
    else if (t === 110) nvn++
  } else if (c === 103 /* g */ || c === 111 /* o */) {
    cur = { name: line.slice(2), faces: 0, tris: 0, mat: '', min: [1e30, 1e30, 1e30], max: [-1e30, -1e30, -1e30] }
    objs.push(cur)
  } else if (line.startsWith('usemtl')) { mat = line.slice(7); if (cur) cur.mat = mat; mats.set(mat, (mats.get(mat) ?? 0) + 0) }
  else if (c === 102 /* f */ && cur) {
    const p = line.split(' ')
    const n = p.length - 1
    cur.faces++
    cur.tris += Math.max(0, n - 2)
    mats.set(mat, (mats.get(mat) ?? 0) + Math.max(0, n - 2))
    for (let k = 1; k <= n; k++) {
      const i = parseInt(p[k]) - 1
      const x = V[i * 3], y = V[i * 3 + 1], z = V[i * 3 + 2]
      if (x < cur.min[0]) cur.min[0] = x; if (x > cur.max[0]) cur.max[0] = x
      if (y < cur.min[1]) cur.min[1] = y; if (y > cur.max[1]) cur.max[1] = y
      if (z < cur.min[2]) cur.min[2] = z; if (z > cur.max[2]) cur.max[2] = z
    }
  }
}
const tris = objs.reduce((a, o) => a + o.tris, 0)
console.log('verts', nv, 'vt', nvt, 'vn', nvn, 'objects', objs.length, 'triangles', tris)
console.log('materials (tris):', [...mats].sort((a, b) => b[1] - a[1]).slice(0, 80).map(([m, t]) => `${m}:${t}`).join(' '))
const big = [...objs].sort((a, b) => b.tris - a.tris).slice(0, 40)
for (const o of big) console.log(o.name, o.mat, o.tris, o.min.map((v) => Math.round(v)).join(','), '|', o.max.map((v) => Math.round(v)).join(','))
// The spread of the object sizes (tris) and the ones whose box is largest (the ground, the runways).
const wide = [...objs].sort((a, b) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) - (a.max[0] - a.min[0]) * (a.max[1] - a.min[1])).slice(0, 15)
console.log('--- widest objects')
for (const o of wide) console.log(o.name, o.mat, o.tris, o.min.map((v) => Math.round(v)).join(','), '|', o.max.map((v) => Math.round(v)).join(','))
