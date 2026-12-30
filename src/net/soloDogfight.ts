/**
 * A single-player dogfight against one AI fighter, running in the browser. It plays the same rules as the online dogfight (guns along the
 * nose, 12 damage a hit, 100 health) so the HUD and the career see no difference: the AI is just another pilot whose pose is made here
 * instead of arriving from the server. Two modes: a **duel**, which ends at the first kill either way, and **Multi-Fight**, where a new
 * bandit takes the dead one's place and the battle goes on until the player is shot down. A bandit never repairs: the only way its
 * health goes up is a new aircraft arriving. Pure: no React, no clock, no network.
 */

import { collisionRadius, GUN_DAMAGE, MISSILE_SPEED, RESPAWN_LOCK_PAUSE_S, SPAWN_GRACE_S, type PoseData } from './protocol'
import type { AircraftId } from '../config/aircraftCatalog'
import { AircraftPhysics } from '../simulation/AircraftPhysics'
import type { Quat, TerrainSampler, Vec3 } from '../simulation/types'
import { AiPilot, type PilotSkill } from './aiPilot'
import { controlAuthority, newGState, stepG, type GState } from '../game/gloc'

const DEG = Math.PI / 180

/** Gun reach and the pause between bursts: the same numbers as the online server. */
const GUN_RANGE_M = 1100
const GUN_MIN_RANGE_M = 25
const PLAYER_FIRE_INTERVAL_S = 0.09
/** The AI fires at most this often, only inside this cone, and lands a share of its bursts. */
const AI_RANGE_M = 900
const AI_HIT_CHANCE_NEAR = 0.55
const AI_HIT_CHANCE_FAR = 0.25
/** How the AI flies. */
const AI_MIN_SPEED = 160
const AI_MAX_SPEED = 250
const RESPAWN_DELAY_S = 3
/** The AI's take-off: how high its centre sits on the ground, how fast it accelerates and the speed it lifts off at. */
const AI_GROUND_HEIGHT = 2.4
const AI_TAKEOFF_ACCEL = 7
/** From its own base the AI waits this long before it starts rolling: the player is seen to get going first. */
const AI_BASE_WAIT_S = 6
const AI_LIFTOFF_SPEED = 82
const AI_CATAPULT_ACCEL = 45
const MATCH_PAUSE_S = 10

/** Missiles: how many, how long between launches, what it takes to lock, how they fly and what they do. */
const MISSILE_MAGAZINE = 4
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
const MISSILE_DAMAGE = 45
/** An unguided missile's seeker: it picks up a target inside this cone and range once its motor is up to speed. */
const SEEKER_CONE_DEG = 18
const SEEKER_RANGE_M = 3500
const SEEKER_ARM_S = 0.8
/**
 * Flares. The player's magazine is 15 and each one is released the moment the key is pressed (held, they stream out a few a second):
 * there is no pause between them, only the reload once the magazine is empty. Each flare gives an incoming missile one chance to go
 * after it instead. The AI drops bursts of three with a pause between, from a small magazine.
 */
const FLARE_MAGAZINE = 15
const FLARE_RELOAD_S = 20
/** A part-used magazine is topped up again after this long without a flare; only an empty one takes the long reload. */
const FLARE_TOPUP_S = 2.5
/** The shortest gap between two of the player's flares (a held key streams about twelve a second). */
const FLARE_GAP_S = 0.08
const AI_FLARE_COOLDOWN_S = 2.5
const AI_FLARES_PER_BURST = 3
const FLARE_LIFE_S = 6
const FLARE_DECOY_CHANCE = 0.65
const PLAYER_FLARE_DECOY_CHANCE = 0.65
const FLARE_DECOY_RANGE_M = 5000
/** The AI's weapons: fewer, and slower to use. */
/** Points: guns, missiles, a kill, and the loss when an aircraft blows up with its pilot still in it. */
export const SCORE_GUN_HIT = 5
export const SCORE_MISSILE_HIT = 25
export const SCORE_KILL = 100
export const SCORE_EXPLOSION_PENALTY = 150

export type Difficulty = 'easy' | 'normal' | 'hard'
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard']

/** How the AI behaves on each level. Hard is the original: a quick, accurate pilot with all its weapons. */
export interface Skill {
  /** How well it flies (how hard it pulls, how fast it reacts, how steady its aim is): the aircraft and its flight computer are the same as the player's. */
  pilot: PilotSkill
  /** The speed it holds, relative to the player's. */
  speedScale: number
  /** Seconds between its bursts, the cone it must be in to fire, and the share of its bursts that hit (up to 1). */
  fireInterval: number
  coneDeg: number
  hitScale: number
  /** Missiles in its magazine, seconds between launches, and seconds it needs to lock. */
  missiles: number
  missileWait: number
  lockTime: number
  /** Flares in its magazine and its reaction time to a missile coming at it. */
  flares: number
  reaction: number
  /** How much of each hit the player's aircraft takes. */
  damageScale: number
  /** With G-LOC on: the strain (0..1) at which it lets up on the stick before it passes out. 1 is never, until it is too late. */
  gEase: number
}

export const SKILLS: Record<Difficulty, Skill> = {
  easy: { pilot: { maxPull: 0.4, rollGain: 0.5, lag: 0.55, aimError: 0.08 }, speedScale: 0.85, fireInterval: 1.0, coneDeg: 2.5, hitScale: 0.3, missiles: 1, missileWait: 45, lockTime: 3.5, flares: 0, reaction: 2.5, damageScale: 0.55, gEase: 1 },
  normal: { pilot: { maxPull: 0.7, rollGain: 0.8, lag: 0.28, aimError: 0.03 }, speedScale: 0.95, fireInterval: 0.65, coneDeg: 3.2, hitScale: 0.6, missiles: 2, missileWait: 25, lockTime: 2.4, flares: 3, reaction: 1.2, damageScale: 0.8, gEase: 0.85 },
  hard: { pilot: { maxPull: 1, rollGain: 1, lag: 0.08, aimError: 0.01 }, speedScale: 1, fireInterval: 0.45, coneDeg: 4, hitScale: 1, missiles: 3, missileWait: 15, lockTime: 1.6, flares: 6, reaction: 0.7, damageScale: 1, gEase: 0.7 },
}

/** The stick an AI that is easing off under g will still pull. */
const EASED_PULL = 0.2

export type Weapon = 'gun' | 'missile'

/** Duel: one bandit, first kill ends it. Multi-Fight: new bandits keep coming. Squadron: the pilot picks how many bandits fight at once; the battle ends when all are down or the pilot is. */
export type SoloMode = 'duel' | 'multi' | 'squad'
export const SOLO_MODES: readonly SoloMode[] = ['duel', 'multi', 'squad']
/** How many bandits a squadron battle can have. */
export const SQUAD_MIN = 2
export const SQUAD_MAX = 6

