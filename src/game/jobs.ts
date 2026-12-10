/**
 * Commercial jobs: carry something from the runway you start on to another
 * airport, within a time limit. Pure data and generation, no React.
 */

import { getAircraft, runwayNeeded, type AircraftId } from '../config/aircraftCatalog'
import { AIRPORTS, getAirport, type AirportDef } from '../config/airports'
import { longestRunway, runwayEnds } from './airportGeometry'

import type { MissionPlan } from './missions'
import type { RacePlan } from './races'

export type JobKind = 'passengers' | 'cargo' | 'medical'

export interface Job {
  /** Unique within a board, used as a React key. */
  id: string
  kind: JobKind
  fromId: string
  /** Runway end the flight starts on at `fromId`. */
  fromEnd: string
  toId: string
  /** What is being carried, e.g. "148 passengers". */
  payload: string
  /** Straight-line distance between the two airports (m). */
  distance: number
  /** Seconds from the start of the flight. */
  timeLimit: number
  /** A career mission: the stages to fly, in order. Without it the job is a plain delivery to `toId`. */
  mission?: MissionPlan
  /** A race or league event: gates to fly through, timed. */
  race?: RacePlan
}

/** Aircraft offered in Commercial mode. */
export const COMMERCIAL_AIRCRAFT: readonly AircraftId[] = ['a220', 'a320', 'a350', 'global8000', 'seaplane', 'glider', 'perlan', 'f22']

export const JOB_KIND_LABEL: Record<JobKind, string> = {
  passengers: 'Passengers',
  cargo: 'Cargo',
  medical: 'Medical flight',
}

/** What each aircraft can carry; the single-seat F-22 only takes an urgent package. */
export function jobKindsFor(aircraftId: AircraftId): JobKind[] {
  switch (aircraftId) {
    case 'a220':
    case 'a320':
    case 'a350':
      return ['passengers', 'cargo']
    case 'global8000':
      return ['passengers', 'medical']
    case 'seaplane':
      return ['passengers', 'cargo', 'medical']
    case 'glider':
    case 'perlan':
      return ['cargo']
    case 'f22':
      return ['cargo']
    default:
      return ['cargo']
  }
}

const SEATS: Partial<Record<AircraftId, [number, number]>> = {
  a220: [60, 120],
  a320: [90, 150],
  a350: [180, 300],
  global8000: [4, 12],
  seaplane: [1, 3],
}

/** Average speed (m/s) the time limit assumes. */
export function jobCruiseSpeed(aircraftId: AircraftId): number {
  return getAircraft(aircraftId).speeds.maxOperating * 0.65
}

const MIN_DISTANCE = 12_000

/** Time allowed for a leg: slack over a straight-line cruise plus time for take-off, approach and landing. */
export function jobTimeLimit(kind: JobKind, distance: number, aircraftId: AircraftId): number {
  const cruise = distance / jobCruiseSpeed(aircraftId)
  const slack = kind === 'medical' ? 1.2 : kind === 'cargo' ? 1.5 : 1.7
  const overhead = kind === 'medical' ? 240 : 300
  return Math.round((cruise * slack + overhead) / 10) * 10
}

/** Airports an aircraft may fly jobs between: land runways long enough for it, never ships. */
export function jobAirports(aircraftId: AircraftId): AirportDef[] {
  const ac = getAircraft(aircraftId)
  return AIRPORTS.filter((a) => a.class !== 'carrier' && longestRunway(a) >= runwayNeeded(ac, a.class))
}

function pick<T>(list: readonly T[], rng: () => number): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))]
}

function payloadFor(kind: JobKind, aircraftId: AircraftId, rng: () => number): string {
  if (kind === 'passengers') {
    const [lo, hi] = SEATS[aircraftId] ?? [4, 12]
    const n = lo + Math.floor(rng() * (hi - lo + 1))
    return `${n} passengers`
  }
  if (kind === 'medical') return pick(['A patient needing urgent surgery', 'A transplant team and organ', 'An injured climber'], rng)
  const heavy = aircraftId === 'a350' || aircraftId === 'a320' || aircraftId === 'a220'
  return heavy ? pick(['Fresh produce', 'Machine parts', 'Mail and parcels', 'Medical supplies'], rng) : pick(['An urgent package', 'Sealed documents', 'A spare engine part'], rng)
}

/**
 * Up to `count` different jobs for this aircraft starting at `fromId`. Every
 * destination is another airport the aircraft can use, at least 12 km away.
 */
export function generateJobs(
  aircraftId: AircraftId,
  fromId: string,
  fromRunwayEnd: string | null = null,
  rng: () => number = Math.random,
  count = 3,
): Job[] {
  const from = getAirport(fromId)
  const kinds = jobKindsFor(aircraftId)
  const ends = runwayEnds(from)
  const fromEnd = ends.find((e) => e.designator === fromRunwayEnd)?.designator ?? pick(ends, rng).designator
  const candidates = jobAirports(aircraftId).filter(
    (a) => a.id !== fromId && Math.hypot(a.center.x - from.center.x, a.center.z - from.center.z) >= MIN_DISTANCE,
  )
  const jobs: Job[] = []
  const used = new Set<string>()
  for (let i = 0; i < count && candidates.length > used.size; i++) {
    let to = pick(candidates, rng)
    while (used.has(to.id)) to = pick(candidates, rng)
    used.add(to.id)
    const kind = kinds[i % kinds.length]
    const distance = Math.hypot(to.center.x - from.center.x, to.center.z - from.center.z)
    jobs.push({
      id: `${fromId}-${to.id}-${kind}-${i}`,
      kind,
      fromId,
      fromEnd,
      toId: to.id,
      payload: payloadFor(kind, aircraftId, rng),
      distance,
      timeLimit: jobTimeLimit(kind, distance, aircraftId),
    })
  }
  return jobs
}
