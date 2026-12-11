/**
 * In-game achievements: each is a goal on the pilot's stats, with a progress readout for the list. Unlocked ones are stored with their
 * time; each pays a small XP bonus. Pure.
 */

import type { CareerStats, PlayerProgress } from './types'

export type AchievementGroup = 'Flying' | 'Landing' | 'Missions' | 'Racing' | 'Combat' | 'Exploring'

export interface Achievement {
  id: string
  name: string
  description: string
  group: AchievementGroup
  /** XP bonus. */
  xp: number
  /** Progress towards it: the stat value and what it must reach. */
  progress(p: PlayerProgress): { value: number; target: number }
}

const stat = (f: (s: CareerStats) => number, target: number) => (p: PlayerProgress) => ({ value: f(p.stats), target })
const totalMissions = (s: CareerStats) => Object.values(s.missionsDone).reduce((a, b) => a + b, 0)

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 'firstFlight', name: 'First Flight', description: 'Complete a flight.', group: 'Flying', xp: 20, progress: stat((s) => s.flights, 1) },
  { id: 'tenFlights', name: 'Regular', description: 'Complete 10 flights.', group: 'Flying', xp: 40, progress: stat((s) => s.flights, 10) },
  { id: 'fiftyFlights', name: 'Frequent Flyer', description: 'Complete 50 flights.', group: 'Flying', xp: 120, progress: stat((s) => s.flights, 50) },
  { id: 'oneHour', name: 'Hour Builder', description: 'Fly for 1 hour in total.', group: 'Flying', xp: 40, progress: stat((s) => s.airSeconds / 3600, 1) },
  { id: 'tenHours', name: 'Ten Hours', description: 'Fly for 10 hours in total.', group: 'Flying', xp: 150, progress: stat((s) => s.airSeconds / 3600, 10) },
  { id: 'hundredHours', name: 'Centurion', description: 'Fly for 100 hours in total.', group: 'Flying', xp: 600, progress: stat((s) => s.airSeconds / 3600, 100) },
  { id: 'highFlyer', name: 'High Flyer', description: 'Climb above 10,000 m.', group: 'Flying', xp: 80, progress: stat((s) => s.maxAltitudeM, 10000) },
  { id: 'edgeOfSpace', name: 'Edge of Space', description: 'Climb above 20,000 m.', group: 'Flying', xp: 250, progress: stat((s) => s.maxAltitudeM, 20000) },
  { id: 'soundBarrier', name: 'Sound Barrier', description: 'Fly faster than Mach 1.', group: 'Flying', xp: 120, progress: stat((s) => s.maxMach, 1) },
  { id: 'mach2', name: 'Mach 2', description: 'Fly faster than Mach 2.', group: 'Flying', xp: 300, progress: stat((s) => s.maxMach, 2) },
  { id: 'marathon', name: 'Long Haul', description: 'Fly 1,000 km in total.', group: 'Flying', xp: 100, progress: stat((s) => s.distanceM / 1000, 1000) },

  { id: 'firstLanding', name: 'Wheels Down', description: 'Land an aircraft.', group: 'Landing', xp: 20, progress: stat((s) => s.landings, 1) },
  { id: 'tenLandings', name: 'Ten Landings', description: 'Make 10 landings.', group: 'Landing', xp: 60, progress: stat((s) => s.landings, 10) },
  { id: 'hundredLandings', name: 'Century of Landings', description: 'Make 100 landings.', group: 'Landing', xp: 400, progress: stat((s) => s.landings, 100) },
  { id: 'gateToGate', name: 'Gate to Gate', description: 'Fly 3 gate-to-gate passenger flights: board, push back, fly, land, park and deplane.', group: 'Missions', xp: 180, progress: stat((s) => s.missionsDone.gatePassenger, 3) },
  { id: 'byTheBook', name: 'By the Book', description: 'Land on the runway air traffic control gave you, 5 times.', group: 'Landing', xp: 120, progress: stat((s) => s.atcLandings, 5) },
  { id: 'butter', name: 'Butter', description: 'Touch down under 1 m/s.', group: 'Landing', xp: 40, progress: stat((s) => s.butterLandings, 1) },
  { id: 'tenButter', name: 'Smooth Operator', description: 'Make 10 butter landings.', group: 'Landing', xp: 200, progress: stat((s) => s.butterLandings, 10) },
  { id: 'night', name: 'Night Owl', description: 'Land at night.', group: 'Landing', xp: 50, progress: stat((s) => s.nightLandings, 1) },
  { id: 'storm', name: 'Weather Warrior', description: 'Land in poor weather.', group: 'Landing', xp: 60, progress: stat((s) => s.badWeatherLandings, 1) },
  { id: 'autoland', name: 'Hands Off', description: 'Complete an autoland.', group: 'Landing', xp: 60, progress: stat((s) => s.autolands, 1) },
  { id: 'seaLanding', name: 'Splashdown', description: 'Land a floatplane on water.', group: 'Landing', xp: 50, progress: stat((s) => s.waterLandings, 1) },
  { id: 'carrier', name: 'Tailhook', description: 'Land on an aircraft carrier.', group: 'Landing', xp: 200, progress: stat((s) => s.carrierLandings, 1) },
  { id: 'glider', name: 'Silent Landing', description: 'Land a glider.', group: 'Landing', xp: 50, progress: stat((s) => s.gliderLandings, 1) },

  { id: 'firstMission', name: 'On Duty', description: 'Complete a mission.', group: 'Missions', xp: 60, progress: stat(totalMissions, 1) },
  { id: 'tenMissions', name: 'Dependable', description: 'Complete 10 missions.', group: 'Missions', xp: 200, progress: stat(totalMissions, 10) },
  { id: 'fiftyMissions', name: 'Veteran', description: 'Complete 50 missions.', group: 'Missions', xp: 700, progress: stat(totalMissions, 50) },
  { id: 'lifesaver', name: 'Lifesaver', description: 'Complete 5 medevac missions.', group: 'Missions', xp: 200, progress: stat((s) => s.missionsDone.medevac, 5) },
  { id: 'rescuer', name: 'Eyes on the Water', description: 'Complete 5 search and rescue missions.', group: 'Missions', xp: 200, progress: stat((s) => s.missionsDone.searchRescue, 5) },
  { id: 'firefighter', name: 'Fire Boss', description: 'Complete 5 firefighting missions.', group: 'Missions', xp: 200, progress: stat((s) => s.missionsDone.firefighting, 5) },
  { id: 'hauler', name: 'Back of Beyond', description: 'Complete 5 remote cargo missions.', group: 'Missions', xp: 150, progress: stat((s) => s.missionsDone.remoteCargo, 5) },
  { id: 'vip', name: 'Five Stars', description: 'Complete 3 VIP charters.', group: 'Missions', xp: 150, progress: stat((s) => s.missionsDone.vipCharter, 3) },
  { id: 'airline', name: 'Schedule Keeper', description: 'Complete 5 airline passenger flights.', group: 'Missions', xp: 150, progress: stat((s) => s.missionsDone.airlinePassenger, 5) },
  { id: 'allRounder', name: 'All-Rounder', description: 'Complete every kind of mission at least once.', group: 'Missions', xp: 300, progress: (p) => ({ value: Object.values(p.stats.missionsDone).filter((n) => n > 0).length, target: 6 }) },

  { id: 'raceFinish', name: 'Race Rookie', description: 'Finish an air race.', group: 'Racing', xp: 80, progress: stat((s) => s.racesFinished, 1) },
  { id: 'raceWin', name: 'Checkered Flag', description: 'Win an air race.', group: 'Racing', xp: 250, progress: stat((s) => s.racesWon, 1) },
  { id: 'raceTen', name: 'Pylon Pilot', description: 'Finish 10 races.', group: 'Racing', xp: 250, progress: stat((s) => s.racesFinished, 10) },

  { id: 'firstKill', name: 'First Blood', description: 'Shoot down an opponent.', group: 'Combat', xp: 60, progress: stat((s) => s.dogfightKills, 1) },
  { id: 'ace', name: 'Ace', description: 'Shoot down 5 opponents.', group: 'Combat', xp: 300, progress: stat((s) => s.dogfightKills, 5) },
  { id: 'dogfightWin', name: 'Top Gun', description: 'Win a dogfight match.', group: 'Combat', xp: 200, progress: stat((s) => s.dogfightWins, 1) },

  { id: 'fiveTypes', name: 'Type Collector', description: 'Fly 5 different aircraft.', group: 'Exploring', xp: 100, progress: stat((s) => s.aircraftFlown.length, 5) },
  { id: 'allTypes', name: 'Hangar Queen', description: 'Fly every aircraft in the hangar.', group: 'Exploring', xp: 400, progress: stat((s) => s.aircraftFlown.length, 14) },
  { id: 'tenAirports', name: 'Island Hopper', description: 'Land at 10 different airports.', group: 'Exploring', xp: 120, progress: stat((s) => s.airportsLanded.length, 10) },
  { id: 'allAirports', name: 'Cartographer', description: 'Land at 30 different airports.', group: 'Exploring', xp: 400, progress: stat((s) => s.airportsLanded.length, 30) },
  { id: 'jobs', name: 'Delivery Pilot', description: 'Finish 10 Free Flight tasks.', group: 'Exploring', xp: 120, progress: stat((s) => s.jobsDone, 10) },
]

export const isUnlocked = (p: PlayerProgress, a: Achievement): boolean => a.id in p.achievements

export function achievementDone(p: PlayerProgress, a: Achievement): boolean {
  const { value, target } = a.progress(p)
  return value >= target
}

/** Achievements whose goal is met but are not yet unlocked. */
export function newlyEarned(p: PlayerProgress): Achievement[] {
  return ACHIEVEMENTS.filter((a) => !isUnlocked(p, a) && achievementDone(p, a))
}
