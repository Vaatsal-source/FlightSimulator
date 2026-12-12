import { useEffect, useState } from 'react'
import { chooseSpot, useCarrierStore } from '../state/carrierStore'

/** A big banner over the flight when the arresting wire catches the aircraft ("Caught in Wire") or it misses them (a bolter). */
export function CarrierBanner() {
  const event = useCarrierStore((s) => s.event)
  const [shown, setShown] = useState<typeof event>(null)
  useEffect(() => {
    if (!event) return
    setShown(event)
    const t = window.setTimeout(() => setShown(null), 3500)
    return () => window.clearTimeout(t)
  }, [event])
  if (!shown) return null
  return (
    <div className={`carrier-banner ${shown.kind}`} role="status">
      {shown.kind === 'trap' ? 'Caught in Wire' : 'Bolter: go around'}
    </div>
  )
}

const LANES = [
  ['port', 'Port'],
  ['centre', 'Centre'],
  ['starboard', 'Starboard'],
] as const

/** After a carrier landing: which end of the deck (runway) and which of its three catapults should the aircraft be spotted on? */
export function CatapultChoice() {
  const ask = useCarrierStore((s) => s.askSpot)
  const ends = useCarrierStore((s) => s.spotEnds)
  if (!ask) return null
  return (
    <div className="panel catapult-choice" role="dialog" aria-label="Choose a catapult">
      <h3>Deck crew</h3>
      <p>Which runway side and catapult do you want to launch from?</p>
      {ends.map((end) => (
        <div key={end} className="catapult-row">
          <strong>Runway {end}</strong>
          <div className="catapult-buttons">
            {LANES.map(([lane, label], i) => (
              <button key={lane} type="button" className="btn primary" autoFocus={end === ends[0] && i === 1} onClick={() => chooseSpot({ end, lane })}>
                {label}
              </button>
            ))}
          </div>
        </div>
      ))}
      <button type="button" className="btn" onClick={() => chooseSpot('stay')}>
        Stay here
      </button>
    </div>
  )
}
