/**
 * Watches a flight and keeps what the career needs: air time, distance, records, and each landing (its sink rate, where, on water or a
 * deck, at night, in poor weather). A landing counts once the aircraft has stayed down two seconds, so a bounce is one landing.
 * Fed once per physics step by the FlightSession; pure otherwise.
 */

import { getAircraft, type AircraftId } from '../config/aircraftCatalog'
import type { AircraftState } from '../simulation/types'
import { XP } from './xp'
import type { FlightSummary, LandingRecord } from './progress'

export interface RecorderContext {
  /** Where the aircraft is: the airport id it is landing at (or null), whether that is a carrier. */
  airportAt(x: number, z: number): { id: string; carrier: boolean } | null
  night(): boolean
  badWeather(): boolean
  /** Whether the surface under the aircraft is water. */
  onWater(x: number, z: number): boolean
  /** Whether a touchdown here, on this heading, is on the runway air traffic control assigned (it is then used up). Absent: never. */
  atcLanding?(x: number, z: number, headingDeg: number): 'bonus' | 'violation' | 'none'
  /** How many ATC instructions the pilot has broken this flight. */
  atcViolations?(): number
}

const AIRBORNE_AGL = 3
const SETTLE_SECONDS = 2

export class FlightRecorder {
  private airSeconds = 0
  private distanceM = 0
  private maxAltitudeM = 0
  private maxSpeedMs = 0
  private maxMach = 0
  private landings: LandingRecord[] = []
  private airborne = false
  private lastVs = 0
  private pending: { record: LandingRecord; timer: number } | null = null
  private autoland = false
  private crashed = false
  private jobDone = false
  /** What the career has been paid for so far (live saving): see checkpoint(). */
  private taken = { violations: 0, airSeconds: 0, distanceM: 0, landings: 0, minutes: 0, crashed: false, jobDone: false, counted: false }

  constructor(private readonly aircraft: AircraftId, private readonly ctx: RecorderContext) {}

  /** The next landing that settles was an autoland. */
  markAutoland(): void {
    this.autoland = true
    if (this.pending) this.pending.record.autoland = true
  }

  markJobDone(): void {
    this.jobDone = true
  }

  update(s: AircraftState, dt: number): void {
    if (s.crashed) {
      this.crashed = true
      this.pending = null
      return
    }
    const flying = !s.onGround && s.heightAboveGround > AIRBORNE_AGL
    if (flying) {
      this.airSeconds += dt
      this.distanceM += s.groundSpeed * dt
      this.airborne = true
      this.lastVs = s.verticalSpeed
      this.maxAltitudeM = Math.max(this.maxAltitudeM, s.altitude)
      this.maxSpeedMs = Math.max(this.maxSpeedMs, s.airspeed)
      this.maxMach = Math.max(this.maxMach, s.mach)
    }
    // Touchdown: from the air to the ground at flying speed.
    if (this.airborne && s.onGround) {
      this.airborne = false
      if (s.groundSpeed > 8 && !this.pending) {
        const at = this.ctx.airportAt(s.position.x, s.position.z)
        this.pending = {
          record: {
            sink: Math.max(0, -this.lastVs),
            water: getAircraft(this.aircraft).floats === true && this.ctx.onWater(s.position.x, s.position.z),
            carrier: at?.carrier === true,
            airportId: at && !at.carrier ? at.id : null,
            night: this.ctx.night(),
            badWeather: this.ctx.badWeather(),
            autoland: this.autoland,
            atc: this.ctx.atcLanding?.(s.position.x, s.position.z, s.headingDeg) === 'bonus',
          },
          timer: 0,
        }
      }
    }
    if (this.pending) {
      if (!s.onGround) this.pending = s.heightAboveGround > 6 ? null : this.pending // a bounce keeps the same landing; a go-around cancels it
      else {
        this.pending.timer += dt
        if (this.pending.timer >= SETTLE_SECONDS) {
          this.landings.push(this.pending.record)
          this.pending = null
          this.autoland = false
        }
      }
    }
  }

  /** Minutes of air time that have not been paid yet (the pay for air time stops at XP.minutesCap a flight). */
  private minutesDue(): number {
    return Math.max(0, Math.min(XP.minutesCap, Math.floor(this.airSeconds / 60)) - this.taken.minutes)
  }

  /**
   * What is new since the last piece was taken, if any of it earns XP right now (a minute more in the air, a landing settled, a crash,
   * a task done), else null. The FlightSession pays it to the career at once, so XP never waits for the end of the flight.
   */
  checkpoint(title: string): FlightSummary | null {
    const t = this.taken
    const due = this.minutesDue() > 0 || this.landings.length > t.landings || (this.crashed && !t.crashed) || (this.jobDone && !t.jobDone)
    return due ? this.take(title, null, false) : null
  }

  /** Worth saving: it flew, or landed. */
  get hasActivity(): boolean {
    return this.airSeconds >= 30 || this.landings.length > 0
  }

  /** The rest of the flight, as the final piece (what the earlier checkpoints already paid is left out). */
  summary(title: string, score: number | null): FlightSummary {
    return this.take(title, score, true)
  }

  private take(title: string, score: number | null, log: boolean): FlightSummary {
    const t = this.taken
    const violations = this.ctx.atcViolations?.() ?? 0
    const out: FlightSummary = {
      aircraft: this.aircraft,
      airSeconds: this.airSeconds - t.airSeconds,
      distanceM: this.distanceM - t.distanceM,
      maxAltitudeM: this.maxAltitudeM,
      maxSpeedMs: this.maxSpeedMs,
      maxMach: this.maxMach,
      landings: this.landings.slice(t.landings),
      crashed: this.crashed && !t.crashed,
      jobDone: this.jobDone && !t.jobDone,
      title,
      score,
      minutesDue: this.minutesDue(),
      airSecondsTotal: this.airSeconds,
      newFlight: !t.counted,
      log,
      atcViolations: Math.max(0, violations - t.violations),
      xpScale: violations > 0 ? XP.atcPenaltyScale : 1,
    }
    this.taken = { violations, airSeconds: this.airSeconds, distanceM: this.distanceM, landings: this.landings.length, minutes: t.minutes + out.minutesDue!, crashed: this.crashed, jobDone: this.jobDone, counted: true }
    return out
  }
}
