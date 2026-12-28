/**
 * Ground operations for the gate departure: where the aircraft is parked, the
 * taxi route from the stand to the runway hold line and onto the runway, and
 * the phase machine (cold and dark, engine start, taxi, hold short, line up,
 * take-off) with its ATC messages and checklist. Pure: the session feeds it
 * the aircraft's state and publishes what it reports.
 */

import { getAircraft, type AircraftId } from '../config/aircraftCatalog'
import { getAirport } from '../config/airports'
import {
  airportLayout,
  airportRunways,
  endsOf,
  getRunwayEnd,
  headingVector,
  inRect,
  toLocal,
  type RunwayEnd,
} from './airportGeometry'
import type { SpawnState } from '../simulation/types'
import type { ServicesView } from './gateServices'
import type { FlightPlace } from './spawns'
import { visualScaleFor } from '../config/delhiScale'
import { planDelhiDeparture, type DelhiRouteInputs } from './delhiRoutes'
import { CITY_AIRPORT_ID } from '../config/cityWorld'

export interface Pt {
  x: number
  z: number
}

export interface TaxiRoute {
  airportId: string
  /** A departure runs from the stand to the runway, an arrival from the runway to the stand. */
  kind: 'departure' | 'arrival'
  /** Where the aircraft is parked and which way it faces. */
  stand: Pt & { headingDeg: number }
  /** Stand, taxiway, connector, hold-short point, runway centreline, line-up point. */
  points: Pt[]
  /** Index in `points` of the hold-short line. */
  holdIndex: number
  /** Index of the line-up point, and the heading to hold there. */
  lineUpIndex: number
  /** The runway end the route leads to: on the primary runway, or on a runway parallel to it. */
  end: RunwayEnd
  /** The jet bridge at the stand: where it is rooted, which way it reaches, how far, and how high its floor is. */
  bridge: { base: Pt; dir: Pt; length: number; floorY: number; doorWorld: Pt; side: Pt }
}

/** Left-hand front door of each airliner, in the body frame (x right, y up, z aft; metres from the CG). */
const DOORS: Partial<Record<AircraftId, { x: number; y: number; z: number }>> = {
  a320: { x: -1.98, y: 0.2, z: -11.9 },
  a220: { x: -1.73, y: 0.1, z: -14.2 },
  a350: { x: -2.98, y: 0.4, z: -25.5 },
  global8000: { x: -1.25, y: 0.1, z: -13.2 },
}
/** The extra fleet has no measured door: the A320's, stretched to the length (and height) of the aircraft. */
function doorFor(id: AircraftId): { x: number; y: number; z: number } {
  const g = getAircraft(id).geometry
  const t = getAircraft('a320').geometry
  const d = DOORS.a320!
  return { x: d.x * (g.wingspan > 50 ? 1.5 : g.length / t.length), y: d.y * (g.height / t.height), z: d.z * (g.length / t.length) }
}
/** Docked reach of the bridge, from the terminal pod to the door (m). */
export const BRIDGE_LENGTH = 24
/** The nose stops this far short of the apron edge (m), and the bridge reaches this far sideways (along the terminal) from the door (m). */
const NOSE_GAP = 9
const BRIDGE_SIDE = 15
/** The bridge's rotunda stands on the gate pod of the terminal, this far beyond the apron edge (m): the pod's apron face is at 15 m. */
const BRIDGE_ROOT = 14.5
/** From the cab's centre to the skin of the fuselage: half the cab and the bellows (m). */
const CAB_REACH = 2.7

const RAD = Math.PI / 180

