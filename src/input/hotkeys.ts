/**
 * Global (non-flight-control) hotkeys: pause, camera, HUD toggles. The only
 * place that listens for these keys, so UI components must not add their own.
 */

import { useStrikeStore } from '../state/strikeStore'
import { useDropStore } from '../state/dropStore'
import { useEffect } from 'react'
import { useAutopilotStore } from '../state/autopilotStore'
import { useGameStore } from '../state/gameStore'
import { dropFlares, fireMissile, holdEject, inMultiplayer, setFiring, useMultiplayerStore } from '../state/multiplayerStore'
import type { CameraMode } from '../game/types'
import { isBound } from './bindings'

const CAMERA_ACTIONS: readonly (readonly [string, CameraMode])[] = [['cameraChase', 'chase'], ['cameraCockpit', 'cockpit'], ['cameraFree', 'free'], ['cameraEngine', 'engine'], ['cameraWing', 'wing']]
const AUTOPILOT_ACTIONS = ['autoTakeoff', 'autoNav', 'autoland', 'landingAssist'] as const

function isTextInput(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')
  )
}

/** Career missions and races, and every online mode: the autopilot keys do nothing either. */
function flownByHand(): boolean {
  const g = useGameStore.getState()
  const mp = useMultiplayerStore.getState()
  return (g.mode === 'job' && (!!g.job?.mission || !!g.job?.race)) || mp.status === 'inSky' || mp.status === 'reconnecting'
}

/** In a dogfight (online or against the AI) the autopilot, auto take-off, fly-to and autoland keys do nothing: you fly it yourself. */
function inDogfight(): boolean {
  const mp = useMultiplayerStore.getState()
  return mp.mode === 'dogfight' && (mp.status === 'inSky' || mp.status === 'reconnecting')
}

/** Returns true when the key was handled. Exported for tests. */
export function handleHotkey(code: string): boolean {
  const s = useGameStore.getState()
  if (isBound('map', code) && s.overlay === 'map') {
    s.closeOverlay()
    return true
  }
  if (code === 'Escape' || code === 'KeyP') {
    if (s.overlay !== 'none') s.closeOverlay()
    else if (s.screen === 'flight') s.togglePause()
    else if (
      (s.screen === 'flightSchool' || s.screen === 'multiplayer') &&
      code === 'Escape'
    )
      s.goToMainMenu()
    else if (s.screen === 'commercial' && code === 'Escape') s.goToModeSelect()
    else if (s.screen === 'modeSelect' && code === 'Escape') s.goToCommercialAircraft()
    else if (s.screen === 'commercialAircraft' && code === 'Escape') s.goToCommercialDestination()
    else if (s.screen === 'commercialDestination' && code === 'Escape') s.goToCommercialAirport()
    else if (s.screen === 'commercialAirport' && code === 'Escape') s.goToFlyHub()
    else if (s.screen === 'flyHub' && code === 'Escape') s.goToMainMenu()
    else if (s.screen === 'career' && code === 'Escape') s.leaveCareer()
    else if (s.screen === 'multiplayerHub' && code === 'Escape') s.goToMainMenu()
    else if ((s.screen === 'manual' || s.screen === 'keybindings' || s.screen === 'settings') && code === 'Escape') s.goToMainMenu()
    else return false
    return true
  }
  const inFlight = s.screen === 'flight' || s.screen === 'results'
  if (!inFlight || s.overlay !== 'none') return false
  const camera = CAMERA_ACTIONS.find(([id]) => isBound(id, code))
  if (isBound('cameraCycle', code)) s.cycleCamera()
  else if (camera) s.setCameraMode(camera[1])
  else if (isBound('toggleHud', code)) s.toggleHud()
  else if (isBound('toggleInstruments', code)) s.toggleInstruments()
  else if (isBound('map', code)) s.openOverlay('map')
  // The missile key: a missile in the dogfight, a practice munition on the strike run's range.
  else if (isBound('missile', code)) {
    if (useStrikeStore.getState().range) useStrikeStore.getState().requestRelease()
    else fireMissile()
  }
  else if (isBound('flares', code)) dropFlares()
  else if (isBound('drop', code)) useDropStore.getState().requestDrop()
  else if (AUTOPILOT_ACTIONS.some((id) => isBound(id, code)) && (inDogfight() || flownByHand())) return true
  else if (isBound('landingAssist', code)) useAutopilotStore.getState().requestAssist()
  else if (isBound('autoland', code)) useAutopilotStore.getState().requestAutoland()
  else if (isBound('autoTakeoff', code)) useAutopilotStore.getState().requestTakeoff()
  else if (isBound('autoNav', code)) useAutopilotStore.getState().requestNav()
  else return false
  return true
}

/**
 * Multiplayer scoreboard: shown while Tab is held in flight. Returns true when
 * the key was handled (so Tab doesn't also move the focus). Paused, in a menu
 * or in the crash dialog, Tab keeps moving the focus as usual. Exported for tests.
 */
export function handleBoardKey(code: string, down: boolean): boolean {
  if (code !== 'Tab' || !inMultiplayer()) return false
  const s = useGameStore.getState()
  const mp = useMultiplayerStore.getState()
  const flying = s.screen === 'flight' && s.overlay === 'none' && !s.paused && !mp.crashReason && !mp.connectionLost
  mp.setBoardVisible(down && flying)
  return flying
}

export function useHotkeys(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Before the repeat check: a held Tab repeats, and every repeat must be kept from moving the focus.
      if (!e.ctrlKey && !e.metaKey && !e.altKey && handleBoardKey(e.code, true)) {
        e.preventDefault()
        return
      }
      if (isBound('eject', e.code) && !e.repeat && !isTextInput(e.target) && useMultiplayerStore.getState().solo) {
        holdEject(true)
        e.preventDefault()
        return
      }
      if (isBound('fireGuns', e.code) && inDogfight() && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !isTextInput(e.target)) {
        const game = useGameStore.getState()
        if (game.screen === 'flight' && !game.paused && game.overlay === 'none') setFiring(true)
        return
      }
      // Flares stream while the key is held (key repeat), so O is the one key whose repeats count.
      if ((e.repeat && !isBound('flares', e.code)) || e.ctrlKey || e.metaKey || e.altKey) return
      if (isTextInput(e.target) && e.code !== 'Escape') return
      if (handleHotkey(e.code)) e.preventDefault()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (isBound('fireGuns', e.code)) setFiring(false)
      if (isBound('eject', e.code)) holdEject(false)
      if (handleBoardKey(e.code, false)) e.preventDefault()
    }
    // Releasing Tab in another window never arrives here: hide the board when focus leaves.
    const onBlur = () => {
      useMultiplayerStore.getState().setBoardVisible(false)
      setFiring(false)
      holdEject(false)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      setFiring(false)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])
}
