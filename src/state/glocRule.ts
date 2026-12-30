/** Whether the G-LOC effects are on for this flight, and who decided: Hard difficulty, the owner of a private dogfight room, or the pilot. */
import { useGameStore } from './gameStore'
import { useMultiplayerStore } from './multiplayerStore'

export interface GlocRule {
  on: boolean
  /** 'hard': always on. 'room': the room owner's choice. 'own': the pilot's setting. */
  by: 'hard' | 'room' | 'own'
  /** This pilot can change it. */
  canChange: boolean
}

export function glocRule(): GlocRule {
  const mp = useMultiplayerStore.getState()
  const game = useGameStore.getState()
  const sky = mp.status !== 'idle' && mp.status !== 'error'
  const hard =
    (sky && mp.mode === 'dogfight' && (mp.solo || mp.bots ? mp.difficulty === 'hard' : mp.strike?.difficulty === 'hard')) ||
    (sky && mp.mode === 'race' && mp.raceRoom?.difficulty === 'hard') ||
    (game.screen === 'flight' && game.job?.race?.difficulty === 'hard')
  if (hard) return { on: true, by: 'hard', canChange: false }
  if (sky && mp.roomState) return { on: mp.roomState.gloc, by: 'room', canChange: mp.roomState.owner === mp.myId }
  return { on: game.settings.gloc, by: 'own', canChange: true }
}
