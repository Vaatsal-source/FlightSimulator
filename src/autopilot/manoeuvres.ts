/**
 * Fighter manoeuvres flown by the computer through the fly-by-wire stick: each one is a small state machine that watches the aircraft's
 * attitude and rates and sets the stick (and throttle) until the figure is done, then lets go. The pilot's own stick cancels it.
 *
 *   aileronRoll  one full roll, nose held on the horizon
 *   barrelRoll   one roll round a climbing arc
 *   loop         a full vertical circle
 *   immelmann    half loop, then roll upright: climb and reverse direction
 *   splitS       roll inverted, then pull through half a loop: dive and reverse direction
 *   breakTurn    a maximum-g 180-degree turn
 */

import type { AircraftId } from '../config/aircraftCatalog'
import type { AircraftState, ControlInputs, Vec3 } from '../simulation/types'
import { rotateVec } from '../simulation/math'

export type ManoeuvreId = 'aileronRoll' | 'barrelRoll' | 'loop' | 'immelmann' | 'splitS' | 'breakTurn'

export interface ManoeuvreInfo {
  id: ManoeuvreId
  name: string
  blurb: string
  /** Minimum airspeed to start (m/s) and height above the ground (m). */
  minSpeed: number
  minAgl: number
}

export const MANOEUVRES: readonly ManoeuvreInfo[] = [
  { id: 'aileronRoll', name: 'Aileron roll', blurb: 'One full roll, nose on the horizon', minSpeed: 110, minAgl: 400 },
  { id: 'barrelRoll', name: 'Barrel roll', blurb: 'A roll round a climbing arc', minSpeed: 150, minAgl: 800 },
  { id: 'loop', name: 'Loop', blurb: 'A full vertical circle', minSpeed: 190, minAgl: 1500 },
  { id: 'immelmann', name: 'Immelmann', blurb: 'Half loop and roll upright: climb and reverse', minSpeed: 190, minAgl: 1500 },
  { id: 'splitS', name: 'Split-S', blurb: 'Roll inverted and pull down: dive and reverse', minSpeed: 150, minAgl: 2200 },
  { id: 'breakTurn', name: 'Break turn', blurb: 'A maximum-g 180-degree turn', minSpeed: 150, minAgl: 800 },
]

export const getManoeuvre = (id: ManoeuvreId): ManoeuvreInfo => MANOEUVRES.find((m) => m.id === id)!

export interface ManoeuvreView {
  id: ManoeuvreId
  name: string
  /** 0..1 */
  progress: number
}

const DEG = Math.PI / 180
const TAU = Math.PI * 2
const NEG_Z: Vec3 = { x: 0, y: 0, z: -1 }
const UNIT_X: Vec3 = { x: 1, y: 0, z: 0 }
const UNIT_Y: Vec3 = { x: 0, y: 1, z: 0 }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Stick movement by the pilot that takes the figure back. */
const PILOT_CANCEL = 0.35

/** Draggy, low-thrust-to-weight types need more speed to carry a figure through. */
const ENERGY_FACTOR: Partial<Record<AircraftId, number>> = { mig23: 1.3 }

export const minSpeedFor = (info: ManoeuvreInfo, aircraft: AircraftId): number => info.minSpeed * (ENERGY_FACTOR[aircraft] ?? 1)

export class ManoeuvreDirector {
  constructor(private readonly aircraft: AircraftId = 'f22') {}

  private id: ManoeuvreId | null = null
  private phase = 0
  /** Radians turned about the pitch axis and the roll axis since the figure began. */
  private pitchTurned = 0
  private rollTurned = 0
  private headingTurned = 0
  private lastHeading = 0
  private throttle = 1
  private dived = false
  view: ManoeuvreView | null = null
  /** Why the last figure ended early, or null. */
  note: string | null = null

  get active(): boolean {
    return this.id !== null
  }

  /** Why it cannot start now, or null (and it starts). */
  engage(id: ManoeuvreId, s: AircraftState): string | null {
    const info = getManoeuvre(id)
    if (s.onGround || s.crashed) return 'Manoeuvres need you airborne'
    if (s.heightAboveGround < info.minAgl) return `${info.name}: climb to ${Math.round(info.minAgl)} m above the ground first`
    const need = minSpeedFor(info, this.aircraft)
    if (s.airspeed < need) return `${info.name}: needs ${Math.round(need * 1.944)} kt, you have ${Math.round(s.airspeed * 1.944)} kt`
    this.id = id
    this.phase = 0
    this.pitchTurned = 0
    this.rollTurned = 0
    this.headingTurned = 0
    this.lastHeading = s.headingDeg
    this.throttle = 1
    this.dived = false
    this.note = null
    this.view = { id, name: info.name, progress: 0 }
    return null
  }

  cancel(note: string | null = null): void {
    this.id = null
    this.view = null
    this.note = note
  }

