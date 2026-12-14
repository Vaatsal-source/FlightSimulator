/**
 * Air traffic control: a controller that watches the flight in real time and talks to the pilot, who can answer and ask.
 * Pure and deterministic: no React, no clock, no speech (the store and the panel do those). Everything is worked out from an `AtcInput`
 * (the aircraft, the wind, the weather) and the airports' own runway geometry.
 *
 *   on the ground   request taxi, ready for take-off: a runway into the wind, a clearance to line up and go
 *   in the air      request landing: ATC picks the runway, vectors the pilot to the final approach, tells them when they are established
 *                   and cleared to land, calls a go-around if they are not lined up, and reminds them of the gear
 *   any time        weather report (ATIS), MAYDAY (the nearest runway, everyone else held), a different runway, cancel
 *   unasked         welcome and radar contact, a low-altitude alert, a take-off without a clearance, landing and taxi calls
 *
 * Landing on the runway ATC assigned is worth extra XP (see career/xp.ts and the recorder).
 */

import { AIRPORTS, type AirportDef } from '../config/airports'
import { getAircraft, runwayNeeded, type AircraftId } from '../config/aircraftCatalog'
import type { TimeOfDay, Weather } from '../world/types'
import { airportRunways, bearingDeg, headingVector, inRect, runwayEnds, type RunwayEnd } from './airportGeometry'

const KT = 1.943844
const FT = 3.28084
const DEG = Math.PI / 180

export type AtcRequest = 'taxi' | 'takeoff' | 'inbound' | 'vectors' | 'runway' | 'goAround' | 'weather' | 'mayday' | 'cancel'

export type Clearance = 'none' | 'taxi' | 'takeoff' | 'approach' | 'land'

export interface AtcMessage {
  id: number
  /** Simulation time (s). */
  at: number
  from: 'atc' | 'pilot' | 'system'
  text: string
}

export interface AtcState {
  /** The runway end ATC has given the pilot (airport and designator), for take-off or for landing. */
  assigned: { airportId: string; runway: string; kind: 'depart' | 'arrive' } | null
  clearance: Clearance
  /** Sequenced for landing: ATC is vectoring the pilot. */
  inbound: boolean
  emergency: boolean
  /** The airport that last spoke to the pilot (it names the frequency). */
  airportId: string | null
  log: AtcMessage[]
  nextId: number
  /** Earliest simulation time each kind of unprompted call may be made again. */
  cool: Record<string, number>
  /** Airports that have already welcomed the pilot on this flight. */
  greeted: string[]
  /** Whether the aircraft was on the ground at the last step; null before the first one. */
  wasOnGround: boolean | null
  /** Last time any unprompted call was made (calls are spaced a few seconds apart). */
  lastAuto: number
  /** Rolling out after a landing (until the aircraft has slowed to a crawl): a fast roll on the ground is then no take-off. */
  landedRoll: boolean
  /** The touchdown has been judged (by the career's recorder), so the landing is not paid or penalised twice. */
  landingPaid: boolean
}

export interface AtcInput {
  simTime: number
  x: number
  z: number
  headingDeg: number
  /** Metres above sea level and above the ground. */
  altitudeM: number
  aglM: number
  groundSpeedMs: number
  verticalSpeedMs: number
  onGround: boolean
  gearDown: boolean
  engineRunning: boolean
  /** Where the wind blows from (deg) and its speed (m/s). */
  wind: { fromDeg: number; speed: number }
  aircraft: AircraftId
  weather: Weather
  timeOfDay: TimeOfDay
  /** The gate-departure panel is running the ground phase (taxi clearances and the checklist): ATC stays out of it. */
  groundOps: boolean
}

export function initialAtc(): AtcState {
  return { assigned: null, clearance: 'none', inbound: false, emergency: false, airportId: null, log: [], nextId: 1, cool: {}, greeted: [], wasOnGround: null, lastAuto: -100, landedRoll: false, landingPaid: false }
}

