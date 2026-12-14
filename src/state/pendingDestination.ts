import { useGameStore } from './gameStore'
import { useMultiplayerStore } from './multiplayerStore'

/**
 * Switching to another world reloads the page (see worldSwitch.ts), saving where the pilot was going. This applies that destination
 * once, before the first paint (main.tsx), so the new page opens straight on the dogfight menu (or the hub...) instead of flashing the
 * main menu first. Safe to call again: the destination is used up.
 */
export function applyPendingDestination(): void {
  try {
    const goto = sessionStorage.getItem('flysim-goto')
    if (!goto) return
    sessionStorage.removeItem('flysim-goto')
    const game = useGameStore.getState()
    if (goto === 'modeSelect') game.goToModeSelect()
    else if (goto === 'flyHub') game.goToFlyHub()
    else if (goto === 'multiplayerHub') game.goToMultiplayerHub()
    else if (goto === 'domination') {
      const mp = useMultiplayerStore.getState()
      mp.setMode('dogfight')
      mp.setDomination(true)
      game.goToMultiplayer()
    } else if (goto === 'dogfight') {
      useMultiplayerStore.getState().setMode('dogfight', true)
      game.goToMultiplayer()
    }
  } catch {
    // storage blocked: the page opens on the main menu
  }
}