export type SoloEvent =
  | { type: 'hit'; by: 'player' | 'ai'; health: number; killed: boolean; weapon: Weapon }
  | { type: 'matchEnd'; winner: 'player' | 'ai' }
  | { type: 'newMatch' }
  /** A new bandit has arrived (the second and later of a battle). */
  | { type: 'banditSpawn'; n: number }
  | { type: 'launch'; by: 'player' | 'ai' }
  | { type: 'flare'; by: 'player' | 'ai' }
  /** An aircraft blew up. `penalty` is the score lost when it was the player's, with the pilot still aboard. */
  | { type: 'explosion'; who: 'player' | 'ai'; at: Vec3; penalty: number }
  | { type: 'ejected' }
  | { type: 'inbound' }
  /** Easy mode's bonus: the player's aircraft was repaired in full after a kill. */
  | { type: 'repaired' }
  | { type: 'missileMiss'; by: 'player' | 'ai' }
  | { type: 'noLock'; reason: string }
  /** The player's guns fired a burst (whether or not it hit anything). */
  | { type: 'gunFire' }

export interface Missile {
  id: number
  owner: 'player' | 'ai'
  pos: Vec3
  dir: Vec3
  speed: number
  age: number
  /** What it follows: the other aircraft, a flare it was drawn to, or nothing yet (fired without a lock: it flies straight until its seeker sees a target). */
  target: 'ai' | 'player' | { flare: number } | null
  /** Flare bursts it has already been offered (a burst gets one chance). */
  offered: number[]
}

export interface Flare {
  id: number
  burst: number
  owner: 'player' | 'ai'
  pos: Vec3
  vel: Vec3
  age: number
}

/** What the screen needs: the weapons in flight, the lock, the ammunition and the score. */
export interface SoloView {
  missiles: { id: number; owner: 'player' | 'ai'; displayAircraft?: AircraftId; pos: Vec3; dir: Vec3; decoyed: boolean; guided: boolean }[]
  flares: { id: number; pos: Vec3; age: number }[]
  /** Lock-on progress 0..1 on the AI (1 = locked: a missile will track). */
  lock: number
  /** The AI is locking onto the player (0..1). */
  tracked: number
  /** An AI missile is chasing the player. */
  inbound: boolean
  missiles_left: number
  flares_left: number
  /** Seconds until the next missile / flare release is allowed. */
  missileWait: number
  flareWait: number
  score: number
}

/** One bandit in the air: what the 3D view and the HUD need. */
export interface BanditView {
  aircraft: AircraftId
  pose: PoseData
  health: number
  alive: boolean
}

/** What the store needs of a single-player battle: one bandit (SoloDogfight) or a squadron of them (SoloSquad). */
export interface SoloGame {
  readonly mode: SoloMode
  readonly playerEjected: boolean
  readonly difficulty: Difficulty
  playerHealth: number
  readonly aiHealth: number
  readonly playerKills: number
  readonly aiKills: number
  readonly winner: 'player' | 'ai' | null
  readonly score: number
  setPlayer(p: PlayerPose): void
  respawnPlayer(): void
  aiPose(): PoseData
  bandits(): BanditView[]
  step(dt: number): SoloEvent[]
  fireGuns(): SoloEvent[]
  fireMissile(): SoloEvent[]
  dropFlares(): SoloEvent[]
  eject(): SoloEvent[]
  playerCrashed(): void
  view(): SoloView
}

export interface PlayerPose {
  position: Vec3
  orientation: Quat
  velocity: Vec3
  onGround: boolean
  crashed: boolean
}

export interface SoloOptions {
  /** Ground height at a point (m). */
  groundAt(x: number, z: number): number
  rng(): number
  /** The AI's aircraft. */
  aircraft: AircraftId
  /** How good the AI is (default normal). */
  difficulty?: Difficulty
  /** The ground the AI's aircraft flies over (default: built from `groundAt`). */
  terrain?: TerrainSampler
  /** True over a carrier deck: the AI is then launched by catapult instead of rolling. */
  onDeck?(x: number, z: number): boolean
  /**
   * Where the AI starts when the player is on the ground: another airfield or carrier (it takes off by itself after a few seconds
   * and flies out to find the player). Without it, the AI is parked on the player's own runway, behind them.
   */
  base?: { x: number; z: number; headingDeg: number }
  /** Easy mode's option: after every kill the player's aircraft is repaired in full. */
  repairOnKill?: boolean
  /** 'duel' (the default): the battle ends at the first kill. 'multi': Multi-Fight, new bandits keep coming until the player is shot down. */
  mode?: SoloMode
  /** Whether G-LOC is on: the AI then greys out and passes out under g by the same rules as the player. Asked each step. */
  gloc?(): boolean
  /** One of several bandits at once (squadron): which, so they do not all start on top of each other. */
  slot?: number
  /** After a battle is over, start a new one by itself after a pause (the default). The game turns it off: the pilot is shown the verdict and leaves. */
  autoRestart?: boolean
}

const len = (v: Vec3) => Math.hypot(v.x, v.y, v.z)
const norm = (v: Vec3): Vec3 => {
  const l = len(v) || 1
  return { x: v.x / l, y: v.y / l, z: v.z / l }
}
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z

/** The nose direction of an orientation (the aircraft's forward axis is -Z). */
export function forwardOf(q: Quat): Vec3 {
  return {
    x: -2 * (q.x * q.z + q.w * q.y),
    y: -2 * (q.y * q.z - q.w * q.x),
    z: -(1 - 2 * (q.x * q.x + q.y * q.y)),
  }
}

/** An orientation with the given nose direction and bank (radians, + = right wing down); wings level when the nose is vertical. */
export function orientationFor(forward: Vec3, bank: number): Quat {
  const f = norm(forward)
  let right = cross(f, { x: 0, y: 1, z: 0 })
  if (len(right) < 1e-4) right = { x: 1, y: 0, z: 0 }
  right = norm(right)
  let up = cross(right, f)
  const c = Math.cos(bank)
  const s = Math.sin(bank)
  const r2 = { x: right.x * c - up.x * s, y: right.y * c - up.y * s, z: right.z * c - up.z * s }
  const u2 = { x: up.x * c + right.x * s, y: up.y * c + right.y * s, z: up.z * c + right.z * s }
  right = r2
  up = u2
  // Columns: right, up, back (= -forward).
  const m00 = right.x, m01 = up.x, m02 = -f.x
  const m10 = right.y, m11 = up.y, m12 = -f.y
  const m20 = right.z, m21 = up.z, m22 = -f.z
  const trace = m00 + m11 + m22
  let q: Quat
  if (trace > 0) {
    const s4 = Math.sqrt(trace + 1) * 2
    q = { w: s4 / 4, x: (m21 - m12) / s4, y: (m02 - m20) / s4, z: (m10 - m01) / s4 }
  } else if (m00 > m11 && m00 > m22) {
    const s4 = Math.sqrt(1 + m00 - m11 - m22) * 2
    q = { w: (m21 - m12) / s4, x: s4 / 4, y: (m01 + m10) / s4, z: (m02 + m20) / s4 }
  } else if (m11 > m22) {
    const s4 = Math.sqrt(1 + m11 - m00 - m22) * 2
    q = { w: (m02 - m20) / s4, x: (m01 + m10) / s4, y: s4 / 4, z: (m12 + m21) / s4 }
  } else {
    const s4 = Math.sqrt(1 + m22 - m00 - m11) * 2
    q = { w: (m10 - m01) / s4, x: (m02 + m20) / s4, y: (m12 + m21) / s4, z: s4 / 4 }
  }
  const l = Math.hypot(q.x, q.y, q.z, q.w) || 1
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l }
}