/* ---------------------------------------------------------------------------------------------- the flight, in ATC's terms */

const norm360 = (d: number): number => ((d % 360) + 360) % 360
const angleDiff = (a: number, b: number): number => ((a - b + 540) % 360) - 180

/** "Skybound 214": the same for a given aircraft all flight. */
export function callsign(aircraft: AircraftId): string {
  let h = 0
  for (const ch of aircraft) h = (h * 31 + ch.charCodeAt(0)) % 900
  return `Skybound ${100 + h}`
}

/** An airport this aircraft can use (a floatplane needs a seaport, a fighter can use a carrier, an airliner cannot). */
function suitable(a: AirportDef, aircraft: AircraftId): boolean {
  return runwayNeeded(getAircraft(aircraft), a.class) !== Infinity
}

const dist = (a: AirportDef, x: number, z: number): number => Math.hypot(a.center.x - x, a.center.z - z)

/** The nearest airport the aircraft can use, within `maxM`, or null. */
export function nearestAirport(input: AtcInput, maxM = 120000, airports: readonly AirportDef[] = AIRPORTS): { airport: AirportDef; distance: number } | null {
  let best: { airport: AirportDef; distance: number } | null = null
  for (const a of airports) {
    if (!suitable(a, input.aircraft)) continue
    const d = dist(a, input.x, input.z)
    if (d <= maxM && (!best || d < best.distance)) best = { airport: a, distance: d }
  }
  return best
}

/** A radio frequency for a facility: 118.00 to 136.95, the same each time. */
export function frequency(airportId: string, role: 'Tower' | 'Approach' | 'Ground'): string {
  let h = role === 'Ground' ? 7 : role === 'Approach' ? 13 : 3
  for (const ch of airportId) h = (h * 33 + ch.charCodeAt(0)) % 7919
  return (118 + ((h % 360) * 5) / 100).toFixed(2)
}

/** What the facility is called now: Ground on the airfield, Tower close in, Approach further out. */
export function facilityRole(input: AtcInput, distance: number): 'Tower' | 'Approach' | 'Ground' {
  if (input.onGround && distance < 4000) return 'Ground'
  return distance < 15000 ? 'Tower' : 'Approach'
}

function facility(a: AirportDef, role: 'Tower' | 'Approach' | 'Ground'): string {
  return `${a.name} ${role}`
}

const windText = (w: { fromDeg: number; speed: number }): string => (w.speed < 0.6 ? 'wind calm' : `wind ${String(Math.round(w.fromDeg / 10) * 10 % 360 || 360).padStart(3, '0')} at ${Math.max(1, Math.round(w.speed * KT))}`)

const hdg3 = (d: number): string => String(Math.round(norm360(d) / 5) * 5 % 360 || 360).padStart(3, '0')
const feet = (m: number): string => `${(Math.round((m * FT) / 100) * 100).toLocaleString('en-US')} feet`

/** Where the aircraft is against a runway end: metres to its threshold along the centreline (negative once past it) and to the right of it. */
/** How far out (m) the controller clears a lined-up aircraft to land. */
const LAND_CLEARANCE_M = 12000

export function approachGeometry(end: RunwayEnd, x: number, z: number): { distance: number; lateral: number; headingDeg: number } {
  const d = headingVector(end.headingDeg)
  const dx = x - end.threshold.x
  const dz = z - end.threshold.z
  return { distance: -(dx * d.x + dz * d.z), lateral: dx * -d.z + dz * d.x, headingDeg: end.headingDeg }
}

function findEnd(airportId: string, designator: string): RunwayEnd | null {
  const a = AIRPORTS.find((x) => x.id === airportId)
  return a ? (runwayEnds(a).find((e) => e.designator === designator) ?? null) : null
}

