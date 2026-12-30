/**
 * The dogfight lobby only remembers which map was picked: the map's world is loaded (a page reload) when the pilot starts. This carries
 * the lobby's choices over that reload, then starts the fight (or, with `go` false, just reopens the lobby).
 */
import type { AircraftId } from '../config/aircraftCatalog'
import type { WorldId } from '../config/worldId'
import { useGameStore } from './gameStore'
import { useMultiplayerStore } from './multiplayerStore'
import { switchWorld } from './worldSwitch'

const KEY = 'flysim-start'

/** The map the lobby opens on when the page is on the island's world: the city, unless the pilot has chosen the island. */
export const lobbyMap: { world: WorldId } = { world: 'desert' }

export interface Pending {
  go: boolean
  aircraftId: AircraftId
  airportId: string | null
  /** The arena laid out with Domination's airbases. */
  bases?: boolean
  lobby: Pick<ReturnType<typeof useMultiplayerStore.getState>, 'mode' | 'solo' | 'teams' | 'team' | 'domination' | 'strike' | 'bots' | 'roomPrivate' | 'roomHost' | 'room' | 'hostGloc' | 'playerName'>
}

export function switchToMap(world: WorldId, start: Omit<Pending, 'lobby'>): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...start, lobby: lobbyNow() } satisfies Pending))
  } catch {
    // storage blocked: the page just opens on the main menu
  }
  switchWorld(world, 'mapStart', start.bases)
}

export function applyPendingStart(): void {
  const raw = sessionStorage.getItem(KEY)
  if (!raw) return
  sessionStorage.removeItem(KEY)
  applyStart(JSON.parse(raw) as Pending)
}

/** The lobby as it is now, to restore it after a reload. */
export function lobbyNow(): Pending['lobby'] {
  const { mode, solo, teams, team, domination, strike, bots, roomPrivate, roomHost, room, hostGloc, playerName } = useMultiplayerStore.getState()
  return { mode, solo, teams, team, domination, strike, bots, roomPrivate, roomHost, room, hostGloc, playerName }
}

/** Open the lobby as it was and, with `go`, fly from it. */
export function applyStart(p: Pending): void {
  useMultiplayerStore.getState().setMode(p.lobby.mode, p.lobby.solo)
  useMultiplayerStore.setState(p.lobby)
  const game = useGameStore.getState()
  game.selectAircraft(p.aircraftId)
  if (p.airportId) game.selectAirport(p.airportId)
  game.goToMultiplayer()
  if (!p.go) {
    lobbyMap.world = 'main'
    return
  }
  // After the router has read the lobby's address.
  setTimeout(() => {
    const mp = useMultiplayerStore.getState()
    if (p.lobby.solo) mp.startSoloDogfight(p.aircraftId)
    else mp.joinSky(p.aircraftId)
  }, 0)
}