export class SoloDogfight implements SoloGame {
  playerHealth = 100
  aiHealth = 100
  playerKills = 0
  aiKills = 0
  winner: 'player' | 'ai' | null = null

  private player: PlayerPose | null = null
  private pos: Vec3 = { x: 0, y: 3000, z: 0 }
  private dir: Vec3 = { x: 0, y: 0, z: -1 }
  private speed = 200
  private bank = 0
  private aiDown = 0
  private lockPause = 0
  private playerGrace = SPAWN_GRACE_S
  private aiCooldown = 0
  private playerCooldown = 0
  private matchOverFor = 0
  private placed = false
  score = 0
  playerEjected = false
  private missiles: Missile[] = []
  private flares: Flare[] = []
  private nextId = 1
  private playerMissiles = MISSILE_MAGAZINE
  private playerFlares = FLARE_MAGAZINE
  private aiMissiles = 0
  private aiFlares = 0
  private missileWait = 0
  /** Seconds until the empty magazine is full again. */
  private flareWait = 0
  /** Seconds until the player's next flare may leave. */
  private flareGap = 0
  /** Seconds since the player last released a flare, while the magazine is part used. */
  private flareIdle = 0
  /** Bandits that have appeared this battle. */
  private banditNo = 1
  private aiMissileWait = 4
  private aiFlareWait = 0
  private aiReact = 0
  private playerMissileRegen = 0
  private aiMissileRegen = 0
  private aiFlareRegen = 0
  private lock = 0
  private aiLock = 0

  private readonly skill: Skill
  private readonly terrain: TerrainSampler
  private readonly pilot: AiPilot
  /** The AI's aircraft in the air: the same flight model as the player's. */
  private phys: AircraftPhysics | null = null
  /** What g has done to the AI's pilot, and the throttle as it was left when they passed out. */
  private g: GState = newGState()
  private gThrottle = 1
  /** Where the AI is in its flight: waiting on the runway, taking off, climbing out, or free in the air. */
  private phase: 'parked' | 'rolling' | 'climbing' | 'air' = 'air'
  /** Seconds the AI has waited on its own base before it starts its take-off roll. */
  private parkedFor = 0

  constructor(private readonly opts: SoloOptions) {
    this.skill = SKILLS[opts.difficulty ?? 'normal']
    this.terrain = opts.terrain ?? { heightAt: opts.groundAt, surfaceAt: () => 'grass' }
    this.pilot = new AiPilot(this.skill.pilot, opts.rng)
    this.aiMissiles = this.skill.missiles
    this.aiFlares = this.skill.flares
  }

  get mode(): SoloMode {
    return this.opts.mode ?? 'duel'
  }

  get difficulty(): Difficulty {
    return this.opts.difficulty ?? 'normal'
  }

  get aircraft(): AircraftId {
    return this.opts.aircraft
  }

  /** The latest pose of the player's aircraft. */
  setPlayer(p: PlayerPose): void {
    this.player = p
  }

  /** The player started a new flight (after being shot down or crashing): a short spell of immunity. */
  respawnPlayer(): void {
    this.playerHealth = 100
    this.playerGrace = SPAWN_GRACE_S
    this.lockPause = RESPAWN_LOCK_PAUSE_S
    // A new aircraft: full of missiles and flares again, and nothing chasing it.
    this.playerEjected = false
    this.playerMissiles = MISSILE_MAGAZINE
    this.playerFlares = FLARE_MAGAZINE
    this.missileWait = 0
    this.flareWait = 0
    this.flareGap = 0
    this.flareIdle = 0
    this.lock = 0
    this.aiLock = 0
    this.missiles = this.missiles.filter((m) => m.target !== 'player')
  }

  /**
   * A squadron's bandits wear the player down together: when the shared health reaches zero but none of them landed the last hit on its
   * own, this one is credited with it (the kill, the explosion and the end of the match).
   */
  finishPlayer(): SoloEvent[] {
    this.playerHealth = Math.max(this.playerHealth, 0.5)
    return this.damagePlayer(1e6, 'gun')
  }

  /** This bandit, for the battle's list of aircraft. */
  bandits(): BanditView[] {
    return [{ aircraft: this.opts.aircraft, pose: this.aiPose(), health: this.aiHealth, alive: this.aiDown <= 0 }]
  }

  /** Copy the player's missile and flare magazines from another bandit's game (a squadron shares one player). */
  syncWeaponsFrom(o: SoloDogfight): void {
    this.playerMissiles = o.playerMissiles
    this.playerFlares = o.playerFlares
    this.missileWait = o.missileWait
    this.flareWait = o.flareWait
    this.flareGap = o.flareGap
    this.flareIdle = o.flareIdle
    this.playerMissileRegen = o.playerMissileRegen
  }

  /** How much of this bandit's radar lock the player has on it (0..1) and whether it can be targeted now. */
  get lockOn(): { lock: number; live: boolean } {
    return { lock: this.lock, live: this.aiDown <= 0 && !this.winner && this.placed }
  }

  /** The AI's pose, in the same form the server sends. */
  aiPose(): PoseData {
    const ph = this.phase === 'air' ? this.phys : null
    if (ph) {
      const st = ph.state
      return { p: { ...st.position }, q: { ...st.orientation }, v: { ...st.velocity }, onGround: false, crashed: this.aiDown > 0 }
    }
    return {
      p: { ...this.pos },
      q: orientationFor(this.dir, this.bank),
      v: { x: this.dir.x * this.speed, y: this.dir.y * this.speed, z: this.dir.z * this.speed },
      onGround: this.aiOnGround,
      crashed: this.aiDown > 0,
    }
  }

  get aiAlive(): boolean {
    return this.aiDown <= 0
  }

  private airborne(p: PlayerPose): boolean {
    return !p.onGround && !p.crashed && p.position.y - this.opts.groundAt(p.position.x, p.position.z) > 120
  }

  private place(around: Vec3): void {
    const a = this.opts.rng() * Math.PI * 2
    const d = 2600 + this.opts.rng() * 900
    const x = around.x + Math.sin(a) * d
    const z = around.z + Math.cos(a) * d
    const y = Math.max(around.y + 400, this.opts.groundAt(x, z) + 1800)
    this.pos = { x, y, z }
    const toward = norm({ x: around.x - x, y: 0, z: around.z - z })
    this.dir = toward
    this.speed = 200
    this.bank = 0
    this.placed = true
    this.phase = 'air'
    this.phys = null
  }

  /** Where this bandit of a squadron stands: sideways and further back (m), by its slot. Slot 0 (a lone bandit) stands where it always did. */
  private slotOffset(): [number, number] {
    const n = this.opts.slot ?? 0
    return [(n % 2 === 0 ? 1 : -1) * Math.ceil(n / 2) * 70, n * 60]
  }

  /** Park the AI on the player's runway, behind them, facing the way they face. */
  private park(p: PlayerPose): void {
    const f = forwardOf(p.orientation)
    const dir = norm({ x: f.x, y: 0, z: f.z })
    const [lat, back] = this.slotOffset()
    const x = p.position.x - dir.x * (500 + back) + dir.z * lat
    const z = p.position.z - dir.z * (500 + back) - dir.x * lat
    this.pos = { x, y: this.opts.groundAt(x, z) + AI_GROUND_HEIGHT, z }
    this.dir = dir
    this.speed = 0
    this.bank = 0
    this.placed = true
    this.phase = 'parked'
  }