/** What the routes of the Delhi airport need of the aircraft. */
export function delhiInputs(place: FlightPlace, aircraftId: AircraftId): DelhiRouteInputs {
  const d0 = DOORS[aircraftId] ?? doorFor(aircraftId)
  const g = getAircraft(aircraftId).geometry
  // The aircraft is drawn smaller in the Delhi map (delhiScale.ts): its door, its nose and its wheels are where the drawing has them.
  const k = visualScaleFor(g.wingspan)
  const door = { x: d0.x * k, y: d0.y * k, z: d0.z * k }
  return { airportId: place.airportId, runwayEnd: place.runwayEnd, door, gearDrop: -g.gear.mainLeft.y * k, noseReach: 0.53 * g.length * k, wingspan: g.wingspan * k, length: g.length * k }
}

/** Hold-short line, from the runway edge (m). */
const HOLD_OFFSET = 38
/** Line-up point, along the runway from the threshold (m). */
const LINEUP_ALONG = 90

function headingOf(dx: number, dz: number): number {
  return ((Math.atan2(dx, -dz) / RAD) % 360 + 360) % 360
}

/**
 * The runway end a gate departure uses for the chosen place. Any runway of the airport may be assigned (not only the one beside the
 * terminal): the place's own end when it is on the primary runway or on a runway parallel to it, otherwise (a crossing runway has no
 * taxiway of its own) the primary-runway end whose heading is most nearly the same.
 */
function departureEnd(place: FlightPlace): RunwayEnd {
  const wanted = getRunwayEnd(place.airportId, place.runwayEnd)
  const primary = airportRunways(wanted.airport)[0]
  if (wanted.runway.index !== 0 && (wanted.runway.def.headingDeg - primary.def.headingDeg) % 180 === 0) return wanted
  const ends = endsOf(primary)
  const diff = (e: RunwayEnd) => Math.abs((((e.headingDeg - wanted.headingDeg) % 360) + 540) % 360 - 180)
  return diff(ends[0]) <= diff(ends[1]) ? ends[0] : ends[1]
}

