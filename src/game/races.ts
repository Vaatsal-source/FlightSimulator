/**
 * Air races: a Reno-style pylon race round an airfield and a rally across the island's airfields, plus the weekly Challenge League events
 * built from the same courses. A race is a Job with a plan (gates to fly through, laps) and is timed. Pure.
 */

import { getAircraft, runwayNeeded, type AircraftId } from '../config/aircraftCatalog'
import { AIRPORTS, getAirport, HOME_AIRPORT_ID, type AirportDef } from '../config/airports'
import type { RaceKind } from '../career/types'
import { runwayEnds } from './airportGeometry'
import type { Job } from './jobs'

export interface RaceGate {
  x: number
  z: number
  radius: number
  /** Highest the aircraft may be above the ground for the gate to count (m). */
  maxAgl: number
}

export interface RacePlan {
  kind: RaceKind
  /** Leaderboard / best-time key, e.g. "reno:central:trainer" or "league:w2931:reno". */
  key: string
  title: string
  briefing: string
  /** Every gate in order (laps already repeated). */
  gates: RaceGate[]
  laps: number
  /** A good time (s): finishing in it scores full marks. */
  parTime: number
  /** A Challenge League event: the aircraft is fixed and the score goes to the weekly board. */
  league: boolean
}

/** Aircraft that may race, and the licence each needs lives in AIRCRAFT_NEEDS. */
export const RACE_AIRCRAFT: Record<RaceKind, AircraftId[]> = {
  reno: ['trainer', 'f22', 'f18', 'f35', 'rafale', 'mig23'],
  rally: ['trainer', 'seaplane', 'global8000', 'f18', 'f35', 'rafale', 'f22', 'mig23'],
}

const MIN_GATE_RADIUS = 250

/** Speed the par time assumes (m/s). */
function raceSpeed(aircraftId: AircraftId): number {
  return getAircraft(aircraftId).speeds.maxOperating * 0.6
}

function lengthOf(from: { x: number; z: number }, gates: RaceGate[]): number {
  let at = from
  let total = 0
  for (const g of gates) {
    total += Math.hypot(g.x - at.x, g.z - at.z)
    at = g
  }
  return total
}

function finishJob(plan: RacePlan, from: AirportDef): Job {
  const dist = Math.round(lengthOf(from.center, plan.gates))
  return {
    id: plan.key,
    kind: 'cargo',
    fromId: from.id,
    fromEnd: runwayEnds(from)[0].designator,
    toId: from.id,
    payload: plan.kind === 'reno' ? 'Race' : 'Rally',
    distance: dist,
    timeLimit: Math.round(plan.parTime * 3 + 120),
    race: plan,
  }
}

/** The Reno pylon race: four pylons on a rectangle round the field, flown low, `laps` times. */
export function renoRace(aircraftId: AircraftId, airportId: string, laps = 3, key?: string, league = false): Job {
  const from = getAirport(airportId)
  const { x, z } = from.center
  const hx = 1800
  const hz = 1000
  const corners = [
    { x: x + hx, z: z - hz },
    { x: x + hx, z: z + hz },
    { x: x - hx, z: z + hz },
    { x: x - hx, z: z - hz },
  ]
  const gates: RaceGate[] = []
  for (let l = 0; l < laps; l++) for (const c of corners) gates.push({ ...c, radius: MIN_GATE_RADIUS, maxAgl: 160 })
  const par = Math.round(lengthOf(from.center, gates) / raceSpeed(aircraftId))
  const plan: RacePlan = {
    kind: 'reno',
    key: key ?? `reno:${airportId}:${aircraftId}`,
    title: `Reno air race at ${from.name}`,
    briefing: `${laps} laps round four pylons, flown low (under 160 m). Take off, then fly through each pylon in order. Fastest time wins.`,
    gates,
    laps,
    parTime: par,
    league,
  }
  return finishJob(plan, from)
}

/** The rally: a loop through the airfields near the start, each passed low, back to the start. */
export function rallyRace(aircraftId: AircraftId, airportId: string, key?: string, league = false, stops = 6): Job {
  const from = getAirport(airportId)
  const ac = getAircraft(aircraftId)
  const pool = AIRPORTS.filter((a) => a.id !== from.id && a.class !== 'carrier' && runwayNeeded(ac, a.class) !== Infinity && Math.hypot(a.center.x - from.center.x, a.center.z - from.center.z) < 45_000)
  const gates: RaceGate[] = []
  let at = from.center
  const left = [...pool]
  for (let i = 0; i < stops && left.length; i++) {
    let best = 0
    for (let k = 1; k < left.length; k++) {
      if (Math.hypot(left[k].center.x - at.x, left[k].center.z - at.z) < Math.hypot(left[best].center.x - at.x, left[best].center.z - at.z)) best = k
    }
    const next = left.splice(best, 1)[0]
    gates.push({ x: next.center.x, z: next.center.z, radius: 450, maxAgl: 400 })
    at = next.center
  }
  gates.push({ x: from.center.x, z: from.center.z, radius: 450, maxAgl: 400 })
  const par = Math.round(lengthOf(from.center, gates) / raceSpeed(aircraftId))
  const plan: RacePlan = {
    kind: 'rally',
    key: key ?? `rally:${airportId}:${aircraftId}`,
    title: `Rally from ${from.name}`,
    briefing: `A ${gates.length}-checkpoint rally across the island. Fly through each checkpoint (under 400 m) and back to the start. Fastest time wins.`,
    gates,
    laps: 1,
    parTime: par,
    league,
  }
  return finishJob(plan, from)
}

/** Score for a finished race: full marks at the par time, falling as it gets slower (100..1000). */
export const raceScore = (timeSec: number, parTime: number): number => Math.round(Math.min(1000, Math.max(100, (1000 * parTime) / Math.max(1, timeSec))))

/** The finer number sent to the league board (higher is better, 0..20000). */
export const leagueScore = (timeSec: number, parTime: number): number => Math.round(Math.min(20000, (10000 * parTime) / Math.max(1, timeSec)))

export interface LeagueEvent {
  /** The leaderboard key: a new one each week. */
  key: string
  name: string
  blurb: string
  job: Job
}

const WEEK_MS = 7 * 24 * 3600 * 1000

/** This week's Challenge League events: the same course and aircraft for everyone, so the scores are comparable. */
export function leagueEvents(now = Date.now()): LeagueEvent[] {
  const week = Math.floor(now / WEEK_MS)
  const home = HOME_AIRPORT_ID
  const sprint = renoRace('trainer', home, 2, `league:w${week}:sprint`, true)
  const grand = renoRace('trainer', home, 4, `league:w${week}:grand`, true)
  const rally = rallyRace('trainer', home, `league:w${week}:rally`, true, 5)
  return [
    { key: `league:w${week}:sprint`, name: 'Pylon Sprint', blurb: 'Two laps of the Reno course in the trainer.', job: sprint },
    { key: `league:w${week}:grand`, name: 'Grand Prix', blurb: 'Four laps of the Reno course in the trainer.', job: grand },
    { key: `league:w${week}:rally`, name: 'Island Rally', blurb: 'Five airfields and back, in the trainer.', job: rally },
  ]
}
