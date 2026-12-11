import { describe, expect, it } from 'vitest'
import { AF_RANKS, afProgress, afRankFor, sortiePoints } from '../airforce'
import { AIRLINES, airlineLevel, canJoin, jobHasPerks, withAirlineTime } from '../airlines'
import { mergeProgress, recordDogfight, recordFlight, recordMission, sanitizeProgress, setAirline } from '../progress'
import { RANKS } from '../ranks'
import { emptyProgress } from '../types'
import type { Job } from '../../game/jobs'

const job = (over: Partial<Job> = {}): Job => ({ id: 'j', kind: 'passengers', fromId: 'central', fromEnd: '36', toId: 'harbor', payload: 'x', distance: 1000, timeLimit: 1000, ...over })

describe('Air Force ranks', () => {
  it('has a long ladder that only goes up', () => {
    expect(AF_RANKS.length).toBeGreaterThanOrEqual(20)
    for (let i = 1; i < AF_RANKS.length; i++) expect(AF_RANKS[i].points).toBeGreaterThan(AF_RANKS[i - 1].points)
    expect(afRankFor(0).name).toBe('Airman Basic')
    expect(afRankFor(1e9).name).toBe('General of the Air Force')
    expect(afProgress(AF_RANKS[3].points + 1).next?.id).toBe(AF_RANKS[4].id)
  })

  it('pays kills, wins and sorties, and the computer pays less than people', () => {
    const online = sortiePoints({ kills: 3, deaths: 1, won: true })
    expect(online).toBe(3 * 12 + 60 + 4)
    expect(sortiePoints({ kills: 3, deaths: 1, won: true, solo: { difficulty: 'normal' } })).toBeLessThan(online)
    expect(sortiePoints({ kills: 3, deaths: 1, won: true, solo: { difficulty: 'hard' } })).toBeGreaterThan(sortiePoints({ kills: 3, deaths: 1, won: true, solo: { difficulty: 'easy' } }))
    expect(sortiePoints({ kills: 0, deaths: 0, won: false })).toBe(0)
  })

  it('a dogfight raises the Air Force points and promotes, without touching the career rank', () => {
    const before = emptyProgress()
    const out = recordDogfight(before, { aircraft: 'f22', kills: 6, deaths: 0, won: true })
    expect(out.progress.stats.airForcePoints).toBe(out.afGained)
    expect(out.afGained).toBeGreaterThan(100)
    expect(out.afRankUp?.name).toBe('Airman')
    expect(before.stats.airForcePoints).toBe(0)
  })
})

describe('airlines', () => {
  it('asks for a higher career rank the more it pays', () => {
    expect(AIRLINES.length).toBeGreaterThanOrEqual(5)
    expect(AIRLINES.length).toBeLessThanOrEqual(6)
    for (let i = 1; i < AIRLINES.length; i++) {
      expect(airlineLevel(AIRLINES[i])).toBeGreaterThan(airlineLevel(AIRLINES[i - 1]))
      expect(AIRLINES[i].perks.xp).toBeGreaterThan(AIRLINES[i - 1].perks.xp)
    }
  })

  it('can only be joined with the rank, and joining or leaving is remembered', () => {
    const p = emptyProgress()
    expect(setAirline(p, 'skyline')).toBe(p)
    const q = { ...p, xp: RANKS.find((r) => r.id === 'private')!.xp }
    expect(canJoin(q.xp, AIRLINES[0])).toBe(true)
    const joined = setAirline(q, 'skyline', 5)
    expect(joined.airline).toBe('skyline')
    const left = setAirline(joined, null, 9)
    expect(left.airline).toBeNull()
    expect(mergeProgress(joined, left).airline).toBeNull()
    expect(sanitizeProgress({ ...joined, airline: 'nonsense' }).airline).toBeNull()
    expect(sanitizeProgress(joined).airline).toBe('skyline')
  })

  it('pays perks on civil flying only', () => {
    const p = { ...emptyProgress(), airline: 'meridian' }
    expect(jobHasPerks(job())).toBe(true)
    expect(jobHasPerks(job({ mission: { kind: 'airlinePassenger' } as never }))).toBe(true)
    expect(jobHasPerks(job({ mission: { kind: 'strikeRun' } as never }))).toBe(false)
    expect(jobHasPerks(job({ race: {} as never }))).toBe(false)
    expect(withAirlineTime(p, job())!.timeLimit).toBeGreaterThan(1000)
    expect(withAirlineTime(p, job({ race: {} as never }))!.timeLimit).toBe(1000)
    expect(withAirlineTime(emptyProgress(), job())!.timeLimit).toBe(1000)
  })

  it('a multiplier raises what a mission pays, and the bonus is counted', () => {
    const m = { kind: 'airlinePassenger' as const, id: 'm1', title: 't', aircraft: 'a320' as const, score: 800, success: true }
    const plain = recordMission(emptyProgress(), m)
    const paid = recordMission(emptyProgress(), m, 1, 1.25)
    expect(paid.xpGained).toBeGreaterThan(plain.xpGained)
    expect(paid.progress.stats.airlineBonusXp).toBeGreaterThan(0)
    const f = recordFlight(emptyProgress(), { aircraft: 'a320', airSeconds: 600, distanceM: 1, maxAltitudeM: 1, maxSpeedMs: 1, maxMach: 0, landings: [], crashed: false, jobDone: true, title: 't', score: null }, 1, 1.5)
    expect(f.progress.stats.airlineBonusXp).toBeGreaterThan(0)
  })
})

describe('saving keeps the airline', () => {
  it('a server copy without the airline fields does not undo the pilot\'s choice', () => {
    const local = setAirline({ ...emptyProgress(), xp: RANKS.find((r) => r.id === 'private')!.xp }, 'skyline', 100)
    const fromOldServer = { ...local, airline: null, airlineSince: 0 }
    expect(mergeProgress(fromOldServer, local).airline).toBe('skyline')
    expect(mergeProgress(local, fromOldServer).airline).toBe('skyline')
  })
})
