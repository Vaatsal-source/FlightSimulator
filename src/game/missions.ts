/**
 * Career missions: medevac, search and rescue, aerial firefighting, remote cargo, VIP charter and airline passenger flights. A mission is
 * a Job with a plan attached (stages to fly through in order), so it starts and scores through the same path as a commercial job. Pure.
 */

import { FIGHTER_IDS, getAircraft, runwayNeeded, type AircraftId } from '../config/aircraftCatalog'
import { fleetRecord } from '../config/fleetInfo'
import { AIRPORTS, getAirport, type AirportDef } from '../config/airports'
import type { MissionKind } from '../career/types'
import { maritimeRoutes, shipPositionAt } from './maritime'
import { longestRunway, runwayEnds } from './airportGeometry'
import { jobCruiseSpeed, type Job, type JobKind } from './jobs'

export type MissionStage =
  /** Land and stop at the airport. With `gate`, the mission goes on to the stand: taxi in, park, and deplane at the gate. */
  | { type: 'land'; airportId: string; label: string; gate?: boolean }
  /** Fly within `radius` of the point, at most `maxAgl` above the ground, for `dwell` seconds. */
  | { type: 'reach'; x: number; z: number; radius: number; maxAgl: number; dwell: number; label: string; ship?: number; /** Aerial refuelling: the receiver is only fed inside this height window (m above the ground) and speed band (m/s). */ contact?: { minAgl: number; minSpeed: number; maxSpeed: number } }
  /** Destroy the range target at the point with the practice munitions (key U). */
  | { type: 'strike'; x: number; z: number; label: string }

export interface MissionPlan {
  kind: MissionKind
  /** Stable for the same board entry, so a completed mission is not offered again straight away. */
  id: string
  title: string
  briefing: string
  stages: MissionStage[]
  /** How much a rough ride costs (VIPs and patients mind; cargo does not). */
  comfort: number
  /** How much finishing early adds to the score. */
  urgency: number
  /** A gate-to-gate flight: it starts cold and dark at the stand (gate departure) and ends parked at the destination gate (gate arrival). */
  gate?: boolean
  /** A free-flight task: no time limit, less XP, and it can be forfeited. */
  free?: boolean
  /** A gate-to-gate task begun on the ground at the airport: where the aircraft stands (it taxis to the stand first). */
  fromHere?: { x: number; z: number; headingDeg: number }
  /** Recon: radar sites watching the route, and the height above the ground (m) to stay under to keep out of their sight. */
  radars?: { x: number; z: number; range: number }[]
  ceiling?: number
}

export const MISSION_LABEL: Record<MissionKind, string> = {
  medevac: 'Medevac',
  searchRescue: 'Search and rescue',
  firefighting: 'Aerial firefighting',
  remoteCargo: 'Remote cargo',
  vipCharter: 'VIP charter',
  airlinePassenger: 'Airline passenger service',
  gatePassenger: 'Gate-to-gate passenger flight',
  soaring: 'Cross-country soaring',
  aerialSurvey: 'Aerial survey',
  seaCharter: 'Seaplane charter',
  airPatrol: 'Combat air patrol',
  strikeRun: 'Strike run',
  recon: 'Low-level recon',
  aerialRefuel: 'Aerial refuelling',
}

const AIRLINERS: AircraftId[] = ['a220', 'a320', 'a350']
const FIGHTERS = FIGHTER_IDS

/** Military Aviator missions: flown only out of a military air base or from an aircraft carrier. */
export const MILITARY_KINDS: readonly MissionKind[] = ['airPatrol', 'strikeRun', 'recon']
export const isMilitaryBase = (a: AirportDef): boolean => a.class === 'military' || a.class === 'carrier'

/** The military air bases and carriers this aircraft can operate from. */
export function militaryBases(id: AircraftId): AirportDef[] {
  const ac = getAircraft(id)
  return AIRPORTS.filter((a) => isMilitaryBase(a) && runwayNeeded(ac, a.class) !== Infinity && longestRunway(a) >= runwayNeeded(ac, a.class))
}

