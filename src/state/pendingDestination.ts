import { getAirport, HOME_AIRPORT_ID } from '../config/airports'
import { runwayEnds } from '../game/airportGeometry'
import { DEFAULT_STRIKE, parseStrikeKey } from '../game/searchDestroy'
import { takeArrival, useLongHaul } from './longHaulStore'
import { applyPendingStart } from './pendingStart'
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
    else if (goto === 'commercialAirport') game.goToCommercialAirport()
    else if (goto === 'commercialDestination') {
      // Chosen as the departure airport on the other map's page: the controller here gives a runway, as for any choice.
      const ends = runwayEnds(getAirport(HOME_AIRPORT_ID))
      game.selectAirport(HOME_AIRPORT_ID, ends[Math.floor(Math.random() * ends.length)].designator)
      game.goToCommercialDestination()
    }
    else if (goto === 'commercialAircraft') game.goToCommercialAircraft()
    else if (goto === 'longHaulArrival') {
      const a = takeArrival()
      if (a) {
        useLongHaul.getState().choose(a.plan)
        useLongHaul.getState().setArrival(a)
        game.selectAircraft(a.aircraftId)
        game.selectAirport(a.plan.toId)
        game.startFlight('arrival')
      }
    } else if (goto === 'career') game.goToCareer()
    else if (goto === 'flyHub') game.goToFlyHub()
    else if (goto === 'multiplayerHub') game.goToMultiplayerHub()
    else if (goto === 'mapStart') applyPendingStart()
    else if (goto.startsWith('strike:')) {
      // Search and Destroy: the Domination map the page just switched to, with the setup the pilot had chosen.
      const mp = useMultiplayerStore.getState()
      mp.setMode('dogfight')
      mp.setStrike(parseStrikeKey(goto.slice(7)) ?? DEFAULT_STRIKE)
      game.goToMultiplayer()
    } else if (goto === 'domination') {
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
