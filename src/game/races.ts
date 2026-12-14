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
  /** Lowest it may be (m above the ground): with `maxAgl` this is the height window the pylon must be flown through. Absent on easy courses. */
  minAgl?: number
}

/** How long the course is: the pylons sit closer together, as usual, or spread right across the island. */
export type RaceLength = 'small' | 'normal' | 'large'
export const RACE_LENGTHS: readonly RaceLength[] = ['small', 'normal', 'large']
export const LENGTH_SETTINGS: Record<RaceLength, { label: string; scale: number; laps: number; stops: number; reach: number }> = {
  small: { label: 'Small', scale: 0.6, laps: 3, stops: 4, reach: 22_000 },
  normal: { label: 'Normal', scale: 1, laps: 3, stops: 6, reach: 45_000 },
  large: { label: 'Large', scale: 4.5, laps: 2, stops: 9, reach: 90_000 },
}

/** Timed: fly every gate inside a fixed time. Ranked: race AI rivals through the same gates and come first. */
export type RaceMode = 'timed' | 'ranked'
export const RACE_MODES: readonly RaceMode[] = ['timed', 'ranked']
export type RaceDifficulty = 'easy' | 'normal' | 'hard'
export const RACE_DIFFICULTIES: readonly RaceDifficulty[] = ['easy', 'normal', 'hard']

/** What a difficulty changes: how big the gates are and how low they must be flown, the clock of a timed race, the rivals of a ranked one. */
export const DIFFICULTY_SETTINGS: Record<RaceDifficulty, { radius: number; agl: number; minAgl: number; timeFactor: number; rivals: number; rivalSpeed: number }> = {
  // minAgl: the floor of the pylon's height window (m above the ground, on a Reno course); easy has only a ceiling.
  easy: { radius: 1.5, agl: 1.4, minAgl: 0, timeFactor: 1.9, rivals: 2, rivalSpeed: 0.8 },
  normal: { radius: 1, agl: 1, minAgl: 40, timeFactor: 1.5, rivals: 3, rivalSpeed: 0.95 },
  hard: { radius: 0.75, agl: 0.8, minAgl: 55, timeFactor: 1.2, rivals: 3, rivalSpeed: 1.1 },
}

