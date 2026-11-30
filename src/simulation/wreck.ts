/**
 * What the aircraft does after the simulation has declared it crashed. The physics stops dead at the moment of impact (a wreck
 * has no lift, thrust or controls to simulate); this carries the visible aircraft on from there, so a crash looks like one:
 *
 *  - 'impact': a hard hit on the ground (terrain, nose-first, high energy). It keeps its momentum, bounces, tumbles and breaks up.
 *  - 'skid':   a belly landing, a collapsed gear, a wingtip or tail strike. It stays roughly upright and slides to a stop; a wingtip
 *              strike swings it round (ground loop).
 *  - 'ditch':  into water. It ploughs, slows hard, noses down and sinks.
 *
 * Pure TypeScript (no three.js). Visual only: the simulation's state is not touched.
 */

import { CRASH_REASONS } from './AircraftPhysics'
import type { Quat, Vec3 } from './types'

export type WreckKind = 'ditch' | 'impact' | 'skid'

const G = 9.81

/** What kind of crash a crash reason and the speeds at impact make. */
export function classifyCrash(reason: string | null, speed: number, sinkRate: number): WreckKind {
  switch (reason) {
    case CRASH_REASONS.water:
      return 'ditch'
    case CRASH_REASONS.terrain:
      return 'impact'
    case CRASH_REASONS.nose:
      return speed > 45 || sinkRate > 8 ? 'impact' : 'skid'
    case CRASH_REASONS.hardLanding:
      return sinkRate > 12 ? 'impact' : 'skid'
    default:
      return speed > 90 && sinkRate > 6 ? 'impact' : 'skid'
  }
}

export interface WreckInit {
  kind: WreckKind
  reason: string | null
  position: Vec3
  orientation: Quat
  velocity: Vec3
  /** Aircraft length (m). */
  size: number
  /** Ground height (m) under x/z; the sea is 0. */
  heightAt(x: number, z: number): number
  /** Seeds the tumble, so the same crash always plays the same. */
  seed?: number
}

