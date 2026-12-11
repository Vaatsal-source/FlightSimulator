/**
 * A range target and the practice munitions that hit it, for the strike-run mission. The pilot releases a munition (key U): it leaves the
 * aircraft with its velocity and a push along the nose, falls under gravity and bursts where it meets the ground. A burst near enough to
 * the target destroys it. There is no return fire; this is a practice range. Pure.
 */

import type { Vec3 } from '../simulation/types'

/** Munitions carried, the speed a release adds along the nose (m/s), the burst reach (m) and the longest flight (s). */
export const STRIKE_MUNITIONS = 4
const RELEASE_KICK = 90
const BLAST_RADIUS = 55
const MAX_FLIGHT_S = 60
const GRAVITY = 9.81
/** The fewest seconds between two releases. */
const RELEASE_GAP_S = 0.8

export interface StrikeShot {
  id: number
  pos: Vec3
  vel: Vec3
  age: number
}

export interface StrikeView {
  munitions: number
  destroyed: boolean
  /** All munitions used (and none still falling) with the target standing. */
  outOfMunitions: boolean
  shots: StrikeShot[]
}

export type StrikeEvent = { type: 'release' } | { type: 'burst'; at: Vec3; hit: boolean } | { type: 'destroyed'; at: Vec3 }

export class StrikeRange {
  munitions = STRIKE_MUNITIONS
  destroyed = false
  private shots: StrikeShot[] = []
  private nextId = 1
  private gap = 0

  constructor(readonly target: { x: number; z: number }, private readonly groundAt: (x: number, z: number) => number) {}

  /** Release one munition from the aircraft (position, velocity and nose direction). Null when none is left or it is too soon. */
  release(pos: Vec3, vel: Vec3, nose: Vec3): StrikeEvent | null {
    if (this.munitions <= 0 || this.gap > 0 || this.destroyed) return null
    this.munitions--
    this.gap = RELEASE_GAP_S
    this.shots.push({
      id: this.nextId++,
      pos: { ...pos },
      vel: { x: vel.x + nose.x * RELEASE_KICK, y: vel.y + nose.y * RELEASE_KICK, z: vel.z + nose.z * RELEASE_KICK },
      age: 0,
    })
    return { type: 'release' }
  }

  step(dt: number): StrikeEvent[] {
    const events: StrikeEvent[] = []
    this.gap = Math.max(0, this.gap - dt)
    for (const s of this.shots) {
      s.age += dt
      s.vel.y -= GRAVITY * dt
      s.pos.x += s.vel.x * dt
      s.pos.y += s.vel.y * dt
      s.pos.z += s.vel.z * dt
    }
    this.shots = this.shots.filter((s) => {
      const ground = this.groundAt(s.pos.x, s.pos.z)
      if (s.pos.y > ground && s.age < MAX_FLIGHT_S) return true
      const at = { x: s.pos.x, y: Math.max(ground, s.pos.y), z: s.pos.z }
      const hit = !this.destroyed && Math.hypot(s.pos.x - this.target.x, s.pos.z - this.target.z) <= BLAST_RADIUS
      events.push({ type: 'burst', at, hit })
      if (hit) {
        this.destroyed = true
        events.push({ type: 'destroyed', at })
      }
      return false
    })
    return events
  }

  view(): StrikeView {
    return { munitions: this.munitions, destroyed: this.destroyed, outOfMunitions: this.munitions === 0 && this.shots.length === 0 && !this.destroyed, shots: this.shots }
  }
}
