import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { Group } from 'three'
import { DELHI_GROUND_M } from '../../config/delhiAirport'
import { VIDP_STANDS, VIDP_TAXI_EDGES, VIDP_TAXI_NODES } from '../../config/delhiTaxi'
import { load } from '../airport/propModels'

/**
 * The apron buses of Indira Gandhi International: on each long row of stands one bus runs up and down the lane behind the aircraft's tails, stopping for a
 * while at each end. Drawn only while the camera is near.
 */
/** Distance from a point to the nearest taxiway centreline (m). */
function taxiDistance(x: number, z: number): number {
  const n = VIDP_TAXI_NODES
  let best = Infinity
  for (let e = 0; e < VIDP_TAXI_EDGES.length; e += 2) {
    const a = VIDP_TAXI_EDGES[e] * 2, b = VIDP_TAXI_EDGES[e + 1] * 2
    const abx = n[b] - n[a], abz = n[b + 1] - n[a + 1]
    const t = Math.max(0, Math.min(1, ((x - n[a]) * abx + (z - n[a + 1]) * abz) / (abx * abx + abz * abz || 1)))
    best = Math.min(best, Math.hypot(x - n[a] - abx * t, z - n[a + 1] - abz * t))
  }
  return best
}
const SPEED = 7
const PAUSE = 8
const RANGE = 2500

interface Row { ax: number; az: number; bx: number; bz: number; len: number; yaw: number; holder: Group; phase: number }

export function DelhiBuses() {
  const { root, rows } = useMemo(() => {
    const root = new Group()
    root.name = 'DelhiBuses'
    // The rows: stands side by side with the same heading.
    const used = new Set<number>()
    const rows: Row[] = []
    for (let i = 0; i < VIDP_STANDS.length; i++) {
      if (used.has(i)) continue
      const h = VIDP_STANDS[i].headingDeg
      const group: number[] = []
      for (let j = 0; j < VIDP_STANDS.length; j++) if (!used.has(j) && Math.abs(VIDP_STANDS[j].headingDeg - h) < 4) group.push(j)
      for (const j of group) used.add(j)
      if (group.length < 4) continue
      const f = { x: Math.sin((h * Math.PI) / 180), z: -Math.cos((h * Math.PI) / 180) }
      // The lane: the first offset from the stands at which the whole row is clear of every taxiway (a bus does not drive on them).
      let pts: { x: number; z: number }[] = []
      for (const off of [24, 16, -22, -32, -42, -52, -62, -72, -84]) {
        const c = group.map((j) => ({ x: VIDP_STANDS[j].x + f.x * off, z: VIDP_STANDS[j].z + f.z * off }))
        if (c.every((p) => taxiDistance(p.x, p.z) > 32)) { pts = c; break }
      }
      if (pts.length === 0) continue
      // The two ends of the row: the pair of points furthest apart.
      let best = 0, a = pts[0], b = pts[0]
      for (const p of pts) for (const q of pts) { const d = Math.hypot(p.x - q.x, p.z - q.z); if (d > best) { best = d; a = p; b = q } }
      const holder = new Group()
      holder.visible = false
      root.add(holder)
      rows.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, len: best, yaw: 0, holder, phase: rows.length * 7 })
    }
    return { root, rows }
  }, [])

  useEffect(() => {
    let live = true
    void load('bus').then((tpl) => {
      if (!live || !tpl) return
      for (const r of rows) {
        const body = tpl.clone(true)
        body.scale.setScalar(0.8)
        r.holder.add(body)
      }
    })
    return () => { live = false }
  }, [rows])

  useFrame(({ camera, clock }) => {
    const t = clock.elapsedTime
    for (const r of rows) {
      const near = Math.hypot((r.ax + r.bx) / 2 - camera.position.x, (r.az + r.bz) / 2 - camera.position.z) < RANGE + r.len / 2
      // A bus is 50,000 triangles: drawn within 1,100 m of the lane.
      const close = Math.hypot((r.ax + r.bx) / 2 - camera.position.x, (r.az + r.bz) / 2 - camera.position.z) < 1100 + r.len / 2
      r.holder.visible = near && close && r.holder.children.length > 0
      if (!r.holder.visible) continue
      // One leg takes len / SPEED, then a pause; there and back.
      const leg = r.len / SPEED
      const cycle = 2 * (leg + PAUSE)
      const u = (t + r.phase) % cycle
      let s: number, dir: number
      if (u < leg) { s = u / leg; dir = 1 }
      else if (u < leg + PAUSE) { s = 1; dir = 1 }
      else if (u < 2 * leg + PAUSE) { s = 1 - (u - leg - PAUSE) / leg; dir = -1 }
      else { s = 0; dir = -1 }
      const x = r.ax + (r.bx - r.ax) * s, z = r.az + (r.bz - r.az) * s
      r.holder.position.set(x, DELHI_GROUND_M, z)
      const dx = (r.bx - r.ax) * dir, dz = (r.bz - r.az) * dir
      r.holder.rotation.y = Math.atan2(dx, dz) + Math.PI // the bus model faces -z
    }
  })

  return <primitive object={root} />
}
