import type { AirForceRank } from '../career/airforce'

/** Insignia colours: grey for airmen, silver for NCOs, then gold for officers and generals. */
function tone(rank: AirForceRank): { main: string; edge: string } {
  switch (rank.tier) {
    case 'airman':
      return { main: '#aab6c8', edge: '#5d6879' }
    case 'nco':
    case 'senior':
      return { main: '#dfe5ee', edge: '#8793a8' }
    case 'officer':
      return { main: '#f1c75b', edge: '#a77d1d' }
    default:
      return { main: '#ffe08a', edge: '#c8941c' }
  }
}

const star = (cx: number, cy: number, r: number): string => {
  const pts: string[] = []
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2
    const rad = i % 2 === 0 ? r : r * 0.42
    pts.push(`${(cx + Math.cos(a) * rad).toFixed(1)},${(cy + Math.sin(a) * rad).toFixed(1)}`)
  }
  return pts.join(' ')
}

/**
 * An Air Force rank's insignia on a shield: stacked chevrons for the enlisted ranks (the top ones with a star), bars for the junior
 * officers, oak leaves for a major and lieutenant colonel, an eagle for a colonel and stars for the generals.
 */
export function AirForceBadge({ rank, size = 96, locked = false }: { rank: AirForceRank; size?: number; locked?: boolean }) {
  const { main, edge } = locked ? { main: '#4a4f5a', edge: '#30343c' } : tone(rank)
  const gid = `afb-${rank.id}`
  const fill = `url(#${gid})`
  const m = rank.mark
  return (
    <svg className="rank-badge" width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`${rank.name} insignia`}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={main} />
          <stop offset="1" stopColor={edge} />
        </linearGradient>
      </defs>
      <path d="M50 8 L82 20 V50 C82 70 68 84 50 93 C32 84 18 70 18 50 V20 Z" fill="#10141c" stroke={fill} strokeWidth="3" />
      {m.kind === 'none' && <path d="M50 34 L64 58 L50 52 L36 58 Z" fill={fill} />}
      {m.kind === 'chevron' &&
        // Five chevrons fit stacked; the senior sergeants above that add a star (and two more for the top two) above them.
        Array.from({ length: Math.min(m.n, 5) }, (_, i) => (
          <path key={i} d={`M30 ${(m.n > 5 ? 76 : 66) - i * 8} L50 ${(m.n > 5 ? 64 : 54) - i * 8} L70 ${(m.n > 5 ? 76 : 66) - i * 8} L70 ${(m.n > 5 ? 80 : 70) - i * 8} L50 ${(m.n > 5 ? 68 : 58) - i * 8} L30 ${(m.n > 5 ? 80 : 70) - i * 8} Z`} fill={fill} />
        ))}
      {m.kind === 'chevron' && m.n > 5 && <polygon points={star(50, 27, 8)} fill={fill} />}
      {m.kind === 'chevron' && m.n > 8 && <polygon points={star(35, 31, 5)} fill={fill} />}
      {m.kind === 'chevron' && m.n > 8 && <polygon points={star(65, 31, 5)} fill={fill} />}
      {m.kind === 'bar' && m.n === 0 && <rect x="44" y="30" width="12" height="40" rx="2" fill="none" stroke={fill} strokeWidth="3" />}
      {m.kind === 'bar' &&
        m.n > 0 &&
        Array.from({ length: m.n }, (_, i) => <rect key={i} x={50 - (m.n * 14) / 2 + i * 14 + 1} y="32" width="11" height="36" rx="2" fill={fill} />)}
      {m.kind === 'leaf' &&
        Array.from({ length: m.n }, (_, i) => (
          <path key={i} d="M0 -16 C10 -14 12 -2 0 14 C-12 -2 -10 -14 0 -16 Z" transform={`translate(${50 + (i - (m.n - 1) / 2) * 24} 50)`} fill={fill} />
        ))}
      {m.kind === 'eagle' && (
        <g fill={fill}>
          <path d="M50 30 L22 44 L34 46 L26 54 L44 50 L50 66 L56 50 L74 54 L66 46 L78 44 Z" />
          <circle cx="50" cy="28" r="5" />
        </g>
      )}
      {m.kind === 'star' &&
        Array.from({ length: m.n }, (_, i) => {
          const cols = m.n <= 3 ? m.n : m.n === 4 ? 4 : 5
          const x = 50 + (i - (cols - 1) / 2) * (cols > 3 ? 11 : 15)
          const y = m.n === 5 ? 50 + Math.abs(i - 2) * 6 : 50
          return <polygon key={i} points={star(x, y, cols > 3 ? 7 : 9)} fill={fill} />
        })}
    </svg>
  )
}
