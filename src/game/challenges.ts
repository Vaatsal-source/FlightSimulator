/**
 * Game-mode rules. A Challenge watches the aircraft state after every fixed
 * physics step and eventually produces a FlightResult. Pure TS, no React.
 */

import { getAircraftConfig } from '../config/aircraft'
import { getAircraft, type AircraftId } from '../config/aircraftCatalog'
import { getAirport, type AirportDef } from '../config/airports'
import type { Job } from './jobs'
import { escortPose, type MissionStage } from './missions'
import { clock, raceScore, type RaceGate } from './races'
import { racePlace, rivalFinishTime, rivalState } from './raceRivals'
import { maritimeRoutes, shipPositionAt } from './maritime'
import type { AircraftState } from '../simulation/types'
import {
  airportSiteAt,
  endsOf,
  getRunwayEnd,
  inRect,
  nearestAirport,
  runwayAt,
  toLocal,
  type OrientedRect,
  type Runway,
  type RunwayEnd,
} from './airportGeometry'
import { LessonChallenge } from './lessons'
import { getModeInfo } from './modes'
import { HOME_PLACE, spawnFor, type FlightPlace } from './spawns'
import type { ChallengeProgress, FlightResult, GameMode, LessonView, ResultStat, RingCourseView } from './types'

export interface Challenge {
  readonly mode: GameMode
  /** Call after every fixed physics step. Does nothing once finished. */
  update(state: AircraftState, dt: number): void
  readonly progress: ChallengeProgress
  /** Set once the flight is decided. */
  readonly result: FlightResult | null
  /** Flight School coach state; only lessons have one. */
  readonly lessonView?: LessonView
  /** A lesson's approach phase: the session's approach autothrust and flare assist work while true. */
  readonly approachAssists?: boolean
  /** The session tells a gate-to-gate mission how the arrival at the stand is going (the arrival ground phase, and whether the passengers are off). */
  /** A free-flight task can be given up. */
  forfeit?(): void
  setGate?(gate: { phase: string; deplaned: boolean; checklistDone?: boolean }): void
  /** The session tells a strike run how the range is going: the target destroyed, or every munition spent without hitting it. */
  setStrike?(strike: { destroyed: boolean; outOfMunitions: boolean }): void
  /** The pilot pressed the drop key: what to tell them (a drop stage releases its load when the aircraft is over the zone), or null when this mission has no drop. */
  drop?(): string | null
  /** A one-off message the challenge wants shown (a stage just finished), handed over once. */
  takeNotice?(): string | null
  /** The load just released by a drop stage (once), for the session to draw falling. */
  takeDropped?(): { kind: 'water' | 'supplies'; x: number; y: number; z: number } | null
}

export const TAKEOFF_TARGET_AGL = 150
/** Airborne this long before a lift-off counts (filters bounces). */
const LIFTOFF_CONFIRM = 1
const STOPPED_SPEED = 0.5
/** Recon: seconds above the ceiling inside radar reach before the contact is firm, and seconds to lose it again below. */
const DETECT_TIME = 6
const DETECT_FADE_TIME = 10
const KNOT = 0.514444

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const finalScore = (raw: number) => Math.round(clamp(raw, 100, 1000))

interface Description {
  objective: string
  detail: string | null
  fraction: number | null
  /** Where to go next (drawn as a beacon in the world). */
  target?: { x: number; z: number; radius: number }
  radar?: ChallengeProgress['radar']
  drop?: ChallengeProgress['drop']
  escort?: ChallengeProgress['escort']
}

abstract class BaseChallenge implements Challenge {
  readonly mode: GameMode
  result: FlightResult | null = null
  protected elapsed = 0
  protected readonly timeLimit: number | null
  protected maxG = 1
  protected maxSpeed = 0
  protected distance = 0
  protected everStalled = false
  private lastX: number | null = null
  private lastZ = 0

  constructor(mode: GameMode, timeLimit?: number | null) {
    this.mode = mode
    this.timeLimit = timeLimit === undefined ? getModeInfo(mode).timeLimit : timeLimit
  }

  update(state: AircraftState, dt: number): void {
    if (this.result) return
    this.elapsed += dt
    this.track(state)
    if (state.crashed) {
      this.fail('Crashed', state.crashReason ?? 'Impact with the ground')
      return
    }
    this.evaluate(state, dt)
    if (!this.result && this.timeLimit !== null && this.elapsed > this.timeLimit) {
      this.fail('Out of time', 'The time limit ran out')
    }
  }

  get progress(): ChallengeProgress {
    const d = this.describe()
    return {
      mode: this.mode,
      objective: d.objective,
      detail: d.detail,
      fraction: d.fraction === null ? null : clamp(d.fraction, 0, 1),
      target: d.target ?? null,
      radar: d.radar ?? null,
      drop: d.drop ?? null,
      escort: d.escort ?? null,
      elapsed: this.elapsed,
      timeLimit: this.timeLimit,
      status: this.result ? (this.result.outcome === 'success' ? 'success' : 'failure') : 'active',
    }
  }

  protected abstract evaluate(state: AircraftState, dt: number): void
  protected abstract describe(): Description

  protected commonStats(): ResultStat[] {
    return [
      { label: 'Flight time', value: this.elapsed, kind: 'time' },
      { label: 'Distance flown', value: this.distance, kind: 'distance' },
      { label: 'Top speed', value: this.maxSpeed, kind: 'speed' },
      { label: 'Peak load', value: this.maxG, kind: 'g' },
    ]
  }

  protected fail(headline: string, reason: string): void {
    this.result = {
      mode: this.mode,
      outcome: 'failure',
      headline,
      reason,
      score: 0,
      timeSec: this.elapsed,
      stats: this.commonStats(),
    }
  }