function rand(seed: number): () => number {
  let s = (seed >>> 0) || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** q (body to world) advanced by body-frame angular velocity (wx, wy, wz) in rad/s over dt. */
function integrate(q: Quat, wx: number, wy: number, wz: number, dt: number): void {
  const { x, y, z, w } = q
  const hx = 0.5 * dt
  const nx = x + hx * (w * wx + y * wz - z * wy)
  const ny = y + hx * (w * wy + z * wx - x * wz)
  const nz = z + hx * (w * wz + x * wy - y * wx)
  const nw = w + hx * (-x * wx - y * wy - z * wz)
  const l = Math.hypot(nx, ny, nz, nw) || 1
  q.x = nx / l
  q.y = ny / l
  q.z = nz / l
  q.w = nw / l
}

export class Wreck {
  readonly kind: WreckKind
  readonly position: Vec3
  readonly orientation: Quat
  readonly velocity: Vec3
  /** Body-frame angular velocity (rad/s). */
  readonly omega: Vec3 = { x: 0, y: 0, z: 0 }
  age = 0
  /** Stopped moving. */
  resting = false
  /** Gone under the sea: nothing left to draw. */
  sunk = false
  /** Times it has hit the ground since the crash (effects react to each). */
  hits = 0

  private readonly heightAt: (x: number, z: number) => number
  private readonly clearance: number
  private readonly size: number

  constructor(init: WreckInit) {
    this.kind = init.kind
    this.size = init.size
    this.heightAt = init.heightAt
    this.position = { ...init.position }
    this.orientation = { ...init.orientation }
    this.velocity = { ...init.velocity }
    const r = rand(init.seed ?? 1)
    const speed = Math.hypot(init.velocity.x, init.velocity.z)
    const ground = init.heightAt(init.position.x, init.position.z)
    // Where the CG rides above the ground while sliding: roughly the gear height at first, then lower as the belly gives way.
    const cgHeight = Math.max(0.6, init.position.y - ground)
    if (init.kind === 'impact') {
      this.clearance = Math.min(5, 0.14 * init.size)
      const spin = 1.2 + Math.min(3.5, speed / 60)
      this.omega.x = (r() - 0.5) * 1.6
      this.omega.y = (r() - 0.5) * 1.2
      this.omega.z = (r() < 0.5 ? -1 : 1) * spin * (0.7 + 0.6 * r())
    } else if (init.kind === 'skid') {
      this.clearance = Math.min(cgHeight, 0.5 * cgHeight + 0.5)
      // A wingtip digs in and swings the aircraft round; the others only shove it straight.
      if (init.reason === CRASH_REASONS.wingtip) this.omega.y = (r() < 0.5 ? -1 : 1) * (0.5 + 0.4 * r())
      else this.omega.y = (r() - 0.5) * 0.12
      // Hit hard, it hops once.
      if (this.velocity.y < -3) this.velocity.y = Math.min(3.5, -this.velocity.y * 0.22)
      else this.velocity.y = 0
    } else {
      this.clearance = 0
      this.omega.x = -0.12 - 0.1 * r()
      this.omega.z = (r() - 0.5) * 0.25
    }
  }

  /** Advance by dt seconds (any size; it works in steps of at most 1/60 s). */
  step(dt: number): void {
    let left = dt
    while (left > 1e-6) {
      const h = Math.min(left, 1 / 60)
      this.sub(h)
      left -= h
    }
  }

  private sub(dt: number): void {
    if (this.resting || this.sunk) return
    this.age += dt
    const p = this.position
    const v = this.velocity
    const w = this.omega

    if (this.kind === 'ditch') {
      // Water is a wall: it takes the speed in a couple of seconds, harder the faster it goes in; then the wreck settles and sinks.
      const sp = Math.hypot(v.x, v.z)
      const drag = 0.55 + sp / 70
      const k = Math.exp(-drag * dt)
      v.x *= k
      v.z *= k
      if (this.age < 0.9) v.y *= Math.exp(-3 * dt)
      else v.y = Math.max(-2.2, v.y - 0.9 * dt)
      p.x += v.x * dt
      p.y += v.y * dt
      p.z += v.z * dt
      integrate(this.orientation, w.x, w.y, w.z, dt)
      w.x *= Math.exp(-0.2 * dt)
      w.z *= Math.exp(-0.3 * dt)
      // Nose down as the tail goes under last (or a wing drops), for the first seconds.
      if (this.age > 0.6 && this.age < 5) w.x -= 0.05 * dt
      if (p.y < -this.size * 0.6) this.sunk = true
      return
    }

    const ground = this.heightAt(p.x, p.z)
    // A tumbling, breaking-up wreck sheds speed far faster than a belly skid.
    const slide = this.kind === 'impact' ? 1.1 : 0.42
    // Gravity, and the ground.
    v.y -= G * dt
    p.x += v.x * dt
    p.y += v.y * dt
    p.z += v.z * dt
    const floor = ground + this.clearance
    let touching = false
    if (p.y <= floor) {
      touching = true
      p.y = floor
      if (v.y < -2.5) {
        // A real hit: it bounces, and costs spin and a little speed.
        this.hits++
        const e = this.kind === 'impact' ? 0.3 : 0.12
        v.y = -v.y * e
        if (v.y < 1.6) v.y = 0
        w.x *= 0.7
        w.z *= 0.7
        const keep = this.kind === 'impact' ? 0.82 : 0.93
        v.x *= keep
        v.z *= keep
      } else if (v.y < 0) v.y = 0
    } else if (p.y < floor + 0.15 && v.y <= 0) touching = true
    if (touching) {
      const sp = Math.hypot(v.x, v.z)
      const dec = slide * G * dt
      if (sp <= dec) {
        v.x = 0
        v.z = 0
      } else {
        v.x -= (v.x / sp) * dec
        v.z -= (v.z / sp) * dec
      }
    }
    integrate(this.orientation, w.x, w.y, w.z, dt)
    // Spin dies with sliding; an airborne tumble keeps it.
    const damp = touching ? (this.kind === 'impact' ? 0.9 : 1.6) : 0.12
    const kd = Math.exp(-damp * dt)
    w.x *= kd
    w.y *= kd
    w.z *= kd
    if (touching && Math.hypot(v.x, v.z) < 0.4 && Math.hypot(w.x, w.y, w.z) < 0.25) {
      this.resting = true
      v.x = v.y = v.z = 0
      w.x = w.y = w.z = 0
    }
    // Safety: a wreck that has gone on for a minute is at rest.
    if (this.age > 60) this.resting = true
  }
}
