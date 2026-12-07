/**
 * Auto take-off: from a standstill (or a rolling start) on a runway, line up on the centreline and take off by itself.
 *
 *   roll    full throttle, flaps for take-off, steer on the centreline (nose wheel / rudder) until the rotate speed;
 *   rotate  the nose comes up to the type's take-off pitch, then the aircraft lifts off;
 *   climb   holds the climb pitch, raises the gear once it is climbing, and at 150 m (about 500 ft) retracts the flaps and hands over to
 *           the autopilot and autothrust (heading = the runway's, a climb to the target altitude at a climb speed).
 *
 * Needs the engine running, a runway ahead with enough length, and an aircraft that can use it (not a glider, not a ship's deck).
 * The pilot's stick or throttle cancels it. It uses `techniqueFor` for the rotate speed and the pitch targets, the same numbers the coach uses.
 */

import { getAircraft, isFighter, runwayNeeded, type AircraftId } from '../config/aircraftCatalog'
import { AIRPORTS } from '../config/airports'
import { guidanceTo, runwayEnds, type RunwayEnd } from '../game/airportGeometry'
import { techniqueFor, type Technique } from '../game/technique'
import type { AircraftState, ControlInputs } from '../simulation/types'

const DEG = Math.PI / 180

/** Steering on the roll: nose wheel per degree of heading error, damping on the yaw rate, and the offset-to-heading gain (deg per m, capped). */
const STEER = 0.07
const STEER_DAMP = 0.09
const CENTRE_GAIN = 0.02
const CENTRE_MAX_DEG = 6
/** Pitch loop: stick per degree of pitch error and per deg/s of pitch rate. */
const PITCH_P = 0.07
const PITCH_D = 0.03
/** Height (m) it is climbing at when the gear comes up, and when it retracts the flaps and hands over. */
const GEAR_UP_HEIGHT = 12
const HANDOVER_HEIGHT = 150
/** Height above the field the autopilot climbs to by default (m) when the pilot has not dialled an altitude. */
export const DEFAULT_CLIMB_ALTITUDE = 1500

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180

export type TakeoffEvent = 'airborne' | 'handover'

export interface TakeoffView {
  runway: string
  phase: 'roll' | 'rotate' | 'climb'
}

/** What it hands to the autopilot at 500 ft. */
export interface TakeoffHandover {
  headingDeg: number
  speed: number
  altitude: number
}

export class AutoTakeoff {
  private readonly technique: Technique
  private readonly id: AircraftId
  private readonly engines: boolean
  private end: RunwayEnd | null = null
  private phase: 'roll' | 'rotate' | 'climb' = 'roll'
  private altitudeTarget = 0
  view: TakeoffView | null = null
  handover: TakeoffHandover = { headingDeg: 0, speed: 0, altitude: 0 }

  constructor(aircraftId: AircraftId) {
    this.id = aircraftId
    this.technique = techniqueFor(aircraftId)
    this.engines = !getAircraft(aircraftId).glider
  }

  get active(): boolean {
    return this.end !== null
  }

  /** The runway end the aircraft stands on, pointing the way it faces, with room ahead; null with the reason when there is none. */
  private find(s: AircraftState): { end: RunwayEnd } | { why: string } {
    const ac = getAircraft(this.id)
    let best: { end: RunwayEnd; score: number } | null = null
    let tooShort = false
    for (const a of AIRPORTS) {
      if (Math.hypot(a.center.x - s.position.x, a.center.z - s.position.z) > 6000) continue
      for (const end of runwayEnds(a)) {
        const g = guidanceTo(end, s.position.x, s.position.y, s.position.z)
        const onIt = Math.abs(g.lateral) < end.runway.def.width / 2 + 4 && g.distance < 60 && -g.distance < end.runway.def.length
        if (!onIt || Math.abs(wrap180(s.headingDeg - end.headingDeg)) > 30) continue
        const ahead = end.runway.def.length + g.distance
        if (ahead < runwayNeeded(ac, a.class) * 0.85) {
          tooShort = true
          continue
        }
        const score = Math.abs(g.lateral) + Math.abs(wrap180(s.headingDeg - end.headingDeg))
        if (!best || score < best.score) best = { end, score }
      }
    }
    if (best) return { end: best.end }
    return { why: tooShort ? 'Auto take-off: not enough runway ahead for this aircraft' : 'Auto take-off: line up on a runway first (it takes off the way you are pointing)' }
  }