  protected succeed(headline: string, reason: string | null, score: number, stats: ResultStat[]): void {
    this.result = {
      mode: this.mode,
      outcome: 'success',
      headline,
      reason,
      score: finalScore(score),
      timeSec: this.elapsed,
      stats: [...stats, ...this.commonStats()],
    }
  }

  private track(state: AircraftState): void {
    this.maxG = Math.max(this.maxG, state.gForce)
    this.maxSpeed = Math.max(this.maxSpeed, state.airspeed)
    if (state.stalled) this.everStalled = true
    const { x, z } = state.position
    if (this.lastX !== null) this.distance += Math.hypot(x - this.lastX, z - this.lastZ)
    this.lastX = x
    this.lastZ = z
  }
}

/**
 * Gate Departure and Gate Arrival: the ground panel's checklist is the goal, and the flight ends (a success) the moment its last item
 * is ticked: lined up and ready on the runway for a departure, doors closed and passengers off for an arrival.
 */
class GateChallenge extends BaseChallenge {
  private done = false

  constructor(mode: GameMode) {
    super(mode, null)
  }

  setGate(gate: { phase: string; deplaned: boolean; checklistDone?: boolean }): void {
    this.done = gate.checklistDone === true
  }

  protected evaluate(): void {
    if (!this.done) return
    const dep = this.mode === 'gate'
    this.succeed(dep ? 'Gate departure complete' : 'Gate arrival complete', dep ? 'Every item on the departure checklist is done, you are lined up and ready for take-off.' : 'Parked, doors open and the passengers are off.', 800, [])
  }

  protected describe(): Description {
    return this.mode === 'gate'
      ? { objective: 'Complete the departure checklist', detail: 'Follow the ground panel, from the stand to the runway', fraction: null }
      : { objective: 'Complete the arrival checklist', detail: 'Vacate the runway, taxi to the gate, park and deplane', fraction: null }
  }
}

/** Where a touchdown happened, other than the runway the flight was cleared for. */
type TouchdownPlace = { kind: 'target' } | { kind: 'runway'; end: RunwayEnd } | { kind: 'field' }

/** Score fractions for a safe landing somewhere else, and the penalty for leaving the runway after touchdown. */
const OTHER_RUNWAY_FACTOR = 0.7
const OTHER_AIRPORT_FACTOR = 0.6
const OFF_FIELD_FACTOR = 0.5
const EXCURSION_PENALTY = 300

/** The end in use of a runway, judged from the aircraft's heading. */
function endInUse(rw: Runway, headingDeg: number): RunwayEnd {
  const [lo, hi] = endsOf(rw)
  const off = (e: RunwayEnd) => Math.abs(((headingDeg - e.headingDeg + 540) % 360) - 180)
  return off(lo) <= off(hi) ? lo : hi
}

function touchdownPlace(x: number, z: number, headingDeg: number): TouchdownPlace {
  const rw = runwayAt(x, z)
  return rw ? { kind: 'runway', end: endInUse(rw, headingDeg) } : { kind: 'field' }
}

/**
 * Free flight has no goal, but notices a landing: on a runway, or anywhere
 * on open land, once the aircraft has rolled to a stop.
 */
class FreeFlightChallenge extends BaseChallenge {
  private airborne = false
  private landedAt: string | null = null

  protected evaluate(state: AircraftState): void {
    if (!state.onGround) {
      if (state.heightAboveGround > 5) {
        this.airborne = true
        this.landedAt = null
      }
      return
    }
    if (!this.airborne || state.groundSpeed > STOPPED_SPEED) return
    const { x, z } = state.position
    const place = touchdownPlace(x, z, state.headingDeg)
    if (place.kind === 'runway') this.landedAt = `Landed on runway ${place.end.designator} at ${place.end.airport.code}`
    else this.landedAt = `Landed in the open, ${nearestAirport(x, z).airport.code} is the nearest airport`
  }

  protected describe(): Description {
    if (this.landedAt) return { objective: this.landedAt, detail: 'Full power (R) to take off again', fraction: null }
    return { objective: 'Free flight', detail: 'Explore the island - land anywhere on open ground - Esc to pause or quit', fraction: null }
  }
}

class TakeoffChallenge extends BaseChallenge {
  private airborneFor = 0
  private liftoff: { time: number; distance: number; speed: number } | null = null
  private maxCentrelineDev = 0
  private maxBank = 0
  private agl = 0
  private readonly rect: OrientedRect
  /** Start position, measured along the runway heading. */
  private readonly startAlong: number

  /** Rotation speed hint for the objective (knots). */
  private readonly rotateKt: number

  constructor(place: FlightPlace, aircraftId: AircraftId) {
    super('takeoff')
    this.rect = getRunwayEnd(place.airportId, place.runwayEnd).runway.rect
    const start = spawnFor('takeoff', place, aircraftId).position
    this.startAlong = this.along(start.x, start.z)
    this.rotateKt = Math.round(getAircraft(aircraftId).speeds.rotate / KNOT)
  }

  /** Signed distance along the direction of the take-off. */
  private along(x: number, z: number): number {
    // Runway rects point along the lower-numbered end; the take-off may use the other one.
    return toLocal(this.rect, x, z).along
  }

