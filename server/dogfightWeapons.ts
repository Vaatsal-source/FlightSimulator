/**
 * Missiles, flares and radar locks for the online dogfight, with the same rules as the single-player one (src/net/soloDogfight.ts):
 * a lock builds while an enemy stays inside a 22 degree cone off the nose between 0.3 and 5.5 km for a second; a missile fired with a
 * lock homes on that aircraft, one fired without a lock flies straight until its seeker sees something; flares (15: topped up 2.5 s after the last one is used, or after a 20 s reload when they run out)
 * give each missile chasing the aircraft one chance per flare to go after it instead. The server owns all of it, so nobody can lock or
 * hit from their own browser. Pure: no network, no clock.
 */

import { MISSILE_SPEED } from '../src/net/protocol'
import type { Quat, Vec3 } from '../src/simulation/types'

const DEG = Math.PI / 180

export const MISSILE_MAGAZINE = 4
export const FLARE_MAGAZINE = 15
export const MISSILE_DAMAGE = 45
const MISSILE_COOLDOWN_S = 4
const MISSILE_REGEN_S = 30
const LOCK_TIME_S = 1.0
const LOCK_CONE_DEG = 22
const LOCK_MIN_RANGE_M = 300
const LOCK_MAX_RANGE_M = 5500
const MISSILE_BURN_S = 4
const MISSILE_TURN_RATE = 65 * DEG
const MISSILE_LIFE_S = 14
const MISSILE_FUSE_M = 40
const SEEKER_CONE_DEG = 18
const SEEKER_RANGE_M = 3500
const SEEKER_ARM_S = 0.8
const FLARE_RELOAD_S = 20
/** A part-used magazine is topped up again after this long without a flare; only an empty one takes the long reload. */
const FLARE_TOPUP_S = 2.5
const FLARE_GAP_S = 0.08
const FLARE_LIFE_S = 6
const FLARE_DECOY_CHANCE = 0.65
const FLARE_DECOY_RANGE_M = 5000
/** Most missiles and flares in the air at once (the oldest go first). */
const MAX_MISSILES = 48
const MAX_FLARES = 120

/** An aircraft in the fight, as the server last saw it. */
export interface Combatant {
  id: string
  pos: Vec3
  vel: Vec3
  q: Quat
  /** Flying and fair game: alive, off the ground and out of its spawn grace. */
  targetable: boolean
  /** Teamed dogfight: its side; a pilot never locks on to a teammate. */
  team?: string | null
  /** May use its weapons (alive and airborne). */
  lockPaused?: boolean
  armed: boolean
}

type MissileTarget = string | { flare: number } | null

interface SkyMissile {
  id: number
  owner: string
  pos: Vec3
  dir: Vec3
  speed: number
  age: number
  target: MissileTarget
  offered: number[]
}

interface SkyFlare {
  id: number
  owner: string
  pos: Vec3
  vel: Vec3
  age: number
}

interface Arms {
  missiles: number
  missileWait: number
  missileRegen: number
  flares: number
  flareWait: number
  flareGap: number
  /** Seconds since this pilot last released a flare (while the magazine is part used). */
  flareIdle: number
  lock: number
  lockTarget: string | null
}

export type WeaponEvent =
  | { type: 'launch'; by: string; target: string | null }
  | { type: 'flare'; by: string; at: Vec3 }
  | { type: 'missileHit'; by: string; target: string }
  | { type: 'missileMiss'; by: string }
  /** Search and Destroy: a missile came down on a ground target. */
  | { type: 'missileGround'; by: string; target: string }

export interface ArmsView {
  lock: number
  target: string | null
  tracked: number
  inbound: boolean
  missiles: number
  flares: number
  missileWait: number
  flareWait: number
}

/** Search and Destroy: something on the ground a missile can hit (the middle of the target and how close counts). */
export interface GroundTarget {
  id: string
  pos: Vec3
  radius: number
}

export interface InFlight {
  missiles: { id: number; owner: string; p: Vec3; d: Vec3; s: number; guided: boolean }[]
  flares: { id: number; p: Vec3; age: number }[]
}

