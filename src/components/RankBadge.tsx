import type { Rank } from '../career/ranks'

/** Insignia colours by tier: bronze-grey for the early ranks, silver, then gold. */
function tone(stripes: number): { main: string; edge: string } {
  if (stripes <= 1) return { main: '#9aa6b8', edge: '#5d6879' }
  if (stripes <= 3) return { main: '#d9dee8', edge: '#8793a8' }
  if (stripes <= 5) return { main: '#f1c75b', edge: '#a77d1d' }
  return { main: '#ffe08a', edge: '#c8941c' }
}

/**
 * The rank's insignia: a shield with chevron stripes (one more per tier) and, from Check Captain up, a star; the top rank also has wings.
 * `rank.stripes` is 0 for the student (a plain shield with a small wing).
 */
export function RankBadge({ rank, size = 96, locked = false }: { rank: Rank; size?: number; locked?: boolean }) {
  const { main, edge } = locked ? { main: '#4a4f5a', edge: '#30343c' } : tone(rank.stripes)
  const bars = Math.max(1, Math.min(4, rank.stripes <= 4 ? rank.stripes : rank.stripes - 1))
  const star = rank.stripes >= 5
  const wings = rank.stripes >= 6
  return (
    <svg className="rank-badge" width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`${rank.name} insignia`}>
      <defs>
        <linearGradient id={`rb-${rank.id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={main} />
          <stop offset="1" stopColor={edge} />
        </linearGradient>
      </defs>
      {wings && (
        <g fill={`url(#rb-${rank.id})`} opacity="0.95">
          <path d="M50 30 L6 38 L16 44 L4 50 L20 54 L12 62 L38 56 Z" />
          <path d="M50 30 L94 38 L84 44 L96 50 L80 54 L88 62 L62 56 Z" />
        </g>
      )}
      <path d="M50 8 L82 20 V50 C82 70 68 84 50 93 C32 84 18 70 18 50 V20 Z" fill="#10141c" stroke={`url(#rb-${rank.id})`} strokeWidth="3" />
      {rank.stripes === 0 ? (
        <path d="M50 30 L66 56 L50 50 L34 56 Z" fill={`url(#rb-${rank.id})`} />
      ) : (
        Array.from({ length: bars }, (_, i) => (
          <path key={i} d={`M30 ${64 - i * 10} L50 ${52 - i * 10} L70 ${64 - i * 10} L70 ${70 - i * 10} L50 ${58 - i * 10} L30 ${70 - i * 10} Z`} fill={`url(#rb-${rank.id})`} />
        ))
      )}
      {star && <path d="M50 22 l3.6 7.4 8.1 1.2 -5.9 5.7 1.4 8.1 -7.2 -3.8 -7.2 3.8 1.4 -8.1 -5.9 -5.7 8.1 -1.2 Z" fill={`url(#rb-${rank.id})`} />}
    </svg>
  )
}
