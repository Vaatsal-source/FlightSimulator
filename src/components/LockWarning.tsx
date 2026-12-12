import { useEffect, useState } from 'react'
import { onCombat } from '../state/combatFx'
import { fireMissile, LOCK_WARN, useMultiplayerStore } from '../state/multiplayerStore'

export function LockReticle() {
  const view = useMultiplayerStore((s) => s.soloView)
  const unavailable = useMultiplayerStore((s) => Boolean(s.pendingCrash || s.crashReason || s.combat?.winner || s.status === 'reconnecting'))
  const [launched, setLaunched] = useState(false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const off = onCombat((event) => {
      if (event.kind !== 'launchMine') return
      setLaunched(true)
      clearTimeout(timer)
      timer = setTimeout(() => setLaunched(false), 750)
    })
    return () => {
      off()
      clearTimeout(timer)
    }
  }, [])

  if (unavailable || !view || (!launched && view.lock <= 0)) return null
  const locked = view.lock >= 1
  const ready = locked && view.missiles_left > 0 && view.missileWait <= 0 && !launched
  let label = `LOCKING ${Math.min(99, Math.round(view.lock * 100))}%`
  if (locked) label = 'LOCK: press U'
  if (view.missileWait > 0) label = `Cooldown · ${view.missileWait.toFixed(1)} s`
  if (view.missiles_left <= 0) label = 'No missiles left'
  if (launched) label = 'Launched'

  return (
    <div className={`lock-reticle${ready ? ' locked' : ''}`}>
      <svg viewBox="0 0 128 128" width="128" height="128" aria-hidden="true">
        <circle cx="64" cy="64" r="49" className="lr-track" />
        <circle cx="64" cy="64" r="49" className="lr-fill" pathLength="100"
          strokeDasharray="100" strokeDashoffset={100 * (1 - Math.min(1, view.lock))} transform="rotate(-90 64 64)" />
        <circle cx="64" cy="64" r="55" className="lr-ticks" pathLength="120" strokeDasharray="0.5 2.5" />
        <g className="lr-brackets">
          {[0, 90, 180, 270].map((angle) => (
            <g key={angle} transform={`rotate(${angle} 64 64)`}>
              <path d="M48 6 A60 60 0 0 1 80 6" strokeWidth="2.5" />
              <path d="M64 10 V20" strokeWidth="2" />
              <path d="M59 25 L64 30 L69 25" strokeWidth="2" />
            </g>
          ))}
        </g>
        <circle cx="64" cy="64" r="2" className="lr-dot" />
      </svg>
      <div className="lr-caption" role="status">
        {ready ? (
          <button type="button" aria-keyshortcuts="U" aria-label="Launch missile" onClick={fireMissile}>
            {label} · Click to launch
          </button>
        ) : label}
      </div>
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