export interface RaceOptions {
  mode?: RaceMode
  difficulty?: RaceDifficulty
  length?: RaceLength
  /** The runway end the race starts from (the airport's first end when absent). */
  runwayEnd?: string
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

function finishJob(plan: RacePlan, from: AirportDef, runwayEnd?: string): Job {
  const dist = Math.round(lengthOf(from.center, plan.gates))
  return {
    id: plan.key,
    kind: 'cargo',
    fromId: from.id,
    fromEnd: runwayEnd ?? runwayEnds(from)[0].designator,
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
  const length = LENGTH_SETTINGS[opts.length ?? 'normal']
  // A long course is flown fewer laps, so it stays a race and not an afternoon.
  laps = Math.min(laps, length.laps)
  const hx = 1800 * length.scale
  const hz = 1000 * length.scale
  const corners = [
    { x: x + hx, z: z - hz },
    { x: x + hx, z: z + hz },
    { x: x - hx, z: z + hz },
    { x: x - hx, z: z - hz },
  ]
  const ds = DIFFICULTY_SETTINGS[opts.difficulty ?? 'normal']
  const maxAgl = Math.round(160 * ds.agl)
  const minAgl = ds.minAgl
  // A long course has bigger gates, so the pylons can still be found from far away.
  const radius = Math.round(MIN_GATE_RADIUS * ds.radius * (1 + 0.5 * Math.log2(Math.max(1, length.scale))))
  const gates: RaceGate[] = []
  for (let l = 0; l < laps; l++) for (const c of corners) gates.push({ ...c, radius, maxAgl, ...(minAgl > 0 ? { minAgl } : {}) })
  const par = Math.round(lengthOf(from.center, gates) / raceSpeed(aircraftId))
  const mf = modeFields('reno', aircraftId, par, league, opts)
  const plan: RacePlan = {
    kind: 'reno',
    ...mf,
    key: key ?? `reno:${airportId}:${aircraftId}:${mf.mode}:${mf.difficulty}${opts.length && opts.length !== 'normal' ? `:${opts.length}` : ''}`,
    title: `Reno air race at ${from.name}`,
    briefing: `${laps} laps round four pylons, flown ${minAgl > 0 ? `between ${minAgl} and ${maxAgl} m` : `low (under ${maxAgl} m)`}. Take off, then fly through each pylon in order. ${mf.mode === 'timed' && mf.timeLimit ? `Finish inside ${clock(mf.timeLimit)}.` : mf.rivals.length ? `You race ${mf.rivals.length} rivals: come first to win.` : 'Fastest time wins.'}`,
    gates,
    laps,
    parTime: par,
    league,
  }
  return finishJob(plan, from, opts.runwayEnd)
}

/** The rally: a loop through the airfields near the start, each passed low, back to the start. */
export function rallyRace(aircraftId: AircraftId, airportId: string, key?: string, league = false, stops = 6, opts: RaceOptions = {}): Job {
  const from = getAirport(airportId)
  const rs = DIFFICULTY_SETTINGS[opts.difficulty ?? 'normal']
  const ac = getAircraft(aircraftId)
  const length = LENGTH_SETTINGS[opts.length ?? 'normal']
  if (stops === 6) stops = length.stops
  const pool = AIRPORTS.filter((a) => a.id !== from.id && a.class !== 'carrier' && runwayNeeded(ac, a.class) !== Infinity && Math.hypot(a.center.x - from.center.x, a.center.z - from.center.z) < length.reach)
  const gates: RaceGate[] = []
  let at = from.center
  const left = [...pool]
  for (let i = 0; i < stops && left.length; i++) {
    let best = 0
    for (let k = 1; k < left.length; k++) {
      if (Math.hypot(left[k].center.x - at.x, left[k].center.z - at.z) < Math.hypot(left[best].center.x - at.x, left[best].center.z - at.z)) best = k
    }
    const next = left.splice(best, 1)[0]
    gates.push({ x: next.center.x, z: next.center.z, radius: Math.round(450 * rs.radius), maxAgl: Math.round(400 * rs.agl), ...(rs.minAgl > 0 ? { minAgl: Math.round(rs.minAgl * 2.5) } : {}) })
    at = next.center
  }
  gates.push({ x: from.center.x, z: from.center.z, radius: Math.round(450 * rs.radius), maxAgl: Math.round(400 * rs.agl), ...(rs.minAgl > 0 ? { minAgl: Math.round(rs.minAgl * 2.5) } : {}) })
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
  return finishJob(plan, from, opts.runwayEnd)
}

/** The online race's setup as the plan the server and every client agree on: the Reno course round the room's airport. */
export function onlineRacePlan(setup: { mode: RaceMode; difficulty: RaceDifficulty; length: RaceLength; airportId: string; runwayEnd: string }, aircraftId: AircraftId = 'trainer'): { job: Job; runwayEnd: string } {
  const from = getAirport(setup.airportId)
  const ends = runwayEnds(from)
  const runwayEnd = ends.some((e) => e.designator === setup.runwayEnd) ? setup.runwayEnd : ends[0].designator
  const job = renoRace(aircraftId, setup.airportId, 3, undefined, false, { mode: setup.mode, difficulty: setup.difficulty, length: setup.length, runwayEnd })
  return { job, runwayEnd }
}

/** The gates of an online race. */
export function onlinePlanGates(setup: Parameters<typeof onlineRacePlan>[0]): RaceGate[] {
  return onlineRacePlan(setup).job.race!.gates
}

/** A race setup with its runway end spelled out, or null when the airport does not exist or is a ship or a seaport (a race starts from a runway). */
export function normaliseRaceSetup<T extends { airportId: string; runwayEnd: string }>(setup: T): T | null {
  try {
    const from = getAirport(setup.airportId)
    if (from.class === 'carrier' || from.class === 'seaport') return null
    const ends = runwayEnds(from)
    if (setup.runwayEnd !== '' && !ends.some((e) => e.designator === setup.runwayEnd)) return null
    return { ...setup, runwayEnd: setup.runwayEnd || ends[0].designator }
  } catch {
    return null
  }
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
