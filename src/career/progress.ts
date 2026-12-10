/**
 * Applying what happened in a flight, a mission, a race or a dogfight to a pilot's progress: stats, XP, achievements, certifications and
 * rank-ups. Pure and immutable (each call returns a new progress object).
 */

import { AIRCRAFT_IDS, type AircraftId } from '../config/aircraftCatalog'
import { ACHIEVEMENTS, achievementDone, type Achievement } from './achievements'
import { newlyCertified, type Certification } from './certifications'
import { rankFor, type Rank } from './ranks'
import { emptyProgress, emptyStats, LOGBOOK_MAX, MISSION_KINDS, type MissionKind, type PlayerProgress, type RaceKind } from './types'
import { landingXp, missionXp, XP } from './xp'

export interface LandingRecord {
  /** Sink rate at touchdown (m/s, positive = down). */
  sink: number
  water: boolean
  carrier: boolean
  airportId: string | null
  night: boolean
  badWeather: boolean
  autoland: boolean
  /** The aircraft touched down on the runway air traffic control had assigned. */
  atc?: boolean
}

/** Everything a flight adds to the stats; built by the FlightRecorder. */
export interface FlightSummary {
  aircraft: AircraftId
  airSeconds: number
  distanceM: number
  maxAltitudeM: number
  maxSpeedMs: number
  maxMach: number
  landings: LandingRecord[]
  crashed: boolean
  /** A Free Flight task finished. */
  jobDone: boolean
  title: string
  score: number | null
  /**
   * Live saving: a flight is paid in pieces while it goes on (see FlightRecorder.checkpoint), so each summary holds only what is new.
   * `minutesDue` is the minutes of air time not yet paid, `airSecondsTotal` the flight's air time so far, `newFlight` false after the
   * flight has been counted once, `log` false for a piece that is not the end of the flight (no logbook line), and `xpAlready` the XP
   * the earlier pieces paid (so the logbook line shows the whole flight).
   */
  minutesDue?: number
  airSecondsTotal?: number
  newFlight?: boolean
  log?: boolean
  xpAlready?: number
  /** Share of this piece's XP that is paid (below 1 after the pilot broke an ATC instruction), and the violations new in this piece. */
  xpScale?: number
  atcViolations?: number
}

export interface Outcome {
  progress: PlayerProgress
  xpGained: number
  achievements: Achievement[]
  certifications: Certification[]
  rankUp: Rank | null
}

const FIGHTERS: readonly AircraftId[] = ['f22', 'f18', 'f35', 'rafale', 'mig23']
const GLIDERS: readonly AircraftId[] = ['glider', 'perlan']

const clone = (p: PlayerProgress): PlayerProgress => structuredClone(p)

/** Adds XP, then awards every achievement and certification now earned (their bonuses can earn more), and notes a rank-up. */
function finish(p: PlayerProgress, xp: number, entry: { aircraft: AircraftId; title: string; score: number | null } | null, now: number): Outcome {
  const before = rankFor(p.xp)
  let gained = Math.max(0, Math.round(xp))
  const achievements: Achievement[] = []
  const certifications: Certification[] = []
  p.xp += gained
  for (let guard = 0; guard < 20; guard++) {
    let any = false
    for (const c of newlyCertified(p)) {
      p.certifications[c.id] = now
      p.xp += XP.certification
      gained += XP.certification
      certifications.push(c)
      any = true
    }
    for (const a of ACHIEVEMENTS) {
      if (a.id in p.achievements || !achievementDone(p, a)) continue
      p.achievements[a.id] = now
      p.xp += a.xp
      gained += a.xp
      achievements.push(a)
      any = true
    }
    if (!any) break
  }
  if (entry) {
    p.logbook.unshift({ at: now, aircraft: entry.aircraft, title: entry.title, xp: gained, score: entry.score })
    if (p.logbook.length > LOGBOOK_MAX) p.logbook.length = LOGBOOK_MAX
  }
  const after = rankFor(p.xp)
  return { progress: p, xpGained: gained, achievements, certifications, rankUp: after.xp > before.xp ? after : null }
}