  /** Start; returns why it cannot, or null when engaged. `altitude` is the climb target (m above sea level, 0 = the default). */
  engage(s: AircraftState, altitude = 0): string | null {
    if (!this.engines) return 'Auto take-off: a glider has no engine to take off with'
    if (!s.onGround) return 'Auto take-off: only from the ground'
    if (!s.engine.running) return 'Auto take-off: start the engine first (N)'
    if (s.groundSpeed > this.technique.rotateSpeed * 0.7) return 'Auto take-off: too fast already, take off yourself'
    const found = this.find(s)
    if ('why' in found) return found.why
    if (found.end.airport.class === 'carrier') return 'Auto take-off: not from a ship (use the catapult, L)'
    this.end = found.end
    this.phase = 'roll'
    this.altitudeTarget = altitude > 0 ? altitude : found.end.airport.elevation + DEFAULT_CLIMB_ALTITUDE
    this.view = { runway: `${found.end.airport.code} ${found.end.designator}`, phase: 'roll' }
    return null
  }

  cancel(): void {
    this.end = null
    this.view = null
  }

  /** The speed it climbs away at: well above the rotate speed, well below the limit. */
  private climbSpeed(): number {
    const ac = getAircraft(this.id)
    return clamp(Math.max(ac.speeds.rotate * 1.6, ac.speeds.approach * 1.6), ac.speeds.rotate * 1.3, Math.min(ac.speeds.maxOperating * 0.6, isFighter(this.id) ? 190 : 150))
  }

  /** One step: overwrites stick, rudder, throttle, flaps, gear and brakes in `controls`. Returns an event when something happens. */
  update(s: AircraftState, controls: ControlInputs): TakeoffEvent | null {
    const end = this.end
    if (!end) return null
    const g = guidanceTo(end, s.position.x, s.position.y, s.position.z)
    const t = this.technique
    controls.throttle = 1
    controls.brakes = 0
    controls.speedbrake = 0
    controls.reverse = 0
    controls.flaps = t.takeoffFlaps
    controls.gear = 1
    controls.roll = 0
    const h = s.heightAboveGround
    const pitchRate = (s.angularVelocity.x / DEG) // nose up positive

    if (s.onGround) {
      // Steer on the centreline: the heading the runway has, bent back towards it by the offset.
      const wanted = end.headingDeg - clamp(g.lateral * CENTRE_GAIN, -CENTRE_MAX_DEG, CENTRE_MAX_DEG)
      const yawRate = -s.angularVelocity.y / DEG
      controls.yaw = clamp(wrap180(wanted - s.headingDeg) * STEER - yawRate * STEER_DAMP, -1, 1)
      if (s.airspeed < t.rotateSpeed) {
        controls.pitch = 0
        this.setPhase('roll')
        return null
      }
      // Rotate: up to the take-off pitch (the tail must stay off the runway), at a gentle rate.
      this.setPhase('rotate')
      const target = t.rotatePitchDeg
      controls.pitch = clamp((target - s.pitchDeg) * PITCH_P - pitchRate * PITCH_D, -0.2, 0.5)
      return null
    }

    // Airborne.
    const first = this.phase !== 'climb'
    this.setPhase('climb')
    const trackDeg = Math.atan2(s.velocity.x, -s.velocity.z) / DEG
    const wantedTrack = end.headingDeg - clamp(g.lateral * 0.01, -3, 3)
    // Wings level, nose on the runway heading: a little rudder for the crosswind, the bank from the heading error.
    const bankCmd = clamp(wrap180(wantedTrack - trackDeg) * 1.0, -8, 8)
    controls.roll = clamp((bankCmd - s.bankDeg) * 0.04 + s.angularVelocity.z * 0.2, -0.4, 0.4)
    controls.yaw = clamp(wrap180(wantedTrack - s.headingDeg) * 0.02, -0.3, 0.3)
    controls.pitch = clamp((t.climbPitchDeg - s.pitchDeg) * PITCH_P - pitchRate * PITCH_D, -0.3, 0.5)
    // Gear up once it is clearly climbing.
    if (h > GEAR_UP_HEIGHT && s.verticalSpeed > 1 && t.retractableGear) controls.gear = 0
    if (h > HANDOVER_HEIGHT && s.verticalSpeed > 0) {
      controls.gear = 0
      controls.flaps = 0
      this.handover = { headingDeg: end.headingDeg, speed: this.climbSpeed(), altitude: this.altitudeTarget }
      this.cancel()
      return 'handover'
    }
    return first ? 'airborne' : null
  }

  private setPhase(p: 'roll' | 'rotate' | 'climb'): void {
    this.phase = p
    if (this.view) this.view.phase = p
  }
}