  /** Park the AI at its own base (another airfield or a carrier), nose along the take-off direction. */
  private parkAtBase(b: { x: number; z: number; headingDeg: number }): void {
    const h = (b.headingDeg * Math.PI) / 180
    this.dir = { x: Math.sin(h), y: 0, z: -Math.cos(h) }
    // A squadron lines up side by side and a little staggered, not all on one spot.
    const [lat, back] = this.slotOffset()
    const x = b.x + this.dir.z * lat * -1 - this.dir.x * back
    const z = b.z + this.dir.x * lat - this.dir.z * back
    this.pos = { x, y: this.opts.groundAt(x, z) + AI_GROUND_HEIGHT, z }
    this.speed = 0
    this.bank = 0
    this.placed = true
    this.phase = 'parked'
    this.parkedFor = 0
  }

  /** Waiting, rolling, rotating and climbing out: the AI takes off when the player starts to roll (or, from its own base, after a short wait). */
  private groundPhase(dt: number, p: PlayerPose): void {
    const playerSpeed = Math.hypot(p.velocity.x, p.velocity.z)
    if (this.phase === 'parked') {
      this.parkedFor += dt
      if (this.opts.base ? this.parkedFor >= AI_BASE_WAIT_S : playerSpeed > 12 || !p.onGround) this.phase = 'rolling'
      return
    }
    const ground = this.opts.groundAt(this.pos.x, this.pos.z)
    if (this.phase === 'rolling') {
      // From a carrier deck it is thrown off by the catapult: far more acceleration than a runway roll.
      const accel = this.opts.onDeck?.(this.pos.x, this.pos.z) ? AI_CATAPULT_ACCEL : AI_TAKEOFF_ACCEL
      this.speed = Math.min(90, this.speed + accel * dt)
      this.pos = { x: this.pos.x + this.dir.x * this.speed * dt, y: ground + AI_GROUND_HEIGHT, z: this.pos.z + this.dir.z * this.speed * dt }
      if (this.speed >= AI_LIFTOFF_SPEED) this.phase = 'climbing'
      return
    }
    // Climbing out: the nose comes up to about 14 degrees and the speed builds.
    this.dir = norm({ x: this.dir.x, y: this.dir.y + (0.25 - this.dir.y) * Math.min(1, dt * 0.9), z: this.dir.z })
    this.speed = Math.min(170, this.speed + 4 * dt)
    this.pos = { x: this.pos.x + this.dir.x * this.speed * dt, y: this.pos.y + this.dir.y * this.speed * dt, z: this.pos.z + this.dir.z * this.speed * dt }
    if (this.pos.y - ground > 450) {
      this.phase = 'air'
      this.phys = null
    }
  }

  /** Put the AI's aircraft into the flight model, where it is and the way it is going. */
  private startPhysics(): void {
    // A new aircraft, a fresh pilot.
    this.g = newGState()
    this.phys = new AircraftPhysics({
      terrain: this.terrain,
      aircraft: this.opts.aircraft,
      spawn: {
        position: { ...this.pos },
        headingDeg: (Math.atan2(this.dir.x, -this.dir.z) * 180) / Math.PI,
        pitchDeg: (Math.asin(Math.max(-1, Math.min(1, this.dir.y))) * 180) / Math.PI,
        airspeed: Math.max(this.speed, 150),
        throttle: 1,
        flaps: 0,
        onGround: false,
        gearUp: true,
      },
    })
  }

  /** How the AI's pilot is under g. */
  get aiG(): Readonly<GState> {
    return this.g
  }

  /** The AI is on the runway or taking off (not yet in the fight). */
  get aiOnGround(): boolean {
    return this.phase === 'parked' || this.phase === 'rolling'
  }

  /** Advance the AI by dt seconds and return what happened. */
  step(dt: number): SoloEvent[] {
    const events: SoloEvent[] = []
    this.lockPause = Math.max(0, this.lockPause - dt)
    this.playerGrace = Math.max(0, this.playerGrace - dt)
    this.aiCooldown = Math.max(0, this.aiCooldown - dt)
    this.playerCooldown = Math.max(0, this.playerCooldown - dt)
    const p = this.player
    if (!p) return events
    this.updateWeapons(dt, p, events)

    if (this.winner) {
      this.matchOverFor += dt
      if (this.opts.autoRestart !== false && this.matchOverFor >= MATCH_PAUSE_S) {
        this.winner = null
        this.matchOverFor = 0
        this.playerKills = this.aiKills = 0
        this.playerHealth = this.aiHealth = 100
        this.banditNo = 1
        this.place(p.position)
        events.push({ type: 'newMatch' })
      }
      return events
    }
    if (!this.placed) {
      if (p.onGround && !p.crashed) {
        if (this.opts.base) this.parkAtBase(this.opts.base)
        else this.park(p)
      }
      else this.place(p.position)
    }
    if (this.aiDown > 0) {
      this.aiDown -= dt
      if (this.aiDown <= 0) {
        // A new aircraft takes its place: the one that was shot down is not repaired, it is replaced.
        this.aiHealth = 100
        this.lockPause = RESPAWN_LOCK_PAUSE_S
        this.lock = this.aiLock = 0
        this.place(p.position)
        events.push({ type: 'banditSpawn', n: ++this.banditNo })
      }
      return events
    }

    // Still on the ground: wait for the player to start rolling, then take off the same way, and only then join the fight.
    if (this.phase !== 'air') {
      this.groundPhase(dt, p)
      return events
    }

    // Where to fly: at the player (aiming ahead of them) when they are up, otherwise round the field.
    const hunting = this.airborne(p) && this.playerHealth > 0 && !this.playerEjected
    let want: Vec3
    if (hunting) {
      const to = { x: p.position.x - this.pos.x, y: p.position.y - this.pos.y, z: p.position.z - this.pos.z }
      const lead = Math.min(1.2, len(to) / 900)
      want = norm({ x: to.x + p.velocity.x * lead, y: to.y + p.velocity.y * lead, z: to.z + p.velocity.z * lead })
    } else {
      // Circle the player's position at a distance: keep the centre on one side.
      const to = { x: p.position.x - this.pos.x, y: 0, z: p.position.z - this.pos.z }
      const side = cross(norm(to), { x: 0, y: 1, z: 0 })
      const d = len(to)
      want = norm({ x: to.x * (d > 2500 ? 1 : 0.15) + side.x, y: 0, z: to.z * (d > 2500 ? 1 : 0.15) + side.z })
    }
    // Fly it: the pilot moves the stick and the throttle, and the same physics and flight computer as the player's aircraft do the rest.
    const playerSpeed = len(p.velocity)
    const gap = len({ x: p.position.x - this.pos.x, y: p.position.y - this.pos.y, z: p.position.z - this.pos.z })
    // Faster than the player when far behind (so it can close), a little slower when close (so it can turn with them).
    const factor = Math.max(0.95, Math.min(1.15, 0.95 + (gap - 800) / 3500))
    const wantSpeed = (hunting ? Math.max(AI_MIN_SPEED, Math.min(Math.max(AI_MAX_SPEED, playerSpeed * 1.15), playerSpeed * factor)) : 190) * this.skill.speedScale
    if (!this.phys) this.startPhysics()
    const ph = this.phys!
    // The pilot looks ahead (3 and 6 seconds) so that a ridge in the way counts as ground below it.
    const look = (k: number) => this.opts.groundAt(this.pos.x + this.dir.x * this.speed * k, this.pos.z + this.dir.z * this.speed * k)
    const ground = Math.max(this.opts.groundAt(this.pos.x, this.pos.z), look(3), look(6))
    const cmd = this.pilot.command(ph.state, want, wantSpeed, ground, dt)
    const gloc = this.opts.gloc?.() ?? false
    if (!gloc) this.g = newGState()
    // Passed out, the stick is slack and the throttle stays where it was; coming round, little gets through.
    const k = controlAuthority(this.g)
    if (k >= 1) this.gThrottle = cmd.throttle
    const pitch = gloc && this.g.strain >= this.skill.gEase ? Math.min(cmd.pitch, EASED_PULL) : cmd.pitch
    ph.setControls({ pitch: pitch * k, roll: cmd.roll * k, yaw: cmd.yaw * k, throttle: this.gThrottle + (cmd.throttle - this.gThrottle) * k })
    const n = Math.max(1, Math.round(dt / ph.fixedDt))
    for (let i = 0; i < n; i++) ph.step()
    const st = ph.state
    if (gloc) stepG(this.g, st.gForce, dt, this.opts.rng)
    this.pos = { ...st.position }
    this.dir = forwardOf(st.orientation)
    this.speed = st.airspeed
    this.bank = st.bankDeg * DEG
    if (st.crashed) {
      // A terrain loss counts once, without inventing a hit.
      this.playerKills++
      this.score += SCORE_KILL
      this.aiHealth = 0
      this.aiDown = RESPAWN_DELAY_S
      this.missiles = this.missiles.filter((m) => m.target !== 'ai')
      events.push({ type: 'explosion', who: 'ai', at: { ...this.pos }, penalty: 0 })
      if (this.mode === 'duel') events.push(this.endMatch('player'))
      this.phys = null
      return events
    }

    // Shoot when the player is on the nose.
    if (hunting && this.playerGrace <= 0 && this.aiCooldown <= 0 && this.g.phase !== 'out') {
      const to = { x: p.position.x - this.pos.x, y: p.position.y - this.pos.y, z: p.position.z - this.pos.z }
      const dist = len(to)
      if (dist >= GUN_MIN_RANGE_M && dist <= AI_RANGE_M && Math.acos(Math.max(-1, Math.min(1, dot(norm(to), this.dir)))) < this.skill.coneDeg * DEG) {
        this.aiCooldown = this.skill.fireInterval
        const chance = (AI_HIT_CHANCE_FAR + (AI_HIT_CHANCE_NEAR - AI_HIT_CHANCE_FAR) * (1 - dist / AI_RANGE_M)) * this.skill.hitScale
        if (this.opts.rng() < chance) events.push(...this.hitPlayer())
      }
    }
    return events
  }