  protected evaluate(state: AircraftState, dt: number): void {
    this.agl = state.heightAboveGround
    const { x, z } = state.position
    if (!this.liftoff) {
      if (state.onGround) {
        this.airborneFor = 0
        this.maxCentrelineDev = Math.max(this.maxCentrelineDev, Math.abs(toLocal(this.rect, x, z).across))
        if (!inRect(this.rect, x, z)) {
          this.fail('Runway excursion', 'You left the runway before lifting off')
        }
        return
      }
      this.airborneFor += dt
      if (this.airborneFor >= LIFTOFF_CONFIRM) {
        this.liftoff = {
          time: this.elapsed - this.airborneFor,
          distance: Math.abs(this.along(x, z) - this.startAlong),
          speed: state.airspeed,
        }
      }
      return
    }
    this.maxBank = Math.max(this.maxBank, Math.abs(state.bankDeg))
    if (state.heightAboveGround >= TAKEOFF_TARGET_AGL) this.finish()
  }

  private finish(): void {
    const lo = this.liftoff!
    let score = 1000
    score -= Math.max(0, this.elapsed - 40) * 6
    score -= Math.max(0, this.maxBank - 30) * 8
    score -= Math.max(0, this.maxCentrelineDev - 3) * 12
    if (this.everStalled) score -= 250
    const s = finalScore(score)
    const headline = s >= 850 ? 'Textbook take-off!' : s >= 600 ? 'Good climb-out' : 'Airborne'
    this.succeed(headline, this.everStalled ? 'You stalled on the climb-out' : null, score, [
      { label: 'Time to 500 ft', value: this.elapsed, kind: 'time' },
      { label: 'Lift-off distance', value: lo.distance, kind: 'distance' },
      { label: 'Lift-off speed', value: lo.speed, kind: 'speed' },
      { label: 'Max bank', value: this.maxBank, kind: 'degrees' },
      { label: 'Centreline deviation', value: this.maxCentrelineDev, kind: 'distance' },
    ])
  }

  protected describe(): Description {
    if (!this.liftoff) {
      return {
        objective: `Full power (R), rotate at ${this.rotateKt} kt (S)`,
        detail: 'Stay on the runway centreline',
        fraction: 0,
      }
    }
    return {
      objective: 'Climb to 500 ft above ground',
      detail: 'Keep the wings within 30 degrees of level',
      fraction: this.agl / TAKEOFF_TARGET_AGL,
    }
  }
}

class LandingChallenge extends BaseChallenge {
  private touchdown: { sink: number; x: number; z: number; speed: number; on: TouchdownPlace } | null = null
  private prevVerticalSpeed = 0
  private stoppedFor = 0
  private distToAim = 0
  private groundSpeed = 0
  /** Rolled off the cleared runway after touching down on it. */
  private excursion = false
  private readonly end: RunwayEnd
  private readonly rect: OrientedRect
  private readonly startDist: number
  /** Touchdown sink rate (m/s) above which this aircraft's landing counts as hard. */
  private readonly hardSink: number

  constructor(place: FlightPlace, aircraftId: AircraftId) {
    super('landing')
    this.hardSink = getAircraftConfig(aircraftId).crash.hardLandingSinkRate
    this.end = getRunwayEnd(place.airportId, place.runwayEnd)
    this.rect = this.end.runway.rect
    const start = spawnFor('landing', place, aircraftId).position
    this.startDist = Math.hypot(start.x - this.end.aimPoint.x, start.z - this.end.aimPoint.z)
  }

  private onTargetRunway(x: number, z: number): boolean {
    return inRect(this.rect, x, z)
  }

  protected evaluate(state: AircraftState, dt: number): void {
    const { x, z } = state.position
    this.groundSpeed = state.groundSpeed
    if (!this.touchdown) {
      this.distToAim = Math.hypot(x - this.end.aimPoint.x, z - this.end.aimPoint.z)
      if (state.onGround) {
        // Anywhere on land counts as a landing (water is a crash); the cleared runway scores best.
        this.touchdown = {
          sink: Math.max(0, -this.prevVerticalSpeed),
          x,
          z,
          speed: state.airspeed,
          on: this.onTargetRunway(x, z) ? { kind: 'target' } : touchdownPlace(x, z, state.headingDeg),
        }
      }
      this.prevVerticalSpeed = state.verticalSpeed
      return
    }
    if (this.touchdown.on.kind === 'target' && state.onGround && !this.onTargetRunway(x, z)) this.excursion = true
    this.stoppedFor = state.onGround && state.groundSpeed < STOPPED_SPEED ? this.stoppedFor + dt : 0
    if (this.stoppedFor >= 0.5) this.finish(x, z)
  }

