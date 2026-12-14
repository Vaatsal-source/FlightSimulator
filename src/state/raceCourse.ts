import { useMemo } from 'react'
import { onlinePlanGates, type RaceGate } from '../game/races'
import { useGameStore } from './gameStore'
import { useMultiplayerStore } from './multiplayerStore'

/**
 * The gates of the race being flown, or null: a career race's own, or the online race's, laid out from the setup the room was made
 * with (the server's, once it has said it). Used by the pylons in the world and by the pylons on the map.
 */
export function useRaceGates(): { gates: RaceGate[]; online: boolean } | null {
  const job = useGameStore((s) => s.job)
  const mode = useGameStore((s) => s.mode)
  const onlineRace = useMultiplayerStore((s) => s.mode === 'race' && s.status !== 'idle' && s.status !== 'error')
  const setup = useMultiplayerStore((s) => s.race?.setup ?? s.raceRoom ?? s.raceSetup)
  const onlineGates = useMemo(() => {
    if (!onlineRace) return []
    try {
      return onlinePlanGates(setup)
    } catch {
      return []
    }
  }, [onlineRace, setup])
  if (onlineRace) return { gates: onlineGates, online: true }
  if (mode === 'job' && job?.race) return { gates: job.race.gates, online: false }
  return null
}
