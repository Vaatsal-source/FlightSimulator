import { Color, Quaternion, Vector3 } from 'three'
import type { AircraftRenderState } from '../../simulation/types'
import type { PuffSystem } from './PuffSystem'

type Pools = { blast: PuffSystem; glow: PuffSystem; smoke: PuffSystem }
type Pose = Pick<AircraftRenderState, 'position' | 'orientation' | 'velocity' | 'crashed'>

const hot = new Color(0xfff6d4)
const amber = new Color(0xffb32e)
const flame = new Color(0xff5214)
const ember = new Color(0x962408)
const soot = new Color(0x302c2a)
const ash = new Color(0x898481)

/** A short, aircraft-relative flare feeding a world-space spark and smoke trail. */
export class HitBurst {
  private age = 1
  private side = 1
  private point = new Vector3()
  private rotation = new Quaternion()
  private previous = new Vector3()

  private locate(rs: Pose) {
    const p = rs.position
    const q = rs.orientation
    this.point.set(this.side * 2.8, 0.45, 2).applyQuaternion(this.rotation.set(q.x, q.y, q.z, q.w))
    this.point.x += p.x
    this.point.y += p.y
    this.point.z += p.z
  }

  start(rs: Pose, pools: Pools) {
    if (rs.crashed) return
    this.age = 0
    this.side *= -1
    this.locate(rs)
    this.previous.copy(this.point)
    const { x, y, z } = this.point
    const v = rs.velocity
    pools.glow.spawn({
      x, y, z, vx: v.x, vy: v.y, vz: v.z, size0: 5, size1: 18,
      life: 0.16, alpha: 0.95, color0: hot, color1: amber,
    })
    for (let i = 0; i < 38; i++) {
      const angle = i * 2.4
      const carry = 0.55 + Math.random() * 0.45
      const speed = 9 + Math.random() * 24
      pools.glow.spawn({
        x, y, z, vx: v.x * carry + Math.cos(angle) * speed,
        vy: v.y * carry + (Math.random() - 0.4) * speed,
        vz: v.z * carry + Math.sin(angle) * speed,
        size0: 0.58, size1: 0.08, life: 0.25 + Math.random() * 0.6,
        alpha: 1, color0: hot, color1: flame, gravity: -10, drag: 0.4,
      })
    }
  }

  update(rs: Pose, pools: Pools, dt: number) {
    if (rs.crashed) this.age = 1 // The wreck animation takes over.
    if (this.age >= 1 || dt <= 0) return
    this.locate(rs)
    const v = rs.velocity
    const end = Math.min(1, this.age + dt)
    for (let i = Math.ceil(this.age * 60); i < end * 60; i++) {
      const t = i / 60
      const u = (t - this.age) / dt
      const x = this.previous.x + (this.point.x - this.previous.x) * u
      const y = this.previous.y + (this.point.y - this.previous.y) * u
      const z = this.previous.z + (this.point.z - this.previous.z) * u
      if (t < 0.42) {
        const size = 1 + 8 * (1 - t / 0.42)
        pools.blast.spawn({
          x, y, z, vx: v.x * 0.92 + 8 * Math.cos(i * 2.4), vy: v.y * 0.92 + 4,
          vz: v.z * 0.92 + 8 * Math.sin(i * 2.4), drag: 0.2,
          size0: size * 0.45, size1: size, life: 0.32, alpha: 0.95,
          color0: t < 0.11 ? hot : amber, color1: t < 0.17 ? flame : ember,
        })
      }
      if (i % 2 === 0) pools.smoke.spawn({
        x, y, z, vx: v.x * 0.32, vy: v.y * 0.32 + 3, vz: v.z * 0.32,
        size0: 4 - 3 * t, size1: 12 - 5 * t, life: 1.6, drag: 0.08,
        alpha: 0.7 * (1 - t), color0: soot, color1: ash,
      })
    }
    this.age = end
    this.previous.copy(this.point)
  }
}