/** A finished (or abandoned) flight: time, distance, landings and records. A crash ends the flight without its landing bonuses. */
export function recordFlight(prev: PlayerProgress, f: FlightSummary, now = Date.now()): Outcome {
  const p = clone(prev)
  const s = p.stats
  if (f.newFlight !== false) s.flights += 1
  s.airSeconds += f.airSeconds
  s.distanceM += f.distanceM
  s.maxAltitudeM = Math.max(s.maxAltitudeM, f.maxAltitudeM)
  s.maxSpeedMs = Math.max(s.maxSpeedMs, f.maxSpeedMs)
  s.maxMach = Math.max(s.maxMach, f.maxMach)
  if (f.crashed) s.crashes += 1
  if (GLIDERS.includes(f.aircraft)) s.gliderSeconds += f.airSeconds
  if (!s.aircraftFlown.includes(f.aircraft) && (f.airSecondsTotal ?? f.airSeconds) >= 30 && AIRCRAFT_IDS.includes(f.aircraft)) s.aircraftFlown.push(f.aircraft)
  let xp = f.crashed ? 0 : (f.minutesDue ?? Math.min(XP.minutesCap, Math.floor(f.airSeconds / 60))) * XP.perMinute
  for (const l of f.landings) {
    s.landings += 1
    if (l.sink < 1.0) s.butterLandings += 1
    if (l.water) s.waterLandings += 1
    if (l.night) s.nightLandings += 1
    if (l.badWeather) s.badWeatherLandings += 1
    if (l.autoland) s.autolands += 1
    if (l.carrier) s.carrierLandings += 1
    if (l.atc) s.atcLandings += 1
    if (FIGHTERS.includes(f.aircraft)) s.fighterLandings += 1
    if (GLIDERS.includes(f.aircraft)) s.gliderLandings += 1
    if (l.airportId && !s.airportsLanded.includes(l.airportId)) s.airportsLanded.push(l.airportId)
    xp += landingXp(l.sink, l.water, l.carrier) + (l.autoland ? XP.autoland : 0) + (l.atc ? XP.atcRunway : 0)
  }
  if (f.jobDone) {
    s.jobsDone += 1
    xp += XP.job
  }
  s.atcViolations += f.atcViolations ?? 0
  xp *= f.xpScale ?? 1
  const logged = f.log !== false && ((f.airSecondsTotal ?? f.airSeconds) >= 30 || f.landings.length > 0)
  const out = finish(p, xp, logged ? { aircraft: f.aircraft, title: f.title, score: f.score } : null, now)
  // The logbook line shows the whole flight's XP, the pieces paid earlier included.
  if (logged && f.xpAlready) out.progress.logbook[0].xp += f.xpAlready
  return out
}

/** A mission result. A failure counts as a failure and earns nothing; a success earns its kind's XP scaled by the score. */
export function recordMission(
  prev: PlayerProgress,
  m: { kind: MissionKind; id: string; title: string; aircraft: AircraftId; score: number; success: boolean; night?: boolean },
  now = Date.now(),
): Outcome {
  const p = clone(prev)
  if (!m.success) {
    p.stats.missionsFailed += 1
    return finish(p, 0, { aircraft: m.aircraft, title: `${m.title} (failed)`, score: null }, now)
  }
  p.stats.missionsDone[m.kind] = (p.stats.missionsDone[m.kind] ?? 0) + 1
  p.completedMissions[m.id] = now
  const key = `mission:${m.kind}`
  p.bests[key] = Math.max(p.bests[key] ?? 0, m.score)
  let xp = missionXp(m.kind, m.score)
  // The night rating pays more at night.
  if (m.night && 'night' in p.certifications) xp = Math.round(xp * 1.25)
  return finish(p, xp, { aircraft: m.aircraft, title: m.title, score: m.score }, now)
}