const len = (v: Vec3) => Math.hypot(v.x, v.y, v.z)
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const norm = (v: Vec3): Vec3 => {
  const l = len(v) || 1
  return { x: v.x / l, y: v.y / l, z: v.z / l }
}
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z
const angleBetween = (a: Vec3, b: Vec3) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b)))))

/** The nose direction of an orientation (the aircraft's forward axis is -Z). */
export function noseOf(q: Quat): Vec3 {
  return { x: -2 * (q.x * q.z + q.w * q.y), y: -2 * (q.y * q.z - q.w * q.x), z: -(1 - 2 * (q.x * q.x + q.y * q.y)) }
}

const freshArms = (): Arms => ({ missiles: MISSILE_MAGAZINE, missileWait: 0, missileRegen: 0, flares: FLARE_MAGAZINE, flareWait: 0, flareGap: 0, flareIdle: 0, lock: 0, lockTarget: null })
const r1 = (n: number) => Math.round(n * 10) / 10

export class DogfightWeapons {
  private readonly arms = new Map<string, Arms>()
  private missiles: SkyMissile[] = []
  private flares: SkyFlare[] = []
  private nextId = 1

  constructor(
    private readonly rng: () => number,
    private readonly groundAt: (x: number, z: number) => number = () => 0,
  ) {}

  private armsOf(id: string): Arms {
    let a = this.arms.get(id)
    if (!a) this.arms.set(id, (a = freshArms()))
    return a
  }

  /** A new aircraft (a respawn or a new match): full magazines, no lock, and nothing still chasing it. */
  reset(id: string): void {
    this.arms.set(id, freshArms())
    for (const a of this.arms.values()) {
      // The entire room enters the same cooldown, including unaffected pairs.
      a.lockTarget = null
      a.lock = 0
    }
    this.missiles = this.missiles.filter((m) => m.target !== id && m.owner !== id)
  }

  /** The pilot left the sky. */
  remove(id: string): void {
    this.arms.delete(id)
    this.missiles = this.missiles.filter((m) => m.target !== id && m.owner !== id)
    this.flares = this.flares.filter((f) => f.owner !== id)
    for (const a of this.arms.values()) if (a.lockTarget === id) a.lockTarget = null
  }

  /** Everything clears (a new match). */
  clear(): void {
    this.arms.clear()
    this.missiles = []
    this.flares = []
  }

  /** Fire a missile from `c`: guided on its lock when it has one, straight ahead otherwise. Null when it cannot (no missile, not ready). */
  fireMissile(c: Combatant): WeaponEvent | null {
    const a = this.armsOf(c.id)
    if (!c.armed || a.missileWait > 0 || a.missiles <= 0) return null
    a.missiles--
    a.missileWait = MISSILE_COOLDOWN_S
    const target = a.lock >= 1 ? a.lockTarget : null
    this.missiles.push({ id: this.nextId++, owner: c.id, pos: { ...c.pos }, dir: noseOf(c.q), speed: Math.max(len(c.vel), 200), age: 0, target, offered: [] })
    if (this.missiles.length > MAX_MISSILES) this.missiles.shift()
    return { type: 'launch', by: c.id, target }
  }

  /** Release one flare from `c` (no pause but a tiny gap between them; an empty magazine reloads). Null when it cannot. */
  dropFlare(c: Combatant): WeaponEvent | null {
    const a = this.armsOf(c.id)
    if (!c.armed || a.flareWait > 0 || a.flares <= 0 || a.flareGap > 0) return null
    a.flares--
    a.flareGap = FLARE_GAP_S
    a.flareIdle = 0
    if (a.flares === 0) a.flareWait = FLARE_RELOAD_S
    const ang = this.rng() * Math.PI * 2
    const flare: SkyFlare = {
      id: this.nextId++,
      owner: c.id,
      pos: { ...c.pos },
      vel: { x: c.vel.x * 0.9 + Math.sin(ang) * 25, y: c.vel.y * 0.9 - 8 + (this.rng() - 0.5) * 12, z: c.vel.z * 0.9 + Math.cos(ang) * 25 },
      age: 0,
    }
    this.flares.push(flare)
    if (this.flares.length > MAX_FLARES) this.flares.shift()
    // Missiles chasing this aircraft get one chance at this flare.
    for (const m of this.missiles) {
      if (m.target !== c.id || m.offered.includes(flare.id)) continue
      m.offered.push(flare.id)
      if (len(sub(m.pos, c.pos)) < FLARE_DECOY_RANGE_M && m.age > 0.3 && this.rng() < FLARE_DECOY_CHANCE) m.target = { flare: flare.id }
    }
    return { type: 'flare', by: c.id, at: { ...c.pos } }
  }