/** The runway end to use: into the wind, long enough, and not much of a detour from where the aircraft is. `skip` leaves out the one it has now. */
export function pickRunway(a: AirportDef, input: AtcInput, kind: 'depart' | 'arrive', skip?: string): RunwayEnd | null {
  const ac = getAircraft(input.aircraft)
  const needed = runwayNeeded(ac, a.class)
  const all = runwayEnds(a).filter((e) => e.designator !== skip)
  const fit = all.filter((e) => e.runway.def.length >= Math.min(needed, 1e9))
  const pool = fit.length ? fit : all
  let best: RunwayEnd | null = null
  let bestScore = -Infinity
  for (const e of pool) {
    const rel = (input.wind.fromDeg - e.headingDeg) * DEG
    const head = input.wind.speed * Math.cos(rel)
    const cross = Math.abs(input.wind.speed * Math.sin(rel))
    // Arrivals: the end it is already lined up with is the least trouble; departures: the one nearest.
    const where = kind === 'arrive' ? Math.abs(angleDiff(bearingDeg(input.x, input.z, e.threshold.x, e.threshold.z), e.headingDeg)) / 18 : Math.hypot(e.threshold.x - input.x, e.threshold.z - input.z) / 400
    // An end the aircraft is already past (it would have to turn round to use it) is the wrong end for an arrival, wind or no wind.
    const behind = kind === 'arrive' && approachGeometry(e, input.x, input.z).distance < 1000 ? -300 : 0
    const score = head * 2 - cross * 2 - where + behind + (e.runway.def.length >= needed ? 0 : -50)
    if (score > bestScore) {
      bestScore = score
      best = e
    }
  }
  return best
}

/** The height ATC wants at this distance from the threshold: a 3 degree path, held at 4,000 ft until it is reached. */
export function approachAltitudeM(a: AirportDef, distanceM: number): number {
  return a.elevation + Math.max(60, Math.min(1200, distanceM * 0.0524 + 80))
}

/** The point on the final approach course 10 km out, which the pilot is vectored to. */
function interceptFix(end: RunwayEnd, outM = 10000): { x: number; z: number } {
  const d = headingVector(end.headingDeg)
  return { x: end.threshold.x - d.x * outM, z: end.threshold.z - d.z * outM }
}

/** Which runway end a touchdown was on (the airport's runway under the aircraft, in the direction it was going), or null. */
export function runwayLandedOn(x: number, z: number, headingDeg: number, airports: readonly AirportDef[] = AIRPORTS): RunwayEnd | null {
  for (const a of airports) {
    if (Math.hypot(a.center.x - x, a.center.z - z) > 6000) continue
    for (const rw of airportRunways(a)) {
      if (!inRect(rw.rect, x, z, 25)) continue
      const ends = runwayEnds(a).filter((e) => e.runway === rw)
      let best: RunwayEnd | null = null
      let bestOff = 91
      for (const e of ends) {
        const off = Math.abs(angleDiff(headingDeg, e.headingDeg))
        if (off < bestOff) {
          bestOff = off
          best = e
        }
      }
      if (best) return best
    }
  }
  return null
}

/** Whether a touchdown here is on the runway ATC assigned for landing. */
export function landedOnAssigned(state: AtcState, x: number, z: number, headingDeg: number): boolean {
  const as = state.assigned
  if (!as || as.kind !== 'arrive') return false
  const e = runwayLandedOn(x, z, headingDeg)
  return !!e && e.airport.id === as.airportId && e.designator === as.runway
}

/**
 * Whether a touchdown earns the ATC bonus: on the runway ATC assigned for the landing and cleared to land (after a MAYDAY, the runway
 * given is enough). Anything else (another runway, no clearance, off the runways) simply earns no bonus; ATC never takes XP away.
 */
export function landingVerdict(state: AtcState, x: number, z: number, headingDeg: number): 'bonus' | 'none' {
  const as = state.assigned
  if (!as || as.kind !== 'arrive') return 'none'
  if (!landedOnAssigned(state, x, z, headingDeg)) return 'none'
  return state.emergency || state.clearance === 'land' ? 'bonus' : 'none'
}