  private finish(stopX: number, stopZ: number): void {
    const td = this.touchdown!
    const rollout = Math.hypot(stopX - td.x, stopZ - td.z)
    const common: ResultStat[] = [
      { label: 'Touchdown sink rate', value: -td.sink, kind: 'verticalSpeed' },
      { label: 'Touchdown speed', value: td.speed, kind: 'speed' },
    ]
    const sinkPenalty = Math.max(0, td.sink - 0.8) * 180
    const hard = td.sink > this.hardSink ? 'Hard touchdown' : null
    if (td.on.kind !== 'target') {
      // Safe but not where you were cleared to land: a fraction of the touchdown score.
      const p = td.on
      const base = 1000 - sinkPenalty
      const cleared = `${this.end.airport.code} ${this.end.designator}`
      if (p.kind === 'field') {
        this.succeed('Field landing', hard ?? `Safe, but off the runway (cleared for ${cleared})`, base * OFF_FIELD_FACTOR, [
          ...common,
          { label: 'Distance from the runway', value: Math.hypot(td.x - this.end.aimPoint.x, td.z - this.end.aimPoint.z), kind: 'distance' },
          { label: 'Rollout', value: rollout, kind: 'distance' },
        ])
      } else {
        const sameAirport = p.end.airport.id === this.end.airport.id
        this.succeed(
          sameAirport ? `Landed on runway ${p.end.designator}` : `Diverted to ${p.end.airport.name}`,
          hard ?? `You were cleared for ${cleared}`,
          base * (sameAirport ? OTHER_RUNWAY_FACTOR : OTHER_AIRPORT_FACTOR),
          [...common, { label: 'Rollout', value: rollout, kind: 'distance' }],
        )
      }
      return
    }
    const tdLocal = toLocal(this.rect, td.x, td.z)
    const aimLocal = toLocal(this.rect, this.end.aimPoint.x, this.end.aimPoint.z)
    const centreOffset = Math.abs(tdLocal.across)
    const aimError = Math.abs(tdLocal.along - aimLocal.along)
    let score = 1000 - sinkPenalty
    score -= Math.max(0, centreOffset - 2) * 20
    score -= Math.max(0, aimError - 120) * 0.6
    score -= Math.max(0, rollout - 900) * 0.3
    if (this.excursion) score -= EXCURSION_PENALTY
    const s = finalScore(score)
    const headline = td.sink < 1 && s >= 850 ? 'Butter! Perfect landing' : s >= 650 ? 'Nice landing' : 'Landed - a bit firm'
    this.succeed(headline, this.excursion ? 'You rolled off the runway' : hard, score, [
      ...common,
      { label: 'Centreline offset', value: centreOffset, kind: 'distance' },
      { label: 'Distance from aim point', value: aimError, kind: 'distance' },
      { label: 'Rollout', value: rollout, kind: 'distance' },
    ])
  }

  protected describe(): Description {
    if (!this.touchdown) {
      return {
        objective: `Land on runway ${this.end.designator} at ${this.end.airport.code}`,
        detail: 'Aim for the touchdown markers past the threshold',
        fraction: 1 - this.distToAim / this.startDist,
      }
    }
    return {
      objective: 'Brake to a full stop (hold B)',
      detail: this.touchdown.on.kind === 'target' ? 'Stay on the runway' : 'Keep it straight and slow down',
      fraction: this.touchdown.speed > 0 ? 1 - this.groundSpeed / this.touchdown.speed : 1,
    }
  }
}

class RingChallenge extends BaseChallenge {
  private readonly view: RingCourseView
  private prev: { x: number; y: number; z: number } | null = null

  constructor(view: RingCourseView) {
    super('rings')
    this.view = view
    view.nextIndex = 0
  }

  protected evaluate(state: AircraftState): void {
    const p = state.position
    const ring = this.view.rings[this.view.nextIndex]
    if (ring && this.prev) {
      const h = (ring.headingDeg * Math.PI) / 180
      // Unit normal of the ring plane, pointing along the direction of travel.
      const nx = Math.sin(h)
      const nz = -Math.cos(h)
      const c = ring.position
      const dPrev = (this.prev.x - c.x) * nx + (this.prev.z - c.z) * nz
      const dCurr = (p.x - c.x) * nx + (p.z - c.z) * nz
      if (dPrev < 0 && dCurr >= 0) {
        const t = dPrev / (dPrev - dCurr)
        const ix = this.prev.x + (p.x - this.prev.x) * t
        const iy = this.prev.y + (p.y - this.prev.y) * t
        const iz = this.prev.z + (p.z - this.prev.z) * t
        if (Math.hypot(ix - c.x, iy - c.y, iz - c.z) <= ring.radius) this.view.nextIndex++
      }
    }
    this.prev = { x: p.x, y: p.y, z: p.z }
    if (this.view.nextIndex >= this.view.rings.length) this.finish()
  }

  private finish(): void {
    const score = 1000 - Math.max(0, this.elapsed - 230) * 4
    this.succeed('Course complete!', null, score, [
      { label: 'Course time', value: this.elapsed, kind: 'time' },
      { label: 'Rings', value: this.view.rings.length, kind: 'count' },
    ])
  }

  protected describe(): Description {
    const n = this.view.rings.length
    const next = this.view.nextIndex
    return {
      objective: next < n ? `Fly through ring ${next + 1}` : 'Course complete',
      detail: `Ring ${Math.min(next + 1, n)} of ${n}`,
      fraction: next / n,
    }
  }
}

/**
 * A commercial job: take off from the start runway, land on a runway of the
 * destination airport and stop. Scored on the touchdown, the ride (peak load,
 * bank) and how much of the time limit is left.
 */
class JobChallenge extends BaseChallenge {
  private airborne = false
  private touchdown: { sink: number; speed: number; atDestination: boolean; where: string } | null = null
  private prevVerticalSpeed = 0
  private stoppedFor = 0
  private maxBank = 0
  private distToDest = 0
  private readonly from: AirportDef
  private readonly dest: AirportDef
  private readonly hardSink: number

  constructor(
    private readonly job: Job,
    aircraftId: AircraftId,
  ) {
    super('job', job.timeLimit)
    this.from = getAirport(job.fromId)
    this.dest = getAirport(job.toId)
    this.hardSink = getAircraftConfig(aircraftId).crash.hardLandingSinkRate
    this.distToDest = job.distance
  }

