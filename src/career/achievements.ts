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
  // More goals, from the first steps to the long haul.
  { id: 'hundredFlights', name: 'Road Warrior', description: 'Complete 100 flights.', group: 'Flying', xp: 250, progress: stat((s) => s.flights, 100) },
  { id: 'fiftyHours', name: 'Half Century', description: 'Fly for 50 hours in total.', group: 'Flying', xp: 350, progress: stat((s) => s.airSeconds / 3600, 50) },
  { id: 'fiveHundredHours', name: 'Sky Is Home', description: 'Fly for 500 hours in total.', group: 'Flying', xp: 1500, progress: stat((s) => s.airSeconds / 3600, 500) },
  { id: 'aboveClouds', name: 'Above the Clouds', description: 'Climb above 5,000 m.', group: 'Flying', xp: 40, progress: stat((s) => s.maxAltitudeM, 5000) },
  { id: 'fastMover', name: 'Fast Mover', description: 'Reach 250 m/s (900 km/h).', group: 'Flying', xp: 60, progress: stat((s) => s.maxSpeedMs, 250) },
  { id: 'machOnePointFive', name: 'Supersonic Cruiser', description: 'Fly faster than Mach 1.5.', group: 'Flying', xp: 200, progress: stat((s) => s.maxMach, 1.5) },
  { id: 'mach3', name: 'Mach 3', description: 'Fly faster than Mach 3.', group: 'Flying', xp: 600, progress: stat((s) => s.maxMach, 3) },
  { id: 'distance5k', name: 'Continental', description: 'Fly 5,000 km in total.', group: 'Flying', xp: 300, progress: stat((s) => s.distanceM / 1000, 5000) },
  { id: 'distance20k', name: 'Around the World', description: 'Fly 20,000 km in total.', group: 'Flying', xp: 800, progress: stat((s) => s.distanceM / 1000, 20000) },

  { id: 'twentyFiveLandings', name: 'Pattern Work', description: 'Make 25 landings.', group: 'Landing', xp: 100, progress: stat((s) => s.landings, 25) },
  { id: 'fiveHundredLandings', name: 'Runway Regular', description: 'Make 500 landings.', group: 'Landing', xp: 1000, progress: stat((s) => s.landings, 500) },
  { id: 'butter25', name: 'Feather Touch', description: 'Make 25 butter landings.', group: 'Landing', xp: 400, progress: stat((s) => s.butterLandings, 25) },
  { id: 'tenAutolands', name: 'Trust the Machine', description: 'Complete 10 autolands.', group: 'Landing', xp: 150, progress: stat((s) => s.autolands, 10) },
  { id: 'tenNight', name: 'Night Hawk', description: 'Make 10 night landings.', group: 'Landing', xp: 200, progress: stat((s) => s.nightLandings, 10) },
  { id: 'tenStorm', name: 'Storm Chaser', description: 'Make 10 landings in poor weather.', group: 'Landing', xp: 200, progress: stat((s) => s.badWeatherLandings, 10) },
  { id: 'fiveWater', name: 'Water Bird', description: 'Make 5 water landings.', group: 'Landing', xp: 120, progress: stat((s) => s.waterLandings, 5) },
  { id: 'tenGlider', name: 'Thermal Dancer', description: 'Make 10 glider landings.', group: 'Landing', xp: 150, progress: stat((s) => s.gliderLandings, 10) },
  { id: 'fighterTen', name: 'Fast Jet Driver', description: 'Make 10 landings in a fighter.', group: 'Landing', xp: 150, progress: stat((s) => s.fighterLandings, 10) },
  { id: 'carrierFive', name: 'Hook Master', description: 'Land on a carrier 5 times.', group: 'Landing', xp: 300, progress: stat((s) => s.carrierLandings, 5) },
  { id: 'carrierTwentyFive', name: "Admiral's Favourite", description: 'Land on a carrier 25 times.', group: 'Landing', xp: 800, progress: stat((s) => s.carrierLandings, 25) },
  { id: 'atcTwentyFive', name: 'Tower Pet', description: 'Land on the runway air traffic control gave you, 25 times.', group: 'Landing', xp: 300, progress: stat((s) => s.atcLandings, 25) },

  { id: 'twentyFiveMissions', name: 'Reliable Hand', description: 'Complete 25 missions.', group: 'Missions', xp: 350, progress: stat(totalMissions, 25) },
  { id: 'hundredMissions', name: 'Legend of the Roster', description: 'Complete 100 missions.', group: 'Missions', xp: 1500, progress: stat(totalMissions, 100) },
  { id: 'medevacTwenty', name: 'Angel of the Skies', description: 'Complete 20 medevac missions.', group: 'Missions', xp: 600, progress: stat((s) => s.missionsDone.medevac, 20) },
  { id: 'gateTen', name: 'Gate Master', description: 'Fly 10 gate-to-gate passenger flights.', group: 'Missions', xp: 500, progress: stat((s) => s.missionsDone.gatePassenger, 10) },
  { id: 'soaring3', name: 'Thermal Rider', description: 'Complete 3 soaring tasks.', group: 'Missions', xp: 150, progress: stat((s) => s.missionsDone.soaring, 3) },
  { id: 'survey3', name: 'Surveyor', description: 'Complete 3 aerial surveys.', group: 'Missions', xp: 150, progress: stat((s) => s.missionsDone.aerialSurvey, 3) },
  { id: 'seaCharter3', name: 'Sea Captain', description: 'Complete 3 sea charters.', group: 'Missions', xp: 150, progress: stat((s) => s.missionsDone.seaCharter, 3) },
  { id: 'patrol3', name: 'Sentinel', description: 'Complete 3 air patrols.', group: 'Missions', xp: 200, progress: stat((s) => s.missionsDone.airPatrol, 3) },
  { id: 'strike3', name: 'Precision Strike', description: 'Complete 3 strike runs.', group: 'Missions', xp: 250, progress: stat((s) => s.missionsDone.strikeRun, 3) },
  { id: 'recon3', name: 'Shadow Recon', description: 'Complete 3 recon missions.', group: 'Missions', xp: 250, progress: stat((s) => s.missionsDone.recon, 3) },
  { id: 'missionAce', name: 'Near Perfect', description: 'Score 900 or more on any mission.', group: 'Missions', xp: 250, progress: (p) => ({ value: Math.max(0, ...Object.entries(p.bests).filter(([k]) => k.startsWith('mission:')).map(([, v]) => v)), target: 900 }) },

  { id: 'raceWinFive', name: 'Podium Regular', description: 'Win 5 air races.', group: 'Racing', xp: 400, progress: stat((s) => s.racesWon, 5) },
  { id: 'raceFinishTwentyFive', name: 'Pylon Veteran', description: 'Finish 25 races.', group: 'Racing', xp: 500, progress: stat((s) => s.racesFinished, 25) },
  { id: 'raceWinTwentyFive', name: 'Air Race Legend', description: 'Win 25 air races.', group: 'Racing', xp: 1000, progress: stat((s) => s.racesWon, 25) },

  { id: 'kills10', name: 'Double Ace', description: 'Shoot down 10 opponents.', group: 'Combat', xp: 500, progress: stat((s) => s.dogfightKills, 10) },
  { id: 'kills25', name: 'Ace of Aces', description: 'Shoot down 25 opponents.', group: 'Combat', xp: 800, progress: stat((s) => s.dogfightKills, 25) },
  { id: 'kills100', name: 'Hundred Kills', description: 'Shoot down 100 opponents.', group: 'Combat', xp: 2000, progress: stat((s) => s.dogfightKills, 100) },
  { id: 'wins5', name: 'Dogfight Champion', description: 'Win 5 dogfight matches.', group: 'Combat', xp: 500, progress: stat((s) => s.dogfightWins, 5) },
  { id: 'wins25', name: 'Undefeated', description: 'Win 25 dogfight matches.', group: 'Combat', xp: 1500, progress: stat((s) => s.dogfightWins, 25) },
  { id: 'afPoints500', name: 'Service Ribbon', description: 'Earn 500 military points.', group: 'Combat', xp: 100, progress: stat((s) => s.airForcePoints, 500) },
  { id: 'afPoints5000', name: 'Distinguished Service', description: 'Earn 5,000 military points.', group: 'Combat', xp: 600, progress: stat((s) => s.airForcePoints, 5000) },

  { id: 'twentyTypes', name: 'Aircraft Connoisseur', description: 'Fly 20 different aircraft.', group: 'Exploring', xp: 300, progress: stat((s) => s.aircraftFlown.length, 20) },
  { id: 'twentyAirports', name: 'Frequent Visitor', description: 'Land at 20 different airports.', group: 'Exploring', xp: 250, progress: stat((s) => s.airportsLanded.length, 20) },
  { id: 'jobsFifty', name: 'Courier', description: 'Finish 50 Free Flight tasks.', group: 'Exploring', xp: 400, progress: stat((s) => s.jobsDone, 50) },
  { id: 'balloons10', name: 'Balloon Hunter', description: 'Collect 10 hot air balloons.', group: 'Exploring', xp: 150, progress: stat((s) => s.balloons, 10) },
  { id: 'balloons50', name: 'Head in the Clouds', description: 'Collect 50 hot air balloons.', group: 'Exploring', xp: 500, progress: stat((s) => s.balloons, 50) },
  { id: 'tanker3', name: 'Flying Gas Station', description: 'Complete 3 aerial refuelling missions.', group: 'Missions', xp: 300, progress: stat((s) => s.missionsDone.aerialRefuel, 3) },
  { id: 'companyPilot', name: 'Company Pilot', description: 'Earn 1,000 bonus XP flying for an airline.', group: 'Exploring', xp: 200, progress: stat((s) => s.airlineBonusXp, 1000) },
]

export type TrophyTier = 'bronze' | 'silver' | 'gold' | 'platinum'

/** Every achievement is also a trophy; its tier follows how much it pays. */
export const trophyTier = (a: Achievement): TrophyTier => (a.xp >= 600 ? 'platinum' : a.xp >= 250 ? 'gold' : a.xp >= 100 ? 'silver' : 'bronze')

export const isUnlocked = (p: PlayerProgress, a: Achievement): boolean => a.id in p.achievements

export function achievementDone(p: PlayerProgress, a: Achievement): boolean {
  const { value, target } = a.progress(p)
  return value >= target
}

/** Achievements whose goal is met but are not yet unlocked. */
export function newlyEarned(p: PlayerProgress): Achievement[] {
  return ACHIEVEMENTS.filter((a) => !isUnlocked(p, a) && achievementDone(p, a))
}
