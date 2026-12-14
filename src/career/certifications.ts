/**
 * Certifications (licences and ratings). Each has requirements on the pilot's stats (and on other licences); meeting them awards it. In
 * Career mode a licence gates the missions and aircraft that need it. Pure.
 */

import type { AircraftId } from '../config/aircraftCatalog'
import type { CareerStats, MissionKind, PlayerProgress } from './types'

export interface Requirement {
  /** What is asked, e.g. "3 landings". */
  label: string
  value(p: PlayerProgress): number
  target: number
}

export interface Certification {
  id: string
  name: string
  description: string
  requirements: Requirement[]
  /** Other certifications that must be held first. */
  needs: string[]
  /** What it unlocks, for the list. */
  unlocks: string
}

const req = (label: string, f: (s: CareerStats) => number, target: number): Requirement => ({ label, value: (p) => f(p.stats), target })
const totalMissions = (s: CareerStats) => Object.values(s.missionsDone).reduce((a, b) => a + b, 0)

export const CERTIFICATIONS: readonly Certification[] = [
  {
    id: 'ppl',
    name: 'Private Pilot Licence',
    description: 'The first licence: you can fly alone and take on rescue and cargo work.',
    needs: [],
    requirements: [req('Landings', (s) => s.landings, 3), req('Minutes in the air', (s) => s.airSeconds / 60, 20)],
    unlocks: 'Medevac, search and rescue, firefighting and remote cargo missions',
  },
  {
    id: 'night',
    name: 'Night Rating',
    description: 'Land safely in the dark.',
    needs: ['ppl'],
    requirements: [req('Night landings', (s) => s.nightLandings, 2)],
    unlocks: 'Night missions pay 25% more',
  },
  {
    id: 'ir',
    name: 'Instrument Rating',
    description: 'Fly by instruments: land in poor weather and with the autopilot.',
    needs: ['ppl'],
    requirements: [req('Landings in poor weather', (s) => s.badWeatherLandings, 2), req('Autolands', (s) => s.autolands, 2)],
    unlocks: 'Airline flights in fog and storms',
  },
  {
    id: 'seaplane',
    name: 'Seaplane Rating',
    description: 'Take off from and land on water.',
    needs: ['ppl'],
    requirements: [req('Water landings', (s) => s.waterLandings, 3)],
    unlocks: 'Scooping firefighting aircraft, seaplane charters',
  },
  {
    id: 'glider',
    name: 'Glider Rating',
    description: 'Soar without an engine.',
    needs: ['ppl'],
    requirements: [req('Minutes in gliders', (s) => s.gliderSeconds / 60, 15), req('Glider landings', (s) => s.gliderLandings, 2)],
    unlocks: 'The Perlan 2 in Career mode',
  },
  {
    id: 'cpl',
    name: 'Commercial Pilot Licence',
    description: 'Paid work: charters and passengers.',
    needs: ['ppl'],
    requirements: [req('Landings', (s) => s.landings, 12), req('Missions or jobs completed', (s) => totalMissions(s) + s.jobsDone, 6)],
    unlocks: 'VIP charter and airline passenger missions, the business jet and A220',
  },
  {
    id: 'atpl',
    name: 'Airline Transport Pilot Licence',
    description: 'The top civil licence: big airliners.',
    needs: ['cpl', 'ir'],
    requirements: [req('Hours in the air', (s) => s.airSeconds / 3600, 10), req('Missions or jobs completed', (s) => totalMissions(s) + s.jobsDone, 25)],
    unlocks: 'A320, A350 and the C-17 in Career mode',
  },
  {
    id: 'military',
    name: 'Military Aviator',
    description: 'Fast jets and the carrier.',
    needs: ['ppl'],
    requirements: [req('Landings in a fighter', (s) => s.fighterLandings, 4), req('Carrier landings', (s) => s.carrierLandings, 1)],
    unlocks: 'Fighters in Career mode and dogfights',
  },
  {
    id: 'race',
    name: 'Air Race Licence',
    description: 'Fly fast and low, in company.',
    needs: ['ppl'],
    requirements: [req('Races finished', (s) => s.racesFinished, 1)],
    unlocks: 'Reno and rally events in the Challenge League',
  },
  // Endorsements and ratings that recognise what you have flown (they unlock nothing new, they are earned).
  {
    id: 'highalt',
    name: 'High-Altitude Endorsement',
    description: 'Operate in the thin air up high.',
    needs: ['ppl'],
    requirements: [req('Highest altitude (m)', (s) => s.maxAltitudeM, 10000)],
    unlocks: 'A mark of high-altitude experience',
  },
  {
    id: 'bush',
    name: 'Bush Pilot Rating',
    description: 'Supplies to the back of beyond.',
    needs: ['ppl'],
    requirements: [req('Remote cargo missions', (s) => s.missionsDone.remoteCargo ?? 0, 5), req('Landings', (s) => s.landings, 20)],
    unlocks: 'A mark of short-field and remote experience',
  },
  {
    id: 'rescue',
    name: 'Rescue Specialist',
    description: 'Medevac, search and rescue and firefighting.',
    needs: ['ppl'],
    requirements: [req('Medevac missions', (s) => s.missionsDone.medevac ?? 0, 3), req('Search and rescue missions', (s) => s.missionsDone.searchRescue ?? 0, 3), req('Firefighting missions', (s) => s.missionsDone.firefighting ?? 0, 3)],
    unlocks: 'A mark of emergency-services experience',
  },
  {
    id: 'instructor',
    name: 'Flight Instructor',
    description: 'Smooth, repeatable landings worth teaching.',
    needs: ['cpl'],
    requirements: [req('Landings', (s) => s.landings, 50), req('Butter landings', (s) => s.butterLandings, 10)],
    unlocks: 'A mark of precision flying',
  },
  {
    id: 'longhaul',
    name: 'Long-Haul Endorsement',
    description: 'Hours and thousands of kilometres.',
    needs: ['cpl'],
    requirements: [req('Distance flown (km)', (s) => s.distanceM / 1000, 3000), req('Hours in the air', (s) => s.airSeconds / 3600, 15)],
    unlocks: 'A mark of long-distance experience',
  },
  {
    id: 'heavy',
    name: 'Heavy Jet Type Rating',
    description: 'The big airliners and transports.',
    needs: ['atpl'],
    requirements: [req('Landings', (s) => s.landings, 40), req('Hours in the air', (s) => s.airSeconds / 3600, 25)],
    unlocks: 'A mark of heavy-aircraft experience',
  },
  {
    id: 'captain',
    name: 'Airline Captain',
    description: 'Command of scheduled passenger service.',
    needs: ['atpl'],
    requirements: [req('Gate-to-gate flights', (s) => s.missionsDone.gatePassenger ?? 0, 5), req('Airline passenger flights', (s) => s.missionsDone.airlinePassenger ?? 0, 5)],
    unlocks: 'A mark of airline command',
  },
  {
    id: 'supersonic',
    name: 'Supersonic Endorsement',
    description: 'Break the sound barrier.',
    needs: ['military'],
    requirements: [req('Top speed (Mach)', (s) => s.maxMach, 1)],
    unlocks: 'A mark of high-speed experience',
  },
  {
    id: 'carrierQual',
    name: 'Carrier Qualification',
    description: 'Trap aboard the ship, again and again.',
    needs: ['military'],
    requirements: [req('Carrier landings', (s) => s.carrierLandings, 5)],
    unlocks: 'A mark of carrier-deck experience',
  },
  {
    id: 'combat',
    name: 'Combat Aviator',
    description: 'Proven in the dogfight.',
    needs: ['military'],
    requirements: [req('Kills', (s) => s.dogfightKills, 5), req('Matches won', (s) => s.dogfightWins, 1)],
    unlocks: 'A mark of combat experience',
  },
  {
    id: 'testpilot',
    name: 'Test Pilot',
    description: 'Many types, and the edge of the envelope.',
    needs: ['military'],
    requirements: [req('Aircraft types flown', (s) => s.aircraftFlown.length, 10), req('Top speed (Mach)', (s) => s.maxMach, 2)],
    unlocks: 'A mark of versatility',
  },
]

