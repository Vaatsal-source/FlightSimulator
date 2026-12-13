/**
 * Global (non-flight-control) hotkeys: pause, camera, HUD toggles. The only
 * place that listens for these keys, so UI components must not add their own.
 */

import { useStrikeStore } from '../state/strikeStore'
import { useEffect } from 'react'
import { useAutopilotStore } from '../state/autopilotStore'
import { useAtcStore } from '../state/atcStore'
import { useGameStore } from '../state/gameStore'
import { dropFlares, fireMissile, holdEject, inMultiplayer, setFiring, useMultiplayerStore } from '../state/multiplayerStore'
import type { CameraMode } from '../game/types'

const CAMERA_KEYS: Record<string, CameraMode> = { Digit1: 'chase', Digit2: 'cockpit', Digit3: 'free' }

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
  if (code === 'KeyM' && s.overlay === 'map') {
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
    else if (s.screen === 'modeSelect' && code === 'Escape') s.goToFlyHub()
    else if (s.screen === 'flyHub' && code === 'Escape') s.goToMainMenu()
    else if (s.screen === 'career' && code === 'Escape') s.leaveCareer()
    else if (s.screen === 'multiplayerHub' && code === 'Escape') s.goToMainMenu()
    else if ((s.screen === 'manual' || s.screen === 'catalogue') && code === 'Escape') s.goToMainMenu()
    else return false
    return true
  }
  const inFlight = s.screen === 'flight' || s.screen === 'results'
  if (!inFlight || s.overlay !== 'none') return false
  if (code === 'KeyC') s.cycleCamera()
  else if (CAMERA_KEYS[code]) s.setCameraMode(CAMERA_KEYS[code])
  else if (code === 'KeyH') s.toggleHud()
  else if (code === 'KeyI') s.toggleInstruments()
  else if (code === 'KeyM') s.openOverlay('map')
  else if (code === 'Backquote') useAtcStore.getState().toggleOpen()
  // U: a missile in the dogfight, a practice munition on the strike run's range.
  else if (code === 'KeyU') {
    if (useStrikeStore.getState().range) useStrikeStore.getState().requestRelease()
    else fireMissile()
  }
  else if (code === 'KeyO') dropFlares()
  else if (/^(Digit|Numpad)[0789]$/.test(code) && (inDogfight() || flownByHand())) return true
  else if (code === 'Digit0' || code === 'Numpad0') useAutopilotStore.getState().requestAssist()
  else if (code === 'Digit9' || code === 'Numpad9') useAutopilotStore.getState().requestAutoland()
  else if (code === 'Digit8' || code === 'Numpad8') useAutopilotStore.getState().requestTakeoff()
  else if (code === 'Digit7' || code === 'Numpad7') useAutopilotStore.getState().requestNav()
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
      if (e.code === 'Backspace' && !e.repeat && !isTextInput(e.target) && useMultiplayerStore.getState().solo) {
        holdEject(true)
        e.preventDefault()
        return
      }
      if (e.code === 'ShiftLeft' && inDogfight() && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !isTextInput(e.target)) {
        const game = useGameStore.getState()
        if (game.screen === 'flight' && !game.paused && game.overlay === 'none') setFiring(true)
        return
      }
      // Flares stream while the key is held (key repeat), so O is the one key whose repeats count.
      if ((e.repeat && e.code !== 'KeyO') || e.ctrlKey || e.metaKey || e.altKey) return
      if (isTextInput(e.target) && e.code !== 'Escape') return
      if (handleHotkey(e.code)) e.preventDefault()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ShiftLeft') setFiring(false)
      if (e.code === 'Backspace') holdEject(false)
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