/* ----------------------------------------------------------------------------------------------------------------- the log */

function push(state: AtcState, from: AtcMessage['from'], text: string, at: number): AtcState {
  const log = [...state.log, { id: state.nextId, at, from, text }]
  return { ...state, log: log.length > 60 ? log.slice(log.length - 60) : log, nextId: state.nextId + 1 }
}

/** The pilot's call and ATC's answer. */
function exchange(state: AtcState, input: AtcInput, call: string, answer: string): AtcState {
  return push(push(state, 'pilot', call, input.simTime), 'atc', answer, input.simTime)
}

function weatherLine(input: AtcInput): string {
  const sky: Record<Weather, string> = {
    clear: 'visibility 10 kilometres, sky clear',
    partlyCloudy: 'visibility 10 kilometres, scattered cloud at 4,000 feet',
    haze: 'visibility 5 kilometres in haze',
    overcast: 'visibility 8 kilometres, overcast at 2,500 feet',
    rain: 'visibility 3 kilometres in steady rain, overcast at 1,500 feet',
    fog: 'visibility 500 metres in fog',
    thunderstorm: 'visibility 4 kilometres, thunderstorms in the area, cumulonimbus overhead',
  }
  const day = input.timeOfDay === 'night' ? 'night' : input.timeOfDay === 'morning' ? 'morning' : input.timeOfDay === 'evening' ? 'evening' : 'day'
  return `${windText(input.wind)}, ${sky[input.weather]}, altimeter 1013 hectopascals (${day})`
}

/* ------------------------------------------------------------------------------------------------------------------ requests */

/** What the pilot can ask for now, in the order the panel lists it. */
export function availableRequests(state: AtcState, input: AtcInput): AtcRequest[] {
  const near = nearestAirport(input)
  const out: AtcRequest[] = []
  if (input.onGround) {
    // The gate-departure panel handles its own ground phase.
    if (near && near.distance < 4000 && !input.groundOps) out.push('taxi', 'takeoff')
    out.push('weather')
    return out
  }
  if (state.inbound) out.push('vectors', 'goAround', 'runway')
  else if (near) out.push('inbound')
  out.push('weather', 'mayday')
  if (state.inbound) out.push('cancel')
  return out
}

export const REQUEST_LABEL: Record<AtcRequest, string> = {
  taxi: 'Request taxi',
  takeoff: 'Ready for take-off',
  inbound: 'Request landing',
  vectors: 'Request vectors',
  runway: 'Other runway',
  goAround: 'Going around',
  weather: 'Weather report',
  mayday: 'MAYDAY',
  cancel: 'Cancel approach',
}

