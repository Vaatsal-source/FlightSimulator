import { applyStart, lobbyNow, type Pending } from './pendingStart'
import type { AircraftId } from '../config/aircraftCatalog'
import { parseStrikeKey, strikeKey } from '../game/searchDestroy'
import type { GameMode } from '../game/types'
import { getLastMenu, setLastMenu, useGameStore, type HubView, type Screen } from './gameStore'
import { useMultiplayerStore } from './multiplayerStore'
import { HAS_BASES, WORLD_ID } from '../config/worldId'
import { IS_CITY_WORLD } from '../config/cityWorld'
import { switchWorld } from './worldSwitch'

/**
 * Every page of the game has its own address, so a reload (or a shared link, or the browser's Back button) lands on the same page
 * instead of the main menu. The store's `screen` (and the Multiplayer menu's `hubView`) is the source of truth: it is written to the
 * address bar when it changes, and the address is read back at start-up and on Back/Forward. A flight cannot be resumed after a
 * reload, so /flight and /results open the menu it was started from instead. The `?world=` choice is kept on every address.
 */
const PATHS: Record<Screen, string> = {
  mainMenu: '/',
  flyHub: '/fly',
  commercialAirport: '/fly/airport',
  commercialDestination: '/fly/destination',
  commercialAircraft: '/fly/aircraft',
  modeSelect: '/fly/mode',
  commercial: '/commercial',
  flightSchool: '/flight-school',
  multiplayer: '/multiplayer',
  multiplayerHub: '/online',
  career: '/career',
  manual: '/manual',
  credits: '/credits',
  keybindings: '/controls/keys',
  settings: '/settings',
  flight: '/flight',
  results: '/results',
}
/** The pages of a commercial flight, which are flown (and shown) in the Delhi map. */
const DELHI_SCREENS: readonly Screen[] = ['commercialAirport', 'commercialDestination', 'commercialAircraft', 'modeSelect']
const HUB_PATHS: Record<HubView, string> = { modes: '/online', dogfight: '/online/dogfight', onlineMode: '/online/dogfight/online', raceMode: '/online/race', board: '/online/dogfight/leaderboard', domination: '/online/domination', strike: '/online/search-destroy' }

/** One page of the game: a screen, and for the Multiplayer menu which of its pages. */
export interface Page {
  screen: Screen
  hub?: HubView
}

const base = (): string => import.meta.env.BASE_URL.replace(/\/$/, '')

/** The page an address belongs to; null for one the game does not know. A flight address opens the hub (see above). */
export function pageFromPath(pathname: string): Page | null {
  let p = pathname
  const b = base()
  if (b && p.startsWith(b)) p = p.slice(b.length)
  p = p.replace(/\/+$/, '') || '/'
  for (const [hub, path] of Object.entries(HUB_PATHS) as [HubView, string][]) if (path === p) return { screen: 'multiplayerHub', hub }
  for (const [screen, path] of Object.entries(PATHS) as [Screen, string][]) {
    if (path === p) return { screen: screen === 'flight' || screen === 'results' ? 'flyHub' : screen }
  }
  return null
}

export const screenFromPath = (pathname: string): Screen | null => pageFromPath(pathname)?.screen ?? null

/** The page a Back press from this one returns to (what the in-game Back buttons do); null for the main menu. */
export function parentPage(page: Page): Page | null {
  switch (page.screen) {
    case 'mainMenu':
      return null
    case 'commercialAirport':
    case 'commercial':
      return { screen: 'flyHub' }
    case 'commercialDestination':
      return { screen: 'commercialAirport' }
    case 'commercialAircraft':
      return { screen: 'commercialDestination' }
    case 'modeSelect':
      return { screen: 'commercialAircraft' }
    case 'multiplayerHub':
      return page.hub === 'board' || page.hub === 'onlineMode' ? { screen: 'multiplayerHub', hub: 'dogfight' } : page.hub === 'dogfight' || page.hub === 'domination' || page.hub === 'strike' ? { screen: 'multiplayerHub', hub: 'modes' } : { screen: 'mainMenu' }
    case 'multiplayer': {
      const mode = useMultiplayerStore.getState().mode
      const mp = useMultiplayerStore.getState()
      return { screen: 'multiplayerHub', hub: mode === 'dogfight' ? (mp.solo ? 'dogfight' : mp.domination ? (mp.strike ? 'strike' : 'domination') : 'onlineMode') : mode === 'race' ? 'raceMode' : 'modes' }
    }
    default:
      return { screen: 'mainMenu' }
  }
}

