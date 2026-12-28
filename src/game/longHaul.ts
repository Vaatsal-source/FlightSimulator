/**
 * Long-haul flights between the city maps. The maps are separate worlds (Delhi, Barcelona), each at its airport; they lie where they lie on the globe (Delhi is
 * 6,600 km from Barcelona) and a long-haul flight covers that distance for real: the flight leaves one world, the distance run down is counted along the great
 * circle (it can be flown at up to 16 times the speed, or skipped to the descent), and the aircraft arrives in the other world on its approach, with the fuel
 * that is left. Pure.
 */
import type { AircraftId } from '../config/aircraftCatalog'
import { loadLimits } from './loading'

export type CityWorldId = 'delhi' | 'barcelona'

export interface CityAirport {
  id: string
  code: string
  name: string
  world: CityWorldId
  lat: number
  lon: number
  country: string
}

/** The airports of the city maps, where they are on the globe (their reference points). */
export const CITY_AIRPORTS: readonly CityAirport[] = [
  { id: 'vidp', code: 'VIDP', name: 'Indira Gandhi International', world: 'delhi', lat: 28.5562, lon: 77.1, country: 'India' },
  { id: 'lebl', code: 'LEBL', name: 'Barcelona-El Prat', world: 'barcelona', lat: 41.2974, lon: 2.0833, country: 'Spain' },
]

export const cityAirport = (id: string): CityAirport | undefined => CITY_AIRPORTS.find((a) => a.id === id)
/** The city airport that is not this one. */
export const otherCityAirport = (id: string): CityAirport | undefined => CITY_AIRPORTS.find((a) => a.id !== id)

const R = 6_371_000
const rad = (d: number): number => (d * Math.PI) / 180

/** The great-circle distance between two points of the globe (m). */
export function greatCircleM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** The initial bearing from a to b (degrees true). */
export function bearingDeg(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat))
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon))
  return (((Math.atan2(y, x) * 180) / Math.PI) % 360 + 360) % 360
}

/** The point at a fraction f (0..1) of the way along the great circle from a to b. */
export function pointAlong(a: { lat: number; lon: number }, b: { lat: number; lon: number }, f: number): { lat: number; lon: number } {
  const d = greatCircleM(a, b) / R
  if (d < 1e-9) return a
  const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d)
  const x = A * Math.cos(rad(a.lat)) * Math.cos(rad(a.lon)) + B * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon))
  const y = A * Math.cos(rad(a.lat)) * Math.sin(rad(a.lon)) + B * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon))
  const z = A * Math.sin(rad(a.lat)) + B * Math.sin(rad(b.lat))
  return { lat: (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI, lon: (Math.atan2(y, x) * 180) / Math.PI }
}

export type LongHaulKind = 'airline' | 'charter'

export interface LongHaulPlan {
  id: string
  kind: LongHaulKind
  title: string
  fromId: string
  toId: string
  fromWorld: CityWorldId
  toWorld: CityWorldId
  /** The great-circle distance between the two airports (m). */
  distanceM: number
  /** The way from the first to the second (degrees true). */
  bearing: number
}

/** The plan of a flight from one city airport to the other. */
export function planLongHaul(fromId: string, kind: LongHaulKind): LongHaulPlan | null {
  const from = cityAirport(fromId)
  const to = otherCityAirport(fromId)
  if (!from || !to) return null
  return {
    id: `longhaul-${kind}-${from.id}-${to.id}`,
    kind,
    title: `${kind === 'airline' ? 'Airline service' : 'Charter'}: ${from.code} to ${to.code}`,
    fromId: from.id,
    toId: to.id,
    fromWorld: from.world,
    toWorld: to.world,
    distanceM: greatCircleM(from, to),
    bearing: bearingDeg(from, to),
  }
}

/** The way to the destination now: the course to steer (degrees true, it turns slowly along the great circle), what is left (m) and where it is. */
export function routeNow(plan: LongHaulPlan, flownM: number): { course: number; leftM: number; to: CityAirport } {
  const from = cityAirport(plan.fromId)!
  const to = cityAirport(plan.toId)!
  const f = Math.max(0, Math.min(0.999, flownM / plan.distanceM))
  return { course: bearingDeg(pointAlong(from, to, f), to), leftM: Math.max(0, plan.distanceM - flownM), to }
}

/** The part of a ground velocity (world x = east, z = south; m/s) that goes along a course: negative when flying away. */
export function alongCourse(vx: number, vz: number, courseDeg: number): number {
  return vx * Math.sin(rad(courseDeg)) - vz * Math.cos(rad(courseDeg))
}

/** Time acceleration and the skips work from this height above the ground (m), about 1,500 ft. */
export const CRUISE_AGL_M = 450

/** What is left to fly when the descent begins, and when the approach does (m from the destination). */
export const DESCENT_AT_M = 20_000
export const APPROACH_AT_M = 10_000
/** The aircraft is handed over to the destination's map at this remaining distance, on its approach. */
export const HANDOVER_AT_M = APPROACH_AT_M

/** The speeds the simulation can run at (when the flight is in cruise). */
export const SIM_RATES: readonly number[] = [1, 2, 4, 8, 16]

/** Cruise burn per kilometre (kg): an A320 burns about 3.1; the others scale with the size of their tanks over their range class. */
const perKm = (maxFuel: number): number => 3.1 * Math.pow(Math.max(maxFuel, 4000) / 19_400, 0.72)

/** Fuel always left in the tanks after a skip (kg): enough to fly the approach, land and taxi in. */
export const reserveKg = (aircraftId: AircraftId): number => (loadLimits(aircraftId)?.maxFuel ?? 0) * 0.1

/** The fuel a skipped stretch costs: cruise burn (not whatever the thrust is at this instant), never into the reserve. */
export function skipBurnKg(aircraftId: AircraftId, distanceM: number, haveKg: number): number {
  const lim = loadLimits(aircraftId)
  if (!lim) return 0
  return Math.min((distanceM / 1000) * perKm(lim.maxFuel), Math.max(0, haveKg - reserveKg(aircraftId)))
}

/** Can the aircraft cover the distance with its tanks full? A rough figure from a typical cruise burn per kilometre, scaled by the aircraft's size. */
export function fuelCheck(aircraftId: AircraftId, distanceM: number): { ok: boolean; neededKg: number; haveKg: number } {
  const lim = loadLimits(aircraftId)
  if (!lim) return { ok: false, neededKg: Infinity, haveKg: 0 }
  const neededKg = (distanceM / 1000) * perKm(lim.maxFuel) * 1.08 + 1800
  return { ok: lim.maxFuel >= neededKg, neededKg, haveKg: lim.maxFuel }
}

export function formatKm(m: number): string {
  return `${Math.round(m / 1000).toLocaleString('en-US')} km`
}
export function formatHM(s: number): string {
  if (!Number.isFinite(s)) return '--'
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return `${h} h ${String(m).padStart(2, '0')} min`
}