  private hitPlayer(): SoloEvent[] {
    return this.damagePlayer(GUN_DAMAGE, 'gun')
  }

  /** Damage to the player's aircraft. At zero it blows up: the AI gets the kill and, with the pilot still aboard, the score drops. */
  private damagePlayer(amount: number, weapon: Weapon): SoloEvent[] {
    if (this.playerEjected || this.playerHealth <= 0) return []
    this.playerHealth = Math.max(0, this.playerHealth - amount * this.skill.damageScale)
    const killed = this.playerHealth <= 0.0001
    if (killed) this.playerHealth = 0
    const out: SoloEvent[] = [{ type: 'hit', by: 'ai', health: this.playerHealth, killed, weapon }]
    if (killed) {
      this.aiKills++
      const penalty = Math.min(this.score, SCORE_EXPLOSION_PENALTY)
      this.score -= penalty
      this.missiles = this.missiles.filter((m) => m.target !== 'player')
      out.push({ type: 'explosion', who: 'player', at: this.player ? { ...this.player.position } : { ...this.pos }, penalty })
      // Either mode: being shot down ends the battle.
      out.push(this.endMatch('ai'))
    }
    return out
  }

  /** Damage to the AI's aircraft. */
  private damageAi(amount: number, weapon: Weapon): SoloEvent[] {
    this.aiHealth = Math.max(0, this.aiHealth - amount)
    const killed = this.aiHealth === 0
    this.score += weapon === 'gun' ? SCORE_GUN_HIT : SCORE_MISSILE_HIT
    const out: SoloEvent[] = [{ type: 'hit', by: 'player', health: this.aiHealth, killed, weapon }]
    if (killed) {
      this.playerKills++
      this.score += SCORE_KILL
      this.aiDown = RESPAWN_DELAY_S
      this.missiles = this.missiles.filter((m) => m.target !== 'ai')
      out.push({ type: 'explosion', who: 'ai', at: { ...this.pos }, penalty: 0 })
      if (this.opts.repairOnKill && this.playerHealth > 0 && this.playerHealth < 100) {
        this.playerHealth = 100
        out.push({ type: 'repaired' })
      }
      // A duel ends at the first kill; in Multi-Fight the next bandit arrives shortly (see RESPAWN_DELAY_S).
      if (this.mode === 'duel') out.push(this.endMatch('player'))
    }
    return out
  }

  private endMatch(winner: 'player' | 'ai'): SoloEvent {
    this.winner = winner
    this.matchOverFor = 0
    this.missiles = []
    this.flares = []
    return { type: 'matchEnd', winner }
  }

  /** A burst from the player's guns (with the pause between bursts): hits the AI when it is inside the narrow cone along the nose and in range. */
  playerFire(): SoloEvent[] {
    if (this.playerCooldown > 0) return []
    this.playerCooldown = PLAYER_FIRE_INTERVAL_S
    return this.gunHits()
  }

  /** What a burst along the nose hits. */
  private gunHits(): SoloEvent[] {
    const p = this.player
    if (!p || this.winner || this.aiDown > 0 || !this.placed || p.crashed || this.playerHealth <= 0 || this.playerEjected) return []
    const f = forwardOf(p.orientation)
    const to = { x: this.pos.x - p.position.x, y: this.pos.y - p.position.y, z: this.pos.z - p.position.z }
    const along = dot(to, f)
    if (along < GUN_MIN_RANGE_M || along > GUN_RANGE_M) return []
    const perp = Math.hypot(to.x - f.x * along, to.y - f.y * along, to.z - f.z * along)
    if (perp > collisionRadius(this.opts.aircraft) * 0.7 + 4 + along * 0.012) return []
    return this.damageAi(GUN_DAMAGE, 'gun')
  }

  /** Award one loss even when the crashed pose repeats. */
  playerCrashed(): void {
    if (this.winner || this.playerEjected || this.playerHealth <= 0) return
    this.aiKills++
    this.endMatch('ai')
    this.playerHealth = 0
    this.missiles = this.missiles.filter((m) => m.target !== 'player')
  }