/** The pilot's request, and ATC's answer. */
export function request(state: AtcState, req: AtcRequest, input: AtcInput, airports: readonly AirportDef[] = AIRPORTS): AtcState {
  const cs = callsign(input.aircraft)
  const near = nearestAirport(input, 120000, airports)
  const talk = (call: string, answer: string, s = state) => exchange(s, input, call, answer)

  if (req === 'weather') {
    if (!near) return talk(`Centre, ${cs}, request weather.`, `${cs}, no airfield within reach. ${weatherLine(input)}.`)
    const role = facilityRole(input, near.distance)
    const rwy = pickRunway(near.airport, input, input.onGround ? 'depart' : 'arrive')
    return talk(`${facility(near.airport, role)}, ${cs}, request weather.`, `${cs}, ${near.airport.name} information: ${weatherLine(input)}.${rwy ? ` Runway ${rwy.designator} in use.` : ''}`, { ...state, airportId: near.airport.id })
  }

  if (!near) return talk(`Centre, ${cs}, request.`, `${cs}, Centre, no airfield in range for that, say again your intentions.`)
  const a = near.airport
  const role = facilityRole(input, near.distance)
  const fac = facility(a, role)

  switch (req) {
    case 'taxi': {
      if (!input.onGround) return talk(`${fac}, ${cs}, request taxi.`, `${cs}, you are airborne. Say again.`)
      const e = pickRunway(a, input, 'depart')
      if (!e) return talk(`${fac}, ${cs}, request taxi.`, `${cs}, no runway available for your aircraft here.`)
      return talk(`${fac}, ${cs}, request taxi.`, `${cs}, ${fac}, ${windText(input.wind)}, runway ${e.designator}, taxi to the holding point, report ready.`, { ...state, airportId: a.id, assigned: { airportId: a.id, runway: e.designator, kind: 'depart' }, clearance: 'taxi' })
    }
    case 'takeoff': {
      if (!input.onGround) return talk(`${fac}, ${cs}, ready for departure.`, `${cs}, you are airborne. Say again.`)
      const e = state.assigned?.kind === 'depart' && state.assigned.airportId === a.id ? findEnd(a.id, state.assigned.runway) : pickRunway(a, input, 'depart')
      if (!e) return talk(`${fac}, ${cs}, ready for departure.`, `${cs}, no runway available for your aircraft here.`)
      const g = approachGeometry(e, input.x, input.z)
      const onRunway = inRect(e.runway.rect, input.x, input.z, 40)
      const s = { ...state, airportId: a.id, assigned: { airportId: a.id, runway: e.designator, kind: 'depart' as const } }
      if (!onRunway && g.distance > 600) return talk(`${fac}, ${cs}, ready for departure.`, `${cs}, hold position: taxi to runway ${e.designator} first, call me when you are lined up.`, { ...s, clearance: 'taxi' })
      return talk(`${fac}, ${cs}, ready for departure.`, `${cs}, ${windText(input.wind)}, runway ${e.designator}, cleared for take-off.`, { ...s, clearance: 'takeoff' })
    }
    case 'inbound': {
      if (input.onGround) return talk(`${fac}, ${cs}, request landing.`, `${cs}, you are on the ground. Request taxi or departure.`)
      const e = pickRunway(a, input, 'arrive')
      if (!e) return talk(`${fac}, ${cs}, inbound for landing.`, `${cs}, no runway available for your aircraft here. Try another field.`)
      const g = approachGeometry(e, input.x, input.z)
      const fix = interceptFix(e)
      const km = Math.round(near.distance / 1000)
      const alt = approachAltitudeM(a, Math.max(10000, g.distance))
      const s: AtcState = { ...state, airportId: a.id, assigned: { airportId: a.id, runway: e.designator, kind: 'arrive' }, clearance: 'approach', inbound: true, emergency: false }
      // Already on the final approach course: no vectors needed, the clearance comes at once.
      if (g.distance > 0 && g.distance <= LAND_CLEARANCE_M && Math.abs(g.lateral) <= 700 && Math.abs(angleDiff(input.headingDeg, e.headingDeg)) < 25) {
        return talk(`${fac}, ${cs}, ${km} kilometres out, request landing.`, `${cs}, ${fac}, radar contact. ${windText(input.wind)}, runway ${e.designator}, cleared to land.`, { ...s, clearance: 'land' })
      }
      return talk(
        `${fac}, ${cs}, ${km} kilometres out, request landing.`,
        `${cs}, ${fac}, radar contact. Runway ${e.designator}, ${windText(input.wind)}. Fly heading ${hdg3(bearingDeg(input.x, input.z, fix.x, fix.z))}, descend and maintain ${feet(alt)}, report established.`,
        s,
      )
    }
    case 'vectors': {
      const e = state.assigned?.kind === 'arrive' ? findEnd(state.assigned.airportId, state.assigned.runway) : null
      if (!e) return talk(`${fac}, ${cs}, request vectors.`, `${cs}, request landing first and I will vector you.`)
      return talk(`${fac}, ${cs}, request vectors.`, vectorCall(e, input, cs))
    }
    case 'runway': {
      const cur = state.assigned
      if (!cur || cur.kind !== 'arrive') return talk(`${fac}, ${cs}, request another runway.`, `${cs}, request landing first.`)
      const curEnd = findEnd(cur.airportId, cur.runway)
      if (curEnd && approachGeometry(curEnd, input.x, input.z).distance < 6000) return talk(`${fac}, ${cs}, request another runway.`, `${cs}, unable, you are too close. Continue the approach or go around.`)
      const apt = AIRPORTS.find((x) => x.id === cur.airportId) ?? a
      const e = pickRunway(apt, input, 'arrive', cur.runway)
      if (!e) return talk(`${fac}, ${cs}, request another runway.`, `${cs}, unable, there is no other runway for you here.`)
      const fix = interceptFix(e)
      return talk(`${fac}, ${cs}, request runway change.`, `${cs}, roger, runway ${e.designator}, ${windText(input.wind)}. Fly heading ${hdg3(bearingDeg(input.x, input.z, fix.x, fix.z))}, report established.`, { ...state, assigned: { airportId: apt.id, runway: e.designator, kind: 'arrive' }, clearance: 'approach' })
    }
    case 'goAround': {
      const cur = state.assigned
      const e = cur?.kind === 'arrive' ? findEnd(cur.airportId, cur.runway) : null
      const alt = approachAltitudeM(a, 12000)
      return talk(`${fac}, ${cs}, going around.`, `${cs}, roger, climb and maintain ${feet(alt)}, fly ${e ? `runway heading ${hdg3(e.headingDeg)}` : 'present heading'}, I will bring you back round.`, { ...state, clearance: 'approach', inbound: e !== null, cool: { ...state.cool, goAround: input.simTime + 40, vector: input.simTime + 25 } })
    }
    case 'mayday': {
      const e = pickRunway(a, input, 'arrive')
      const s0 = { ...state, emergency: true, airportId: a.id }
      if (!e) return talk(`Mayday, mayday, mayday, ${cs}.`, `${cs}, roger Mayday. All traffic hold. Land where you can, I have no runway for your aircraft here.`, s0)
      const fix = interceptFix(e, 6000)
      return talk(
        `Mayday, mayday, mayday, ${fac}, ${cs}.`,
        `${cs}, roger Mayday, all other traffic is holding. Runway ${e.designator}, ${windText(input.wind)}, cleared to land, fly heading ${hdg3(bearingDeg(input.x, input.z, fix.x, fix.z))}. Emergency services are standing by.`,
        { ...s0, assigned: { airportId: a.id, runway: e.designator, kind: 'arrive' }, clearance: 'land', inbound: true },
      )
    }
    case 'cancel':
      return talk(`${fac}, ${cs}, cancel the approach.`, `${cs}, roger, approach cancelled. Frequency change approved, good day.`, { ...state, inbound: false, emergency: false, clearance: 'none', assigned: state.assigned?.kind === 'arrive' ? null : state.assigned })
  }
}

