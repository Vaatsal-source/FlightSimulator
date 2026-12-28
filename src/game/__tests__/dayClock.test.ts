import { describe, expect, it } from 'vitest'
import { formatClock, hourOfDay, timeOfDayAt } from '../dayClock'

describe('the flight clock', () => {
  it('starts in the chosen time of day', () => {
    for (const t of ['morning', 'noon', 'evening', 'night'] as const) expect(timeOfDayAt(hourOfDay(t, 0))).toBe(t)
  })
  it('goes morning, noon, evening, night, morning', () => {
    expect([0, 4, 10, 13, 23].map((h) => timeOfDayAt(hourOfDay('morning', h)))).toEqual(['morning', 'noon', 'evening', 'night', 'morning'])
    expect(formatClock(hourOfDay('night', 2.5))).toBe('01:30')
  })
})