  /** Sets the stick and throttle for this step. Returns true on the step the figure ends. */
  update(s: AircraftState, c: ControlInputs, dt: number): boolean {
    const id = this.id
    if (!id) return false
    const info = getManoeuvre(id)
    if (s.crashed || s.onGround) return this.end('Manoeuvre ended')
    if (Math.abs(c.pitch) > PILOT_CANCEL || Math.abs(c.roll) > PILOT_CANCEL) return this.end('Manoeuvre cancelled: stick moved')
    if (s.heightAboveGround < 250) return this.end('Manoeuvre aborted: too low')
    if (s.airspeed < minSpeedFor(info, this.aircraft) * 0.45) return this.end('Manoeuvre aborted: too slow')

    const w = s.angularVelocity
    const P = -w.z
    const Q = w.x
    this.pitchTurned += Q * dt
    this.rollTurned += P * dt
    const dh = ((((s.headingDeg - this.lastHeading) % 360) + 540) % 360) - 180
    this.headingTurned += dh
    this.lastHeading = s.headingDeg

    const right = rotateVec(s.orientation, UNIT_X, { x: 0, y: 0, z: 0 })
    const fwd = rotateVec(s.orientation, NEG_Z, { x: 0, y: 0, z: 0 })
    const upV = rotateVec(s.orientation, UNIT_Y, { x: 0, y: 0, z: 0 })
    // Right wing high: roll right levels the wings when upright, left when inverted (no authority at the vertical, so nothing is asked there).
    const wingsLevel = Math.abs(upV.y) < 0.2 ? 0 : clamp(1.2 * right.y * Math.sign(upV.y), -0.5, 0.5)
    const out = { pitch: 0, roll: 0, yaw: 0 }
    let done = false
    let progress = 0

    switch (id) {
      case 'aileronRoll': {
        progress = this.rollTurned / TAU
        out.roll = 1
        out.pitch = 0.05
        done = this.rollTurned >= TAU - 0.35
        break
      }
      case 'barrelRoll': {
        progress = this.rollTurned / TAU
        out.roll = 1
        out.pitch = 0.4
        done = this.rollTurned >= TAU - 0.4
        break
      }
      case 'loop': {
        progress = this.pitchTurned / TAU
        out.pitch = 0.75
        out.roll = wingsLevel
        done = this.pitchTurned >= TAU - 0.45
        break
      }
      case 'immelmann': {
        if (this.phase === 0) {
          progress = (this.pitchTurned / Math.PI) * 0.7
          out.pitch = 0.75
          out.roll = wingsLevel
          if (this.pitchTurned >= Math.PI - 0.25) this.phase = 1
        } else {
          progress = 0.7 + (Math.min(Math.PI, this.rollTurned) / Math.PI) * 0.3
          out.roll = 1
          out.pitch = -0.1
          const up = upV
          done = up.y > 0.85 && Math.abs(this.rollTurned) > Math.PI / 2
        }
        break
      }
      case 'splitS': {
        if (this.phase === 0) {
          progress = (Math.min(Math.PI, Math.abs(this.rollTurned)) / Math.PI) * 0.3
          out.roll = 1
          const up = upV
          if (up.y < -0.9) {
            this.phase = 1
            this.pitchTurned = 0
          }
        } else {
          progress = 0.3 + (this.pitchTurned / Math.PI) * 0.7
          out.pitch = 0.8
          out.roll = wingsLevel
          this.throttle = 0.5
          if (fwd.y < -0.6) this.dived = true
          done = this.pitchTurned >= Math.PI - 0.3 || (this.dived && fwd.y > -0.05)
        }
        break
      }
      case 'breakTurn': {
        const phi = Math.atan2(-right.y, upV.y)
        progress = Math.min(1, Math.abs(this.headingTurned) / 180)
        if (this.phase === 0) {
          const dir = Math.sign(this.headingTurned) || 1
          // Roll into the turn the way the first bank takes it (right unless banked left).
          const target = (phi < -0.2 ? -1 : 1) * 80 * DEG * dir * (dir < 0 ? -1 : 1)
          out.roll = clamp(2.5 * (target - phi), -1, 1)
          out.pitch = Math.abs(phi) > 55 * DEG ? 1 : 0
          if (Math.abs(this.headingTurned) >= 160) this.phase = 1
        } else {
          out.roll = clamp(2.5 * (0 - phi), -1, 1)
          out.pitch = Math.abs(phi) > 40 * DEG ? 0.7 : 0
          done = Math.abs(phi) < 8 * DEG
        }
        break
      }
    }

    c.pitch = clamp(out.pitch, -1, 1)
    c.roll = clamp(out.roll, -1, 1)
    c.yaw = out.yaw
    c.throttle = this.throttle
    if (this.view) this.view = { ...this.view, progress: clamp(progress, 0, 1) }
    if (done) return this.end(null)
    return false
  }

  private end(note: string | null): boolean {
    this.id = null
    this.view = null
    this.note = note
    return true
  }
}