  /** One step: cooldowns and reloads, every pilot's lock, the flares falling and the missiles flying. */
  step(dt: number, fighters: Combatant[], ground: readonly GroundTarget[] = []): WeaponEvent[] {
    const events: WeaponEvent[] = []
    const byId = new Map(fighters.map((f) => [f.id, f]))
    for (const f of fighters) {
      const a = this.armsOf(f.id)
      a.missileWait = Math.max(0, a.missileWait - dt)
      a.flareGap = Math.max(0, a.flareGap - dt)
      if (a.flareWait > 0) {
        a.flareWait = Math.max(0, a.flareWait - dt)
        if (a.flareWait === 0) a.flares = FLARE_MAGAZINE
      } else if (a.flares > 0 && a.flares < FLARE_MAGAZINE) {
        // Some are left: a couple of seconds after the last one goes, the magazine is full again (no waiting for it to run dry).
        a.flareIdle += dt
        if (a.flareIdle >= FLARE_TOPUP_S) {
          a.flares = FLARE_MAGAZINE
          a.flareIdle = 0
        }
      }
      if (a.missiles < MISSILE_MAGAZINE) {
        a.missileRegen += dt
        if (a.missileRegen >= MISSILE_REGEN_S) {
          a.missiles++
          a.missileRegen = 0
        }
      } else a.missileRegen = 0
      // The lock: the enemy nearest the nose inside the cone and the range builds it; losing it (or switching) lets it go.
      let best: { id: string; angle: number } | null = null
      if (f.armed && !f.lockPaused) {
        const nose = noseOf(f.q)
        for (const t of fighters) {
          if (t.id === f.id || !t.targetable || (f.team && t.team === f.team)) continue
          const to = sub(t.pos, f.pos)
          const d = len(to)
          if (d < LOCK_MIN_RANGE_M || d > LOCK_MAX_RANGE_M) continue
          const angle = angleBetween(to, nose)
          if (angle < LOCK_CONE_DEG * DEG && (!best || angle < best.angle)) best = { id: t.id, angle }
        }
      }
      if (best && best.id === a.lockTarget) a.lock = Math.min(1, a.lock + dt / LOCK_TIME_S)
      else if (best) {
        a.lockTarget = best.id
        a.lock = Math.min(1, dt / LOCK_TIME_S)
      } else {
        a.lock = Math.max(0, a.lock - dt * 2)
        if (a.lock === 0) a.lockTarget = null
      }
    }

    for (const fl of this.flares) {
      fl.age += dt
      fl.vel.y -= 9.8 * dt
      fl.vel.x *= 1 - 0.4 * dt
      fl.vel.z *= 1 - 0.4 * dt
      fl.pos = { x: fl.pos.x + fl.vel.x * dt, y: fl.pos.y + fl.vel.y * dt, z: fl.pos.z + fl.vel.z * dt }
    }
    this.flares = this.flares.filter((fl) => fl.age < FLARE_LIFE_S)

    const kept: SkyMissile[] = []
    for (const m of this.missiles) {
      m.age += dt
      // Fired without a lock: straight on until the seeker sees an enemy inside its cone.
      if (m.target === null && m.age > SEEKER_ARM_S) {
        let near: { id: string; d: number } | null = null
        for (const t of fighters) {
          if (t.id === m.owner || !t.targetable) continue
          const to = sub(t.pos, m.pos)
          const d = len(to)
          if (d < SEEKER_RANGE_M && angleBetween(to, m.dir) < SEEKER_CONE_DEG * DEG && (!near || d < near.d)) near = { id: t.id, d }
        }
        if (near) m.target = near.id
      }
      // A missile that comes down on a ground target destroys it (before it counts as having hit the ground).
      const struck = ground.find((g) => len(sub(g.pos, m.pos)) <= g.radius + 15)
      if (struck) {
        events.push({ type: 'missileGround', by: m.owner, target: struck.id })
        continue
      }
      const t = this.targetOf(m, byId)
      const unguided = m.target === null
      const dead = m.age > MISSILE_LIFE_S || m.pos.y < this.groundAt(m.pos.x, m.pos.z) + 3
      if (dead || (!unguided && !t)) {
        events.push({ type: 'missileMiss', by: m.owner })
        continue
      }
      m.speed = m.age < 1.5 ? m.speed + (MISSILE_SPEED - m.speed) * Math.min(1, dt * 2.5) : m.age < MISSILE_BURN_S ? MISSILE_SPEED : Math.max(180, m.speed - 70 * dt)
      if (t) {
        const lead = Math.min(0.6, len(sub(t.pos, m.pos)) / Math.max(m.speed, 1))
        const aim = norm({ x: t.pos.x + t.vel.x * lead - m.pos.x, y: t.pos.y + t.vel.y * lead - m.pos.y, z: t.pos.z + t.vel.z * lead - m.pos.z })
        const angle = angleBetween(m.dir, aim)
        const turn = Math.min(angle, MISSILE_TURN_RATE * (m.speed < 250 ? 0.6 : 1) * dt)
        if (angle > 1e-4) {
          const k = turn / angle
          const sn = Math.sin(angle)
          const wa = Math.sin((1 - k) * angle) / sn
          const wb = Math.sin(k * angle) / sn
          m.dir = norm({ x: m.dir.x * wa + aim.x * wb, y: m.dir.y * wa + aim.y * wb, z: m.dir.z * wa + aim.z * wb })
        }
      }
      m.pos = { x: m.pos.x + m.dir.x * m.speed * dt, y: m.pos.y + m.dir.y * m.speed * dt, z: m.pos.z + m.dir.z * m.speed * dt }
      if (t && len(sub(t.pos, m.pos)) < MISSILE_FUSE_M) {
        if (typeof m.target === 'string') events.push({ type: 'missileHit', by: m.owner, target: m.target })
        else events.push({ type: 'missileMiss', by: m.owner })
        continue
      }
      kept.push(m)
    }
    this.missiles = kept
    return events
  }

