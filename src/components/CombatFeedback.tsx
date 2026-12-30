import { useEffect, useRef, useState } from 'react'
import { playCombatSound } from '../audio/combatSounds'
import { playExplosion } from '../audio/weaponSounds'
import { useMultiplayerStore } from '../state/multiplayerStore'
import { onCombat, type CombatKind } from '../state/combatFx'
import { fxBus } from '../state/fxBus'
import { useGameStore } from '../state/gameStore'

/**
 * What you see and hear when the fight touches you: a hit marker and a tick when your shots land, a red flash, a shake and a thump when
 * you are hit, big flashes for explosions and a warning tone for a missile on its way. Listens to the dogfight events; changes nothing.
 */
export function CombatFeedback() {
  const [flash, setFlash] = useState<{ kind: CombatKind; n: number } | null>(null)
  const n = useRef(0)
  const volume = useGameStore((s) => s.settings.masterVolume)
  const vol = useRef(volume)
  vol.current = volume
  // Your aircraft destroyed, or the dogfight lost: the blast (once, however many of these arrive together).
  const lost = useMultiplayerStore((s) => {
    if (s.mode !== 'dogfight') return false
    const c = s.combat
    return s.pendingDestruction || (!!c?.winner && (c.winnerTeam ? c.winnerTeam !== s.team : c.winner !== s.myId))
  })
  useEffect(() => {
    if (lost) playExplosion(vol.current)
  }, [lost])

  useEffect(
    () =>
      onCombat((e) => {
        playCombatSound(e.kind, vol.current)
        if (e.kind === 'gunFire' || e.kind === 'warning' || e.kind === 'lockTone' || e.kind === 'launchMine' || e.kind === 'launchEnemy' || e.kind === 'flareMine' || e.kind === 'flareEnemy' || e.kind === 'noLock') return
        setFlash({ kind: e.kind, n: ++n.current })
        // A hit on you shakes the camera for a moment (in every view, hardest in the cockpit): see CameraRig.
        if (e.kind === 'hitMe') fxBus.hitShake = { id: fxBus.hitShake.id + 1, strength: 0.45 }
        else if (e.kind === 'missileHitMe') fxBus.hitShake = { id: fxBus.hitShake.id + 1, strength: 0.9 }
        else if (e.kind === 'explosionMe') fxBus.hitShake = { id: fxBus.hitShake.id + 1, strength: 1 }
      }),
    [],
  )
  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(null), flash.kind === 'explosionMe' || flash.kind === 'missileHitMe' ? 700 : 280)
    return () => clearTimeout(t)
  }, [flash])

  if (!flash) return null
  const mine = flash.kind === 'hitMe' || flash.kind === 'missileHitMe' || flash.kind === 'explosionMe'
  return (
    <div className="combat-feedback" aria-hidden="true">
      {(flash.kind === 'missileHitMe' || flash.kind === 'explosionMe') && (
        <div key={`impact${flash.n}`} className="impact-glare" />
      )}
      {mine && <div key={flash.n} className={`hit-vignette ${flash.kind === 'hitMe' ? '' : 'heavy'}`} />}
      {!mine && flash.kind !== 'ejected' && (
        <div key={flash.n} className={`hit-marker ${flash.kind === 'hitEnemy' ? '' : 'big'}`}>
          <span />
          <span />
        </div>
      )}
      {(flash.kind === 'explosionEnemy' || flash.kind === 'ejected') && <div key={`b${flash.n}`} className="blast-flash" />}
    </div>
  )
}
