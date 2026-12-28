import { useGameStore } from '../state/gameStore'
import { useClock } from '../state/clockStore'
import { formatClock, hourOfDay } from '../game/dayClock'
import { useLongHaul } from '../state/longHaulStore'
import { useTelemetry } from '../state/telemetry'
import { CRUISE_AGL_M, DESCENT_AT_M, HANDOVER_AT_M, SIM_RATES, formatHM, formatKm, routeNow } from '../game/longHaul'

/** The long-haul flight: distance left, time left, the speed-up buttons (high up only) and the skips. */
export function LongHaulPanel() {
  const { plan, rate, arrival, flownM, setRate, requestSkip } = useLongHaul()
  const tel = useTelemetry()
  const start = useGameStore((s) => s.settings.timeOfDay)
  const clock = formatClock(useClock((s) => hourOfDay(start, s.elapsedH)))
  const gs = tel.groundSpeed
  const agl = tel.heightAboveGround
  const mode = useGameStore((s) => s.mode)
  if (!plan || (mode !== 'gate' && mode !== 'freeFlight' && mode !== 'arrival')) return null
  const left = Math.max(0, plan.distanceM - (arrival ? plan.distanceM - HANDOVER_AT_M : flownM))
  const cruise = !arrival && agl > CRUISE_AGL_M
  if (arrival) {
    return (
      <div className="longhaul-panel" role="status">
        <b>{plan.title}</b> · final {formatKm(left)} to {plan.toId.toUpperCase()}
      </div>
    )
  }
  const route = routeNow(plan, flownM)
  // How far to turn: -180..180, positive to the right.
  const turn = ((route.course - tel.headingDeg + 540) % 360) - 180
  const heading = `${String(Math.round(route.course) % 360).padStart(3, '0')}°`
  return (
    <div className="longhaul-panel" role="group" aria-label="Long haul">
      <b>{plan.title}</b>
      <span>
        {formatKm(left)} left · {gs > 60 ? formatHM((left / gs) / Math.max(1, cruise ? rate : 1)) : '--'}
      </span>
      <span>Local time {clock}</span>
      <span className="lh-steer">
        <i aria-hidden="true" style={{ transform: `rotate(${turn}deg)` }}>↑</i>
        Fly heading <b>{heading}</b> to {route.to.code} · {Math.abs(turn) < 5 ? 'on course' : `turn ${turn > 0 ? 'right' : 'left'} ${Math.round(Math.abs(turn))}°`}
      </span>
      {!cruise && <span className="lh-hint">Climb above 1,500 ft for speed-up and skip</span>}
      <span className="lh-rates">
        {SIM_RATES.map((r) => (
          <button key={r} type="button" disabled={!cruise} className={r === rate ? 'on' : ''} onClick={() => setRate(r)}>
            {r}x
          </button>
        ))}
      </span>
      <span className="lh-skips">
        <button type="button" disabled={!cruise || left <= DESCENT_AT_M} onClick={() => requestSkip('descent')}>
          Skip to descent
        </button>
        <button type="button" disabled={!cruise || left <= HANDOVER_AT_M + 6000} onClick={() => requestSkip('approach')}>
          Skip to approach
        </button>
      </span>
    </div>
  )
}
