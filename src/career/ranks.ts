/** Pilot ranks, earned with experience points (XP). Pure. */

export interface Rank {
  id: string
  name: string
  /** XP needed to hold it. */
  xp: number
  /** Stripes on the epaulette, 0..5 (a star at the top). */
  stripes: number
}

/** How much harder ranks and levels are than the first balance: every threshold is this many times higher (progress should take a long time). */
const PACE = 3

const BASE_RANKS: readonly Rank[] = [
  { id: 'student', name: 'Student Pilot', xp: 0, stripes: 0 },
  { id: 'private', name: 'Private Pilot', xp: 250, stripes: 1 },
  { id: 'commercial', name: 'Commercial Pilot', xp: 800, stripes: 2 },
  { id: 'secondOfficer', name: 'Second Officer', xp: 1600, stripes: 2 },
  { id: 'firstOfficer', name: 'First Officer', xp: 3000, stripes: 3 },
  { id: 'seniorFirstOfficer', name: 'Senior First Officer', xp: 5000, stripes: 3 },
  { id: 'captain', name: 'Captain', xp: 8000, stripes: 4 },
  { id: 'seniorCaptain', name: 'Senior Captain', xp: 12000, stripes: 4 },
  { id: 'checkCaptain', name: 'Check Captain', xp: 17000, stripes: 5 },
  { id: 'chief', name: 'Chief Pilot', xp: 24000, stripes: 5 },
  { id: 'director', name: 'Director of Flight Operations', xp: 31000, stripes: 6 },
  { id: 'legend', name: 'Aviation Legend', xp: 40000, stripes: 6 },
]

export const RANKS: readonly Rank[] = BASE_RANKS.map((r) => ({ ...r, xp: r.xp * PACE }))

/** Levels run from 1 to MAX_LEVEL; the last one is reached at the top rank's XP (120,000). */
export const MAX_LEVEL = 400
const LEVEL_CURVE = 1.7
const TOP_XP = RANKS[RANKS.length - 1].xp

/** XP needed to reach a level (level 1 = 0). Early levels come quickly, later ones take longer. */
export function xpForLevel(level: number): number {
  const l = Math.min(MAX_LEVEL, Math.max(1, Math.floor(level)))
  return Math.round(TOP_XP * ((l - 1) / (MAX_LEVEL - 1)) ** LEVEL_CURVE)
}

export function levelFor(xp: number): number {
  if (xp >= TOP_XP) return MAX_LEVEL
  let lo = 1
  let hi = MAX_LEVEL
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (xpForLevel(mid) <= xp) lo = mid
    else hi = mid - 1
  }
  return lo
}

export interface LevelProgress {
  level: number
  /** XP into this level, and what the next one needs (null at the top). */
  into: number
  span: number | null
  /** 0..1 */
  fraction: number
}

export function levelProgress(xp: number): LevelProgress {
  const level = levelFor(xp)
  if (level >= MAX_LEVEL) return { level, into: 0, span: null, fraction: 1 }
  const from = xpForLevel(level)
  const span = xpForLevel(level + 1) - from
  const into = Math.max(0, xp - from)
  return { level, into, span, fraction: span > 0 ? Math.min(1, into / span) : 1 }
}

/** The level at which a rank is reached. */
export const rankLevel = (rank: Rank): number => levelFor(rank.xp)

export function rankIndex(xp: number): number {
  let i = 0
  for (let k = 0; k < RANKS.length; k++) if (xp >= RANKS[k].xp) i = k
  return i
}

export const rankFor = (xp: number): Rank => RANKS[rankIndex(xp)]

export interface RankProgress {
  rank: Rank
  next: Rank | null
  /** XP into the current rank, and the XP the next one needs from this one (null at the top). */
  into: number
  span: number | null
  /** 0..1 */
  fraction: number
}

export function rankProgress(xp: number): RankProgress {
  const i = rankIndex(xp)
  const rank = RANKS[i]
  const next = RANKS[i + 1] ?? null
  const into = xp - rank.xp
  const span = next ? next.xp - rank.xp : null
  return { rank, next, into, span, fraction: span ? Math.min(1, into / span) : 1 }
}
