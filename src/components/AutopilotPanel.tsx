import { useMemo } from 'react'
import { getAircraft } from '../config/aircraftCatalog'
import { AIRPORTS } from '../config/airports'
import { jobAirports } from '../game/jobs'
import { useAutopilotStore } from '../state/autopilotStore'
import { useGameStore } from '../state/gameStore'
import { useTelemetry } from '../state/telemetry'
import { formatDistance } from './format'

/**
 * The autopilot's buttons: auto take-off (8), fly to an airport (7), landing assist (0) and autoland (9), with what it is doing. The
 * same keys work without the panel. It is a bar along the bottom (like the long-haul one) and only shown with the HUD.
 */
/** A click on a button must not leave it focused: Space (the brakes) would press it again. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault()

export function AutopilotPanel() {
  const t = useTelemetry()
  const units = useGameStore((s) => s.settings.units)
  const takeoff = useAutopilotStore((s) => s.takeoff)
  const nav = useAutopilotStore((s) => s.nav)
  const assist = useAutopilotStore((s) => s.assist)
  const navTarget = useAutopilotStore((s) => s.navTarget)
  const navAutoland = useAutopilotStore((s) => s.navAutoland)
  const message = useAutopilotStore((s) => s.message)
  const store = useAutopilotStore.getState()
  // The airports this aircraft can land at, nearest first (the order when the flight starts is good enough: the list is not re-sorted).
  const deckCapable = getAircraft(t.aircraftId).minDeck !== undefined
  const airports = useMemo(() => [...jobAirports(t.aircraftId), ...(deckCapable ? AIRPORTS.filter((a) => a.class === 'carrier') : [])], [t.aircraftId, deckCapable])
  const sorted = useMemo(
    () => [...airports].sort((a, b) => Math.hypot(a.center.x - t.position.x, a.center.z - t.position.z) - Math.hypot(b.center.x - t.position.x, b.center.z - t.position.z)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sorted when the flight starts, not on every position update
    [airports],
  )
  if (t.crashed) return null

  let status: string
  if (takeoff) status = `Take-off ${takeoff.runway}: ${takeoff.phase}`
  else if (assist) status = `${assist.autoland ? 'Autoland' : 'Landing assist'} ${assist.runway}: ${assist.goingAround ? 'going around' : assist.phase}`
  else if (nav) status = `To ${nav.airport} (${nav.runway}): ${nav.phase}, ${formatDistance(nav.distance, units)}`
  else status = 'Off'

  return (
    <div className="ap-panel" role="group" aria-label="Autopilot" data-testid="ap-panel">
      <div className="ap-title">Autopilot</div>
      <div className="ap-status" data-testid="ap-status">
        {status}
      </div>
      <div className="ap-row">
        <button type="button" className="btn ap-btn" onMouseDown={keepFocus} disabled={!t.onGround} onClick={() => store.requestTakeoff()} title="Auto take-off (8): line up on a runway first">
          {takeoff ? 'Cancel take-off' : 'Take off'} <kbd>8</kbd>
        </button>
        <button type="button" className="btn ap-btn" onMouseDown={keepFocus} onClick={() => store.requestAutoland()} title="Autoland (9): flies the approach, lands and stops">
          Autoland <kbd>9</kbd>
        </button>
      </div>
      <div className="ap-label">Fly to airport</div>
      <select className="ap-select" aria-label="Fly to airport" size={1} value={navTarget ?? ''} onChange={(e) => store.setNavTarget(e.target.value || null)}>
        <option value="">Choose an airport…</option>
        {sorted.map((a) => (
          <option key={a.id} value={a.id}>
            {a.code} · {a.name}
          </option>
        ))}
      </select>
      <div className="ap-row">
        <button type="button" className="btn ap-btn" onMouseDown={keepFocus} disabled={t.onGround} onClick={() => store.requestNav()} title="Fly to the chosen airport (7)">
          {nav ? 'Cancel fly to' : 'Fly there'} <kbd>7</kbd>
        </button>
      </div>
      <label className="ap-check">
        <input type="checkbox" checked={navAutoland} onChange={(e) => store.setNavAutoland(e.target.checked)} /> land there by itself
      </label>
      <div className="ap-row">
        <button type="button" className="btn ap-btn" onMouseDown={keepFocus} onClick={() => store.requestAssist()} title="Landing assist (0): to 100 ft, then you land">
          Land assist <kbd>0</kbd>
        </button>
        {deckCapable && (
          <button type="button" className="btn ap-btn" onMouseDown={keepFocus} disabled={t.onGround} onClick={() => store.requestCarrierLanding()} title="Carrier landing: flies the approach to the carrier ahead, lands on the deck and is caught by the wires">
            Carrier landing
          </button>
        )}
      </div>
      {message && <div className="ap-message">{message}</div>}
    </div>
  )
}
