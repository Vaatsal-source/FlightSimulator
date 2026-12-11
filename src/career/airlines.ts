/**
 * Airlines a career pilot can join. Each asks for a career rank and pays perks in return: more XP, more time on a delivery's clock and a
 * bonus to a mission's score. The perks apply only on civil flying: Free Flight commercial jobs and the civil career missions (airline,
 * gate, charter, cargo, sea charter and medical). They do nothing in races, dogfights, military missions or free flying. The airlines are
 * made up. Pure.
 */

import type { Job } from '../game/jobs'
import { RANKS, rankIndex, rankLevel, type Rank } from './ranks'
import type { MissionKind, PlayerProgress } from './types'

export interface AirlinePerks {
  /** Extra XP on civil flying (0.1 = +10%). */
  xp: number
  /** Extra time on a job's or mission's clock (0.1 = +10%). */
  time: number
  /** Points added to a civil mission's score (which raises the XP it pays). */
  score: number
}

export interface Airline {
  id: string
  name: string
  /** A short tag line. */
  tagline: string
  /** Career rank id needed to join. */
  minRank: string
  perks: AirlinePerks
  /** Livery colours for the badge. */
  colors: [string, string]
}

export const AIRLINES: readonly Airline[] = [
  { id: 'skyline', name: 'Skyline Regional', tagline: 'Short hops between small fields.', minRank: 'private', perks: { xp: 0.05, time: 0.1, score: 0 }, colors: ['#3fa7ff', '#0b3b66'] },
  { id: 'meridian', name: 'Meridian Air', tagline: 'Reliable domestic service, coast to coast.', minRank: 'commercial', perks: { xp: 0.08, time: 0.12, score: 2 }, colors: ['#4cd18a', '#0d4a30'] },
  { id: 'aurora', name: 'Aurora Airways', tagline: 'Night flights and northern routes.', minRank: 'firstOfficer', perks: { xp: 0.12, time: 0.15, score: 4 }, colors: ['#b48cff', '#3a1f73'] },
  { id: 'pacificcrest', name: 'Pacific Crest Airlines', tagline: 'Long over-water sectors.', minRank: 'captain', perks: { xp: 0.16, time: 0.18, score: 6 }, colors: ['#ff8a5c', '#6e2410'] },
  { id: 'atlas', name: 'Atlas Global', tagline: 'Heavy metal on every continent.', minRank: 'checkCaptain', perks: { xp: 0.2, time: 0.22, score: 8 }, colors: ['#f1c75b', '#6b4d05'] },
  { id: 'zenith', name: 'Zenith Royal', tagline: 'The flag carrier: only the best are asked.', minRank: 'director', perks: { xp: 0.25, time: 0.25, score: 10 }, colors: ['#ffe08a', '#7a1f1f'] },
]

export const airlineById = (id: string | null | undefined): Airline | null => AIRLINES.find((a) => a.id === id) ?? null

export function airlineRank(a: Airline): Rank {
  return RANKS.find((r) => r.id === a.minRank) ?? RANKS[0]
}

/** The career level at which the airline takes a pilot (that of its rank). */
export const airlineLevel = (a: Airline): number => rankLevel(airlineRank(a))

/** Whether the pilot's career rank is high enough to join. */
export const canJoin = (xp: number, a: Airline): boolean => rankIndex(xp) >= RANKS.indexOf(airlineRank(a))

/** The airline the pilot flies for, or null. */
export const currentAirline = (p: PlayerProgress): Airline | null => airlineById(p.airline)

/** Missions that count as civil aviation (the rest are military, firefighting, soaring and surveys). */
export const CIVIL_MISSION_KINDS: readonly MissionKind[] = ['airlinePassenger', 'gatePassenger', 'vipCharter', 'remoteCargo', 'seaCharter', 'medevac']

export const isCivilMission = (kind: MissionKind): boolean => CIVIL_MISSION_KINDS.includes(kind)

/** Whether a flight's job is civil flying that the airline pays perks for: a plain commercial job or a civil mission, never a race. */
export function jobHasPerks(job: Job | null | undefined): boolean {
  if (!job || job.race) return false
  return job.mission ? isCivilMission(job.mission.kind) : true
}

/** The perks the pilot's airline pays on this job (all zero without an airline or on a job that is not civil flying). */
export function perksForJob(p: PlayerProgress, job: Job | null | undefined): AirlinePerks {
  const a = currentAirline(p)
  return a && jobHasPerks(job) ? a.perks : { xp: 0, time: 0, score: 0 }
}

/** A job with the airline's extra time on its clock. */
export function withAirlineTime(p: PlayerProgress, job: Job | null): Job | null {
  if (!job) return job
  const perks = perksForJob(p, job)
  return perks.time > 0 ? { ...job, timeLimit: Math.round(job.timeLimit * (1 + perks.time)) } : job
}

/** "+8% XP, +12% time, +2 score" */
export function describePerks(perks: AirlinePerks): string[] {
  const out = [`+${Math.round(perks.xp * 100)}% XP on civil flying`, `+${Math.round(perks.time * 100)}% time on commercial jobs and civil missions`]
  if (perks.score > 0) out.push(`+${perks.score} points on civil mission scores`)
  return out
}
