import { IS_ARENA_WORLD } from '../config/worldId'
import { useGameStore, type Screen } from './gameStore'
import { switchWorld, type AfterSwitch } from './worldSwitch'

/** The screens that belong to a dogfight arena: its menu, the flight and the results. Anywhere else the arena is left behind. */
const ARENA_SCREENS: readonly Screen[] = ['multiplayer', 'flight', 'results']

const LANDING: Partial<Record<Screen, AfterSwitch>> = {
  mainMenu: 'mainMenu',
  multiplayerHub: 'multiplayerHub',
  flyHub: 'flyHub',
  modeSelect: 'modeSelect',
  commercialAirport: 'commercialAirport',
}

/**
 * A dogfight arena (`?world=naval`...) is a world of its own that the page loads for the battle. Once the pilot leaves it for the
 * multiplayer hub, the main menu or any other screen, the page goes back to the main world and its plain address, so the address does
 * not stay on `?world=naval`. Returns the unsubscribe function; does nothing outside an arena.
 */
export function watchArenaExit(): () => void {
  if (!IS_ARENA_WORLD) return () => undefined
  return useGameStore.subscribe((s, prev) => {
    if (s.screen === prev.screen || ARENA_SCREENS.includes(s.screen)) return
    switchWorld('main', LANDING[s.screen] ?? 'mainMenu')
  })
}
