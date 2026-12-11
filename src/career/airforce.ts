/**
 * The Air Force ladder: a second, separate ranking earned only in dogfights (online and against the AI). Where the career rank comes
 * from experience (XP) across all flying, this one comes from combat points: kills, match wins and sorties. The ranks are the real
 * United States Air Force ones, from Airman Basic to General of the Air Force. Pure.
 */

export type AfTier = 'airman' | 'nco' | 'senior' | 'officer' | 'field' | 'general'

/** What the insignia shows: stacked chevrons, bars, oak leaves, an eagle or stars. */
export type AfMark = { kind: 'none' } | { kind: 'chevron' | 'bar' | 'leaf' | 'eagle' | 'star'; n: number }

export interface AirForceRank {
  id: string
  name: string
  /** Pay grade, as the service writes it (E-1 ... O-10, then the five-star rank). */
  grade: string
  /** Combat points needed to hold it. */
  points: number
  tier: AfTier
  mark: AfMark
}

export const AF_RANKS: readonly AirForceRank[] = [
  { id: 'e1', name: 'Airman Basic', grade: 'E-1', points: 0, tier: 'airman', mark: { kind: 'none' } },
  { id: 'e2', name: 'Airman', grade: 'E-2', points: 60, tier: 'airman', mark: { kind: 'chevron', n: 1 } },
  { id: 'e3', name: 'Airman First Class', grade: 'E-3', points: 150, tier: 'airman', mark: { kind: 'chevron', n: 2 } },
  { id: 'e4', name: 'Senior Airman', grade: 'E-4', points: 300, tier: 'airman', mark: { kind: 'chevron', n: 3 } },
  { id: 'e5', name: 'Staff Sergeant', grade: 'E-5', points: 500, tier: 'nco', mark: { kind: 'chevron', n: 4 } },
  { id: 'e6', name: 'Technical Sergeant', grade: 'E-6', points: 800, tier: 'nco', mark: { kind: 'chevron', n: 5 } },
  { id: 'e7', name: 'Master Sergeant', grade: 'E-7', points: 1200, tier: 'nco', mark: { kind: 'chevron', n: 6 } },
  { id: 'e8', name: 'Senior Master Sergeant', grade: 'E-8', points: 1700, tier: 'senior', mark: { kind: 'chevron', n: 7 } },
  { id: 'e9', name: 'Chief Master Sergeant', grade: 'E-9', points: 2300, tier: 'senior', mark: { kind: 'chevron', n: 8 } },
  { id: 'e9c', name: 'Command Chief Master Sergeant', grade: 'E-9', points: 3000, tier: 'senior', mark: { kind: 'chevron', n: 9 } },
  { id: 'e9a', name: 'Chief Master Sergeant of the Air Force', grade: 'E-9', points: 3800, tier: 'senior', mark: { kind: 'chevron', n: 10 } },
  { id: 'oc', name: 'Officer Candidate', grade: 'OC', points: 4700, tier: 'officer', mark: { kind: 'bar', n: 0 } },
  { id: 'o1', name: 'Second Lieutenant', grade: 'O-1', points: 5700, tier: 'officer', mark: { kind: 'bar', n: 1 } },
  { id: 'o2', name: 'First Lieutenant', grade: 'O-2', points: 6900, tier: 'officer', mark: { kind: 'bar', n: 2 } },
  { id: 'o3', name: 'Captain', grade: 'O-3', points: 8300, tier: 'officer', mark: { kind: 'bar', n: 3 } },
  { id: 'o4', name: 'Major', grade: 'O-4', points: 10000, tier: 'field', mark: { kind: 'leaf', n: 1 } },
  { id: 'o5', name: 'Lieutenant Colonel', grade: 'O-5', points: 12000, tier: 'field', mark: { kind: 'leaf', n: 2 } },
  { id: 'o6', name: 'Colonel', grade: 'O-6', points: 14500, tier: 'field', mark: { kind: 'eagle', n: 1 } },
  { id: 'o7', name: 'Brigadier General', grade: 'O-7', points: 17500, tier: 'general', mark: { kind: 'star', n: 1 } },
  { id: 'o8', name: 'Major General', grade: 'O-8', points: 21000, tier: 'general', mark: { kind: 'star', n: 2 } },
  { id: 'o9', name: 'Lieutenant General', grade: 'O-9', points: 25000, tier: 'general', mark: { kind: 'star', n: 3 } },
  { id: 'o10', name: 'General', grade: 'O-10', points: 30000, tier: 'general', mark: { kind: 'star', n: 4 } },
  { id: 'o11', name: 'General of the Air Force', grade: 'Five-star', points: 40000, tier: 'general', mark: { kind: 'star', n: 5 } },
]

/** Combat points. A kill is the main thing; winning a match and getting through it alive add to it. */
export const AF_POINTS = {
  kill: 12,
  win: 60,
  /** Every sortie in which anything happened. */
  sortie: 4,
  /** Surviving a match in which you shot something down. */
  clean: 10,
} as const

/** Fighting the computer pays less than fighting people: more on a harder opponent. */
export const AF_SOLO_FACTOR = { easy: 0.4, normal: 0.6, hard: 0.8 } as const

export interface Sortie {
  kills: number
  deaths: number
  won: boolean
  /** Against the computer (with its difficulty) rather than other pilots online. */
  solo?: { difficulty: keyof typeof AF_SOLO_FACTOR }
}

/** What a sortie is worth. */
export function sortiePoints(s: Sortie): number {
  if (s.kills <= 0 && s.deaths <= 0 && !s.won) return 0
  const raw = s.kills * AF_POINTS.kill + (s.won ? AF_POINTS.win : 0) + AF_POINTS.sortie + (s.deaths === 0 && s.kills > 0 ? AF_POINTS.clean : 0)
  const factor = s.solo ? (AF_SOLO_FACTOR[s.solo.difficulty] ?? AF_SOLO_FACTOR.normal) : 1
  return Math.max(1, Math.round(raw * factor))
}

export function afRankIndex(points: number): number {
  let i = 0
  for (let k = 0; k < AF_RANKS.length; k++) if (points >= AF_RANKS[k].points) i = k
  return i
}

export const afRankFor = (points: number): AirForceRank => AF_RANKS[afRankIndex(points)]

export interface AfProgress {
  rank: AirForceRank
  next: AirForceRank | null
  into: number
  span: number | null
  fraction: number
}

export function afProgress(points: number): AfProgress {
  const i = afRankIndex(points)
  const rank = AF_RANKS[i]
  const next = AF_RANKS[i + 1] ?? null
  const into = points - rank.points
  const span = next ? next.points - rank.points : null
  return { rank, next, into, span, fraction: span ? Math.min(1, into / span) : 1 }
}
