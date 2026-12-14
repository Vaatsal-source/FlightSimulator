import { describe, expect, it } from 'vitest'
import { parseRaceSetup } from '../../net/protocol'
import { normaliseRaceSetup, onlineRacePlan, renoRace } from '../races'

const span = (gates: { x: number; z: number }[]) => {
  const xs = gates.map((g) => g.x)
  const zs = gates.map((g) => g.z)
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs))
}

describe('race length, height windows and the start runway', () => {
  it('a longer course spreads the pylons out and gives a longer clock', () => {
    const small = renoRace('f22', 'central', 3, undefined, false, { mode: 'timed', length: 'small' }).race!
    const normal = renoRace('f22', 'central', 3, undefined, false, { mode: 'timed', length: 'normal' }).race!
    const large = renoRace('f22', 'central', 3, undefined, false, { mode: 'timed', length: 'large' }).race!
    expect(span(small.gates)).toBeLessThan(span(normal.gates))
    expect(span(normal.gates)).toBeLessThan(span(large.gates) / 3)
    expect(small.timeLimit!).toBeLessThan(normal.timeLimit!)
    expect(normal.timeLimit!).toBeLessThan(large.timeLimit!)
    // The pylons stay findable: bigger gates on the long course.
    expect(large.gates[0].radius).toBeGreaterThan(normal.gates[0].radius)
  })

  it('medium and hard pylons have a floor as well as a ceiling; easy has only a ceiling', () => {
    const gate = (difficulty: 'easy' | 'normal' | 'hard') => renoRace('f22', 'central', 3, undefined, false, { difficulty }).race!.gates[0]
    expect(gate('easy').minAgl).toBeUndefined()
    for (const d of ['normal', 'hard'] as const) {
      const g = gate(d)
      expect(g.minAgl).toBeGreaterThan(0)
      expect(g.maxAgl - g.minAgl!).toBeGreaterThan(40)
    }
    expect(gate('hard').maxAgl - gate('hard').minAgl!).toBeLessThan(gate('normal').maxAgl - gate('normal').minAgl!)
  })

  it('the online race starts from the airport and runway of its setup', () => {
    const harbor = normaliseRaceSetup({ mode: 'ranked' as const, difficulty: 'normal' as const, length: 'normal' as const, airportId: 'harbor', runwayEnd: '' })!
    expect(harbor.runwayEnd).not.toBe('')
    const here = onlineRacePlan(harbor)
    expect(here.job.fromId).toBe('harbor')
    expect(here.job.fromEnd).toBe(harbor.runwayEnd)
    expect(here.job.race!.gates[0].x).not.toBe(onlineRacePlan({ ...harbor, airportId: 'central', runwayEnd: '' }).job.race!.gates[0].x)
    // A ship, or an airport that is not there, cannot start a race.
    expect(normaliseRaceSetup({ ...harbor, airportId: 'carrier' })).toBeNull()
    expect(normaliseRaceSetup({ ...harbor, airportId: 'nowhere' })).toBeNull()
    expect(normaliseRaceSetup({ ...harbor, runwayEnd: '99' })).toBeNull()
  })

  it('an old setup with only a mode and a difficulty gets the defaults for the rest', () => {
    expect(parseRaceSetup({ mode: 'timed', difficulty: 'hard' })).toEqual({ mode: 'timed', difficulty: 'hard', length: 'normal', airportId: 'central', runwayEnd: '' })
    expect(parseRaceSetup({ mode: 'timed', difficulty: 'hard', length: 'huge' })).toBeNull()
  })
})
