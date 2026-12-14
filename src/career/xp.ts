/**
 * How experience points are earned. One place for every number, so the balance is easy to read and to test.
 * XP is never lost; a crash earns nothing for that flight (and the achievements and certifications still count what was done before it).
 */

import type { MissionKind } from './types'

export const XP = {
  /** Per minute in the air, up to this many minutes a flight. */
  perMinute: 1,
  minutesCap: 30,
  /** A landing, a soft one (under 1.8 m/s) and a "butter" one (under 1.0 m/s). */
  landing: 12,
  softLanding: 22,
  butterLanding: 38,
  waterLanding: 18,
  carrierLanding: 60,
  autoland: 15,
  /** Landing on the runway air traffic control assigned (on top of the landing's own XP). */
  atcRunway: 30,
  job: 80,
  /** Races: finishing, and the bonus for the places. */
  raceFinish: 150,
  racePlace: [250, 150, 90],
  /** Dogfight: per kill and for winning a match. */
  kill: 60,
  dogfightWin: 150,
  /** A hot air balloon reached in the sky. */
  balloon: 60,
  /** New certification and achievement bonuses. */
  certification: 300,
} as const

/** Base XP of each mission kind (before the score multiplier); harder or more skilled work pays more. */
export const MISSION_XP: Record<MissionKind, number> = {
  medevac: 260,
  searchRescue: 320,
  firefighting: 340,
  remoteCargo: 220,
  vipCharter: 300,
  airlinePassenger: 280,
  /** A gate-to-gate flight is the whole job: boarding, pushback and taxi, the flight, the taxi in and the deplaning. */
  gatePassenger: 420,
  soaring: 300,
  aerialSurvey: 240,
  seaCharter: 260,
  airPatrol: 360,
  strikeRun: 400,
  recon: 380,
  /** Flying the tanker: a long, steady formation job. */
  aerialRefuel: 380,
}

/** A mission's XP: the base scaled by how well it was flown (a score of 0..1000 gives 50% to 150%). */
export function missionXp(kind: MissionKind, score: number): number {
  const s = Math.min(1000, Math.max(0, score))
  return Math.round(MISSION_XP[kind] * (0.5 + s / 1000))
}

/** XP for a landing by its sink rate (m/s, positive = down). */
export function landingXp(sink: number, water: boolean, carrier: boolean): number {
  let xp: number = water ? XP.waterLanding : XP.landing
  if (sink < 1.8) xp = Math.max(xp, XP.softLanding)
  if (sink < 1.0) xp = Math.max(xp, XP.butterLanding)
  if (carrier) xp = Math.max(xp, XP.carrierLanding)
  return xp
}