export const getCertification = (id: string): Certification | undefined => CERTIFICATIONS.find((c) => c.id === id)

export const holds = (p: PlayerProgress, id: string): boolean => id in p.certifications

/** How far along each requirement is (value capped at the target). */
export function certificationProgress(p: PlayerProgress, c: Certification): { label: string; value: number; target: number }[] {
  return c.requirements.map((r) => ({ label: r.label, value: Math.min(r.target, r.value(p)), target: r.target }))
}

/** Met on stats and prerequisites (whether or not it has been awarded yet). */
export function certificationMet(p: PlayerProgress, c: Certification): boolean {
  return c.needs.every((n) => holds(p, n)) && c.requirements.every((r) => r.value(p) >= r.target)
}

/** Certifications that can be awarded now, in dependency order. */
export function newlyCertified(p: PlayerProgress): Certification[] {
  const out: Certification[] = []
  const have = new Set(Object.keys(p.certifications))
  let changed = true
  while (changed) {
    changed = false
    for (const c of CERTIFICATIONS) {
      if (have.has(c.id)) continue
      if (c.needs.every((n) => have.has(n)) && c.requirements.every((r) => r.value(p) >= r.target)) {
        have.add(c.id)
        out.push(c)
        changed = true
      }
    }
  }
  return out
}

