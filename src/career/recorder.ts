/**
 * Watches a flight and keeps what the career needs: air time, distance, records, and each landing (its sink rate, where, on water or a
 * deck, at night, in poor weather). A landing counts once the aircraft has stayed down two seconds, so a bounce is one landing.
 * Fed once per physics step by the FlightSession; pure otherwise.
 */

import { getAircraft, type AircraftId } from '../config/aircraftCatalog'
import type { AircraftState } from '../simulation/types'
import type { FlightSummary, LandingRecord } from './progress'

export interface RecorderContext {
  /** Where the aircraft is: the airport id it is landing at (or null), whether that is a carrier. */
  airportAt(x: number, z: number): { id: string; carrier: boolean } | null
  night(): boolean
  badWeather(): boolean
  /** Whether the surface under the aircraft is water. */
  onWater(x: number, z: number): boolean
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

  /** Worth saving: it flew, or landed. */
  get hasActivity(): boolean {
    return this.airSeconds >= 30 || this.landings.length > 0
  }

  summary(title: string, score: number | null): FlightSummary {
    return {
      aircraft: this.aircraft,
      airSeconds: this.airSeconds,
      distanceM: this.distanceM,
      maxAltitudeM: this.maxAltitudeM,
      maxSpeedMs: this.maxSpeedMs,
      maxMach: this.maxMach,
      landings: [...this.landings],
      crashed: this.crashed,
      jobDone: this.jobDone,
      title,
      score,
    }
  }
}