/** Recon: the height to stay under (m above the ground), the photo points' distance out and the radars' reach (m). */
const RECON_CEILING = 150

/** Seats filled on a passenger flight, by type. */
function seatRange(id: AircraftId): [number, number] {
  const table: Partial<Record<AircraftId, [number, number]>> = {
    a350: [180, 300], a320: [90, 150], a220: [60, 120], a321: [120, 200], a321neo: [130, 210], b737: [100, 180], crj900: [50, 85], atr72: [40, 68],
    a330: [200, 320], a380: [350, 520], b747: [300, 410],
  }
  return table[id] ?? (fleetRecord(id) ? [60, 120] : [60, 120])
}

/** Which missions each aircraft can fly. */
export function missionKindsFor(id: AircraftId): MissionKind[] {
  switch (id) {
    case 'trainer':
      return ['medevac', 'searchRescue', 'firefighting', 'remoteCargo']
    case 'seaplane':
      return ['medevac', 'searchRescue', 'firefighting', 'remoteCargo', 'seaCharter', 'aerialSurvey']
    case 'glider':
    case 'perlan':
      return ['soaring', 'aerialSurvey']
    case 'c17':
      return ['searchRescue', 'firefighting', 'remoteCargo', 'aerialRefuel']
    case 'global8000':
      return ['medevac', 'vipCharter', 'gatePassenger']
    case 'a220':
      return ['medevac', 'remoteCargo', 'vipCharter', 'airlinePassenger', 'gatePassenger']
    case 'a320':
    case 'a350':
      return ['vipCharter', 'airlinePassenger', 'gatePassenger', ...(AIRLINERS.includes(id) ? (['remoteCargo'] as MissionKind[]) : [])]
    case 'c130':
    case 'c5':
    case 'il76':
      return ['searchRescue', 'firefighting', 'remoteCargo', 'aerialRefuel']
    // The extra airliners: every airline service, gate to gate included (they have a door, a loadsheet and a stand like the others).
    case 'crj900':
    case 'atr72':
      return ['medevac', 'remoteCargo', 'vipCharter', 'airlinePassenger', 'gatePassenger']
    case 'a321':
    case 'a321neo':
    case 'b737':
    case 'a330':
    case 'a380':
    case 'b747':
      return ['vipCharter', 'airlinePassenger', 'gatePassenger', 'remoteCargo']
    default:
      return FIGHTERS.includes(id) ? ['airPatrol', 'strikeRun', 'recon'] : []
  }
}

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)

function pick<T>(list: readonly T[], rng: () => number): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))]
}

const usable = (id: AircraftId): AirportDef[] => {
  const ac = getAircraft(id)
  return AIRPORTS.filter((a) => a.class !== 'carrier' && runwayNeeded(ac, a.class) !== Infinity && longestRunway(a) >= runwayNeeded(ac, a.class))
}

const MAP_LIMIT = 150_000
const clampMap = (v: number) => Math.max(-MAP_LIMIT, Math.min(MAP_LIMIT, v))

/** A point `range` metres from `from` at a random bearing, kept on the map. */
function around(from: { x: number; z: number }, range: number, rng: () => number): { x: number; z: number } {
  const a = rng() * Math.PI * 2
  return { x: clampMap(from.x + Math.sin(a) * range), z: clampMap(from.z + Math.cos(a) * range) }
}

function pathLength(from: { x: number; z: number }, stages: MissionStage[]): number {
  let at = from
  let total = 0
  for (const s of stages) {
    const p = s.type === 'land' ? getAirport(s.airportId).center : s
    total += dist(at, p)
    at = p
  }
  return total
}

