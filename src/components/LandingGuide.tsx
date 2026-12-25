import { useApproach } from '../state/approachStore'
import { getAircraft } from '../config/aircraftCatalog'
import { useAutopilotStore } from '../state/autopilotStore'
import { useGameStore } from '../state/gameStore'
import { useTelemetry } from '../state/telemetry'
import { papiColors } from '../world/airport/plan'
import { formatAltitude, formatSpeed } from './format'
import './LandingGuide.css'

const VERDICT = ['Too low', 'Slightly low', 'On the path', 'Slightly high', 'Too high']

/**
 * The landing guide, on every approach to a runway: a picture of the runway lights as the pilot sees them (the four PAPI lights at the left, the
 * centreline and the edge lights), how many of the PAPI lights are white and red, and the numbers to fly by (speed, height, flaps, gear, speed brake).
 * Two white and two red lights mean the right 3 degree path; more white is high, more red is low.
 */
export function LandingGuide() {
  const t = useTelemetry()
  const units = useGameStore((s) => s.settings.units)
  const ap = useAutopilotStore((s) => s.ap)
  const a = t.nav.approach
  // Only once the pilot has asked for the landing.
  const requested = useApproach((s) => s.requested)
  if (!requested || !a || t.onGround || t.crashed || a.distance > 9000 || a.distance < 150 || t.heightAboveGround > 900) return null

  // The elevation angle of the aircraft over the PAPI units (about the aim point, 300 m beyond the threshold).
  const d = Math.max(200, a.distance + 300)
  const angle = (Math.atan(Math.tan((3 * Math.PI) / 180) + a.vertical / d) * 180) / Math.PI
  const white = papiColors(angle).filter(Boolean).length
  const red = 4 - white
  const verdict = VERDICT[white]
  const tone = white === 2 ? 'ok' : white === 1 || white === 3 ? 'warn' : 'bad'

  // The runway in perspective: the vanishing point slides with the sideways error, the lights thin out with distance.
  const W = 340, H = 200
  const vx = W / 2 - Math.max(-90, Math.min(90, (a.lateral / Math.max(300, a.distance)) * 900))
  const vy = 34
  const spread = 120 + Math.min(40, 1500 / Math.max(300, a.distance) * 14)
  const rows = Array.from({ length: 9 }, (_, i) => i)
  const at = (u: number, s: number): [number, number] => [vx + (W / 2 - vx) * u + s * spread * u, vy + (H - vy) * u * u]
  const speedKt = Math.round(getAircraft(t.aircraftId).speeds.approach * 1.944)
  const gear = t.gearPosition > 0.9 ? 'DOWN' : t.gearPosition < 0.1 ? 'UP' : 'MOVING'
  const flaps = t.flaps > 0.97 ? 'FULL' : t.flapsDeg < 1 ? 'UP' : `${Math.round(t.flapsDeg)}°`
  return (
    <aside className="landing-guide" aria-label="Landing guide" data-testid="landing-guide">
      <div className="lg-hint">
        Hold {formatSpeed(speedKt / 1.944, units)}. Aim for the white blocks.
        <span> Two red and two white lights mean the correct path.</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="lg-view" role="img" aria-label="The runway lights">
        <rect width={W} height={H} fill="#05070b" />
        {rows.map((i) => {
          const u = (i + 1) / 9
          const [lx, ly] = at(u, -0.62)
          const [rx, ry] = at(u, 0.62)
          const [cx, cy] = at(u, 0)
          const r = 1.1 + u * 2.6
          return (
            <g key={i}>
              <circle cx={lx} cy={ly} r={r} fill="#ffe9bd" />
              <circle cx={rx} cy={ry} r={r} fill="#ffe9bd" />
              <circle cx={cx} cy={cy} r={r * 0.9} fill="#fff4d8" opacity={0.9} />
            </g>
          )
        })}
        {[0, 1, 2, 3].map((i) => (
          <circle key={`p${i}`} cx={30 + i * 26} cy={H * 0.5 + i * 2} r={5.5} fill={i < white ? '#fff6e0' : '#ff2a2a'} />
        ))}
      </svg>
      <div className={`lg-verdict lg-${tone}`}>
        <span>
          {white} white {red} red
        </span>
        <strong>{verdict}</strong>
      </div>
      <dl className="lg-rows">
        <div><dt>Speed</dt><dd>{formatSpeed(t.airspeed, units)}</dd></div>
        <div><dt>Altitude</dt><dd>{formatAltitude(t.altitude, units)}</dd></div>
        <div><dt>Flaps</dt><dd>{flaps}</dd></div>
        <div><dt>Landing gear</dt><dd>{gear}</dd></div>
        <div><dt>Speed brake</dt><dd>{t.speedbrake > 0.05 ? 'OUT' : 'ARMED'}</dd></div>
        <div><dt>Autopilot</dt><dd>{ap ? 'ON' : 'OFF'}</dd></div>
      </dl>
    </aside>
  )
}
