/**
 * Career data: what a pilot has done (stats), what they have earned (XP, ranks, certifications, achievements) and the records they hold.
 * Pure data, no React. The shape is stored on the server per account (server/store.ts) and in the browser for a guest, and migrates through
 * `sanitizeProgress`, so a new field always has a default.
 */

import type { AircraftId } from '../config/aircraftCatalog'

export type MissionKind =
  | 'medevac'
  | 'searchRescue'
  | 'firefighting'
  | 'remoteCargo'
  | 'vipCharter'
  | 'airlinePassenger'
  | 'gatePassenger'
  | 'soaring'
  | 'aerialSurvey'
  | 'seaCharter'
  | 'airPatrol'
  | 'strikeRun'
  | 'recon'
  | 'aerialRefuel'

export const MISSION_KINDS: readonly MissionKind[] = ['medevac', 'searchRescue', 'firefighting', 'remoteCargo', 'vipCharter', 'airlinePassenger', 'gatePassenger', 'soaring', 'aerialSurvey', 'seaCharter', 'airPatrol', 'strikeRun', 'recon', 'aerialRefuel']

export type RaceKind = 'reno' | 'rally'

export interface CareerStats {
  flights: number
  /** Seconds in the air. */
  airSeconds: number
  /** Metres flown. */
  distanceM: number
  landings: number
  /** Landings with a sink rate under 1.0 m/s ("butter"). */
  butterLandings: number
  /** Landings on water (floatplane). */
  waterLandings: number
  nightLandings: number
  /** Landings in overcast, fog or a storm. */
  badWeatherLandings: number
  /** Autolands completed ("Autoland complete"). */
  autolands: number
  crashes: number
  /** Seconds flown in a glider. */
  gliderSeconds: number
  gliderLandings: number
  /** Landings in a fighter jet and on a carrier deck. */
  fighterLandings: number
  carrierLandings: number
  /** Landings on the runway air traffic control assigned. */
  atcLandings: number
  maxAltitudeM: number
  maxSpeedMs: number
  maxMach: number
  /** Commercial jobs finished (Free Flight tasks). */
  jobsDone: number
  /** Hot air balloons collected in the sky (a bonus on commercial and free flights). */
  balloons: number
  missionsDone: Record<MissionKind, number>
  missionsFailed: number
  racesFinished: number
  racesWon: number
  dogfightKills: number
  dogfightDeaths: number
  dogfightWins: number
  /** Air Force combat points (see airforce.ts): earned only in dogfights. */
  airForcePoints: number
  /** XP the airline has paid on top of the base pay (see airlines.ts). */
  airlineBonusXp: number
  aircraftFlown: AircraftId[]
  airportsLanded: string[]
}

export interface Logbook {
  at: number
  aircraft: AircraftId
  title: string
  xp: number
  score: number | null
}

export interface PlayerProgress {
  version: 1
  xp: number
  stats: CareerStats
  /** Achievement id -> when it was unlocked (ms since 1970). */
  achievements: Record<string, number>
  /** Certification id -> when it was earned. */
  certifications: Record<string, number>
  /** Best score per mission kind and per race / league event key. */
  bests: Record<string, number>
  /** The last flights and missions, newest first (at most LOGBOOK_MAX). */
  logbook: Logbook[]
  /** Mission ids that are done (so the board does not offer the same one twice) and their completion times. */
  completedMissions: Record<string, number>
  /** The airline the pilot flies for (id), or null; `airlineSince` is when they joined or left (ms), so two copies merge to the later choice. */
  airline: string | null
  airlineSince: number
}

export const LOGBOOK_MAX = 40

export function emptyStats(): CareerStats {
  return {
    flights: 0,
    airSeconds: 0,
    distanceM: 0,
    landings: 0,
    butterLandings: 0,
    waterLandings: 0,
    nightLandings: 0,
    badWeatherLandings: 0,
    autolands: 0,
    crashes: 0,
    gliderSeconds: 0,
    gliderLandings: 0,
    fighterLandings: 0,
    carrierLandings: 0,
    atcLandings: 0,
    maxAltitudeM: 0,
    maxSpeedMs: 0,
    maxMach: 0,
    jobsDone: 0,
    balloons: 0,
    missionsDone: { medevac: 0, searchRescue: 0, firefighting: 0, remoteCargo: 0, vipCharter: 0, airlinePassenger: 0, gatePassenger: 0, soaring: 0, aerialSurvey: 0, seaCharter: 0, airPatrol: 0, strikeRun: 0, recon: 0, aerialRefuel: 0 },
    missionsFailed: 0,
    racesFinished: 0,
    racesWon: 0,
    dogfightKills: 0,
    dogfightDeaths: 0,
    dogfightWins: 0,
    airForcePoints: 0,
    airlineBonusXp: 0,
    aircraftFlown: [],
    airportsLanded: [],
  }
}

export function emptyProgress(): PlayerProgress {
  return { version: 1, xp: 0, stats: emptyStats(), achievements: {}, certifications: {}, bests: {}, logbook: [], completedMissions: {}, airline: null, airlineSince: 0 }
}
