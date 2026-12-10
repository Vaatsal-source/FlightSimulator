import { LOCK_WARN, useMultiplayerStore } from '../state/multiplayerStore'

/**
 * The dogfight's threat warning, top centre in every view: amber while the enemy's radar is locking on to you, flashing red once it
 * has the lock, and MISSILE INBOUND once it has fired. The lock tone and missile warning sounds come with it (see multiplayerStore).
 */
/**
 * Your own lock-on. Locking is automatic: keep the enemy within 22 degrees of your nose, between 0.3 and 5.5 km, for about a second.
 * A ring at the centre of the screen fills while it builds and turns red with "LOCK: press U" when a missile will track.
 */
export function LockReticle() {
  const lock = useMultiplayerStore((s) => s.soloView?.lock ?? 0)
  if (lock <= 0) return null
  const locked = lock >= 1
  return (
    <div className={`lock-reticle${locked ? ' locked' : ''}`} role="status" aria-label={locked ? 'Target locked: press U' : 'Acquiring lock'}>
      <svg viewBox="0 0 100 100" width="96" height="96" aria-hidden="true">
        <circle cx="50" cy="50" r="42" className="lr-track" />
        <circle cx="50" cy="50" r="42" className="lr-fill" strokeDasharray={`${Math.min(1, lock) * 264} 264`} transform="rotate(-90 50 50)" />
      </svg>
      <span>{locked ? 'LOCK: press U' : `LOCKING ${Math.round(lock * 100)}%`}</span>
    </div>
  )
}

export function LockWarning() {
  const view = useMultiplayerStore((s) => s.soloView)
  if (!view) return null
  if (view.inbound)
    return (
      <div className="lock-warning inbound flash" role="alert">
        MISSILE INBOUND <small>Flares (O) and break turn</small>
      </div>
    )
  if (view.tracked >= 1)
    return (
      <div className="lock-warning locked flash" role="alert">
        ENEMY LOCK <small>Turn hard, get out of their nose</small>
      </div>
    )
  if (view.tracked > LOCK_WARN)
    return (
      <div className="lock-warning locking" role="status">
        ENEMY RADAR LOCKING <small>{Math.round(view.tracked * 100)}%</small>
      </div>
    )
  return null
}
