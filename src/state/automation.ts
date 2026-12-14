import { useGameStore } from './gameStore'
import { useMultiplayerStore } from './multiplayerStore'

/**
 * Whether the autopilot is available in the flight now. It is not in a dogfight (online or against the AI), in a career mission or race,
 * or in any online sky: those are flown by hand. The autopilot panel and the "0: Landing assist" hint on the approach scale both follow it.
 */
export function useAutopilotAllowed(): boolean {
  const inDogfight = useMultiplayerStore((s) => s.mode === 'dogfight' && (s.status === 'inSky' || s.status === 'reconnecting'))
  const online = useMultiplayerStore((s) => s.status === 'inSky' || s.status === 'reconnecting')
  const inMission = useGameStore((s) => s.mode === 'job' && (!!s.job?.mission || !!s.job?.race))
  return !inDogfight && !online && !inMission
}