/** Parking stand and the full route for a gate departure from `place`. */
export function planTaxiRoute(place: FlightPlace, aircraftId: AircraftId = 'a320', reroll = false): TaxiRoute {
  // Indira Gandhi International has its real stands and taxiways (see delhiRoutes.ts), not the layout the game's own airports share.
  if (place.airportId === CITY_AIRPORT_ID) return planDelhiDeparture({ ...delhiInputs(place, aircraftId), reroll })
  const end = departureEnd(place)
  const airport = end.airport
  const layout = airportLayout(airport)
  const primary = airportRunways(airport)[0]
  const h = primary.def.headingDeg
  const d = headingVector(h)
  const right = { x: -d.z, z: d.x }
  const at = (along: number, across: number): Pt => ({
    x: primary.rect.cx + d.x * along + right.x * across,
    z: primary.rect.cz + d.z * along + right.z * across,
  })

  const taxiAcross = toLocal(primary.rect, layout.taxiway.cx, layout.taxiway.cz).across
  const apronAcross = toLocal(primary.rect, layout.apron.cx, layout.apron.cz).across
  // Parked nose-in: the nose points at the terminal and the left-hand door is at the front, so the jet bridge reaches it from the front-left and the
  // pushback takes the aircraft straight back, away from the building, before the nose swings round to the taxiway. The nose stops a few metres
  // short of the apron edge, and the bridge's rotunda stands on the terminal's gate pod.
  const door = DOORS[aircraftId] ?? doorFor(aircraftId)
  const apronFar = apronAcross + layout.apron.width / 2
  const noseReach = 0.53 * getAircraft(aircraftId).geometry.length
  const standAcross = apronFar - NOSE_GAP - noseReach
  // The terminal's gate pod for this stand is at gateAlong; the aircraft stands to one side of it, so that the bridge, which leaves the pod straight
  // out from the building and swings round to the door, meets the left-hand door at an angle.
  const gateAlong = -0.22 * layout.apron.length
  const standAlong = gateAlong - (Math.abs(door.x) + BRIDGE_SIDE)
  const stand = at(standAlong, standAcross)
  const standHeading = headingOf(right.x, right.z)
  const doorFwd = -door.z // metres ahead of the centre of gravity
  const doorAlong = standAlong + Math.abs(door.x) // the left side faces +along
  const doorAcross = standAcross + doorFwd
  const gearDrop = -getAircraft(aircraftId).geometry.gear.mainLeft.y
  // The bridge runs from the rotunda on the gate pod diagonally to the cab, which stands square on to the fuselage with its bellows touching the skin
  // at the door (the cab's centre is CAB_REACH metres out from the door).
  const doorWorld = at(doorAlong, doorAcross)
  const base = at(gateAlong, apronFar + BRIDGE_ROOT)
  const cab = { x: doorWorld.x + d.x * CAB_REACH, z: doorWorld.z + d.z * CAB_REACH }
  const bridgeLength = Math.hypot(cab.x - base.x, cab.z - base.z)
  const bridgeDir = { x: (cab.x - base.x) / bridgeLength, z: (cab.z - base.z) / bridgeLength }

  // The connector nearest the threshold of the departure end.
  const len = primary.def.length
  const towardsEnd = end.headingDeg === h ? -1 : 1
  const connectorAlong = towardsEnd * 0.5 * (len - layout.taxiway.width)
  const holdAcross = primary.def.width / 2 + HOLD_OFFSET
  const thresholdAlong = towardsEnd * (len / 2)
  const lineUpAlong = thresholdAlong - towardsEnd * LINEUP_ALONG

  // Out from the stand straight back to the taxiway, then along it towards the connector.
  const towardsConnector = connectorAlong >= standAlong ? 1 : -1
  const points: Pt[] = [
    stand,
    at(standAlong, (standAcross + taxiAcross) / 2),
    at(standAlong + towardsConnector * 40, taxiAcross),
    at(connectorAlong, taxiAcross),
    at(connectorAlong, holdAcross),
    at(connectorAlong, 0),
    at(lineUpAlong, 0),
  ]
  let holdIndex = 4
  let lineUpIndex = 6
  if (end.runway.index !== 0) {
    const rw = end.runway
    const acrossR = rw.def.across ?? 0
    const alongR = rw.def.along ?? 0
    const side = Math.sign(acrossR) || 1
    const own = layout.runwayTaxiways[rw.index]
    const parallelConnector = alongR + towardsEnd * 0.45 * (rw.def.length - layout.taxiway.width)
    const parallelLineUp = alongR + towardsEnd * (rw.def.length / 2) - towardsEnd * LINEUP_ALONG
    const holdR = acrossR - side * (rw.def.width / 2 + HOLD_OFFSET)
    if (own) {
      // A runway with a taxiway of its own: along the apron taxiway to the link at the end of the primary, across the primary runway and
      // along the runway's own taxiway, then out its connector to the hold-short line and the runway.
      const ownAcross = toLocal(primary.rect, own.cx, own.cz).across
      points.length = 0
      points.push(
        stand,
        at(standAlong, (standAcross + taxiAcross) / 2),
        at(standAlong + towardsConnector * 40, taxiAcross),
        at(connectorAlong, taxiAcross),
        at(connectorAlong, holdAcross),
        at(connectorAlong, 0),
        at(connectorAlong, ownAcross),
        at(parallelConnector, ownAcross),
        at(parallelConnector, holdR),
        at(parallelConnector, acrossR),
        at(parallelLineUp, acrossR),
      )
      holdIndex = 8
      lineUpIndex = 10
    } else {
      // A smaller airport: the route crosses the primary runway at its end connector, runs along the primary to the connector of the parallel
      // runway nearest the departure end, crosses to it, holds short of it, and lines up on its threshold.
      points.length = 5
      points.push(at(connectorAlong, 0), at(parallelConnector, 0), at(parallelConnector, holdR), at(parallelConnector, acrossR), at(parallelLineUp, acrossR))
      holdIndex = 7
      lineUpIndex = 9
    }
  }
  return {
    airportId: airport.id,
    kind: 'departure',
    stand: { ...stand, headingDeg: standHeading },
    points,
    holdIndex,
    lineUpIndex,
    end,
    bridge: {
      base,
      // From the terminal towards the aircraft: diagonally back and towards the aircraft's left side.
      dir: bridgeDir,
      length: bridgeLength,
      floorY: gearDrop + door.y - 0.9,
      doorWorld,
      // Which way the boarding stairs come in from: square on to the left side of the fuselage.
      side: { x: -d.x, z: -d.z },
    },
  }
}