  /** Fire a missile. With a lock it homes on the AI; without one it flies straight and the seeker picks up whatever comes into view. A magazine and a pause between launches still apply. */
  fireMissile(): SoloEvent[] {
    const p = this.player
    if (!p || this.winner || p.crashed || this.playerHealth <= 0 || this.playerEjected) return []
    if (this.missileWait > 0) return [{ type: 'noLock', reason: `Missile not ready (${Math.ceil(this.missileWait)} s)` }]
    if (this.playerMissiles <= 0) return [{ type: 'noLock', reason: 'No missiles left' }]
    const guided = this.aiDown <= 0 && this.lock >= 1
    this.playerMissiles--
    this.missileWait = MISSILE_COOLDOWN_S
    const f = forwardOf(p.orientation)
    this.missiles.push({ id: this.nextId++, owner: 'player', pos: { ...p.position }, dir: f, speed: Math.max(len(p.velocity), 200), age: 0, target: guided ? 'ai' : null, offered: [] })
    return [{ type: 'launch', by: 'player' }]
  }

  /** Fire the guns, at will: a burst goes out whenever the pause allows, and hits only if the enemy is in the line of fire. */
  fireGuns(): SoloEvent[] {
    const p = this.player
    if (!p || this.winner || p.crashed || this.playerHealth <= 0 || this.playerEjected || this.playerCooldown > 0) return []
    this.playerCooldown = PLAYER_FIRE_INTERVAL_S
    return [{ type: 'gunFire' }, ...this.gunHits()]
  }

  /**
   * Release one flare. As many as you like, as fast as you press, until the magazine (15) is empty; then the reload runs (see
   * FLARE_RELOAD_S) and no flare can leave until it is done.
   */
  dropFlares(): SoloEvent[] {
    const p = this.player
    if (!p || this.winner || p.crashed || this.playerHealth <= 0 || this.playerEjected) return []
    if (this.flareWait > 0 || this.playerFlares <= 0 || this.flareGap > 0) return []
    this.playerFlares--
    this.flareGap = FLARE_GAP_S
    this.flareIdle = 0
    if (this.playerFlares === 0) this.flareWait = FLARE_RELOAD_S
    this.releaseFlares('player', p.position, p.velocity, 1, PLAYER_FLARE_DECOY_CHANCE)
    return [{ type: 'flare', by: 'player' }]
  }

  /** Leave the aircraft. It is lost, but the pilot is safe: no score is taken and the AI does not get a kill. */
  eject(): SoloEvent[] {
    const p = this.player
    if (!p || this.winner || p.onGround || p.crashed || this.playerHealth <= 0 || this.playerEjected) return []
    this.playerEjected = true
    this.missiles = this.missiles.filter((m) => m.target !== 'player')
    return [{ type: 'ejected' }]
  }

  private releaseFlares(owner: 'player' | 'ai', at: Vec3, vel: Vec3, count: number, decoyChance: number): void {
    const burst = this.nextId++
    for (let i = 0; i < count; i++) {
      const a = this.opts.rng() * Math.PI * 2
      this.flares.push({
        id: this.nextId++,
        burst,
        owner,
        pos: { ...at },
        vel: { x: vel.x * 0.9 + Math.sin(a) * 25, y: vel.y * 0.9 - 8 + (this.opts.rng() - 0.5) * 12, z: vel.z * 0.9 + Math.cos(a) * 25 },
        age: 0,
      })
    }
    // Missiles chasing the aircraft that dropped them get one chance per burst to go after a flare instead.
    for (const m of this.missiles) {
      const chasing = owner === 'player' ? m.target === 'player' : m.target === 'ai'
      if (!chasing || m.offered.includes(burst)) continue
      m.offered.push(burst)
      const d = len({ x: m.pos.x - at.x, y: m.pos.y - at.y, z: m.pos.z - at.z })
      if (d < FLARE_DECOY_RANGE_M && m.age > 0.3 && this.opts.rng() < decoyChance) {
        const flare = this.flares.find((f) => f.burst === burst)
        if (flare) m.target = { flare: flare.id }
      }
    }
  }

  /** The weapons in flight, the lock and the ammunition, for the screen. */
  view(): SoloView {
    return {
      missiles: this.missiles.map((m) => ({ id: m.id, owner: m.owner, displayAircraft: m.owner === 'ai' ? this.opts.aircraft : undefined, pos: m.pos, dir: m.dir, decoyed: m.target !== null && typeof m.target === 'object', guided: m.target !== null })),
      flares: this.flares.map((f) => ({ id: f.id, pos: f.pos, age: f.age })),
      lock: this.lock,
      tracked: this.aiLock,
      inbound: this.missiles.some((m) => m.target === 'player'),
      missiles_left: this.playerMissiles,
      flares_left: this.playerFlares,
      missileWait: this.missileWait,
      flareWait: this.flareWait,
      score: this.score,
    }
  }

  /** The target's position and velocity, for a missile that follows it. */
  private targetOf(m: Missile): { pos: Vec3; vel: Vec3 } | null {
    if (m.target === null) return null
    if (m.target === 'ai') return this.aiDown > 0 || !this.placed ? null : { pos: this.pos, vel: { x: this.dir.x * this.speed, y: this.dir.y * this.speed, z: this.dir.z * this.speed } }
    if (m.target === 'player') return this.player && !this.playerEjected && this.playerHealth > 0 ? { pos: this.player.position, vel: this.player.velocity } : null
    const id = m.target.flare
    const f = this.flares.find((x) => x.id === id)
    return f ? { pos: f.pos, vel: f.vel } : null
  }