/** The next vectoring call: a heading to the intercept point, or onto the runway heading once close to the course. */
function vectorCall(e: RunwayEnd, input: AtcInput, cs: string): string {
  const g = approachGeometry(e, input.x, input.z)
  const a = e.airport
  const alt = approachAltitudeM(a, Math.max(g.distance, 3000))
  const fix = interceptFix(e)
  if (g.distance < 0) return `${cs}, you are past the threshold, go around: climb and maintain ${feet(approachAltitudeM(a, 12000))}.`
  const nearCourse = Math.abs(g.lateral) < 1500 && g.distance < 16000
  const want = nearCourse ? e.headingDeg + Math.max(-30, Math.min(30, (-g.lateral / 1500) * 30)) : bearingDeg(input.x, input.z, fix.x, fix.z)
  const turn = angleDiff(want, input.headingDeg)
  const dir = Math.abs(turn) < 6 ? 'continue' : turn > 0 ? 'turn right' : 'turn left'
  return `${cs}, ${dir === 'continue' ? 'continue' : dir} heading ${hdg3(want)}, ${alt > input.altitudeM + 150 ? 'climb' : alt < input.altitudeM - 150 ? 'descend' : 'maintain'} ${feet(alt)}, ${g.distance > 1000 ? `${Math.round(g.distance / 1000)} kilometres to the runway` : 'runway ahead'}${nearCourse ? ', intercept the centreline' : ''}.`
}

