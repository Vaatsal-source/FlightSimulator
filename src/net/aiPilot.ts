/**
 * The AI's hands. It flies the same aircraft physics and fly-by-wire flight computer as the player, so it turns, climbs and loses speed
 * exactly as the player's aircraft would; all this does is move the stick and the throttle, the way a pilot chasing a target would:
 *
 *   roll until the lift vector (the top of the aircraft) points at the target, then pull towards it; keep the speed up; stay clear of
 *   the ground; and fly a wide circle when there is nothing to chase.
 *
 * Skill only changes how well the pilot does that (how hard it dares pull, how quickly it reacts, how steady its aim is), never what the
 * aircraft is able to do. Pure: it reads the aircraft state and returns stick and throttle.
 */

import { rotateVecInverse } from '../simulation/math'
import type { AircraftState, Vec3 } from '../simulation/types'

const DEG = Math.PI / 180

/** How good the pilot is. */
export interface PilotSkill {
  /** The most stick it will use to pull (0..1): a timid pilot never pulls hard. */
  maxPull: number
  /** How firmly it rolls (0..1). */
  rollGain: number
  /** Reaction time (s): its commands follow its decisions with this lag. */
  lag: number
  /** How far off its aim wanders (rad, random walk): a steady hand has little. */
  aimError: number
}

export interface PilotCommand {
  pitch: number
  roll: number
  yaw: number
  throttle: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export class AiPilot {
  private out: PilotCommand = { pitch: 0, roll: 0, yaw: 0, throttle: 1 }
  private wander = { x: 0, y: 0 }

  constructor(
    private readonly skill: PilotSkill,
    private readonly rng: () => number,
  ) {}

  /**
   * One decision. `goal` is the direction to fly (a unit vector in the world), `speed` is the airspeed wanted (m/s), and `ground` is
   * the height of the ground below (m).
   * `floor` is how low it lets itself get before it pulls up (m); a ground attack run goes lower.
   */
  command(s: AircraftState, goal: Vec3, speed: number, ground: number, dt: number, floor = 450): PilotCommand {
    // A steady hand wanders a little; a poor one more.
    const k = Math.min(1, dt * 1.5)
    this.wander.x += (this.rng() - 0.5) * this.skill.aimError * 4 * k - this.wander.x * k
    this.wander.y += (this.rng() - 0.5) * this.skill.aimError * 4 * k - this.wander.y * k
    let want = { x: goal.x, y: goal.y, z: goal.z }

    // Stay clear of the ground: low and heading down means pull up, level the wings and climb away.
    const agl = s.position.y - ground
    const sink = -s.velocity.y
    const margin = floor + Math.max(0, sink) * 4
    if (agl < margin) {
      const climb = clamp((margin - agl) / margin, 0.25, 1)
      const hx = s.velocity.x
      const hz = s.velocity.z
      const hn = Math.hypot(hx, hz) || 1
      want = { x: (hx / hn) * (1 - climb * 0.6), y: 0.35 + climb * 0.65, z: (hz / hn) * (1 - climb * 0.6) }
    }
    // Too slow to fight: unload and let the speed build.
    const slow = s.airspeed < speed * 0.7
    if (slow && agl > margin) want = { x: want.x, y: Math.min(want.y, -0.12), z: want.z }
    const wl = Math.hypot(want.x, want.y, want.z) || 1
    want = { x: want.x / wl, y: want.y / wl, z: want.z / wl }

    const d = rotateVecInverse(s.orientation, want, { x: 0, y: 0, z: 0 })
    // Aim wander, in the aircraft's own axes.
    d.x += this.wander.x
    d.y += this.wander.y
    const ang = Math.acos(clamp(-d.z / (Math.hypot(d.x, d.y, d.z) || 1), -1, 1))
    // Roll: where the target is, round the nose, measured from the top of the aircraft (0 = straight above, +/-pi = straight below).
    const rollErr = Math.hypot(d.x, d.y) < 1e-4 ? 0 : Math.atan2(d.x, d.y)
    const rollWant = clamp(rollErr * 2.4, -1, 1) * this.skill.rollGain
    // Pull when the top of the aircraft points at the target; the further off, the harder, up to the pilot's limit.
    const lined = Math.max(0, Math.cos(rollErr))
    const pullWant = clamp(ang / (22 * DEG), 0, 1) * lined * this.skill.maxPull
    // A target close to the nose needs only a touch, either way (nose up or down).
    const trim = ang < 2 * DEG ? clamp(d.y * 6, -0.2, 0.2) : 0

    const target: PilotCommand = {
      pitch: clamp(pullWant + trim, -0.4, 1),
      roll: rollWant,
      yaw: 0,
      throttle: clamp(0.55 + (speed - s.airspeed) * 0.025, 0.35, 1),
    }
    // Commands follow decisions with a lag (reaction time).
    const f = this.skill.lag <= 0 ? 1 : Math.min(1, dt / this.skill.lag)
    this.out = {
      pitch: this.out.pitch + (target.pitch - this.out.pitch) * f,
      roll: this.out.roll + (target.roll - this.out.roll) * f,
      yaw: 0,
      throttle: this.out.throttle + (target.throttle - this.out.throttle) * Math.min(1, dt * 2),
    }
    return { ...this.out }
  }
}