  /** Cooldowns and ammunition, the lock, the missiles and flares in flight, and what the AI does with its own weapons. */
  private updateWeapons(dt: number, p: PlayerPose, events: SoloEvent[]): void {
    this.missileWait = Math.max(0, this.missileWait - dt)
    // The player's flares: no pause between them; an empty magazine refills when its reload is done.
    this.flareGap = Math.max(0, this.flareGap - dt)
    if (this.flareWait > 0) {
      this.flareWait = Math.max(0, this.flareWait - dt)
      if (this.flareWait === 0) this.playerFlares = FLARE_MAGAZINE
    } else if (this.playerFlares > 0 && this.playerFlares < FLARE_MAGAZINE) {
      // Some are left: a couple of seconds after the last one goes, the magazine is full again (no waiting for it to run dry).
      this.flareIdle += dt
      if (this.flareIdle >= FLARE_TOPUP_S) {
        this.playerFlares = FLARE_MAGAZINE
        this.flareIdle = 0
      }
    }
    this.aiMissileWait = Math.max(0, this.aiMissileWait - dt)
    this.aiFlareWait = Math.max(0, this.aiFlareWait - dt)
    // Ammunition comes back slowly, one at a time.
    const regen = (have: number, max: number, timer: number, every: number): [number, number] => {
      if (have >= max) return [have, 0]
      timer += dt
      return timer >= every ? [have + 1, 0] : [have, timer]
    }
    ;[this.playerMissiles, this.playerMissileRegen] = regen(this.playerMissiles, MISSILE_MAGAZINE, this.playerMissileRegen, MISSILE_REGEN_S)
    ;[this.aiMissiles, this.aiMissileRegen] = regen(this.aiMissiles, this.skill.missiles, this.aiMissileRegen, 45)
    ;[this.aiFlares, this.aiFlareRegen] = regen(this.aiFlares, this.skill.flares, this.aiFlareRegen, 10)

    // Lock: how long the AI has been on the player's nose.
    const aiUp = this.lockPause <= 0 && this.placed && this.aiDown <= 0 && !this.winner && this.phase === 'air'
    const f = forwardOf(p.orientation)
    const toAi = { x: this.pos.x - p.position.x, y: this.pos.y - p.position.y, z: this.pos.z - p.position.z }
    const dAi = len(toAi)
    const inCone = aiUp && this.airborne(p) && !this.playerEjected && dAi >= LOCK_MIN_RANGE_M && dAi <= LOCK_MAX_RANGE_M && Math.acos(Math.max(-1, Math.min(1, dot(norm(toAi), f)))) < LOCK_CONE_DEG * DEG
    this.lock = inCone ? Math.min(1, this.lock + dt / LOCK_TIME_S) : Math.max(0, this.lock - dt * 2)

    // The AI's lock on the player, and its launch.
    const hunting = aiUp && this.airborne(p) && this.playerHealth > 0 && !this.playerEjected
    const toPlayer = { x: -toAi.x, y: -toAi.y, z: -toAi.z }
    const aiOnNose = hunting && len(toPlayer) >= 1200 && len(toPlayer) <= LOCK_MAX_RANGE_M && Math.acos(Math.max(-1, Math.min(1, dot(norm(toPlayer), this.dir)))) < LOCK_CONE_DEG * DEG
    this.aiLock = aiOnNose && this.playerGrace <= 0 ? Math.min(1, this.aiLock + dt / this.skill.lockTime) : Math.max(0, this.aiLock - dt * 2)
    if (this.aiLock >= 1 && this.aiMissiles > 0 && this.aiMissileWait <= 0 && this.g.phase !== 'out') {
      this.aiMissiles--
      this.aiMissileWait = this.skill.missileWait
      this.aiLock = 0
      this.missiles.push({ id: this.nextId++, owner: 'ai', pos: { ...this.pos }, dir: { ...this.dir }, speed: Math.max(this.speed, 200), age: 0, target: 'player', offered: [] })
      events.push({ type: 'launch', by: 'ai' }, { type: 'inbound' })
    }

    // The AI sees a missile coming at it, thinks about it for a moment, then drops flares (from a small magazine, with a pause).
    const comingAtAi = this.missiles.some((m) => m.target === 'ai' && len({ x: m.pos.x - this.pos.x, y: m.pos.y - this.pos.y, z: m.pos.z - this.pos.z }) < FLARE_DECOY_RANGE_M)
    this.aiReact = comingAtAi ? this.aiReact + dt : 0
    if (aiUp && this.g.phase !== 'out' && this.aiReact >= this.skill.reaction && this.aiFlares > 0 && this.aiFlareWait <= 0) {
      this.aiFlares--
      this.aiFlareWait = AI_FLARE_COOLDOWN_S
      this.releaseFlares('ai', this.pos, { x: this.dir.x * this.speed, y: this.dir.y * this.speed, z: this.dir.z * this.speed }, AI_FLARES_PER_BURST, FLARE_DECOY_CHANCE)
      events.push({ type: 'flare', by: 'ai' })
    }

    // Flares fall and burn out.
    for (const fl of this.flares) {
      fl.age += dt
      fl.vel.y -= 9.8 * dt
      fl.vel.x *= 1 - 0.4 * dt
      fl.vel.z *= 1 - 0.4 * dt
      fl.pos = { x: fl.pos.x + fl.vel.x * dt, y: fl.pos.y + fl.vel.y * dt, z: fl.pos.z + fl.vel.z * dt }
    }
    this.flares = this.flares.filter((fl) => fl.age < FLARE_LIFE_S)

    // Missiles: steer at the target, burn out, and explode close to it, on the ground or when their time is up.
    const kept: Missile[] = []
    for (const m of this.missiles) {
      m.age += dt
      // Fired without a lock: fly straight until the seeker sees the AI inside its cone.
      if (m.target === null && m.age > SEEKER_ARM_S && this.aiDown <= 0 && this.placed) {
        const toAiM = { x: this.pos.x - m.pos.x, y: this.pos.y - m.pos.y, z: this.pos.z - m.pos.z }
        const d = len(toAiM)
        if (d < SEEKER_RANGE_M && Math.acos(Math.max(-1, Math.min(1, dot(norm(toAiM), m.dir)))) < SEEKER_CONE_DEG * DEG) m.target = 'ai'
      }
      const t = this.targetOf(m)
      const unguided = m.target === null
      const dead = m.age > MISSILE_LIFE_S || m.pos.y < this.opts.groundAt(m.pos.x, m.pos.z) + 3
      const gone = dead || (!unguided && !t)
      if (gone) {
        events.push({ type: 'missileMiss', by: m.owner })
        continue
      }
      if (unguided) {
        m.speed = m.age < 1.5 ? m.speed + (MISSILE_SPEED - m.speed) * Math.min(1, dt * 2.5) : m.age < MISSILE_BURN_S ? MISSILE_SPEED : Math.max(180, m.speed - 70 * dt)
        m.pos = { x: m.pos.x + m.dir.x * m.speed * dt, y: m.pos.y + m.dir.y * m.speed * dt, z: m.pos.z + m.dir.z * m.speed * dt }
        kept.push(m)
        continue
      }
      if (!t) continue
      m.speed = m.age < 1.5 ? m.speed + (MISSILE_SPEED - m.speed) * Math.min(1, dt * 2.5) : m.age < MISSILE_BURN_S ? MISSILE_SPEED : Math.max(180, m.speed - 70 * dt)
      const lead = Math.min(0.6, len({ x: t.pos.x - m.pos.x, y: t.pos.y - m.pos.y, z: t.pos.z - m.pos.z }) / Math.max(m.speed, 1))
      const aim = norm({ x: t.pos.x + t.vel.x * lead - m.pos.x, y: t.pos.y + t.vel.y * lead - m.pos.y, z: t.pos.z + t.vel.z * lead - m.pos.z })
      const angle = Math.acos(Math.max(-1, Math.min(1, dot(m.dir, aim))))
      const turn = Math.min(angle, MISSILE_TURN_RATE * (m.speed < 250 ? 0.6 : 1) * dt)
      if (angle > 1e-4) {
        const k = turn / angle
        const sn = Math.sin(angle)
        const a = Math.sin((1 - k) * angle) / sn
        const b = Math.sin(k * angle) / sn
        m.dir = norm({ x: m.dir.x * a + aim.x * b, y: m.dir.y * a + aim.y * b, z: m.dir.z * a + aim.z * b })
      }
      m.pos = { x: m.pos.x + m.dir.x * m.speed * dt, y: m.pos.y + m.dir.y * m.speed * dt, z: m.pos.z + m.dir.z * m.speed * dt }
      const miss = len({ x: t.pos.x - m.pos.x, y: t.pos.y - m.pos.y, z: t.pos.z - m.pos.z })
      if (miss < MISSILE_FUSE_M) {
        if (typeof m.target === 'object' && m.target !== null) events.push({ type: 'missileMiss', by: m.owner })
        else if (m.target === 'ai') events.push(...this.damageAi(MISSILE_DAMAGE, 'missile'))
        else events.push(...this.damagePlayer(MISSILE_DAMAGE, 'missile'))
        continue
      }
      kept.push(m)
    }
    this.missiles = kept
  }
}