/* -------------------------------------------------------------------------------------------------------- unprompted calls */

/** One call the controller makes by itself if the time is right: returns the new state, or the same one when there is nothing to say. */
export function tick(state: AtcState, input: AtcInput, airports: readonly AirportDef[] = AIRPORTS): AtcState {
  const t = input.simTime
  const cs = callsign(input.aircraft)
  const near = nearestAirport(input, 120000, airports)
  let s = state
  const ready = (key: string): boolean => (s.cool[key] ?? -1) <= t
  const arm = (key: string, every: number): void => {
    s = { ...s, cool: { ...s.cool, [key]: t + every } }
  }
  const say = (text: string, urgent = false): boolean => {
    if (!urgent && t - s.lastAuto < 6) return false
    s = { ...push(s, 'atc', text, t), lastAuto: t }
    return true
  }
  // The sim restarted (a new flight): forget everything.
  if (t < s.lastAuto - 1) s = { ...initialAtc(), wasOnGround: input.onGround }

  const was = s.wasOnGround ?? input.onGround
  const justLanded = !was && input.onGround && input.groundSpeedMs > 8
  const justLeft = was && !input.onGround && input.aglM > 3
  if (input.onGround !== s.wasOnGround) s = { ...s, wasOnGround: input.onGround }

  // The landing roll is over once the aircraft is down to a crawl; until then, being fast on a runway is a landing, not a take-off.
  if (s.landedRoll && input.onGround && input.groundSpeedMs < 10) s = { ...s, landedRoll: false }

  /* touchdown */
  if (justLanded) {
    const e = runwayLandedOn(input.x, input.z, input.headingDeg, airports)
    const as = s.assigned
    const verdict = landingVerdict(s, input.x, input.z, input.headingDeg)
    if (e && as?.kind === 'arrive') {
      if (verdict === 'bonus') {
        say(`${cs}, touchdown runway ${e.designator}, welcome to ${e.airport.name}. Vacate when able and taxi to the apron.`, true)
        s = push(s, 'system', 'You landed on the runway ATC gave you: bonus XP.', t)
      } else say(`${cs}, touchdown runway ${e.designator}, vacate when able.`, true)
    } else if (e) say(`${cs}, runway ${e.designator}, vacate when able.`, true)
    s = { ...s, inbound: false, emergency: false, clearance: 'none', assigned: s.assigned?.kind === 'arrive' ? null : s.assigned, landingPaid: false, landedRoll: true }
    return s
  }

  /* take-off: the roll without a clearance, and the call after lift-off */
  if (input.onGround && input.groundSpeedMs > 20 && near && near.distance < 4000 && !input.groundOps && !s.landedRoll) {
    const on = airportRunways(near.airport).some((rw) => inRect(rw.rect, input.x, input.z, 20))
    if (on && s.clearance !== 'takeoff' && ready('unauth')) {
      arm('unauth', 120)
      // A reminder, nothing more: ATC only ever adds a bonus, it never takes XP away.
      say(`${cs}, you are taking off without a clearance. Contact ${near.airport.name} Tower before the next one.`, true)
      s = { ...s, clearance: 'takeoff' }
    }
  }
  if (justLeft) {
    if (near && near.distance < 6000 && s.clearance === 'takeoff') say(`${cs}, airborne, radar contact. Climb at your discretion; call me again if you want to come back. Good day.`, true)
    if (s.clearance === 'takeoff') s = { ...s, clearance: 'none' }
    if (s.assigned?.kind === 'depart') s = { ...s, assigned: null }
    return s
  }
  if (input.onGround) {
    // Taxi in after landing.
    return s
  }

  /* airborne */
  // The first call from each airfield as the aircraft comes within 25 km.
  if (near && near.distance < 25000 && !s.inbound && !s.greeted.includes(near.airport.id) && ready('greet')) {
    arm('greet', 60)
    s = { ...s, greeted: [...s.greeted, near.airport.id], airportId: near.airport.id }
    say(`${cs}, ${facility(near.airport, 'Approach')}, ${frequency(near.airport.id, 'Approach')}, radar contact. Say your request: landing, weather or vectors.`)
  }

  // A low-altitude alert, away from any airfield.
  if (input.aglM < 110 && input.verticalSpeedMs < -2 && input.groundSpeedMs > 40 && (!near || near.distance > 7000) && !getAircraft(input.aircraft).floats && ready('low')) {
    arm('low', 45)
    say(`${cs}, low altitude alert, check your altitude immediately.`, true)
  }

  /* on the approach */
  const as = s.assigned
  const e = s.inbound && as?.kind === 'arrive' ? findEnd(as.airportId, as.runway) : null
  if (!e) return s
  const g = approachGeometry(e, input.x, input.z)
  const apt = e.airport
  const cleared = s.clearance === 'land'
  const aligned = Math.abs(angleDiff(input.headingDeg, e.headingDeg)) < 25

  // Past the runway or far off the line, close in and cleared: go around.
  if ((g.distance < 4000 && g.distance > 0 && Math.abs(g.lateral) > 900 && cleared && !s.emergency && input.aglM > 40) || (g.distance < -e.runway.def.length * 0.6 && input.aglM > 60)) {
    if (ready('goAround')) {
      arm('goAround', 60)
      say(`${cs}, go around, go around: ${g.distance < 0 ? 'you are past the runway' : 'you are not lined up'}. Climb and maintain ${feet(approachAltitudeM(apt, 12000))}, fly runway heading ${hdg3(e.headingDeg)}.`, true)
      s = { ...s, clearance: 'approach', cool: { ...s.cool, vector: t + 30 } }
    }
    return s
  }

  // Cleared to land: lined up, on the course, within 9 km.
  if (!cleared && g.distance > 0 && g.distance <= LAND_CLEARANCE_M && Math.abs(g.lateral) <= 700 && aligned && ready('goAround') && !s.emergency) {
    say(`${cs}, ${windText(input.wind)}, runway ${e.designator}, cleared to land.`, true)
    s = { ...s, clearance: 'land' }
    return s
  }
  // Established on the course: a short acknowledgement the first time.
  if (s.clearance === 'approach' && g.distance > 9000 && g.distance < 16000 && Math.abs(g.lateral) < 900 && aligned && ready('established')) {
    arm('established', 90)
    say(`${cs}, you are established. Continue the approach, descend with the glide path, report the runway in sight.`)
    return s
  }

  // The gear.
  if (cleared && g.distance < 6000 && input.aglM < 450 && !input.gearDown && ready('gear')) {
    arm('gear', 20)
    say(`${cs}, check your landing gear.`, true)
    return s
  }

  // Vectors while the aircraft is not on the course yet, and altitude calls.
  if (s.clearance === 'approach' && g.distance > 5000 && ready('vector')) {
    const fix = interceptFix(e)
    const nearCourse = Math.abs(g.lateral) < 1500 && g.distance < 16000
    const want = nearCourse ? e.headingDeg + Math.max(-30, Math.min(30, (-g.lateral / 1500) * 30)) : bearingDeg(input.x, input.z, fix.x, fix.z)
    const alt = approachAltitudeM(apt, Math.max(g.distance, 3000))
    const off = Math.abs(angleDiff(want, input.headingDeg))
    const high = input.altitudeM - alt > 300
    if (off > 15 || high) {
      arm('vector', 25)
      say(vectorCall(e, input, cs))
    }
  }
  return s
}
