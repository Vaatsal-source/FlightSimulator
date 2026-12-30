/**
 * Search and Destroy: two teams, red and blue, fly over one of the Domination maps and hit the marked targets on the ground with guns and
 * missiles. Every team has its own list: a target one team has destroyed is still there for the other, so the race is to clear the whole
 * list first. When the clock runs out, the team with the most targets destroyed wins. Pure: the server judges the hits, the clients draw
 * the markers (in the world and on the map).
 */

import type { DominationMapId } from './domination'
import { getDominationMap } from './domination'
import { STRIKE_GROUND_M } from './searchDestroyGround'
import type { Vec3 } from '../simulation/types'

export type StrikeDifficulty = 'easy' | 'medium' | 'hard'
export const STRIKE_DIFFICULTIES: readonly StrikeDifficulty[] = ['easy', 'medium', 'hard']
export const STRIKE_MINUTES: readonly number[] = [5, 10, 15]

export interface StrikeSetup {
  difficulty: StrikeDifficulty
  /** How long the match lasts (minutes). */
  minutes: number
}

export const DEFAULT_STRIKE: StrikeSetup = { difficulty: 'medium', minutes: 10 }

export interface StrikeLevel {
  label: string
  /** How close a gun burst or a missile has to come to the middle of a target to destroy it (m): the targetable area. */
  radius: number
  /** What the win is worth, as a multiple of the usual dogfight win. */
  xpFactor: number
  blurb: string
}

export const STRIKE_LEVELS: Record<StrikeDifficulty, StrikeLevel> = {
  easy: { label: 'Easy', radius: 120, xpFactor: 1, blurb: 'Big targets: a wide area counts as a hit.' },
  medium: { label: 'Medium', radius: 75, xpFactor: 1.6, blurb: 'Smaller targets: you have to aim.' },
  hard: { label: 'Hard', radius: 40, xpFactor: 2.5, blurb: 'Small targets: only a clean run destroys one.' },
}

/** XP for each target a pilot's team destroys, before the difficulty factor. */
export const STRIKE_HIT_XP = 6

export const TARGET_COUNT = 10

export interface StrikeTarget {
  id: string
  x: number
  z: number
  /** The ground under it (m above the sea). */
  y: number
}

/** A stored or received setup, or null when it is not one. */
export function normaliseStrike(x: unknown): StrikeSetup | null {
  if (typeof x !== 'object' || x === null) return null
  const o = x as { difficulty?: unknown; minutes?: unknown }
  if (!(STRIKE_DIFFICULTIES as readonly unknown[]).includes(o.difficulty)) return null
  if (typeof o.minutes !== 'number' || !STRIKE_MINUTES.includes(o.minutes)) return null
  return { difficulty: o.difficulty as StrikeDifficulty, minutes: o.minutes }
}

export const strikeKey = (s: StrikeSetup): string => `${s.difficulty}-${s.minutes}`
export function parseStrikeKey(key: string | null | undefined): StrikeSetup | null {
  const m = /^(easy|medium|hard)-(\d+)$/.exec(key ?? '')
  return m ? normaliseStrike({ difficulty: m[1], minutes: Number(m[2]) }) : null
}

/** What the win of a match at this difficulty pays, as a factor of the usual dogfight win. */
export const strikeXpFactor = (s: StrikeSetup): number => STRIKE_LEVELS[s.difficulty].xpFactor

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SEEDS: Record<DominationMapId, number> = { land: 1109, sea: 2203, city: 3307, desert: 4409, country: 5501, battlefield: 6607, snow: 7703, red: 8807, island: 9901 }
/** Targets keep this far from every airfield and carrier, and from each other (m). */
const CLEAR_OF_AIRFIELD_M = 4200
const APART_M = 5200

/** Where the carriers of the sea map float (they are not airports). */
const SHIPS: Record<DominationMapId, { x: number; z: number }[]> = { land: [], sea: [{ x: -16500, z: 0 }, { x: 16500, z: 0 }], city: [], desert: [], country: [], battlefield: [], snow: [], red: [], island: [] }

/** The ground positions of a map's targets (without their heights): the same on every machine, for ever. */
export function strikeSpots(map: DominationMapId): { x: number; z: number }[] {
  const def = getDominationMap(map)
  const rand = rng(SEEDS[map])
  const candidates: { x: number; z: number }[] = []
  if (map === 'city') {
    // The city map's towers fill the blocks of a grid, so the targets stand in the open corners between four cities.
    for (let gx = -26000; gx <= 26000; gx += 4200) for (let gz = -26000; gz <= 26000; gz += 4200) candidates.push({ x: gx + 2100, z: gz + 2100 })
  } else {
    for (let i = 0; i < 400; i++) {
      const a = rand() * Math.PI * 2
      const r = def.playRadius * (0.2 + 0.7 * Math.sqrt(rand()))
      candidates.push({ x: Math.cos(a) * r, z: Math.sin(a) * r })
    }
  }
  // A seeded shuffle, then the first that are clear of everything and of the targets already chosen.
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[candidates[i], candidates[j]] = [candidates[j], candidates[i]]
  }
  const places = [...def.airports.map((a) => a.center), ...SHIPS[map]]
  const out: { x: number; z: number }[] = []
  for (const c of candidates) {
    if (Math.hypot(c.x, c.z) > def.playRadius * 0.9) continue
    if (places.some((p) => Math.hypot(c.x - p.x, c.z - p.z) < CLEAR_OF_AIRFIELD_M)) continue
    if (out.some((o) => Math.hypot(c.x - o.x, c.z - o.z) < APART_M)) continue
    out.push({ x: Math.round(c.x), z: Math.round(c.z) })
    if (out.length === TARGET_COUNT) break
  }
  return out
}

const cache = new Map<DominationMapId, StrikeTarget[]>()

/** The targets of a map, with the ground height under each (baked: see searchDestroyGround.ts). */
export function strikeTargets(map: DominationMapId): StrikeTarget[] {
  let t = cache.get(map)
  if (!t) {
    const ground = STRIKE_GROUND_M[map]
    t = strikeSpots(map).map((s, i) => ({ id: `t${i + 1}`, x: s.x, z: s.z, y: ground[i] ?? 0 }))
    cache.set(map, t)
  }
  return t
}

/** The point on a target the weapons aim at: a little above the ground. */
export const targetCentre = (t: StrikeTarget): Vec3 => ({ x: t.x, y: t.y + 6, z: t.z })

/** What every client is told about the match: which targets each team has destroyed, and how long is left. */
export interface StrikeView {
  difficulty: StrikeDifficulty
  minutes: number
  /** Whole seconds left on the clock. */
  remainingS: number
  total: number
  /** Ids of the targets each team has destroyed. */
  done: { red: string[]; blue: string[] }
}

/** Whether a ray from `from` along `dir` (a unit vector) passes within `radius` of `to` between `min` and `max` metres. */
export function rayNearPoint(from: Vec3, dir: Vec3, to: Vec3, radius: number, min: number, max: number): boolean {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const dz = to.z - from.z
  const along = dx * dir.x + dy * dir.y + dz * dir.z
  if (along < min || along > max) return false
  // The burst widens with range, as it does against aircraft.
  return Math.hypot(dx - dir.x * along, dy - dir.y * along, dz - dir.z * along) <= radius + along * 0.012
}
