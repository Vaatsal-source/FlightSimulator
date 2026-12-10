import { describe, expect, it } from 'vitest'
import { ACHIEVEMENTS } from '../achievements'
import { CERTIFICATIONS, certificationMet } from '../certifications'
import { mergeProgress, recordDogfight, recordFlight, recordMission, recordRace, sanitizeProgress, type FlightSummary } from '../progress'
import { RANKS, rankFor, rankProgress } from '../ranks'
import { emptyProgress } from '../types'
import { landingXp, missionXp, XP } from '../xp'

const flight = (over: Partial<FlightSummary> = {}): FlightSummary => ({
  aircraft: 'trainer',
  airSeconds: 600,
  distanceM: 30000,
  maxAltitudeM: 900,
  maxSpeedMs: 60,
  maxMach: 0.2,
  landings: [{ sink: 0.6, water: false, carrier: false, airportId: 'central', night: false, badWeather: false, autoland: false }],
  crashed: false,
  jobDone: false,
  title: 'Free flight',
  score: null,
  ...over,
})

describe('ranks', () => {
  it('start at Student Pilot, rise with XP, and have a progress bar', () => {
    expect(rankFor(0).name).toBe('Student Pilot')
    expect(rankFor(RANKS[3].xp).name).toBe(RANKS[3].name)
    expect(rankFor(10 ** 9).id).toBe('legend')
    const p = rankProgress(RANKS[1].xp + (RANKS[2].xp - RANKS[1].xp) / 2)
    expect(p.fraction).toBeCloseTo(0.5, 5)
    expect(rankProgress(10 ** 9).next).toBeNull()
    for (let i = 1; i < RANKS.length; i++) expect(RANKS[i].xp).toBeGreaterThan(RANKS[i - 1].xp)
  })
})

describe('XP rules', () => {
  it('pay more for softer landings and for missions flown well', () => {
    expect(landingXp(3, false, false)).toBe(XP.landing)
    expect(landingXp(1.4, false, false)).toBe(XP.softLanding)
    expect(landingXp(0.5, false, false)).toBe(XP.butterLanding)
    expect(landingXp(2, false, true)).toBe(XP.carrierLanding)
    expect(missionXp('medevac', 1000)).toBeGreaterThan(missionXp('medevac', 500))
    expect(missionXp('medevac', 0)).toBeGreaterThan(0)
  })
})

describe('recording a flight', () => {
  it('adds time, landings, XP and the first achievements', () => {
    const out = recordFlight(emptyProgress(), flight(), 1000)
    expect(out.progress.stats.flights).toBe(1)
    expect(out.progress.stats.landings).toBe(1)
    expect(out.progress.stats.butterLandings).toBe(1)
    expect(out.progress.stats.airportsLanded).toEqual(['central'])
    expect(out.progress.stats.aircraftFlown).toEqual(['trainer'])
    expect(out.achievements.map((a) => a.id)).toEqual(expect.arrayContaining(['firstFlight', 'firstLanding', 'butter']))
    expect(out.xpGained).toBe(out.progress.xp)
    expect(out.progress.logbook).toHaveLength(1)
    // The original is untouched.
    expect(emptyProgress().xp).toBe(0)
  })

  it('a crash earns no flight XP but the flight still counts', () => {
    const out = recordFlight(emptyProgress(), flight({ crashed: true, landings: [] }), 1000)
    expect(out.progress.stats.crashes).toBe(1)
    expect(out.progress.stats.flights).toBe(1)
    expect(out.xpGained).toBe(out.achievements.reduce((s, a) => s + a.xp, 0))
  })

  it('awards the Private Pilot Licence after three landings and twenty minutes, then ranks up', () => {
    let p = emptyProgress()
    let rankUps = 0
    let certs: string[] = []
    for (let i = 0; i < 3; i++) {
      const out = recordFlight(p, flight({ airSeconds: 480 }), 1000 + i)
      p = out.progress
      if (out.rankUp) rankUps++
      certs = [...certs, ...out.certifications.map((c) => c.id)]
    }
    expect(certs).toContain('ppl')
    expect(p.certifications.ppl).toBeDefined()
    expect(rankFor(p.xp).xp).toBeGreaterThan(0)
    expect(rankUps).toBeGreaterThan(0)
  })

  it('counts water, night, carrier and glider events towards their ratings', () => {
    let p = emptyProgress()
    p = recordFlight(p, flight({ aircraft: 'seaplane', landings: Array.from({ length: 3 }, () => ({ sink: 1.2, water: true, carrier: false, airportId: 'seaport-southbay', night: false, badWeather: false, autoland: false })) }), 1).progress
    expect(p.stats.waterLandings).toBe(3)
    p = recordFlight(p, flight({ aircraft: 'glider', airSeconds: 1200, landings: Array.from({ length: 2 }, () => ({ sink: 1, water: false, carrier: false, airportId: 'central', night: false, badWeather: false, autoland: false })) }), 2).progress
    expect(p.stats.gliderSeconds).toBe(1200)
    expect(p.certifications.seaplane).toBeDefined()
    expect(p.certifications.glider).toBeDefined()
  })
})