/** The spawn for a gate departure: parked on the stand, engines off, brakes set by the session. */
export function gateStandSpawn(place: FlightPlace, aircraftId: AircraftId): SpawnState {
  const route = planTaxiRoute(place, aircraftId, true)
  return {
    position: { x: route.stand.x, y: getAirport(route.airportId).elevation, z: route.stand.z },
    headingDeg: route.stand.headingDeg,
    airspeed: 0,
    throttle: 0,
    flaps: 0,
    onGround: true,
    engineRunning: false,
  }
}

/** Path length from `from` along the route points up to `toIndex`. */
export function routeDistance(points: readonly Pt[], from: Pt, nextIndex: number, toIndex: number): number {
  if (nextIndex > toIndex) return 0
  let total = Math.hypot(points[nextIndex].x - from.x, points[nextIndex].z - from.z)
  for (let i = nextIndex; i < toIndex; i++) total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z)
  return total
}

function segmentDistance(a: Pt, b: Pt, p: Pt): number {
  const abx = b.x - a.x
  const abz = b.z - a.z
  const l2 = abx * abx + abz * abz
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / l2)) : 0
  return Math.hypot(p.x - (a.x + abx * t), p.z - (a.z + abz * t))
}

/** Distance from `p` to the nearest point of the polyline segment list. */
export function distanceToRoute(points: readonly Pt[], p: Pt, fromIndex = 0): number {
  let best = Infinity
  for (let i = Math.max(0, fromIndex - 1); i < points.length - 1; i++) best = Math.min(best, segmentDistance(points[i], points[i + 1], p))
  return best
}

// -------------------------------------------------------------------- phases

export type GroundPhase = 'coldDark' | 'pushback' | 'starting' | 'taxi' | 'holdShort' | 'lineUp' | 'takeoff' | 'airborne'

const PHASE_ORDER: readonly GroundPhase[] = ['coldDark', 'pushback', 'starting', 'taxi', 'holdShort', 'lineUp', 'takeoff', 'airborne']
const phaseAtLeast = (p: GroundPhase, q: GroundPhase): boolean => PHASE_ORDER.indexOf(p) >= PHASE_ORDER.indexOf(q)

export interface GroundInputs {
  x: number
  z: number
  headingDeg: number
  /** m/s over the ground. */
  groundSpeed: number
  onGround: boolean
  heightAboveGround: number
  engineRunning: boolean
  /** 0..1 during a start. */
  engineStart: number
  parkingBrake: boolean
  /** Flap lever 0..1. */
  flaps: number
  /** Seconds of simulation time. */
  time: number
  /** The turnaround at the stand, when the aircraft has one: whether it is finished, what is in the way, and whether it is loaded. */
  servicesReady?: boolean
  servicesBlocker?: string | null
  loaded?: boolean
  /** The whole turnaround as the services report it: the checklist follows it step by step. */
  services?: ServicesView
  /** The tug is pushing the aircraft back. */
  pushing?: boolean
  /** The tug has finished: the aircraft is off its stand, facing the taxiway. */
  pushbackDone?: boolean
  /** The nearest other aircraft ahead on the taxiway, if any. */
  traffic?: { distance: number; hit: boolean } | null
  /** Another aircraft is lined up or rolling on the runway. */
  runwayBusy?: boolean
}

export interface ChecklistItem {
  id: string
  label: string
  done: boolean
}

