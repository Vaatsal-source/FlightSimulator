import { WORLD_IDS, type WorldId } from '../config/worldId'

/** Where a page opens after switching worlds. */
export type AfterSwitch = 'modeSelect' | 'commercialAirport' | 'commercialDestination' | 'commercialAircraft' | 'career' | 'flyHub' | 'dogfight' | 'multiplayerHub' | 'mainMenu' | 'longHaulArrival' | 'domination' | 'mapStart' | `strike:${string}`

/**
 * The maps are different worlds chosen when the page loads, so switching reloads it with `?world=...`; the page then opens on `screen`
 * (`dogfight` is the single-player dogfight lobby). The pilot's settings, career and aircraft are in the browser and carry over.
 */
export function switchWorld(world: WorldId, screen: AfterSwitch = 'modeSelect', bases = false): void {
  try {
    sessionStorage.setItem('flysim-goto', screen)
  } catch {
    // storage blocked: the page just opens on the main menu
  }
  // Hide the screen at once, so the page does not flash a menu of another colour while the browser reloads (see global.css).
  document.documentElement.classList.add('world-switching')
  const base = import.meta.env.BASE_URL
  window.location.assign(world === 'main' || !WORLD_IDS.includes(world) ? base : `${base}?world=${world}${bases ? '&bases=1' : ''}`)
}