/** The address of a page, with the page's other query values (the world) kept and the multiplayer mode added. */
export function addressFor(screen: Screen, search = window.location.search, hub?: HubView): string {
  const q = new URLSearchParams(search)
  q.delete('mode')
  q.delete('solo')
  q.delete('teams')
  q.delete('race')
  q.delete('domination')
  q.delete('strike')
  q.delete('bots')
  if (screen !== 'career') q.delete('tab')
  if (screen === 'multiplayer') {
    const mp = useMultiplayerStore.getState()
    if (mp.mode !== 'free') q.set('mode', mp.mode)
    if (mp.solo) q.set('solo', '1')
    if (mp.mode === 'dogfight' && !mp.solo && mp.teams) q.set('teams', '1')
    if (mp.mode === 'race') q.set('race', mp.raceSetup.mode)
    if (mp.mode === 'dogfight' && !mp.solo && mp.domination) q.set('domination', '1')
    if (mp.mode === 'dogfight' && !mp.solo && mp.domination && mp.strike) q.set('strike', strikeKey(mp.strike))
    if (mp.domination && mp.bots) q.set('bots', '1')
  }
  // `?world=delhi` belongs to the pages flown in the Delhi map only: the others (Fly, Career, the menus) have a plain address.
  // A flight in a city keeps it too, so that a reload starts it again in the same map.
  if ((DELHI_SCREENS.includes(screen) || screen === 'flight') && IS_CITY_WORLD) q.set('world', WORLD_ID)
  else if (q.get('world') === 'delhi' || q.get('world') === 'barcelona') q.delete('world')
  const rest = q.toString()
  const path = screen === 'multiplayerHub' ? HUB_PATHS[hub ?? 'modes'] : PATHS[screen]
  return `${base()}${path}${rest ? `?${rest}` : ''}`
}

const currentAddress = (): string => {
  const g = useGameStore.getState()
  return addressFor(g.screen, window.location.search, g.hubView)
}

/** Open the page the address names (before the first paint). */
function applyAddress(): void {
  const page = pageFromPath(window.location.pathname)
  if (!page) return
  const q = new URLSearchParams(window.location.search)
  if (page.screen === 'multiplayer') {
    const mode = q.get('mode')
    useMultiplayerStore.getState().setMode(mode === 'race' || mode === 'dogfight' ? mode : 'free', q.get('solo') === '1' && mode === 'dogfight')
    if (mode === 'race' && (q.get('race') === 'timed' || q.get('race') === 'ranked')) {
      const mp = useMultiplayerStore.getState()
      mp.setRaceSetup({ ...mp.raceSetup, mode: q.get('race') as 'timed' | 'ranked' })
    }
    useMultiplayerStore.getState().setTeams(mode === 'dogfight' && q.get('teams') === '1' && q.get('solo') !== '1')
    useMultiplayerStore.getState().setDomination(mode === 'dogfight' && q.get('domination') === '1' && q.get('solo') !== '1')
    if (useMultiplayerStore.getState().domination) useMultiplayerStore.getState().setStrike(q.get('strike') ? parseStrikeKey(q.get('strike')) : null)
    useMultiplayerStore.getState().setBots(useMultiplayerStore.getState().domination && q.get('bots') === '1')
  }
  useGameStore.setState({ screen: page.screen, hubView: page.hub ?? 'modes', overlay: 'none', paused: false, result: null, newBest: false })
}

let started = false