export interface GroundView {
  phase: GroundPhase | import('./arrivalOps').ArrivalPhase
  /** The latest radio call or prompt. */
  atc: string
  /** A caution about the current taxi, or null. */
  warning: string | null
  checklist: ChecklistItem[]
  /** Guidance to the next waypoint of the route, or null before the engines run and after the line-up. */
  taxi: { distanceToHold: number; bearingRelDeg: number; nextIndex: number } | null
  /** Take-off clearance has been given. */
  cleared: boolean
  /** The turnaround at the stand (bridge, doors, fuel, passengers, loadsheet); null for aircraft without one. */
  services: ServicesView | null
  /** The next runway the taxi route crosses (not the one for the take-off), and the distance to it along the route (m); null when there is none. */
  crossing?: { name: string; distance: number } | null
  /** The tug at the nose wheel: coming up to it, pushing, or leaving; null when there is none. */
  tug: { stage: 'connecting' | 'pushing' | 'disconnecting'; progress: number } | null
}

/** Faster than this on the taxiway is flagged (m/s, about 16 kt). */
export const TAXI_SPEED_LIMIT = 8.5
/** Within this of a waypoint counts as passing it (m). */
const WAYPOINT_RADIUS = 28
/** Stopped within this of the hold line (m). */
const HOLD_RADIUS = 32
/** Seconds stopped at the hold line before the take-off clearance. */
const CLEARANCE_DELAY = 4
/** Off the route by more than this is flagged on the taxiway (m). */
const OFF_ROUTE = 30

export class GroundOps {
  private _phase: GroundPhase = 'coldDark'
  private atc: string
  private warning: string | null = null
  private cleared = false
  private nextIndex = 1
  private stoppedAt: number | null = null
  private sawEngines = false
  private view_: GroundView
  /** Steps of the departure that happen once and stay done: the bridge (or stairs) has come to the door, the doors have been opened, the tug has finished. */
  private docked = false
  private doorsOpened = false
  private pushedBack = false
  /** A refusal ("the passengers are not aboard") and the time until which it is shown. */
  private refusal: { text: string; until: number } | null = null
  private lastTime = 0

  constructor(
    private readonly route: TaxiRoute,
    private readonly takeoffFlaps: number,
    private readonly hasServices = false,
  ) {
    this.atc = this.say(
      'Tower',
      hasServices
        ? 'cold and dark at the gate. Bring the jet bridge (or the stairs), open the doors, board the passengers and refuel, then close up. Switch on the battery, the beacon and the seat-belt sign, ask for the pushback (T), and only then start the engines.'
        : 'cold and dark. Start the engines and release the parking brake.',
    )
    this.view_ = this.build(null)
  }

  get phase(): GroundPhase {
    return this._phase
  }

  get view(): GroundView {
    return this.view_
  }

  private get code(): string {
    return getAirport(this.route.airportId).code
  }

  private say(who: 'Ground' | 'Tower', text: string): string {
    return `${this.code} ${who}: ${text}`
  }

  private runwayName(): string {
    return this.route.end.designator
  }