function timeLimitFor(aircraftId: AircraftId, from: AirportDef, stages: MissionStage[], slack: number): number {
  const legs = stages.length
  const cruise = pathLength(from.center, stages) / jobCruiseSpeed(aircraftId)
  return Math.round((cruise * slack + 240 * legs) / 10) * 10
}

const SIGHT_RADIUS = 600
const SIGHT_AGL = 700

/** One mission of `kind` for the aircraft starting at `from`, or null when the map offers no suitable field. */
export function buildMission(kind: MissionKind, aircraftId: AircraftId, from: AirportDef, rng: () => number, serial: number): Job | null {
  if (MILITARY_KINDS.includes(kind) && !isMilitaryBase(from)) {
    // Military work starts at the nearest air base or carrier, never at a civil field.
    const base = militaryBases(aircraftId).sort((p, q) => dist(p.center, from.center) - dist(q.center, from.center))[0]
    if (!base) return null
    from = base
  }
  const fields = usable(aircraftId).filter((a) => a.id !== from.id && dist(a.center, from.center) >= 10_000)
  const id = `${kind}-${from.id}-${serial}`
  let stages: MissionStage[]
  let plan: Omit<MissionPlan, 'stages' | 'id' | 'kind'>
  let jobKind: JobKind = 'cargo'
  let payload: string
  let slack = 1.6

  if (kind === 'medevac') {
    // Fly to a remote strip, load the patient, fly them to a major hospital airport.
    const strips = fields.filter((a) => a.class === 'short' || a.class === 'regional' || a.class === 'seaport')
    const pickup = pick(strips.length ? strips : fields, rng)
    const hospitals = fields.filter((a) => a.id !== pickup.id && (a.class === 'international' || a.class === 'regional') && dist(a.center, pickup.center) >= 8000)
    const hospital = pick(hospitals.length ? hospitals : fields.filter((a) => a.id !== pickup.id), rng)
    if (!pickup || !hospital) return null
    stages = [
      { type: 'land', airportId: pickup.id, label: `Pick up the patient at ${pickup.name}` },
      { type: 'land', airportId: hospital.id, label: `Deliver the patient to ${hospital.name}` },
    ]
    plan = { title: `Medevac from ${pickup.name}`, briefing: 'A patient needs a hospital. Collect them at the remote strip and get them to the hospital fast, but gently.', comfort: 1.1, urgency: 0.55 }
    jobKind = 'medical'
    payload = pick(['A critically injured hiker', 'A premature baby and nurse', 'A patient needing urgent surgery'], rng)
    slack = 1.25
  } else if (kind === 'searchRescue') {
    const routes = maritimeRoutes()
    const nearest = [...routes].sort((p, q) => dist(p.a, from.center) - dist(q.a, from.center)).slice(0, 3)
    const ship = nearest.length && rng() < 0.5 ? pick(nearest, rng) : null
    const a = around(from.center, 6000 + rng() * 4000, rng)
    const b = around(a, 4000 + rng() * 3000, rng)
    stages = ship
      ? [
          { type: 'reach', ...shipPositionAt(ship, 0), radius: 800, maxAgl: 600, dwell: 4, label: 'A vessel is in distress: find the ship and fly low over it', ship: ship.id },
          { type: 'land', airportId: from.id, label: `Report back at ${from.name}` },
        ]
      : [
      { type: 'reach', ...a, radius: SIGHT_RADIUS, maxAgl: SIGHT_AGL, dwell: 4, label: 'Search the first area: fly low over it' },
      { type: 'reach', ...b, radius: SIGHT_RADIUS, maxAgl: SIGHT_AGL, dwell: 4, label: 'Search the second area: fly low over it' },
      { type: 'land', airportId: from.id, label: `Report back at ${from.name}` },
    ]
    plan = { title: `Search and rescue out of ${from.name}`, briefing: ship ? 'A ship has radioed for help. Find it at sea (it is moving), fly low over it, then return to base.' : 'A hiker is overdue. Fly low over the two search areas until you spot them, then return to base.', comfort: 0.2, urgency: 0.35 }
    payload = 'Search team'
  } else if (kind === 'firefighting') {
    const seaport = AIRPORTS.find((a) => a.class === 'seaport' && dist(a.center, from.center) < 30_000) ?? null
    const scoops = getAircraft(aircraftId).floats === true && seaport !== null
    const base = scoops ? (from.class === 'seaport' ? from : seaport!) : from
    const fire = around(base.center, 6000 + rng() * 5000, rng)
    const drop = (n: number): MissionStage => ({ type: 'reach', ...fire, radius: 280, maxAgl: 220, dwell: 1, label: `Water drop ${n}: fly low over the fire` })
    if (scoops) {
      const sea = around(base.center, 1500, rng)
      const scoop = (): MissionStage => ({ type: 'reach', ...sea, radius: 700, maxAgl: 40, dwell: 2, label: 'Scoop water: skim the sea below 40 m' })
      stages = [scoop(), drop(1), scoop(), drop(2), { type: 'land', airportId: base.id, label: `Land at ${base.name}` }]
    } else {
      stages = [drop(1), drop(2), { type: 'land', airportId: base.id, label: `Land at ${base.name}` }]
    }
    plan = { title: `Wildfire near ${base.name}`, briefing: scoops ? 'A wildfire is spreading. Scoop water from the sea, drop it on the fire, and go again.' : 'A wildfire is spreading. Make two low drops on the fire with the tanks loaded at base.', comfort: 0.15, urgency: 0.4 }
    payload = 'Water'
    if (from.id !== base.id) {
      // The mission starts at its own base.
      from = base
    }
  } else if (kind === 'remoteCargo') {
    const strips = fields.filter((a) => a.class === 'short' || a.class === 'seaport' || a.class === 'regional')
    const dest = pick(strips.length ? strips : fields, rng)
    if (!dest) return null
    stages = [{ type: 'land', airportId: dest.id, label: `Deliver to ${dest.name}` }]
    plan = { title: `Supplies to ${dest.name}`, briefing: 'Remote communities depend on this run. Land on the short strip and unload.', comfort: 0.4, urgency: 0.3 }
    payload = pick(['Food and medicine', 'Generator parts', 'Mail and fuel drums', 'Building supplies'], rng)
    slack = 1.5
  } else if (kind === 'vipCharter') {
    const dest = pick(fields.filter((a) => a.class === 'international' || a.class === 'regional') .concat(fields).slice(0, 12), rng)
    if (!dest) return null
    stages = [{ type: 'land', airportId: dest.id, label: `Arrive at ${dest.name}` }]
    plan = { title: `VIP charter to ${dest.name}`, briefing: 'Your passengers expect a smooth, punctual flight. Keep the bank gentle and the landing soft.', comfort: 1.6, urgency: 0.45 }
    jobKind = 'passengers'
    payload = pick(['A government minister', 'A film crew and their director', 'A company board', 'A touring musician'], rng)
    slack = 1.4
  } else if (kind === 'gatePassenger') {
    // From a stand to a stand: both airports need a terminal with gates, and the flight starts at the origin's gate. From a base
    // without gates (a short strip) the flight starts at the nearest airport that has them.
    const hasGates = (a: AirportDef) => a.class === 'international' || a.class === 'regional'
    if (!hasGates(from)) {
      const near = usable(aircraftId).filter((a) => hasGates(a) && dist(a.center, from.center) <= 60_000).sort((p, q) => dist(p.center, from.center) - dist(q.center, from.center))[0]
      if (!near) return null
      from = near
    }
    const dest = pick(usable(aircraftId).filter((a) => hasGates(a) && a.id !== from.id && dist(a.center, from.center) >= 10_000), rng)
    if (!dest) return null
    stages = [{ type: 'land', airportId: dest.id, label: `Land at ${dest.name}, then taxi to the gate`, gate: true }]
    plan = { title: `Gate to gate: ${from.name} to ${dest.name}`, briefing: 'A full passenger service. Start cold and dark at the stand: refuel and board, push back, start up, taxi and take off. Fly to the destination, land, taxi to the gate, park, open the doors and deplane.', comfort: 1.2, urgency: 0.25, gate: true }
    jobKind = 'passengers'
    const seats = seatRange(aircraftId)
    payload = `${seats[0] + Math.floor(rng() * (seats[1] - seats[0]))} passengers`
    slack = 1.7
  } else if (kind === 'soaring') {
    // A glider has no engine: a short task out and back, a turn point it can reach on a glide.
    const tp = around(from.center, 4500 + rng() * 3000, rng)
    const tp2 = around(tp, 3000 + rng() * 2000, rng)
    stages = [
      { type: 'reach', ...tp, radius: 900, maxAgl: 4000, dwell: 2, label: 'Round the first turn point' },
      { type: 'reach', ...tp2, radius: 900, maxAgl: 4000, dwell: 2, label: 'Round the second turn point' },
      { type: 'land', airportId: from.id, label: `Land back at ${from.name}` },
    ]
    plan = { title: `Soaring task from ${from.name}`, briefing: 'A cross-country soaring task. Find lift to stay up, round both turn points and glide home. Land gently on the runway.', comfort: 0.3, urgency: 0.2 }
    payload = 'Soaring task'
    slack = 2.4
  } else if (kind === 'aerialSurvey') {
    const a = around(from.center, 4000 + rng() * 3000, rng)
    const b = around(a, 3000 + rng() * 2500, rng)
    stages = [
      { type: 'reach', ...a, radius: 700, maxAgl: 1200, dwell: 4, label: 'Survey the first site: fly over it' },
      { type: 'reach', ...b, radius: 700, maxAgl: 1200, dwell: 4, label: 'Survey the second site: fly over it' },
      { type: 'land', airportId: from.id, label: `Return to ${from.name}` },
    ]
    plan = { title: `Aerial survey from ${from.name}`, briefing: 'Photograph two sites for the survey team: fly over each one at a steady height, then come home.', comfort: 0.5, urgency: 0.15 }
    payload = 'Survey camera'
    slack = 2.2
  } else if (kind === 'seaCharter') {
    const ports = fields.filter((a) => a.class === 'seaport')
    const dest = pick(ports, rng)
    if (!dest) return null
    stages = [{ type: 'land', airportId: dest.id, label: `Alight at ${dest.name}` }]
    plan = { title: `Seaplane charter to ${dest.name}`, briefing: 'Fly your passengers to the harbour and put the floats down gently on the water.', comfort: 1.3, urgency: 0.3 }
    jobKind = 'passengers'
    payload = pick(['Two fishing guides', 'A honeymoon couple', 'A surveyor and gear', 'Three hikers'], rng)
    slack = 1.5
  } else if (kind === 'airPatrol') {
    const a = around(from.center, 25_000 + rng() * 10_000, rng)
    const b = around(a, 20_000 + rng() * 10_000, rng)
    const c = around(b, 20_000 + rng() * 10_000, rng)
    const leg = (p: { x: number; z: number }, n: number): MissionStage => ({ type: 'reach', ...p, radius: 2500, maxAgl: 20_000, dwell: 1, label: `Patrol point ${n}: fly through it` })
    stages = [leg(a, 1), leg(b, 2), leg(c, 3), { type: 'land', airportId: from.id, label: `Recover at ${from.name}` }]
    plan = { title: `Air patrol out of ${from.name}`, briefing: 'Fly the combat air patrol track through three points, then land back at base.', comfort: 0, urgency: 0.5 }
    payload = 'Air patrol'
    slack = 1.9
  } else if (kind === 'strikeRun') {
    const target = around(from.center, 30_000 + rng() * 15_000, rng)
    stages = [
      { type: 'strike', ...target, label: 'Hit the range target: line up, then release a munition with U' },
      { type: 'land', airportId: from.id, label: `Recover at ${from.name}` },
    ]
    plan = { title: `Strike run from ${from.name}`, briefing: 'Fly out to the bombing range and destroy the target with your practice munitions (U to release, four carried), then return to base.', comfort: 0, urgency: 0.6 }
    payload = 'Range strike'
    slack = 1.9
  } else if (kind === 'aerialRefuel') {
    // The heavy aircraft is the tanker: fly out to two refuelling tracks and hold formation with the receiver (steady height and speed,
    // inside the track) while it takes its fuel, then come home.
    const cruise = jobCruiseSpeed(aircraftId)
    const a = around(from.center, 18_000 + rng() * 9000, rng)
    const b = around(a, 14_000 + rng() * 6000, rng)
    const contact = { minAgl: 2800, minSpeed: Math.round(cruise * 0.8), maxSpeed: Math.round(cruise * 1.2) }
    const track = (p: { x: number; z: number }, n: number, who: string): MissionStage => ({
      type: 'reach',
      ...p,
      radius: 1800,
      maxAgl: 4600,
      dwell: 60,
      contact,
      label: `Refuelling track ${n}: hold formation with the ${who} while it takes fuel`,
    })
    stages = [track(a, 1, pick(['F-16', 'F/A-18', 'Eurofighter'], rng)), track(b, 2, pick(['Rafale', 'F-35', 'Mirage 2000'], rng)), { type: 'land', airportId: from.id, label: `Land back at ${from.name}` }]
    plan = {
      title: `Air refuelling out of ${from.name}`,
      briefing: `You are the tanker. Fly out to two refuelling tracks and hold steady inside each (between ${contact.minAgl} and 4,600 m above the ground, ${Math.round(contact.minSpeed * 1.944)} to ${Math.round(contact.maxSpeed * 1.944)} knots) for a full minute while the receiver takes its fuel. Fly smoothly, then land back at base.`,
      comfort: 0.5,
      urgency: 0.3,
    }
    payload = 'Fuel for the receivers'
    slack = 1.7
  } else if (kind === 'recon') {
    // Two photo points out past a ring of radar sites. The pilot stays under the ceiling to slip under their coverage.
    const a = around(from.center, 22_000 + rng() * 8000, rng)
    const b = around(a, 9000 + rng() * 5000, rng)
    const radars: { x: number; z: number; range: number }[] = []
    for (const p of [a, b]) {
      const site = around(p, 3000 + rng() * 3000, rng)
      // The base itself stays clear of every radar, so the climb-out and the recovery are unseen.
      const range = Math.min(9000 + rng() * 5000, dist(site, from.center) - 4000)
      if (range > 3000) radars.push({ ...site, range })
    }
    const photo = (p: { x: number; z: number }, n: number): MissionStage => ({ type: 'reach', ...p, radius: 600, maxAgl: RECON_CEILING, dwell: 2, label: `Photograph target ${n}: fly over it below ${RECON_CEILING} m` })
    stages = [photo(a, 1), photo(b, 2), { type: 'land', airportId: from.id, label: `Recover at ${from.name}` }]
    plan = {
      title: `Recon out of ${from.name}`,
      briefing: `Photograph two sites behind enemy radar cover. Stay below ${RECON_CEILING} m above the ground inside the red radar rings or you will be detected.`,
      comfort: 0,
      urgency: 0.4,
      radars,
      ceiling: RECON_CEILING,
    }
    payload = 'Recon cameras'
    slack = 2
  } else {
    const dest = pick(fields.filter((a) => a.class === 'international' || a.class === 'regional'), rng)
    if (!dest) return null
    stages = [{ type: 'land', airportId: dest.id, label: `Land at ${dest.name}` }]
    plan = { title: `Flight to ${dest.name}`, briefing: 'A scheduled passenger service. Fly it on time and keep the cabin comfortable.', comfort: 1.2, urgency: 0.4 }
    jobKind = 'passengers'
    const seats = seatRange(aircraftId)
    payload = `${seats[0] + Math.floor(rng() * (seats[1] - seats[0]))} passengers`
    slack = 1.7
  }

  const fromEnd = pick(runwayEnds(from), rng).designator
  const first = stages.find((s) => s.type === 'land')
  const lastLand = [...stages].reverse().find((s) => s.type === 'land')
  const dest = getAirport((lastLand ?? first)!.airportId)
  return {
    id,
    kind: jobKind,
    fromId: from.id,
    fromEnd,
    toId: dest.id,
    payload,
    distance: Math.round(pathLength(from.center, stages)),
    // The gate work at both ends (boarding, pushback, engine start, the taxi, the taxi in and deplaning) takes a good twenty minutes.
    timeLimit: timeLimitFor(aircraftId, from, stages, slack) + (kind === 'gatePassenger' ? 1500 : 0) + (kind === 'aerialRefuel' ? 420 : 0),
    mission: { kind, id, stages, ...plan },
  }
}