  protected evaluate(state: AircraftState, dt: number): void {
    const { x, z } = state.position
    this.distToDest = Math.hypot(x - this.dest.center.x, z - this.dest.center.z)
    if (state.heightAboveGround > 5) this.airborne = true
    if (!state.onGround) this.maxBank = Math.max(this.maxBank, Math.abs(state.bankDeg))
    if (!this.touchdown) {
      if (state.onGround && this.airborne) {
        // On a runway, or anywhere inside the airport's walls (the grass, a taxiway, the apron): the pilot can taxi on.
        const airport = runwayAt(x, z)?.airport ?? airportSiteAt(x, z)
        // Touching down again at the airport you left is just a bounce or a circuit: keep going.
        if (airport?.id === this.from.id) {
          this.airborne = false
        } else {
          this.touchdown = {
            sink: Math.max(0, -this.prevVerticalSpeed),
            speed: state.airspeed,
            atDestination: airport?.id === this.dest.id,
            where: airport ? airport.name : `open ground, ${nearestAirport(x, z).airport.name} is the nearest airport`,
          }
          if (!this.touchdown.atDestination) {
            this.fail('Wrong destination', `You landed at ${this.touchdown.where} instead of ${this.dest.name}`)
            return
          }
        }
      }
      this.prevVerticalSpeed = state.verticalSpeed
      return
    }
    this.stoppedFor = state.onGround && state.groundSpeed < STOPPED_SPEED ? this.stoppedFor + dt : 0
    if (this.stoppedFor >= 0.5) this.finish()
  }

  private finish(): void {
    const td = this.touchdown!
    const limit = this.job.timeLimit
    const left = clamp(1 - this.elapsed / limit, 0, 1)
    let ride = 1000
    ride -= Math.max(0, td.sink - 0.8) * 180
    // Passengers and patients notice a rough ride more than freight does.
    const comfort = this.job.kind === 'cargo' ? 0.4 : 1
    ride -= Math.max(0, this.maxG - 1.6) * 150 * comfort
    ride -= Math.max(0, this.maxBank - 35) * 6 * comfort
    const urgency = this.job.kind === 'medical' ? 0.5 : 0.3
    const score = ride * (1 - urgency + urgency * left)
    const s = finalScore(score)
    const headline = s >= 850 ? 'Delivered, and smoothly' : s >= 600 ? 'Delivered on time' : 'Delivered'
    const hard = td.sink > this.hardSink ? 'A hard landing' : null
    this.succeed(headline, hard ?? `${this.job.payload} delivered to ${this.dest.name}`, score, [
      { label: 'Touchdown sink rate', value: -td.sink, kind: 'verticalSpeed' },
      { label: 'Time left', value: Math.max(0, limit - this.elapsed), kind: 'time' },
      { label: 'Max bank', value: this.maxBank, kind: 'degrees' },
    ])
  }

  protected describe(): Description {
    const dest = `${this.dest.code} ${this.dest.name}`
    if (this.touchdown) return { objective: 'Brake to a full stop (hold B)', detail: `Delivering to ${dest}`, fraction: 1 }
    const km = Math.round(this.distToDest / 100) / 10
    const left = Math.max(0, Math.round(this.job.timeLimit - this.elapsed))
    return {
      objective: this.airborne ? `Land at ${dest}` : `Take off for ${dest}`,
      detail: `${this.job.payload}, ${km} km to go, ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`,
      fraction: 1 - this.distToDest / this.job.distance,
    }
  }
}

/**
 * A career mission: stages flown in order (land somewhere, or fly low over a point), scored like a job: a smooth ride, on time. Medevac,
 * search and rescue, firefighting, cargo, VIP and airline flights all run through this one class with different plans.
 */
class MissionChallenge extends BaseChallenge {
  private idx = 0
  private airborne = false
  private dwell = 0
  private loading = 0
  private maxBank = 0
  private worstSink = 0
  private prevVerticalSpeed = 0
  private stoppedFor = 0
  private touchedDown = false
  private leftAnchor = false
  private pos = { x: 0, z: 0 }
  private simT = 0
  private anchor: AirportDef
  private readonly stages: MissionStage[]
  private readonly hardSink: number
  private gate: { phase: string; deplaned: boolean } | null = null
  /** Recon: how close the radars are to a firm contact on the aircraft (0..1). */
  private detection = 0
  private strike = { destroyed: false, outOfMunitions: false }
  /** A drop stage: whether the aircraft is over the zone and low enough to release. */
  private inZone = false
  private notice: string | null = null
  private dropped: { kind: 'water' | 'supplies'; x: number; y: number; z: number } | null = null
  private posY = 0
  private posAgl = 0

  constructor(
    private readonly job: Job,
    aircraftId: AircraftId,
  ) {
    super('job', job.mission?.free ? null : job.timeLimit)
    this.stages = job.mission!.stages
    this.anchor = getAirport(job.fromId)
    this.hardSink = getAircraftConfig(aircraftId).crash.hardLandingSinkRate
    this.pos = { x: this.anchor.center.x, z: this.anchor.center.z }
  }

  private get stage(): MissionStage {
    return this.stages[Math.min(this.idx, this.stages.length - 1)]
  }

  setGate(gate: { phase: string; deplaned: boolean; checklistDone?: boolean }): void {
    this.gate = gate
  }

  /** Free-flight tasks only: give the task up (no penalty to the career). */
  forfeit(): void {
    if (!this.result) this.fail('Task forfeited', 'You gave the task up')
  }

  setStrike(strike: { destroyed: boolean; outOfMunitions: boolean }): void {
    this.strike = strike
  }

  /** Where the receiver of an aerial-refuelling stage is now. */
  private escortAt(stage: MissionStage): { x: number; y: number; z: number; heading: number; bank: number } | null {
    return stage.type === 'reach' && stage.escort ? escortPose(stage, stage.escort, this.simT) : null
  }