/** Licences each mission kind needs. */
export const MISSION_NEEDS: Record<MissionKind, string[]> = {
  medevac: ['ppl'],
  searchRescue: ['ppl'],
  firefighting: ['ppl'],
  remoteCargo: ['ppl'],
  vipCharter: ['cpl'],
  airlinePassenger: ['cpl'],
  gatePassenger: ['cpl'],
  soaring: ['glider'],
  aerialSurvey: ['ppl'],
  seaCharter: ['seaplane'],
  airPatrol: ['military'],
  strikeRun: ['military'],
  recon: ['military'],
  aerialRefuel: ['ppl'],
}

/** Licences an aircraft needs in Career mode (none for the starter aircraft). */
export const AIRCRAFT_NEEDS: Partial<Record<AircraftId, string[]>> = {
  seaplane: ['seaplane'],
  glider: ['glider'],
  perlan: ['glider'],
  global8000: ['cpl'],
  a220: ['cpl'],
  a320: ['atpl'],
  a350: ['atpl'],
  c17: ['atpl'],
  // The extra fleet: the airline types need the airline licence, the regional ones and the lighter transports the commercial one.
  c130: ['atpl'],
  c5: ['atpl'],
  il76: ['atpl'],
  a321: ['atpl'],
  a321neo: ['atpl'],
  b737: ['atpl'],
  a330: ['atpl'],
  a380: ['atpl'],
  b747: ['atpl'],
  crj900: ['cpl'],
  atr72: ['cpl'],
  su27: ['military'],
  su30: ['military'],
  typhoon: ['military'],
  mig29: ['military'],
  f16: ['military'],
  f117: ['military'],
  mirage2000: ['military'],
  f22: ['military'],
  f18: ['military'],
  f35: ['military'],
  rafale: ['military'],
  mig23: ['military'],
}

/**
 * What is still missing for a licence, in plain words: "Landings 1/3, Minutes in the air 12/20" (and any licence it builds on). A
 * rank (Private Pilot...) is only a title for XP; a licence is earned by meeting these.
 */
export function licenceGap(p: PlayerProgress, c: Certification): string {
  const needs = c.needs.filter((n) => !holds(p, n)).map((n) => getCertification(n)?.name ?? n)
  const open = c.requirements.filter((r) => r.value(p) < r.target).map((r) => `${r.label} ${Math.min(r.target, Math.floor(r.value(p)))}/${r.target}`)
  return [...needs.map((n) => `first the ${n}`), ...open].join(', ')
}

export function missingLicences(p: PlayerProgress, needs: readonly string[]): Certification[] {
  return needs.filter((n) => !holds(p, n)).map((n) => getCertification(n)!).filter(Boolean)
}