  update(i: GroundInputs): GroundView {
    const route = this.route
    const here: Pt = { x: i.x, z: i.z }
    const rect = route.end.runway.rect

    // Pushback: from the stand, tail-first, before the engines start.
    if (i.pushing && this._phase === 'coldDark') {
      this._phase = 'pushback'
      this.atc = this.say('Ground', 'pushback approved. The tug has the brakes: hands off the controls.')
    } else if (!i.pushing && this._phase === 'pushback') {
      this._phase = 'coldDark'
      this.atc = this.say('Ground', 'pushback complete. Set the parking brake and start the engines.')
    }

    // Engines: cold and dark until the start begins, then the taxi once they run.
    if (this._phase === 'coldDark' && (i.engineStart > 0 || i.engineRunning)) {
      this._phase = i.engineRunning ? 'taxi' : 'starting'
      if (this._phase === 'starting') this.atc = this.say('Ground', 'engine start approved.')
    }
    if (!i.engineRunning && i.engineStart === 0 && this._phase === 'starting') this._phase = 'coldDark' // aborted
    if (i.engineRunning && !this.sawEngines) {
      this.sawEngines = true
      if (!phaseAtLeast(this._phase, 'taxi')) {
        this._phase = 'taxi'
        this.atc = this.say(
          'Ground',
          `taxi to runway ${this.runwayName()} and hold short. Release the parking brake (K), keep under 15 knots.`,
        )
      }
    }
    if (!i.engineRunning && this.sawEngines && !phaseAtLeast(this._phase, 'takeoff')) {
      // Shut down again on the ground: back to the start.
      this.sawEngines = false
      this._phase = i.engineStart > 0 ? 'starting' : 'coldDark'
      this.nextIndex = Math.max(this.nextIndex, 1)
    }

    this.lastTime = i.time
    const sv = i.services
    if (sv) {
      if (sv.access) this.docked = true
      if (this.docked && sv.doorsOpen) this.doorsOpened = true
    }
    if (i.pushbackDone) this.pushedBack = true

    this.warning = null
    if (this._phase === 'coldDark' && this.hasServices && !sv && i.servicesBlocker) {
      this.warning = `Turnaround not finished: ${i.servicesBlocker}.`
    }
    if (this.refusal && i.time < this.refusal.until) this.warning = this.refusal.text
    if (this._phase === 'taxi' || this._phase === 'holdShort') {
      // Progress follows the nearest stretch of the route, so cutting a corner does not leave the guidance behind.
      let bestSeg = -1
      let bestD = Infinity
      for (let sg = Math.max(0, this.nextIndex - 1); sg < route.holdIndex; sg++) {
        const d = segmentDistance(route.points[sg], route.points[sg + 1], here)
        if (d < bestD - 1e-6) {
          bestD = d
          bestSeg = sg
        }
      }
      if (bestSeg + 1 > this.nextIndex && bestD < 60) this.nextIndex = bestSeg + 1
      // Advance past the waypoints we have reached.
      while (this.nextIndex < route.holdIndex && Math.hypot(route.points[this.nextIndex].x - i.x, route.points[this.nextIndex].z - i.z) < WAYPOINT_RADIUS) {
        this.nextIndex++
      }
      if (this._phase === 'taxi') {
        if (i.traffic?.hit) this.warning = 'Too close to the aircraft ahead: stop and hold position.'
        else if (i.traffic && i.traffic.distance < 90 && i.groundSpeed > 3) {
          this.warning = 'Traffic ahead: slow down and keep your distance.'
        } else if (i.groundSpeed > TAXI_SPEED_LIMIT) this.warning = 'Slow down: taxi speed is 15 knots at most.'
        else if (distanceToRoute(route.points, here, this.nextIndex) > OFF_ROUTE && !inRect(rect, i.x, i.z, 20)) {
          this.warning = 'Off the taxiway: return to the yellow lights.'
        }
        if (inRect(rect, i.x, i.z, 0) && !this.cleared) {
          this.warning = 'Runway incursion: hold short until cleared.'
        }
        const toHold = Math.hypot(route.points[route.holdIndex].x - i.x, route.points[route.holdIndex].z - i.z)
        if (this.nextIndex >= route.holdIndex && toHold < HOLD_RADIUS && i.groundSpeed < 3) {
          this._phase = 'holdShort'
          this.stoppedAt = i.time
          this.atc = this.say('Tower', `runway ${this.runwayName()}, hold short.`)
        }
      }
      if (this._phase === 'holdShort') {
        if (i.groundSpeed < 1.5) {
          if (this.stoppedAt === null) this.stoppedAt = i.time
          if (!this.cleared && i.runwayBusy) {
            this.warning = null
            this.atc = this.say('Tower', `runway ${this.runwayName()}, hold short: traffic on the runway.`)
            this.stoppedAt = i.time
          } else if (!this.cleared && i.time - this.stoppedAt >= CLEARANCE_DELAY) {
            this.cleared = true
            this.atc = this.say('Tower', `runway ${this.runwayName()}, wind calm, cleared for take-off. Line up and go.`)
          }
        } else this.stoppedAt = null
      }
    }

    const onRunway = inRect(rect, i.x, i.z, 0)
    if (this.cleared && onRunway && (this._phase === 'holdShort' || this._phase === 'taxi')) {
      const diff = Math.abs((((i.headingDeg - route.end.headingDeg) % 360) + 540) % 360 - 180)
      if (diff < 25) {
        this._phase = 'lineUp'
        this.atc = this.say('Tower', `lined up runway ${this.runwayName()}: flaps ${this.takeoffFlaps > 0 ? 'for take-off' : 'up'}, throttle up when ready.`)
      }
    }
    if (this._phase === 'lineUp' && (i.groundSpeed > 15 || !i.onGround)) {
      this._phase = 'takeoff'
      this.atc = this.say('Tower', 'rolling. Rotate at your rotation speed.')
    }
    if (phaseAtLeast(this._phase, 'lineUp') && !i.onGround && i.heightAboveGround > 15) {
      if (this._phase !== 'airborne') this.atc = this.say('Tower', 'airborne. Contact departure, good day.')
      this._phase = 'airborne'
    }

    this.view_ = this.build(i)
    return this.view_
  }

