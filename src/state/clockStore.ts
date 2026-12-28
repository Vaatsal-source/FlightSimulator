import { create } from 'zustand'
import { hourOfDay, timeOfDayAt } from '../game/dayClock'
import type { TimeOfDay } from '../world/types'
import { useGameStore } from './gameStore'

/** Hours the flight's clock has moved on since take-off (set by the flight session). */
export const useClock = create<{ elapsedH: number }>()(() => ({ elapsedH: 0 }))

/** The time of day now: the chosen one, moved on by the flight's clock. */
export const currentTimeOfDay = (): TimeOfDay => timeOfDayAt(hourOfDay(useGameStore.getState().settings.timeOfDay, useClock.getState().elapsedH))

export function useTimeOfDay(): TimeOfDay {
  const start = useGameStore((s) => s.settings.timeOfDay)
  return useClock((s) => timeOfDayAt(hourOfDay(start, s.elapsedH)))
}
