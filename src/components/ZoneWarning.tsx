import { useMultiplayerStore } from '../state/multiplayerStore'

/** Domination: the aircraft has left the play zone. Return, or it is destroyed when the countdown ends. */
export function ZoneWarning() {
  const left = useMultiplayerStore((s) => s.zoneLeft)
  if (left === null) return null
  return (
    <div className="zone-warning" role="alert">
      <strong>Return to the play zone</strong>
      <span className="zone-count">{left}</span>
      <small>Your aircraft is destroyed when the countdown ends</small>
    </div>
  )
}
