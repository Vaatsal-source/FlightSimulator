import { memo, useEffect, useRef } from 'react'
import { availableRequests, facilityRole, frequency, nearestAirport, REQUEST_LABEL, type AtcInput, type AtcRequest } from '../game/atc'
import { atcAvailable, useAtcAvailable, useAtcStore } from '../state/atcStore'
import { useGameStore } from '../state/gameStore'
import { getTelemetry } from '../state/telemetry'

/** What the controller sees of the flight, from the telemetry and the settings. */
function atcInput(): AtcInput {
  const t = getTelemetry()
  const s = useGameStore.getState()
  return {
    simTime: t.simTime,
    x: t.position.x,
    z: t.position.z,
    headingDeg: t.headingDeg,
    altitudeM: t.altitude,
    aglM: t.heightAboveGround,
    groundSpeedMs: t.groundSpeed,
    verticalSpeedMs: t.verticalSpeed,
    onGround: t.onGround,
    gearDown: t.gearLever > 0.5,
    engineRunning: t.engineRunning,
    wind: t.wind,
    aircraft: t.aircraftId,
    weather: s.settings.weather,
    timeOfDay: s.settings.timeOfDay,
    groundOps: t.ground !== null,
  }
}

/** Runs the controller twice a second while the flight has ATC (and the game is not paused). Draws nothing. */
export function AtcController() {
  const available = useAtcAvailable()
  const flightId = useGameStore((s) => s.flightId)
  useEffect(() => {
    useAtcStore.getState().reset()
    if (!available) return
    const id = setInterval(() => {
      const g = useGameStore.getState()
      if (g.paused || g.overlay !== 'none' || !atcAvailable()) return
      const t = getTelemetry()
      if (t.crashed) return
      useAtcStore.getState().update(atcInput())
    }, 500)
    return () => {
      clearInterval(id)
      useAtcStore.getState().reset()
    }
  }, [available, flightId])
  return null
}

const CLEARANCE_TEXT = { none: '', taxi: 'Taxi cleared', takeoff: 'Cleared for take-off', approach: 'On approach', land: 'Cleared to land' } as const

/**
 * The ATC panel: the latest call, what you are cleared for, and the requests you can make now. It sits in the HUD's right-hand column
 * (which stacks its panels, so it can never cover another one) in the chase, free and cockpit views alike.
 */
export const AtcPanel = memo(function AtcPanel() {
  const available = useAtcAvailable()
  const atc = useAtcStore((s) => s.atc)
  const input = useAtcStore((s) => s.input)
  const open = useAtcStore((s) => s.open)
  const voice = useAtcStore((s) => s.voice)
  const logEl = useRef<HTMLOListElement>(null)
  // The newest call is at the bottom of the log: keep it in view.
  useEffect(() => {
    const el = logEl.current
    if (el) el.scrollTop = el.scrollHeight
  }, [atc.log.length, open])
  if (!available) return null

  const near = input ? nearestAirport(input) : null
  const apt = atc.airportId ? (near && near.airport.id === atc.airportId ? near.airport : near?.airport) : near?.airport
  const role = input && near ? facilityRole(input, near.distance) : 'Approach'
  const title = apt && near ? `${apt.code} ${role} ${frequency(apt.id, role)}` : 'Centre 125.50'
  const last = [...atc.log].reverse().find((m) => m.from === 'atc')
  const reqs = input ? availableRequests(atc, input) : []
  const shown = open ? reqs : reqs.slice(0, 3)
  const ask = (r: AtcRequest, e: React.MouseEvent<HTMLButtonElement>) => {
    useAtcStore.getState().ask(r)
    // Keep the keyboard for flying: a focused button would swallow Space (brakes).
    e.currentTarget.blur()
  }
  const assigned = atc.assigned
  const label = CLEARANCE_TEXT[atc.clearance]

  return (
    <section className={`atc-panel${atc.emergency ? ' emergency' : ''}`} aria-label="Air traffic control" data-testid="atc-panel">
      <header className="atc-head">
        <span className="atc-title" title={title}>
          ATC · {title}
        </span>
        <button type="button" className="atc-icon" aria-pressed={voice} aria-label={voice ? 'Mute ATC voice' : 'Turn on ATC voice'} title={voice ? 'Voice on' : 'Voice off'} onClick={(e) => (useAtcStore.getState().setVoice(!voice), e.currentTarget.blur())}>
          {voice ? '🔊' : '🔇'}
        </button>
        <button type="button" className="atc-icon" aria-expanded={open} aria-label={open ? 'Show fewer ATC options' : 'Show all ATC options and the radio log'} onClick={(e) => (useAtcStore.getState().toggleOpen(), e.currentTarget.blur())}>
          {open ? '▴' : '▾'}
        </button>
      </header>
      {atc.violations > 0 && (
        <div className="atc-violation" role="alert" data-testid="atc-violation">
          ATC violation{atc.violations > 1 ? `s: ${atc.violations}` : ''}: this flight earns reduced XP
        </div>
      )}
      {(label || assigned) && (
        <div className="atc-status" data-testid="atc-status">
          {label}
          {assigned ? `${label ? ' · ' : ''}RWY ${assigned.runway}` : ''}
        </div>
      )}
      {/* Open, the radio log below shows the same call (and is the live region), so it is not said twice. */}
      {!open && (
        <p className="atc-last" role="status" aria-live="polite">
          {last ? last.text : near ? 'Tower is listening. Choose a request.' : 'No airfield nearby. You can ask for the weather or declare a MAYDAY.'}
        </p>
      )}
      <div className="atc-btns">
        {shown.map((r) => (
          <button key={r} type="button" className={r === 'mayday' ? 'atc-btn danger' : 'atc-btn'} onClick={(e) => ask(r, e)}>
            {REQUEST_LABEL[r]}
          </button>
        ))}
        {!open && reqs.length > shown.length && <span className="atc-more">+{reqs.length - shown.length} more</span>}
      </div>
      {open && (
        <ol ref={logEl} className="atc-log" aria-label="Radio log" aria-live="polite">
          {atc.log.slice(-8).map((m) => (
            <li key={m.id} className={`atc-line ${m.from}`}>
              {m.from === 'pilot' ? 'You: ' : m.from === 'atc' ? 'ATC: ' : ''}
              {m.text}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
})