/** Options for a squadron: the single-bandit options, how many bandits and which aircraft each flies. */
export interface SquadOptions extends Omit<SoloOptions, 'aircraft' | 'mode' | 'slot'> {
  count: number
  aircraft: AircraftId[]
}

/**
 * A battle against several bandits at once: the pilot chooses how many (SQUAD_MIN to SQUAD_MAX). Each bandit is its own one-bandit
 * duel game, all of them against the one player, and this class is what makes them one battle: the player has one aircraft with one
 * health bar and one magazine of missiles and flares, and the battle ends when every bandit is down (a win) or the player is (a loss).
 * With `repairOnKill` the aircraft is repaired in full after every kill, on any difficulty.
 */
export class SoloSquad implements SoloGame {
  playerHealth = 100
  winner: 'player' | 'ai' | null = null
  private crashed = false
  private readonly fights: SoloDogfight[]

  constructor(private readonly opts: SquadOptions) {
    const n = Math.max(SQUAD_MIN, Math.min(SQUAD_MAX, Math.round(opts.count)))
    this.fights = Array.from({ length: n }, (_, i) => {
      const { count: _count, aircraft, ...rest } = opts
      void _count
      return new SoloDogfight({ ...rest, aircraft: aircraft[i % aircraft.length], mode: 'duel', repairOnKill: false, autoRestart: false, slot: i })
    })
  }

  get mode(): SoloMode {
    return 'squad'
  }
  get difficulty(): Difficulty {
    return this.opts.difficulty ?? 'normal'
  }
  get count(): number {
    return this.fights.length
  }
  get playerKills(): number {
    return this.fights.reduce((a, f) => a + f.playerKills, 0)
  }
  get aiKills(): number {
    return this.fights.reduce((a, f) => a + f.aiKills, 0)
  }
  get score(): number {
    return this.fights.reduce((a, f) => a + f.score, 0)
  }
  /** The health of the nearest-to-dead bandit still flying (the single bar of the single-bandit HUD). */
  get aiHealth(): number {
    const live = this.fights.filter((f) => f.aiAlive && !f.winner)
    return live.length ? Math.min(...live.map((f) => f.aiHealth)) : 0
  }

  setPlayer(p: PlayerPose): void {
    for (const f of this.fights) f.setPlayer(p)
  }

  respawnPlayer(): void {
    this.playerHealth = 100
    this.crashed = false
    for (const f of this.fights) f.respawnPlayer()
  }

  aiPose(): PoseData {
    return this.fights[0].aiPose()
  }

  bandits(): BanditView[] {
    return this.fights.map((f) => f.bandits()[0])
  }

  /** One battle's events from many games: the per-bandit "match over" and "new bandit" are not the battle's; one gun-fire sound is enough. */
  private merge(batches: SoloEvent[][]): SoloEvent[] {
    const out: SoloEvent[] = []
    let gun = false
    let flare = false
    for (const e of batches.flat()) {
      if (e.type === 'matchEnd' || e.type === 'newMatch' || e.type === 'banditSpawn' || e.type === 'repaired') continue
      if (e.type === 'gunFire') {
        if (gun) continue
        gun = true
      }
      if (e.type === 'flare' && e.by === 'player') {
        if (flare) continue
        flare = true
      }
      out.push(e)
    }
    return out
  }

  /**
   * After any call: the player's one health bar takes what every game took off it, a kill repairs it when asked, and the battle ends when
   * the player is down or the last bandit is.
   */
  private settle(before: number, events: SoloEvent[]): SoloEvent[] {
    let h = before - this.fights.reduce((a, f) => a + (before - f.playerHealth), 0)
    h = Math.max(0, Math.min(100, h))
    const killed = events.some((e) => e.type === 'hit' && e.by === 'player' && e.killed)
    const out = [...events]
    if (killed && this.opts.repairOnKill && h > 0 && h < 100) {
      h = 100
      out.push({ type: 'repaired' })
    }
    this.playerHealth = h
    for (const f of this.fights) f.playerHealth = h
    // Worn down by several bandits at once, with nobody's own shot the last one: the nearest one gets the credit.
    if (h <= 0 && !this.winner && !this.crashed && !this.playerEjected && !this.fights.some((f) => f.winner === 'ai')) {
      for (const f of this.fights) f.playerHealth = 1
      out.push(...this.merge([this.fights[0].finishPlayer()]))
      for (const f of this.fights) f.playerHealth = 0
    }
    if (!this.winner) {
      if (this.fights.some((f) => f.winner === 'ai') || (h <= 0 && this.fights.some((f) => f.aiKills > 0))) {
        this.winner = 'ai'
        out.push({ type: 'matchEnd', winner: 'ai' })
      } else if (this.fights.every((f) => f.winner === 'player')) {
        this.winner = 'player'
        out.push({ type: 'matchEnd', winner: 'player' })
      }
    }
    return out
  }

  step(dt: number): SoloEvent[] {
    const before = this.playerHealth
    for (const f of this.fights) f.playerHealth = before
    return this.settle(before, this.merge(this.fights.map((f) => f.step(dt))))
  }

  fireGuns(): SoloEvent[] {
    const before = this.playerHealth
    return this.settle(before, this.merge(this.fights.map((f) => f.fireGuns())))
  }

  /** The missile goes after the bandit the pilot has the best lock on (else the first one still flying); the others' magazines follow. */
  fireMissile(): SoloEvent[] {
    const before = this.playerHealth
    let best = this.fights[0]
    let bestLock = -1
    for (const f of this.fights) {
      const { lock, live } = f.lockOn
      if (live && lock > bestLock) {
        best = f
        bestLock = lock
      }
    }
    const events = best.fireMissile()
    for (const f of this.fights) if (f !== best) f.syncWeaponsFrom(best)
    return this.settle(before, this.merge([events]))
  }

  dropFlares(): SoloEvent[] {
    const before = this.playerHealth
    const lead = this.fights.find((f) => !f.winner) ?? this.fights[0]
    const events = this.merge(this.fights.map((f) => f.dropFlares()))
    for (const f of this.fights) if (f !== lead) f.syncWeaponsFrom(lead)
    return this.settle(before, events)
  }

  eject(): SoloEvent[] {
    const before = this.playerHealth
    return this.settle(before, this.merge(this.fights.map((f) => f.eject())))
  }

  playerCrashed(): void {
    if (this.winner || this.playerEjected || this.crashed) return
    this.fights.find((f) => !f.winner)?.playerCrashed()
    this.winner = 'ai'
    this.crashed = true
    this.playerHealth = 0
  }

  get playerEjected(): boolean {
    return this.fights[0].playerEjected
  }

  /** The battle's weapons in the air: every bandit's missiles (their ids kept apart), the player's flares. */
  view(): SoloView {
    const views = this.fights.map((f) => f.view())
    const lead = views[0]
    return {
      missiles: views.flatMap((v, i) => v.missiles.map((m) => ({ ...m, id: m.id + i * 1_000_000 }))),
      flares: lead.flares,
      lock: Math.max(...views.map((v) => v.lock)),
      tracked: Math.max(...views.map((v) => v.tracked)),
      inbound: views.some((v) => v.inbound),
      missiles_left: lead.missiles_left,
      flares_left: lead.flares_left,
      missileWait: lead.missileWait,
      flareWait: lead.flareWait,
      score: this.score,
    }
  }
}