/** A race: finishing earns XP and a place bonus; the best time (or score) per event key is kept (lower time is better, so it is stored as a score). */
export function recordRace(
  prev: PlayerProgress,
  r: { kind: RaceKind; key: string; aircraft: AircraftId; finished: boolean; place: number | null; score: number },
  now = Date.now(),
): Outcome {
  const p = clone(prev)
  if (!r.finished) return finish(p, 0, { aircraft: r.aircraft, title: `${r.kind === 'reno' ? 'Reno race' : 'Rally'} (did not finish)`, score: null }, now)
  p.stats.racesFinished += 1
  let xp: number = XP.raceFinish
  if (r.place !== null && r.place >= 1 && r.place <= XP.racePlace.length) {
    xp += XP.racePlace[r.place - 1]
    if (r.place === 1) p.stats.racesWon += 1
  } else if (r.place === null) {
    // A solo time trial: no places, but it counts as a win over the clock only if it beats the best.
  }
  p.bests[`race:${r.key}`] = Math.max(p.bests[`race:${r.key}`] ?? 0, r.score)
  return finish(p, xp, { aircraft: r.aircraft, title: `${r.kind === 'reno' ? 'Reno air race' : 'Air rally'}${r.place ? ` (#${r.place})` : ''}`, score: r.score }, now)
}

/** A dogfight match. */
export function recordDogfight(
  prev: PlayerProgress,
  d: { aircraft: AircraftId; kills: number; deaths: number; won: boolean },
  now = Date.now(),
): Outcome {
  const p = clone(prev)
  p.stats.dogfightKills += d.kills
  p.stats.dogfightDeaths += d.deaths
  if (d.won) p.stats.dogfightWins += 1
  const xp = d.kills * XP.kill + (d.won ? XP.dogfightWin : 0)
  return finish(p, xp, { aircraft: d.aircraft, title: `Dogfight: ${d.kills} kills${d.won ? ', won' : ''}`, score: null }, now)
}

const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback)

/** Stored or received progress may be old or hand-edited: keep only valid fields and default the rest. */
export function sanitizeProgress(raw: unknown): PlayerProgress {
  const base = emptyProgress()
  if (!raw || typeof raw !== 'object') return base
  const r = raw as Record<string, unknown>
  const st = (r.stats && typeof r.stats === 'object' ? r.stats : {}) as Record<string, unknown>
  const stats = emptyStats()
  for (const k of Object.keys(stats) as (keyof typeof stats)[]) {
    const v = stats[k]
    if (typeof v === 'number') (stats[k] as number) = num(st[k])
  }
  const md = (st.missionsDone && typeof st.missionsDone === 'object' ? st.missionsDone : {}) as Record<string, unknown>
  for (const k of MISSION_KINDS) stats.missionsDone[k] = num(md[k])
  stats.aircraftFlown = Array.isArray(st.aircraftFlown) ? st.aircraftFlown.filter((a): a is AircraftId => AIRCRAFT_IDS.includes(a as AircraftId)) : []
  stats.airportsLanded = Array.isArray(st.airportsLanded) ? st.airportsLanded.filter((a): a is string => typeof a === 'string').slice(0, 200) : []
  const times = (v: unknown): Record<string, number> => {
    const out: Record<string, number> = {}
    if (v && typeof v === 'object') for (const [k, t] of Object.entries(v as Record<string, unknown>)) if (typeof t === 'number' && Number.isFinite(t)) out[k.slice(0, 80)] = t
    return out
  }
  const logbook = Array.isArray(r.logbook)
    ? r.logbook
        .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
        .map((e) => ({ at: num(e.at), aircraft: (AIRCRAFT_IDS.includes(e.aircraft as AircraftId) ? e.aircraft : 'trainer') as AircraftId, title: String(e.title ?? '').slice(0, 80), xp: num(e.xp), score: typeof e.score === 'number' ? e.score : null }))
        .slice(0, LOGBOOK_MAX)
    : []
  return { version: 1, xp: num(r.xp), stats, achievements: times(r.achievements), certifications: times(r.certifications), bests: times(r.bests), logbook, completedMissions: times(r.completedMissions) }
}

/** Merge two copies of a pilot's progress (browser and server) without losing anything: the larger of each counter, the union of each set. */
export function mergeProgress(a: PlayerProgress, b: PlayerProgress): PlayerProgress {
  const out = clone(a.xp >= b.xp ? a : b)
  const other = a.xp >= b.xp ? b : a
  for (const k of Object.keys(out.stats) as (keyof typeof out.stats)[]) {
    const v = out.stats[k]
    if (typeof v === 'number') (out.stats[k] as number) = Math.max(v, other.stats[k] as number)
  }
  for (const k of MISSION_KINDS) out.stats.missionsDone[k] = Math.max(out.stats.missionsDone[k], other.stats.missionsDone[k])
  out.stats.aircraftFlown = [...new Set([...out.stats.aircraftFlown, ...other.stats.aircraftFlown])]
  out.stats.airportsLanded = [...new Set([...out.stats.airportsLanded, ...other.stats.airportsLanded])]
  for (const m of ['achievements', 'certifications', 'completedMissions'] as const) out[m] = { ...other[m], ...out[m] }
  out.bests = { ...other.bests }
  for (const [k, v] of Object.entries(a.bests)) out.bests[k] = Math.max(out.bests[k] ?? 0, v)
  for (const [k, v] of Object.entries(b.bests)) out.bests[k] = Math.max(out.bests[k] ?? 0, v)
  return out
}