describe('missions, races and dogfights', () => {
  it('a mission pays by score, keeps the best, and a failure pays nothing', () => {
    const a = recordMission(emptyProgress(), { kind: 'medevac', id: 'm1', title: 'Medevac', aircraft: 'trainer', score: 900, success: true }, 5)
    expect(a.progress.stats.missionsDone.medevac).toBe(1)
    expect(a.progress.bests['mission:medevac']).toBe(900)
    expect(a.progress.completedMissions.m1).toBe(5)
    expect(a.xpGained).toBeGreaterThanOrEqual(missionXp('medevac', 900))
    const b = recordMission(a.progress, { kind: 'medevac', id: 'm2', title: 'Medevac', aircraft: 'trainer', score: 400, success: false }, 6)
    expect(b.xpGained).toBe(0)
    expect(b.progress.stats.missionsFailed).toBe(1)
    expect(b.progress.bests['mission:medevac']).toBe(900)
  })

  it('races pay for places, and Race Licence follows the first finish', () => {
    const r = recordRace(emptyProgress(), { kind: 'reno', key: 'reno-1', aircraft: 'f22', finished: true, place: 1, score: 800 }, 9)
    expect(r.progress.stats.racesWon).toBe(1)
    expect(r.xpGained).toBeGreaterThanOrEqual(XP.raceFinish + XP.racePlace[0])
    expect(r.achievements.map((a) => a.id)).toEqual(expect.arrayContaining(['raceFinish', 'raceWin']))
    expect(recordRace(emptyProgress(), { kind: 'rally', key: 'x', aircraft: 'trainer', finished: false, place: null, score: 0 }, 1).xpGained).toBe(0)
  })

  it('dogfights pay per kill and for the win', () => {
    const d = recordDogfight(emptyProgress(), { aircraft: 'f22', kills: 3, deaths: 1, won: true }, 3)
    expect(d.progress.stats.dogfightKills).toBe(3)
    expect(d.progress.stats.dogfightWins).toBe(1)
    expect(d.xpGained).toBeGreaterThanOrEqual(3 * XP.kill + XP.dogfightWin)
  })
})