/**
 * Missions on offer for an aircraft at a starting airport: one of each kind it can fly. `seed` changes the offers (so the board refreshes
 * after a mission is flown), and missions already completed are skipped so a new one is shown.
 */
export function generateMissionBoard(aircraftId: AircraftId, fromId: string, seed: number, done: Record<string, number> = {}): Job[] {
  const from = getAirport(fromId)
  const out: Job[] = []
  for (const kind of missionKindsFor(aircraftId)) {
    for (let attempt = 0; attempt < 6; attempt++) {
      let s = (seed * 2654435761 + kind.length * 97 + attempt * 7919) >>> 0
      const rng = () => {
        s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0
        return (s >>> 8) / 16777216
      }
      const job = buildMission(kind, aircraftId, from, rng, seed * 10 + attempt)
      if (job && !(job.mission!.id in done)) {
        out.push(job)
        break
      }
    }
  }
  return out
}

/**
 * The tasks on offer to a free-flight pilot stopped at `fromId`: the same missions as the career board for this aircraft (medevac,
 * cargo, charters, gate to gate, refuelling...), but with no time limit, less XP and a Forfeit button. A gate-to-gate flight started by a pilot
 * who is already on the ground at the field begins where the aircraft stands (`here`): taxi to the jet bridge, board, then the usual departure.
 */