  private targetOf(m: SkyMissile, byId: Map<string, Combatant>): { pos: Vec3; vel: Vec3 } | null {
    if (m.target === null) return null
    if (typeof m.target === 'string') {
      const t = byId.get(m.target)
      return t && t.targetable ? { pos: t.pos, vel: t.vel } : null
    }
    const id = m.target.flare
    const f = this.flares.find((x) => x.id === id)
    return f ? { pos: f.pos, vel: f.vel } : null
  }

  /** What one pilot's HUD shows: their lock, the strongest lock on them, a missile after them, and their ammunition. */
  armsView(id: string): ArmsView {
    const a = this.armsOf(id)
    let tracked = 0
    for (const [other, b] of this.arms) if (other !== id && b.lockTarget === id) tracked = Math.max(tracked, b.lock)
    return {
      lock: r1(a.lock * 10) / 10,
      target: a.lockTarget,
      tracked: r1(tracked * 10) / 10,
      inbound: this.missiles.some((m) => m.target === id),
      missiles: a.missiles,
      flares: a.flares,
      missileWait: r1(a.missileWait),
      flareWait: r1(a.flareWait),
    }
  }

  get busy(): boolean {
    return this.missiles.length > 0 || this.flares.length > 0
  }

  inFlight(): InFlight {
    const p = (v: Vec3): Vec3 => ({ x: r1(v.x), y: r1(v.y), z: r1(v.z) })
    const d = (v: Vec3): Vec3 => ({ x: Math.round(v.x * 1000) / 1000, y: Math.round(v.y * 1000) / 1000, z: Math.round(v.z * 1000) / 1000 })
    return {
      missiles: this.missiles.map((m) => ({ id: m.id, owner: m.owner, p: p(m.pos), d: d(m.dir), s: Math.round(m.speed), guided: m.target !== null })),
      flares: this.flares.map((f) => ({ id: f.id, p: p(f.pos), age: r1(f.age) })),
    }
  }
}
