/**
 * Air races: a Reno-style pylon race round an airfield and a rally across the island's airfields, plus the weekly Challenge League events
 * built from the same courses. A race is a Job with a plan (gates to fly through, laps) and is timed. Pure.
 */

import { FIGHTER_IDS, getAircraft, runwayNeeded, type AircraftId } from '../config/aircraftCatalog'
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

/** Timed: fly every gate inside a fixed time. Ranked: race AI rivals through the same gates and come first. */
export type RaceMode = 'timed' | 'ranked'
export const RACE_MODES: readonly RaceMode[] = ['timed', 'ranked']
export type RaceDifficulty = 'easy' | 'normal' | 'hard'
export const RACE_DIFFICULTIES: readonly RaceDifficulty[] = ['easy', 'normal', 'hard']

/** What a difficulty changes: how big the gates are and how low they must be flown, the clock of a timed race, the rivals of a ranked one. */
export const DIFFICULTY_SETTINGS: Record<RaceDifficulty, { radius: number; agl: number; timeFactor: number; rivals: number; rivalSpeed: number }> = {
  easy: { radius: 1.5, agl: 1.4, timeFactor: 1.9, rivals: 2, rivalSpeed: 0.8 },
  normal: { radius: 1, agl: 1, timeFactor: 1.5, rivals: 3, rivalSpeed: 0.95 },
  hard: { radius: 0.75, agl: 0.8, timeFactor: 1.2, rivals: 3, rivalSpeed: 1.1 },
}

export interface RaceOptions {
  mode?: RaceMode
  difficulty?: RaceDifficulty
}

/** An AI competitor of a ranked race: it flies the gates in order at a steady speed. */
export interface RaceRival {
  name: string
  aircraftId: AircraftId
  /** Ground speed along the course (m/s). */
  speed: number
  /** Seconds after the race clock starts before it is off. */
  delay: number
}

export interface RacePlan {
  kind: RaceKind
  mode: RaceMode
  difficulty: RaceDifficulty
  /** Timed: the time (s) to fly every gate in; null for ranked races and league events. */
  timeLimit: number | null
  /** Ranked: the AI competitors. */
  rivals: RaceRival[]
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
  reno: [...FIGHTER_IDS],
  rally: ['seaplane', 'global8000', ...FIGHTER_IDS],
}

const MIN_GATE_RADIUS = 250

/** Speed the par time assumes (m/s). */
function raceSpeed(aircraftId: AircraftId): number {
  return getAircraft(aircraftId).speeds.maxOperating * 0.6
}

const RIVAL_NAMES = ['Falcon', 'Viper', 'Maverick', 'Ghost', 'Rook']
const RIVAL_DELAY_S = 20

/** The fields every plan shares that depend on the mode and the difficulty. */
function modeFields(kind: RaceKind, aircraftId: AircraftId, par: number, league: boolean, opts: RaceOptions): Pick<RacePlan, 'mode' | 'difficulty' | 'timeLimit' | 'rivals'> {
  const difficulty = opts.difficulty ?? 'normal'
  const mode = league ? 'timed' : (opts.mode ?? 'timed')
  const d = DIFFICULTY_SETTINGS[difficulty]
  const pool = RACE_AIRCRAFT[kind].filter((id) => id !== aircraftId && id !== 'seaplane' && id !== 'trainer')
  const rivals: RaceRival[] =
    mode === 'ranked' && !league
      ? Array.from({ length: d.rivals }, (_, i) => ({
          name: RIVAL_NAMES[i % RIVAL_NAMES.length],
          aircraftId: pool[i % pool.length] ?? aircraftId,
          // Each rival is a little different, so they string out along the course.
          speed: raceSpeed(aircraftId) * d.rivalSpeed * (1 - 0.04 * i),
          delay: RIVAL_DELAY_S + i * 2,
        }))
      : []
  return { mode, difficulty, timeLimit: mode === 'timed' && !league ? Math.round(par * d.timeFactor + 60) : null, rivals }
}