export function generateFreeTasks(aircraftId: AircraftId, fromId: string, seed: number, here?: { x: number; z: number; headingDeg: number }): Job[] {
  const from = getAirport(fromId)
  const out: Job[] = []
  for (const kind of missionKindsFor(aircraftId)) {
    let s = (seed * 2654435761 + kind.length * 977 + 12345) >>> 0
    const rng = () => {
      s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0
      return (s >>> 8) / 16777216
    }
    const job = buildMission(kind, aircraftId, from, rng, seed)
    // A task begins here: a mission that would start somewhere else (an air base, a seaport) is not offered.
    if (!job || job.fromId !== fromId) continue
    const plan = { ...job.mission!, id: `free-${job.mission!.id}`, free: true, ...(kind === 'gatePassenger' && here ? { fromHere: here } : {}) }
    // The runway end the aircraft is lined up with (or nearest to): the taxi in and the later take-off use it.
    let fromEnd = job.fromEnd
    if (plan.fromHere) {
      const off = (h: number) => Math.abs(((h - plan.fromHere!.headingDeg + 540) % 360) - 180)
      fromEnd = [...runwayEnds(from)].sort((p, q) => off(p.headingDeg) - off(q.headingDeg))[0].designator
    }
    out.push({ ...job, fromEnd, id: `free-${job.id}`, timeLimit: 86_400, mission: plan })
  }
  return out
}
