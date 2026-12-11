/**
 * Fly to an airport (NAV): the autopilot takes the aircraft to a runway by itself.
 *
 *   cruise    heading straight for the approach fix (a point on the runway's extended centreline, 16 km before the threshold), holding the
 *             altitude and the speed it is flying at;
 *   descent   starts early enough to be at the approach altitude by the time it reaches the fix (about 6 m/s), and slows down;
 *   approach  once on the centreline within range, the landing assist takes over (with autoland when asked: it lands and stops).
 *
 * It chooses the runway end that costs the least turn (the one the pilot chose in the menu wins when it is nearly as good). It sets the
 * autopilot's targets; the autopilot and autothrust do the flying. It does not look at terrain: keep to a safe altitude over the mountains.
 */

import { getAircraft, type AircraftId } from '../config/aircraftCatalog'
import { getAirport } from '../config/airports'
import { bearingDeg, guidanceTo, GLIDE_SLOPE_DEG, headingVector, runwayEnds, type RunwayEnd } from '../game/airportGeometry'
import type { AircraftState } from '../simulation/types'
import { autopilotTuning } from './tuning'

const DEG = Math.PI / 180

/** The approach fix: how far before the threshold (m), and the engage point the landing assist is started at. */
export const FIX_DISTANCE = 16000
const ENGAGE_DISTANCE = 13500
/** Altitude over the airport at the engage point (m): the glide path there plus a margin. */
const ENGAGE_MARGIN = 70
/** Descent rate used to plan the top of descent (m/s), and the extra distance kept as a margin (m). */
const PLANNED_DESCENT = 5.5
const TOD_MARGIN = 3500
/** How fast the aircraft slows with the thrust at idle (m/s^2): the descent waits while it is too fast, so the slowing is planned too. */
const IDLE_DECEL = 0.6
/** Intercept: the heading offset closes a centreline offset in this many seconds, to at most this angle (deg). */
const INTERCEPT_TIME = 14
const MAX_INTERCEPT_DEG = 35

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180

export type NavPhase = 'cruise' | 'descent' | 'approach'

export interface NavView {
  /** e.g. "FSHI Harbor International". */
  airport: string
  runway: string
  phase: NavPhase
  /** Straight-line distance to the airport (m). */
  distance: number
}

export interface NavTargets {
  headingDeg: number
  speed: number
  altitude: number
}

export type NavEvent = 'engageAssist' | 'missed'

export class Navigator {
  private readonly id: AircraftId
  private readonly minRunway: number
  private readonly minDeck: number | undefined
  private end: RunwayEnd | null = null
  private cruiseAltitude = 0
  private cruiseSpeed = 0
  private lastTry = -1e9
  view: NavView | null = null
  readonly targets: NavTargets = { headingDeg: 0, speed: 0, altitude: 0 }

  constructor(aircraftId: AircraftId) {
    this.id = aircraftId
    this.minRunway = getAircraft(aircraftId).minRunway
    this.minDeck = getAircraft(aircraftId).minDeck
  }

  get active(): boolean {
    return this.end !== null
  }

  /** The runway end being flown to. */
  get runwayEnd(): RunwayEnd | null {
    return this.end
  }

  /** Fix on the extended centreline of a runway end. */
  private fix(end: RunwayEnd): { x: number; z: number } {
    const d = headingVector(end.headingDeg)
    return { x: end.threshold.x - d.x * FIX_DISTANCE, z: end.threshold.z - d.z * FIX_DISTANCE }
  }

  /** The end to fly to: least turn and distance; `prefer` wins when it is within a little of the best. */
  private chooseEnd(s: AircraftState, airportId: string, prefer?: RunwayEnd): RunwayEnd | null {
    const airport = getAirport(airportId)
    let best: { end: RunwayEnd; cost: number } | null = null
    const cost = (end: RunwayEnd): number => {
      const f = this.fix(end)
      const direct = Math.hypot(f.x - s.position.x, f.z - s.position.z)
      const toFix = bearingDeg(s.position.x, s.position.z, f.x, f.z)
      // Arriving at the fix on a heading well away from the runway's costs a long turn: charge for it (as extra distance).
      const turn = Math.abs(wrap180(end.headingDeg - toFix))
      return direct + turn * 90
    }
    for (const end of runwayEnds(airport)) {
      if (end.runway.def.length < this.need(end)) continue
      const c = cost(end)
      if (!best || c < best.cost) best = { end, cost: c }
    }
    if (prefer && prefer.airport.id === airportId && prefer.runway.def.length >= this.need(prefer) && best && cost(prefer) <= best.cost + 4000) return prefer
    return best ? best.end : null
  }

  /** The length this aircraft needs on an end: the deck minimum on a ship. */
  private need(end: RunwayEnd): number {
    return end.airport.class === 'carrier' ? (this.minDeck ?? Infinity) : this.minRunway
  }

