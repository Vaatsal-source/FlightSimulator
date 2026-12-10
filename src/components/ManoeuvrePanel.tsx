import { MANOEUVRES } from '../autopilot/manoeuvres'
import { isFighter } from '../config/aircraftCatalog'
import { useManoeuvreStore } from '../state/manoeuvreStore'
import { useTelemetry } from '../state/telemetry'

/** Fighter figures: pick one (keys 4 and 5), fly it (key 6 starts and cancels). Shown for fighters only. */
export function ManoeuvrePanel() {
  const t = useTelemetry()
  const selected = useManoeuvreStore((s) => s.selected)
  const view = useManoeuvreStore((s) => s.view)
  const message = useManoeuvreStore((s) => s.message)
  const { select, request } = useManoeuvreStore.getState()
  if (!isFighter(t.aircraftId) || t.onGround) return null
  return (
    <div className="mv-panel" aria-label="Manoeuvres">
      <div className="mv-head">Manoeuvres</div>
      <div className="mv-list" role="radiogroup" aria-label="Manoeuvre">
        {MANOEUVRES.map((m) => (
          <button key={m.id} type="button" role="radio" aria-checked={selected === m.id} className={`mv-item ${selected === m.id ? 'on' : ''}`} title={m.blurb} onClick={() => select(m.id)}>
            {m.name}
          </button>
        ))}
      </div>
      <button type="button" className="btn primary mv-go" onClick={request}>
        {view ? `Cancel (${Math.round(view.progress * 100)}%)` : 'Fly it (6)'}
      </button>
      {message && <div className="mv-msg">{message}</div>}
    </div>
  )
}