  /** The turnaround's steps in the order they are done at a real gate. */
  private serviceSteps(sv: ServicesView): ChecklistItem[] {
    return [
      { id: 'access', label: sv.access === 'stairs' ? 'Stairs at the door' : 'Jet bridge (or stairs) at the door', done: this.docked },
      { id: 'doorsOpen', label: 'Doors open', done: this.doorsOpened },
      { id: 'boarded', label: 'Passengers boarded', done: sv.boarded },
      { id: 'fuelled', label: 'Fuel loaded', done: sv.fuelled },
      { id: 'doorsClosed', label: 'Doors closed', done: this.doorsOpened && !sv.doorsOpen },
      { id: 'accessAway', label: 'Bridge retracted, stairs away', done: this.docked && sv.bridge === 'retracted' && sv.stairs === 'retracted' },
      { id: 'switches', label: 'Battery, beacon and seat-belt sign on', done: sv.battery && sv.beacon && sv.seatbelt },
    ]
  }

  /** What still has to be done before the pushback (stage 'pushback') or the engine start (stage 'engines'), in order; empty when it can go ahead. */
  requirements(stage: 'pushback' | 'engines', sv: ServicesView | null): string[] {
    if (!this.hasServices || !sv) return []
    const need: string[] = []
    if (!this.docked) need.push('bring the jet bridge or the stairs to the door')
    if (!this.doorsOpened) need.push('open the doors')
    if (!sv.boarded) need.push('board the passengers')
    if (!sv.fuelled) need.push('refuel the aircraft')
    if (sv.sheet.overweight) need.push('reduce the load: the aircraft is overweight')
    else if (!sv.sheet.cgInLimits) need.push('rebalance the cabin: the centre of gravity is out of limits')
    if (sv.doorsOpen) need.push('close the doors')
    if (sv.bridge !== 'retracted' || sv.stairs !== 'retracted') need.push('retract the jet bridge or drive the stairs away')
    if (!sv.battery) need.push('switch the battery on')
    if (!sv.beacon) need.push('switch the beacon on')
    if (!sv.seatbelt) need.push('switch the seat-belt sign on')
    if (stage === 'engines' && !this.pushedBack) need.push('have the tug push the aircraft back from the stand')
    return need
  }

  /** A refused action: shown as the warning for a few seconds. */
  refuse(text: string): void {
    this.refusal = { text, until: this.lastTime + 7 }
    this.warning = text
    this.view_ = { ...this.view_, warning: text }
  }

  /** The runways the route crosses on its way to the hold: the point (segment and offset) where each is entered. */
  private crossings: { seg: number; s: number; name: string }[] | null = null