  /** Start; returns why it cannot, or null when engaged. */
  engage(s: AircraftState, airportId: string, prefer?: RunwayEnd): string | null {
    if (s.onGround || s.heightAboveGround < 60) return 'Fly to: take off and climb above 200 ft first'
    const airport = getAirport(airportId)
    if (airport.class === 'carrier' && getAircraft(this.id).minDeck === undefined) return 'Fly to: this aircraft cannot land on a ship'
    const end = this.chooseEnd(s, airportId, prefer)
    if (!end) return `Fly to: ${airport.name} has no runway long enough for this aircraft`
    const d = Math.hypot(airport.center.x - s.position.x, airport.center.z - s.position.z)
    if (d < 4000) return 'Fly to: already at the airport: use the landing assist (0) or autoland (9)'
    this.end = end
    this.cruiseAltitude = s.altitude
    this.cruiseSpeed = clamp(s.airspeed, getAircraft(this.id).speeds.approach * 1.3, getAircraft(this.id).speeds.maxOperating * 0.6)
    this.lastTry = -1e9
    this.view = { airport: `${airport.code} ${airport.name}`, runway: end.designator, phase: 'cruise', distance: d }
    this.targets.altitude = s.altitude
    this.targets.speed = this.cruiseSpeed
    this.targets.headingDeg = s.headingDeg
    return null
  }

  cancel(): void {
    this.end = null
    this.view = null
  }

  /**
   * One step: fills `targets` (heading, speed, altitude for the autopilot). `tryAssist` is called (about once a second) when it is time
   * for the landing assist; it returns true when the assist took over, which ends NAV. Returns an event.
   */
  update(s: AircraftState, now: number, tryAssist: (end: RunwayEnd) => boolean): NavEvent | null {
    const end = this.end
    if (!end || !this.view) return null
    const ac = getAircraft(this.id)
    const tune = autopilotTuning(this.id)
    const g = guidanceTo(end, s.position.x, s.position.y, s.position.z)
    const fix = this.fix(end)
    const toFix = Math.hypot(fix.x - s.position.x, fix.z - s.position.z)
    const airport = end.airport
    this.view.distance = Math.hypot(airport.center.x - s.position.x, airport.center.z - s.position.z)
    const t = this.targets

    // Where the aircraft is relative to the approach: on the centreline side and in range, or still to fly round to the fix.
    const inRange = g.distance > 2500 && g.distance < FIX_DISTANCE + 1500 && Math.abs(g.lateral) < Math.max(2500, g.distance * 0.2)
    const headingOk = Math.abs(wrap180(s.headingDeg - end.headingDeg)) < 70
    const onApproachSide = inRange && headingOk
    const engageAlt = airport.elevation + ENGAGE_DISTANCE * Math.tan(GLIDE_SLOPE_DEG * DEG) + ENGAGE_MARGIN
    // Horizontal distance still to fly before the engage point.
    const toEngage = onApproachSide ? Math.max(0, g.distance - ENGAGE_DISTANCE) : toFix + (FIX_DISTANCE - ENGAGE_DISTANCE)

    // Lateral: straight at the fix; once on the approach side, intercept the centreline.
    if (onApproachSide) {
      const V = Math.max(s.groundSpeed, 1)
      const intercept = clamp(Math.atan2(g.lateral, V * INTERCEPT_TIME) / DEG, -MAX_INTERCEPT_DEG, MAX_INTERCEPT_DEG)
      t.headingDeg = (end.headingDeg - intercept + 720) % 360
    } else {
      t.headingDeg = bearingDeg(s.position.x, s.position.z, fix.x, fix.z)
    }

    // Vertical: hold the cruise altitude until the top of descent, then go down to the approach altitude.
    const rate = Math.min(PLANNED_DESCENT, tune.maxDescent * 0.5)
    const slowTo = ac.speeds.approach * 1.5
    const slowTime = Math.max(0, s.airspeed - slowTo) / IDLE_DECEL
    const descentTime = Math.max(0, s.altitude - engageAlt) / rate
    const todDistance = (Math.max(s.groundSpeed, 40) + slowTo) * 0.5 * (slowTime + descentTime) + TOD_MARGIN
    const descending = toEngage < todDistance || s.altitude < engageAlt - 60
    t.altitude = descending ? engageAlt : this.cruiseAltitude
    // Speed: the cruise speed, then the approach speed plus a margin as the approach comes up.
    const near = toEngage < 30000
    t.speed = near ? Math.min(this.cruiseSpeed, ac.speeds.approach * 1.5) : this.cruiseSpeed
    this.view.phase = onApproachSide && g.distance < ENGAGE_DISTANCE + 4000 ? 'approach' : descending ? 'descent' : 'cruise'

    // Time for the landing assist.
    if (onApproachSide && g.distance <= ENGAGE_DISTANCE + 500 && now - this.lastTry >= 1) {
      this.lastTry = now
      if (tryAssist(end)) {
        this.cancel()
        return 'engageAssist'
      }
    }
    // Flown past the approach (too close to start it): give up rather than fly on.
    if (g.distance < 2200 && (onApproachSide || g.distance < 0)) {
      this.cancel()
      return 'missed'
    }
    return null
  }
}