  /** The point a search stage wants: fixed, or where its ship is now. */
  private reachPoint(stage: Extract<MissionStage, { type: 'reach' | 'strike' }>): { x: number; z: number } {
    if (stage.type === 'strike') return stage
    const escort = this.escortAt(stage)
    if (escort) return escort
    const ship = stage.ship === undefined ? undefined : maritimeRoutes()[stage.ship]
    return ship ? shipPositionAt(ship, this.simT) : stage
  }

  /**
   * Recon: a radar sees an aircraft inside its reach that is flying above the ceiling. The contact builds over a few seconds and fades
   * when the pilot gets back below the ceiling or out of range; a full contact ends the mission. True when it just did.
   */
  private watchRadars(state: AircraftState, dt: number): boolean {
    const plan = this.job.mission!
    if (!plan.radars?.length) return false
    const ceiling = plan.ceiling ?? 150
    const seen = !state.onGround && state.heightAboveGround > ceiling && plan.radars.some((r) => Math.hypot(state.position.x - r.x, state.position.z - r.z) <= r.range)
    this.detection = clamp(this.detection + (seen ? dt / DETECT_TIME : -dt / DETECT_FADE_TIME), 0, 1)
    if (this.detection < 1) return false
    this.fail('Detected by radar', `You flew above ${ceiling} m inside radar coverage and were picked up`)
    return true
  }

  takeNotice(): string | null {
    const n = this.notice
    this.notice = null
    return n
  }

  /** The drop key: release the load when this stage is a drop and the aircraft is over its zone. */
  drop(): string | null {
    const stage = this.stage
    if (this.result || this.loading > 0 || stage.type !== 'reach' || !stage.drop) return this.job.mission?.stages.some((st) => st.type === 'reach' && st.drop) ? 'Nothing to drop right now' : null
    const what = stage.drop === 'water' ? 'water' : 'supplies'
    if (!this.inZone) return `Not over the drop zone yet: fly over the marker below ${stage.maxAgl} m to drop the ${what}`
    this.notice = stage.drop === 'water' ? 'Water dropped on the fire' : 'Supplies away: the crates are coming down on their parachutes'
    this.dropped = { kind: stage.drop, x: this.pos.x, y: this.posY, z: this.pos.z }
    this.advance()
    return this.notice
  }

  /** The release the session turns into falling water or crates (taken once). */
  takeDropped(): { kind: 'water' | 'supplies'; x: number; y: number; z: number } | null {
    const d = this.dropped
    this.dropped = null
    return d
  }

  private advance(): void {
    this.idx++
    this.inZone = false
    this.airborne = false
    this.leftAnchor = false
    this.dwell = 0
    this.touchedDown = false
    this.stoppedFor = 0
  }

  protected evaluate(state: AircraftState, dt: number): void {
    const { x, z } = state.position
    this.pos = { x, z }
    this.posY = state.position.y
    this.posAgl = state.heightAboveGround
    this.simT = state.simTime
    if (state.heightAboveGround > 5) this.airborne = true
    if (this.watchRadars(state, dt)) return
    if (!state.onGround) this.maxBank = Math.max(this.maxBank, Math.abs(state.bankDeg))
    if (Math.hypot(x - this.anchor.center.x, z - this.anchor.center.z) > 2500) this.leftAnchor = true
    const stage = this.stage

    if (this.loading > 0) {
      this.stoppedFor = state.onGround && state.groundSpeed < STOPPED_SPEED ? this.stoppedFor + dt : 0
      this.loading = Math.max(0, this.loading - dt)
      if (this.loading === 0) this.advance()
      this.prevVerticalSpeed = state.verticalSpeed
      return
    }

    if (stage.type === 'strike') {
      if (this.strike.destroyed) {
        this.advance()
        return
      }
      if (this.strike.outOfMunitions) {
        this.fail('Target missed', 'Every munition was released and the range target is still standing')
        return
      }
      if (state.onGround && this.airborne) {
        const where = runwayAt(x, z)?.airport ?? airportSiteAt(x, z)
        if (where?.id === this.anchor.id) this.airborne = false
        else {
          this.fail('Landed away from the mission', `You came down ${where ? `at ${where.name}` : 'in the open'} before the target was hit`)
          return
        }
      }
      this.prevVerticalSpeed = state.verticalSpeed
      return
    }

    if (stage.type === 'reach') {
      const at = this.reachPoint(stage)
      const c = stage.contact
      if (stage.escort) {
        // Aerial refuelling: stay within range of the receiver (in 3D). Falling out of range loses the contact slowly, not at once.
        const e = this.escortAt(stage)!
        const near = !state.onGround && Math.hypot(x - e.x, state.position.y - e.y, z - e.z) <= stage.radius
        this.dwell = near ? this.dwell + dt : Math.max(0, this.dwell - dt * 1.5)
        if (this.dwell >= stage.dwell) {
          this.notice = `${stage.escort.who} has taken its fuel and breaks away`
          this.advance()
          return
        }
      } else {
        const inside =
          !state.onGround &&
          Math.hypot(x - at.x, z - at.z) <= stage.radius &&
          state.heightAboveGround <= stage.maxAgl &&
          (!c || (state.heightAboveGround >= c.minAgl && state.airspeed >= c.minSpeed && state.airspeed <= c.maxSpeed))
        if (stage.drop) {
          this.inZone = inside
        } else {
          this.dwell = inside ? this.dwell + dt : 0
          if (this.dwell >= stage.dwell) {
            if (this.job.mission?.kind === 'searchRescue') this.notice = 'Survivors spotted! The rescue team has their position'
            this.advance()
            return
          }
        }
      }
      if (state.onGround && this.airborne) {
        const where = runwayAt(x, z)?.airport ?? airportSiteAt(x, z)
        if (where?.id === this.anchor.id) this.airborne = false
        else {
          this.fail('Landed away from the mission', `You came down ${where ? `at ${where.name}` : 'in the open'} before the task was done`)
          return
        }
      }
      this.prevVerticalSpeed = state.verticalSpeed
      return
    }

    // A landing stage.
    if (!this.touchedDown) {
      if (state.onGround && this.airborne) {
        // Inside the airport's walls counts as at the airport, runway or not: the pilot can taxi to the stand.
        const airport = runwayAt(x, z)?.airport ?? airportSiteAt(x, z)
        if (airport?.id === this.anchor.id && !this.leftAnchor) {
          this.airborne = false
        } else if (airport?.id === stage.airportId) {
          this.touchedDown = true
          this.worstSink = Math.max(this.worstSink, -this.prevVerticalSpeed)
        } else {
          this.fail('Wrong destination', `You landed ${airport ? `at ${airport.name}` : 'in the open'} instead of ${getAirport(stage.airportId).name}`)
          return
        }
      }
      this.prevVerticalSpeed = state.verticalSpeed
      return
    }
    if (stage.gate) {
      // A gate stage is over when the aircraft is parked at the stand and the passengers are off, not when it first stops.
      if (!(this.gate?.phase === 'parked' && this.gate.deplaned)) return
    } else {
      this.stoppedFor = state.onGround && state.groundSpeed < STOPPED_SPEED ? this.stoppedFor + dt : 0
      if (this.stoppedFor < 0.5) return
    }
    if (this.idx >= this.stages.length - 1) {
      this.finish()
      return
    }
    // Loading or unloading, then on to the next stage from here.
    this.anchor = getAirport(stage.airportId)
    this.loading = 4
  }

