/**
 * The clock of a flight: the time of day the pilot chose is the take-off time, and the sky moves on from it (morning, noon, evening,
 * night, morning) as the flight's time passes. Pure.
 */
import type { TimeOfDay } from '../world/types'
import type { CityWorldId } from './longHaul'

/** The local hour each chosen time of day starts the flight at. */
export const START_HOUR: Record<TimeOfDay, number> = { morning: 8, noon: 13, evening: 18, night: 23 }

/** Standard time of each city (hours ahead of UTC): a long haul lands by the destination's clock. */
export const UTC_OFFSET: Record<CityWorldId, number> = { barcelona: 1, delhi: 5.5 }

/** A skipped stretch takes what an airliner would have needed for it (m/s, about 850 km/h). */
export const CRUISE_MS = 236

export const hourOfDay = (start: TimeOfDay, elapsedH: number): number => (((START_HOUR[start] + elapsedH) % 24) + 24) % 24

export function timeOfDayAt(hour: number): TimeOfDay {
  if (hour >= 5 && hour < 11) return 'morning'
  if (hour >= 11 && hour < 17) return 'noon'
  if (hour >= 17 && hour < 20) return 'evening'
  return 'night'
}

export function formatClock(hour: number): string {
  const m = Math.floor(hour * 60)
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