  private findCrossings(): { seg: number; s: number; name: string }[] {
    if (this.crossings) return this.crossings
    const route = this.route
    const out: { seg: number; s: number; name: string }[] = []
    const rws = airportRunways(getAirport(route.airportId)).filter((r) => r !== route.end.runway && r.index !== route.end.runway.index)
    const seen = new Set<number>()
    for (let sg = 0; sg < route.holdIndex; sg++) {
      const a = route.points[sg], b = route.points[sg + 1]
      const len = Math.hypot(b.x - a.x, b.z - a.z)
      for (let s = 0; s < len; s += 15) {
        const x = a.x + ((b.x - a.x) * s) / len, z = a.z + ((b.z - a.z) * s) / len
        for (const r of rws) {
          if (seen.has(r.index) || !inRect(r.rect, x, z, 0)) continue
          seen.add(r.index)
          out.push({ seg: sg, s, name: endsOf(r).map((e) => e.designator).join('/') })
        }
      }
    }
    this.crossings = out
    return out
  }

  private build(i: GroundInputs | null): GroundView {
    const route = this.route
    const taxiing = this._phase === 'taxi' || this._phase === 'holdShort'
    let taxi: GroundView['taxi'] = null
    if (i && (taxiing || this._phase === 'lineUp') && this.sawEngines) {
      const target = route.points[Math.min(this.nextIndex, route.lineUpIndex)]
      const bearing = headingOf(target.x - i.x, target.z - i.z)
      taxi = {
        distanceToHold: routeDistance(route.points, { x: i.x, z: i.z }, Math.min(this.nextIndex, route.holdIndex), route.holdIndex),
        bearingRelDeg: (((bearing - i.headingDeg) % 360) + 540) % 360 - 180,
        nextIndex: this.nextIndex,
      }
    }
    let crossing: GroundView['crossing'] = null
    if (i && taxiing && this.sawEngines) {
      const pts = route.points
      for (const c of this.findCrossings()) {
        if (c.seg + 1 < this.nextIndex) continue
        let d: number
        if (c.seg < this.nextIndex) d = Math.max(0, c.s - Math.hypot(i.x - pts[c.seg].x, i.z - pts[c.seg].z)) // on that stretch already
        else {
          d = Math.hypot(pts[this.nextIndex].x - i.x, pts[this.nextIndex].z - i.z)
          for (let k = this.nextIndex; k < c.seg; k++) d += Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].z - pts[k].z)
          d += c.s
        }
        crossing = { name: c.name, distance: d }
        break
      }
    }
    const phase = this._phase
    return {
      phase,
      crossing,
      atc: this.atc,
      warning: this.warning,
      cleared: this.cleared,
      taxi,
      services: null,
      tug: null,
      checklist: [
        ...(this.hasServices && i?.services
          ? this.serviceSteps(i.services)
          : this.hasServices
            ? [
                { id: 'loaded', label: 'Fuel and passengers aboard', done: i?.loaded ?? false },
                { id: 'closed', label: 'Doors closed, bridge retracted', done: i?.servicesReady ?? false },
              ]
            : []),
        ...(this.hasServices && i?.services ? [{ id: 'pushback', label: 'Pushed back from the stand', done: this.pushedBack }] : []),
        { id: 'engines', label: 'Engines running', done: this.sawEngines && (i?.engineRunning ?? false) },
        { id: 'brake', label: 'Parking brake released', done: this.sawEngines && i !== null && !i.parkingBrake },
        { id: 'flaps', label: 'Flaps set for take-off', done: i !== null && Math.abs(i.flaps - this.takeoffFlaps) < 0.05 },
        { id: 'taxi', label: 'Taxied to the hold-short line', done: phaseAtLeast(phase, 'holdShort') },
        { id: 'clearance', label: 'Take-off clearance received', done: this.cleared },
        { id: 'lineup', label: 'Lined up on the runway', done: phaseAtLeast(phase, 'lineUp') },
      ],
    }
  }
}