  private finish(): void {
    const plan = this.job.mission!
    const c = plan.comfort
    let ride = 1000
    ride -= Math.max(0, this.worstSink - 0.8) * 180 * c
    ride -= Math.max(0, this.maxG - 1.6) * 150 * c
    ride -= Math.max(0, this.maxBank - 35) * 6 * c
    const left = plan.free ? 0.5 : clamp(1 - this.elapsed / this.job.timeLimit, 0, 1)
    const score = ride * (1 - plan.urgency + plan.urgency * left)
    const s = finalScore(score)
    const headline = s >= 850 ? 'Mission complete, flown beautifully' : s >= 600 ? 'Mission complete' : 'Mission complete, but rough'
    this.succeed(headline, this.worstSink > this.hardSink ? 'A hard landing' : plan.title, score, [
      { label: 'Stages flown', value: this.stages.length, kind: 'count' },
      { label: 'Worst touchdown sink rate', value: -this.worstSink, kind: 'verticalSpeed' },
      ...(plan.free ? [] : [{ label: 'Time left', value: Math.max(0, this.job.timeLimit - this.elapsed), kind: 'time' as const }]),
      { label: 'Max bank', value: this.maxBank, kind: 'degrees' },
    ])
  }

  protected describe(): Description {
    const stage = this.stage
    const t = stage.type === 'land' ? getAirport(stage.airportId).center : this.reachPoint(stage)
    const km = Math.round(Math.hypot(this.pos.x - t.x, this.pos.z - t.z) / 100) / 10
    const left = Math.max(0, Math.round(this.job.timeLimit - this.elapsed))
    const clock = this.job.mission!.free ? 'no time limit' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`
    const step = `Step ${Math.min(this.idx + 1, this.stages.length)} of ${this.stages.length}`
    if (this.loading > 0) return { objective: 'Loading, stay on the ground', detail: `${step}, ${clock}`, fraction: this.idx / this.stages.length }
    if (this.touchedDown && stage.type === 'land' && stage.gate) {
      const parked = this.gate?.phase === 'parked'
      return { objective: parked ? 'Open the doors and deplane the passengers' : 'Vacate the runway, taxi to the gate and park', detail: `Follow the ground panel, ${clock}`, fraction: (this.idx + (parked ? 0.9 : 0.6)) / this.stages.length }
    }
    if (this.touchedDown && stage.type === 'land') return { objective: 'Brake to a full stop (hold B)', detail: `${stage.label}, ${clock}`, fraction: (this.idx + 0.8) / this.stages.length }
    const radar = this.job.mission!.radars?.length
      ? { level: this.detection, ceiling: this.job.mission!.ceiling ?? 150, sites: this.job.mission!.radars! }
      : null
    let extra = stage.type === 'reach' && this.dwell > 0 && !stage.escort ? `, hold it ${Math.max(0, Math.ceil(stage.dwell - this.dwell))} s` : ''
    let drop: Description['drop']
    let escort: Description['escort']
    if (stage.type === 'reach' && stage.contact) {
      // Older aerial-refuelling plans: how much has been transferred, and the window to hold.
      extra = `, fuel transferred ${Math.round((this.dwell / stage.dwell) * 100)}%. Hold ${stage.contact.minAgl}-${stage.maxAgl} m above the ground at ${Math.round(stage.contact.minSpeed * 1.944)}-${Math.round(stage.contact.maxSpeed * 1.944)} kt`
    }
    if (stage.type === 'reach' && stage.escort) {
      const e = this.escortAt(stage)!
      const d = Math.round(Math.hypot(this.pos.x - e.x, this.posY - e.y, this.pos.z - e.z))
      extra = `, ${d} m from the ${stage.escort.who}, fuel transferred ${Math.round((this.dwell / stage.dwell) * 100)}%. Stay within ${stage.radius} m of it`
      escort = { x: e.x, y: e.y, z: e.z, heading: e.heading, bank: e.bank, model: stage.escort.model, name: stage.escort.who, near: d <= stage.radius }
    }
    if (stage.type === 'reach' && stage.drop) {
      drop = { kind: stage.drop, ready: this.inZone }
      extra = this.inZone ? ', over the zone: press J to drop' : `, fly over the zone below ${stage.maxAgl} m`
    } else if (stage.type === 'reach' && !stage.escort && !stage.contact) {
      // A search area: say how high the survey has to be flown.
      extra += `, fly below ${stage.maxAgl} m (now ${Math.round(this.posAgl)} m)`
    }
    return {
      objective: stage.label,
      detail: `${this.job.mission!.title}. ${step}, ${km} km to go${extra}, ${clock}`,
      fraction: this.idx / this.stages.length,
      target: { x: t.x, z: t.z, radius: stage.type === 'reach' ? stage.radius : stage.type === 'strike' ? 120 : 300 },
      radar,
      drop,
      escort,
    }
  }
}

/**
 * A race: fly through every gate in order. Timed races also have a fixed time to do it in (the clock is the job's time limit); ranked races
 * are flown against AI rivals, and only coming first wins. No landing needed.
 */
class RaceChallenge extends BaseChallenge {
  private idx = 0
  private pos = { x: 0, z: 0 }
  private readonly gates: RaceGate[]
  private readonly start: { x: number; z: number }

  constructor(private readonly job: Job) {
    super('job', job.timeLimit)
    this.gates = job.race!.gates
    this.start = { x: getAirport(job.fromId).center.x, z: getAirport(job.fromId).center.z }
    this.pos = { ...this.start }
  }

  private distToGate(): number {
    const g = this.gates[Math.min(this.idx, this.gates.length - 1)]
    return Math.hypot(this.pos.x - g.x, this.pos.z - g.z)
  }

  private rivalStates() {
    const plan = this.job.race!
    return plan.rivals.map((r) => rivalState(plan, this.start, r, this.elapsed))
  }

  protected evaluate(state: AircraftState): void {
    const { x, z } = state.position
    this.pos = { x, z }
    const plan = this.job.race!
    // A rival across the line first has won the race.
    for (const r of plan.rivals) {
      if (this.elapsed >= rivalFinishTime(plan, this.start, r)) {
        this.fail('Race lost', `${r.name} crossed the finish line first`)
        return
      }
    }
    const g = this.gates[this.idx]
    if (state.onGround || Math.hypot(x - g.x, z - g.z) > g.radius || state.heightAboveGround > g.maxAgl || state.heightAboveGround < (g.minAgl ?? 0)) return
    this.idx++
    if (this.idx < this.gates.length) return
    const score = raceScore(this.elapsed, plan.parTime)
    const stats: ResultStat[] = [
      { label: 'Race time', value: this.elapsed, kind: 'time' },
      { label: 'Par time', value: plan.parTime, kind: 'time' },
      { label: 'Gates', value: this.gates.length, kind: 'count' },
    ]
    if (plan.rivals.length) stats.push({ label: 'Place', value: 1, kind: 'count' })
    this.succeed(plan.rivals.length ? 'Race won' : score >= 850 ? 'Race won' : 'Race finished', plan.title, score, stats)
  }

  protected describe(): Description {
    const plan = this.job.race!
    const g = this.gates[Math.min(this.idx, this.gates.length - 1)]
    const km = Math.round(this.distToGate() / 100) / 10
    const perLap = this.gates.length / plan.laps
    const lap = Math.min(plan.laps, Math.floor(this.idx / perLap) + 1)
    const par = `Par time ${clock(plan.parTime)}`
    const standing = plan.rivals.length ? `Place ${racePlace(this.idx, this.distToGate(), this.rivalStates())} of ${plan.rivals.length + 1}. ` : ''
    const left = plan.timeLimit !== null ? `${clock(Math.max(0, plan.timeLimit - this.elapsed))} left. ` : ''
    return {
      objective: plan.kind === 'reno' ? `Pylon ${(this.idx % perLap) + 1} of ${perLap}, lap ${lap} of ${plan.laps}` : `Checkpoint ${this.idx + 1} of ${this.gates.length}`,
      detail: `${standing}${left}${km} km to go, fly ${g.minAgl ? `between ${g.minAgl} and ${g.maxAgl} m` : `under ${g.maxAgl} m`}. ${par}`,
      fraction: this.idx / this.gates.length,
      target: { x: g.x, z: g.z, radius: g.radius },
    }
  }
}

/**
 * ringView is required for 'rings' and ignored otherwise. `place` is the
 * airport and runway end for take-off and landing (defaults to the home field).
 */
export function createChallenge(
  mode: GameMode,
  ringView?: RingCourseView,
  place: FlightPlace = HOME_PLACE,
  aircraftId: AircraftId = 'trainer',
  job: Job | null = null,
): Challenge {
  switch (mode) {
    case 'job':
      if (!job) throw new Error('A commercial job needs a job')
      if (job.race) return new RaceChallenge(job)
      return job.mission ? new MissionChallenge(job, aircraftId) : new JobChallenge(job, aircraftId)
    case 'gate':
    case 'arrival':
      return new GateChallenge(mode)
    case 'freeFlight':
      return new FreeFlightChallenge(mode)
    case 'takeoff':
      return new TakeoffChallenge(place, aircraftId)
    case 'landing':
      return new LandingChallenge(place, aircraftId)
    case 'lessonTakeoff':
    case 'lessonLanding':
    case 'lessonCircuit':
      return new LessonChallenge(mode, aircraftId)
    case 'rings':
      if (!ringView) throw new Error('Ring course needs a ring view')
      return new RingChallenge(ringView)
  }
}
