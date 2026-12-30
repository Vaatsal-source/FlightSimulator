import { useEffect, useState } from 'react'
import { playCombatSound } from '../audio/combatSounds'
import { preloadWeaponSounds, startEnemyLockingTone, startInboundAlarm, startLockAlarm, startLockedTone, startLockingTone } from '../audio/weaponSounds'
import { onCombat } from '../state/combatFx'
import { useGameStore } from '../state/gameStore'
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
  const half = 34 - 8 * Math.min(1, view.lock)
  const ready = locked && view.missiles_left > 0 && view.missileWait <= 0 && !launched
  let label = `LOCKING ${Math.min(99, Math.round(view.lock * 100))}%`
  if (locked) label = 'LOCK: press U'
  if (view.missileWait > 0) label = `Cooldown · ${view.missileWait.toFixed(1)} s`
  if (view.missiles_left <= 0) label = 'No missiles left'
  if (launched) label = 'Launched'

  return (
    <div className={`lock-reticle${ready ? ' locked' : ''}`}>
      <svg viewBox="0 0 96 96" width="96" height="96" aria-hidden="true">
        {/* A HUD target-designator box: square corner brackets that close in on the target as the seeker settles, a closed box with a
            diamond once it has a tone. Thin lines, no decoration. */}
        {locked ? (
          <>
            <rect x={48 - half} y={48 - half} width={half * 2} height={half * 2} className="lr-box" />
            <path d="M48 41 L55 48 L48 55 L41 48 Z" className="lr-diamond" />
          </>
        ) : (
          <>
            {[0, 90, 180, 270].map((angle) => (
              <path key={angle} d={`M${48 - half} ${48 - half + 12} V${48 - half} H${48 - half + 12}`} transform={`rotate(${angle} 48 48)`} className="lr-corner" />
            ))}
            <path d="M45 48 H51 M48 45 V51" className="lr-cross" />
          </>
        )}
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
  const volume = useGameStore((s) => s.settings.masterVolume)
  const paused = useGameStore((s) => s.paused)
  // Nothing sounds once your aircraft is gone or the fight is decided.
  const over = useMultiplayerStore((s) => Boolean(s.pendingCrash || s.crashReason || s.combat?.winner))
  const live = !paused && !over
  const inbound = !!view?.inbound && live
  const locked = !!view && view.tracked >= 1 && !view.inbound && live
  const lockedOn = !!view && view.lock >= 1 && live
  const locking = !!view && view.lock > 0 && view.lock < 1 && live
  const beingLocked = !!view && view.tracked > LOCK_WARN && view.tracked < 1 && !view.inbound && live
  const fighting = !!view
  // Asked again on every update until they are all on their way: nothing can be fetched before the first key or click lets audio start.
  useEffect(() => {
    if (fighting) preloadWeaponSounds()
  })
  // A missile on your trail: the warning, from the launch until it hits or misses.
  useEffect(() => {
    if (!inbound) return
    const stop = startInboundAlarm(volume)
    if (stop) return stop
    // Until the recording has loaded: a synthesised beep, four a second.
    playCombatSound('warning', volume)
    const timer = window.setInterval(() => playCombatSound('warning', volume), 250)
    return () => window.clearInterval(timer)
  }, [inbound, volume])
  // Your aircraft is making a lock, then has it.
  useEffect(() => {
    if (!locking) return
    return startLockingTone(volume) ?? undefined
  }, [locking, volume])
  useEffect(() => {
    if (!lockedOn) return
    return startLockedTone(volume) ?? undefined
  }, [lockedOn, volume])
  // The enemy is locking on to you.
  useEffect(() => {
    if (!beingLocked) return
    return startEnemyLockingTone(volume) ?? undefined
  }, [beingLocked, volume])
  // The enemy has a lock on you.
  useEffect(() => {
    if (!locked) return
    return startLockAlarm(volume) ?? undefined
  }, [locked, volume])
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