const LAST_FLIGHT = 'skybound.lastflight'
/** A reload on /flight: start the same flight again (same aircraft, airport and mode) instead of dropping to the menu. */
function resumeFlight(): boolean {
  if (window.location.pathname !== PATHS.flight) return false
  try {
    const raw = window.sessionStorage.getItem(LAST_FLIGHT)
    if (!raw) return false
    const f = JSON.parse(raw) as { mode: GameMode; airportId: string; runwayEnd: string; aircraftId: string; world?: string; bases?: boolean; menu?: Screen; lobby?: Pending['lobby'] }
    // An address without the map (a bookmark, an older tab): open the map the flight was in.
    if (f.world && f.world !== WORLD_ID) {
      window.location.replace(`${base()}${PATHS.flight}${f.world === 'main' ? '' : `?world=${f.world}${f.bases ? '&bases=1' : ''}`}`)
      return true
    }
    useGameStore.setState({ airportId: f.airportId, runwayEnd: f.runwayEnd, aircraftId: f.aircraftId } as never)
    // A multiplayer flight has lost its sky with the page: a dogfight against the computer starts again, an online one returns to its lobby.
    if (f.menu === 'multiplayer' && f.lobby) {
      applyStart({ go: f.lobby.solo, aircraftId: f.aircraftId as AircraftId, airportId: f.airportId, lobby: f.lobby })
      return true
    }
    useGameStore.getState().startFlight(f.mode)
    // Back in the pause menu goes where it did before the reload.
    if (f.menu) setLastMenu(f.menu)
    return true
  } catch {
    return false
  }
}

/** Start the address handling: read the address now, then keep it in step with the screen. Call once, before the first render. */
export function initRouter(): void {
  if (started || typeof window === 'undefined') return
  started = true
  // A page that a world switch opened already chose its screen (pendingDestination): that wins over the address.
  if (useGameStore.getState().screen === 'mainMenu' && !resumeFlight()) applyAddress()
  // A commercial flight page opened from its plain address (or from the island's page) is shown in the Delhi map: the page reloads into it.
  const opened = useGameStore.getState().screen
  if (WORLD_ID === 'main' && (opened === 'commercialAirport' || opened === 'commercialDestination' || opened === 'commercialAircraft' || opened === 'modeSelect')) {
    switchWorld('delhi', opened)
    return
  }
  let applying = false
  let last = currentAddress()

  // A page opened straight from its address (a new tab, a shared link) has no history behind it, so the browser's Back button would
  // leave the game. Put the pages the in-game Back buttons lead through behind it first: main menu > ... > this page.
  if (!(window.history.state && window.history.state.flysim)) {
    const g = useGameStore.getState()
    const chain: Page[] = []
    for (let p = parentPage({ screen: g.screen, hub: g.hubView }); p; p = parentPage(p)) chain.unshift(p)
    if (chain.length > 0) {
      const search = window.location.search
      chain.forEach((p, i) => {
        const url = addressFor(p.screen, search, p.hub)
        if (i === 0) window.history.replaceState({ flysim: true }, '', url)
        else window.history.pushState({ flysim: true }, '', url)
      })
      window.history.pushState({ flysim: true }, '', last)
    } else window.history.replaceState({ flysim: true }, '', last)
  }

  useGameStore.subscribe((g) => {
    if (g.screen === 'flight') {
      try { window.sessionStorage.setItem(LAST_FLIGHT, JSON.stringify({ mode: g.mode, airportId: g.airportId, runwayEnd: g.runwayEnd, aircraftId: g.aircraftId, world: WORLD_ID, bases: HAS_BASES, menu: getLastMenu(), ...(getLastMenu() === 'multiplayer' ? { lobby: lobbyNow() } : {}) })) } catch { /* private mode */ }
    }
    if (applying) return
    const url = currentAddress()
    if (url === last) return
    last = url
    window.history.pushState({ flysim: true }, '', url)
  })
  // The browser's Back and Forward: open the page that address names (never a flight, which cannot be resumed).
  window.addEventListener('popstate', () => {
    applying = true
    if (!pageFromPath(window.location.pathname)) useGameStore.setState({ screen: 'mainMenu', hubView: 'modes' })
    else applyAddress()
    last = currentAddress()
    applying = false
    window.history.replaceState({ flysim: true }, '', last)
  })
}