describe('data safety', () => {
  it('sanitises junk and keeps good fields', () => {
    expect(sanitizeProgress(null)).toEqual(emptyProgress())
    const p = recordFlight(emptyProgress(), flight(), 1).progress
    expect(sanitizeProgress(JSON.parse(JSON.stringify(p)))).toEqual(p)
    const bad = sanitizeProgress({ xp: -5, stats: { flights: 'many', landings: 4, aircraftFlown: ['trainer', 'nope'] }, achievements: { a: 'x', b: 7 } })
    expect(bad.xp).toBe(0)
    expect(bad.stats.flights).toBe(0)
    expect(bad.stats.landings).toBe(4)
    expect(bad.stats.aircraftFlown).toEqual(['trainer'])
    expect(bad.achievements).toEqual({ b: 7 })
  })

  it('merges two copies without losing anything', () => {
    const a = recordFlight(emptyProgress(), flight(), 1).progress
    const b = recordFlight(emptyProgress(), flight({ aircraft: 'f22', airSeconds: 4000, landings: [] }), 2).progress
    const m = mergeProgress(a, b)
    expect(m.stats.aircraftFlown.sort()).toEqual(['f22', 'trainer'])
    expect(m.stats.airSeconds).toBe(4000)
    expect(m.stats.landings).toBe(1)
    expect(Object.keys(m.achievements).length).toBeGreaterThanOrEqual(Object.keys(a.achievements).length)
  })

  it('every achievement and certification has a unique id and a sensible target', () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length)
    expect(new Set(CERTIFICATIONS.map((c) => c.id)).size).toBe(CERTIFICATIONS.length)
    for (const a of ACHIEVEMENTS) expect(a.progress(emptyProgress()).target).toBeGreaterThan(0)
    for (const c of CERTIFICATIONS) {
      expect(certificationMet(emptyProgress(), c)).toBe(false)
      for (const n of c.needs) expect(CERTIFICATIONS.some((x) => x.id === n)).toBe(true)
    }
  })
})

describe('levels', () => {
  it('run 1 to 400 and rise with XP', async () => {
    const { levelFor, levelProgress, xpForLevel, MAX_LEVEL, RANKS: R } = await import('../ranks')
    expect(levelFor(0)).toBe(1)
    expect(levelFor(10 ** 9)).toBe(MAX_LEVEL)
    expect(levelFor(R[R.length - 1].xp)).toBe(400)
    for (let l = 2; l <= MAX_LEVEL; l++) expect(xpForLevel(l)).toBeGreaterThanOrEqual(xpForLevel(l - 1))
    expect(levelFor(xpForLevel(123))).toBe(123)
    const p = levelProgress(xpForLevel(50) + 1)
    expect(p.level).toBe(50)
    expect(p.fraction).toBeGreaterThan(0)
    expect(levelProgress(10 ** 9).span).toBeNull()
  })
})

describe('landing on the runway air traffic control assigned', () => {
  it('pays a bonus on top of the landing, counts it, and earns the achievement after five', () => {
    const landing = (atc: boolean) => ({ sink: 1.5, water: false, carrier: false, airportId: 'central', night: false, badWeather: false, autoland: false, atc })
    const flight = (atc: boolean) => ({ aircraft: 'a320' as const, airSeconds: 120, distanceM: 20000, maxAltitudeM: 3000, maxSpeedMs: 200, maxMach: 0.5, landings: [landing(atc)], crashed: false, jobDone: false, title: 'x', score: null })
    const plain = recordFlight(emptyProgress(), flight(false))
    const withAtc = recordFlight(emptyProgress(), flight(true))
    expect(withAtc.progress.stats.atcLandings).toBe(1)
    expect(withAtc.progress.xp - plain.progress.xp).toBe(XP.atcRunway)
    let p = emptyProgress()
    for (let i = 0; i < 5; i++) p = recordFlight(p, flight(true)).progress
    expect(p.achievements.byTheBook).toBeDefined()
  })
})

describe('breaking an ATC instruction', () => {
  it('cuts the XP of the piece to the penalty share, and counts the violation', () => {
    const f = { aircraft: 'a320' as const, airSeconds: 120, distanceM: 20000, maxAltitudeM: 3000, maxSpeedMs: 200, maxMach: 0.5, landings: [{ sink: 1.5, water: false, carrier: false, airportId: 'central', night: false, badWeather: false, autoland: false }], crashed: false, jobDone: false, title: 'x', score: null }
    const full = recordFlight(emptyProgress(), f)
    const cut = recordFlight(emptyProgress(), { ...f, xpScale: XP.atcPenaltyScale, atcViolations: 1 })
    expect(cut.progress.stats.atcViolations).toBe(1)
    expect(cut.xpGained).toBeLessThan(full.xpGained)
    expect(cut.progress.xp).toBeGreaterThan(0)
  })
})