/** The clock reads m:ss. */
export const clock = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.round(sec) % 60).padStart(2, '0')}`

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
    timeLimit: plan.timeLimit ?? Math.round(plan.parTime * 3 + 120),
    race: plan,
  }
}

/** The Reno pylon race: four pylons on a rectangle round the field, flown low, `laps` times. */
export function renoRace(aircraftId: AircraftId, airportId: string, laps = 3, key?: string, league = false, opts: RaceOptions = {}): Job {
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
  const ds = DIFFICULTY_SETTINGS[opts.difficulty ?? 'normal']
  const maxAgl = Math.round(160 * ds.agl)
  const gates: RaceGate[] = []
  for (let l = 0; l < laps; l++) for (const c of corners) gates.push({ ...c, radius: Math.round(MIN_GATE_RADIUS * ds.radius), maxAgl })
  const par = Math.round(lengthOf(from.center, gates) / raceSpeed(aircraftId))
  const mf = modeFields('reno', aircraftId, par, league, opts)
  const plan: RacePlan = {
    kind: 'reno',
    ...mf,
    key: key ?? `reno:${airportId}:${aircraftId}:${mf.mode}:${mf.difficulty}`,
    title: `Reno air race at ${from.name}`,
    briefing: `${laps} laps round four pylons, flown low (under ${maxAgl} m). Take off, then fly through each pylon in order. ${mf.mode === 'timed' && mf.timeLimit ? `Finish inside ${clock(mf.timeLimit)}.` : mf.rivals.length ? `You race ${mf.rivals.length} rivals: come first to win.` : 'Fastest time wins.'}`,
    gates,
    laps,
    parTime: par,
    league,
  }
  return finishJob(plan, from)
}

/** The rally: a loop through the airfields near the start, each passed low, back to the start. */
export function rallyRace(aircraftId: AircraftId, airportId: string, key?: string, league = false, stops = 6, opts: RaceOptions = {}): Job {
  const from = getAirport(airportId)
  const rs = DIFFICULTY_SETTINGS[opts.difficulty ?? 'normal']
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
    gates.push({ x: next.center.x, z: next.center.z, radius: Math.round(450 * rs.radius), maxAgl: Math.round(400 * rs.agl) })
    at = next.center
  }
  gates.push({ x: from.center.x, z: from.center.z, radius: Math.round(450 * rs.radius), maxAgl: Math.round(400 * rs.agl) })
  const par = Math.round(lengthOf(from.center, gates) / raceSpeed(aircraftId))
  const mf = modeFields('rally', aircraftId, par, league, opts)
  const plan: RacePlan = {
    kind: 'rally',
    ...mf,
    key: key ?? `rally:${airportId}:${aircraftId}:${mf.mode}:${mf.difficulty}`,
    title: `Rally from ${from.name}`,
    briefing: `A ${gates.length}-checkpoint rally across the island. Fly through each checkpoint (under ${Math.round(400 * rs.agl)} m) and back to the start. ${mf.mode === 'timed' && mf.timeLimit ? `Finish inside ${clock(mf.timeLimit)}.` : mf.rivals.length ? `You race ${mf.rivals.length} rivals: come first to win.` : 'Fastest time wins.'}`,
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

/** This week's Challenge League events: the same course for everyone in the chosen aircraft, with a board for each aircraft so the scores are comparable. */
export function leagueEvents(now = Date.now(), aircraftId: AircraftId = 'f22'): LeagueEvent[] {
  const week = Math.floor(now / WEEK_MS)
  const home = HOME_AIRPORT_ID
  const name = getAircraft(aircraftId).name
  const k = (event: string) => `league:w${week}:${event}:${aircraftId}`
  const sprint = renoRace(aircraftId, home, 2, k('sprint'), true)
  const grand = renoRace(aircraftId, home, 4, k('grand'), true)
  const rally = rallyRace(aircraftId, home, k('rally'), true, 5)
  return [
    { key: k('sprint'), name: 'Pylon Sprint', blurb: `Two laps of the Reno course in the ${name}.`, job: sprint },
    { key: k('grand'), name: 'Grand Prix', blurb: `Four laps of the Reno course in the ${name}.`, job: grand },
    { key: k('rally'), name: 'Island Rally', blurb: `Five airfields and back, in the ${name}.`, job: rally },
  ]
}
