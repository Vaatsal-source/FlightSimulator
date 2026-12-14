import { useEffect, useMemo, useState } from 'react'
import { leagueTop, type LeagueRow } from '../career/api'
import { useCareerStore } from '../career/careerStore'
import { AIRCRAFT_NEEDS, licenceGap, missingLicences } from '../career/certifications'
import { FIGHTER_IDS, getAircraft, runwayNeeded, type AircraftId } from '../config/aircraftCatalog'
import { AIRPORTS, getAirport, HOME_AIRPORT_ID } from '../config/airports'
import { clock, leagueEvents, LENGTH_SETTINGS, RACE_AIRCRAFT, RACE_DIFFICULTIES, RACE_LENGTHS, RACE_MODES, renoRace, rallyRace, type RaceDifficulty, type RaceLength, type RaceMode } from '../game/races'
import type { RaceKind } from '../career/types'
import { useGameStore } from '../state/gameStore'

function Board({ event }: { event: string }) {
  const [rows, setRows] = useState<LeagueRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    leagueTop(event, 5)
      .then((r) => live && setRows(r))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [event])
  if (failed) return <p className="note">Leaderboard offline.</p>
  if (!rows) return <p className="note">Loading the board…</p>
  if (rows.length === 0) return <p className="note">No scores yet. Be the first.</p>
  return (
    <ol className="league-board">
      {rows.map((r) => (
        <li key={r.rank}>
          {r.rank}. {r.name} <span className="note">{(r.score / 100).toFixed(1)} pts</span>
        </li>
      ))}
    </ol>
  )
}

/** Air races (Reno pylons and the rally) and this week's Challenge League events with their leaderboards. */
export function RacesPanel() {
  const progress = useCareerStore((s) => s.progress)
  const user = useCareerStore((s) => s.user)
  const startJob = useGameStore((s) => s.startJob)
  const selectAircraft = useGameStore((s) => s.selectAircraft)
  const [kind, setKind] = useState<RaceKind>('reno')
  const [aircraftId, setAircraftId] = useState<AircraftId>('trainer')
  const [fromId, setFromId] = useState<string>(HOME_AIRPORT_ID)
  const [raceMode, setRaceMode] = useState<RaceMode>('timed')
  const [difficulty, setDifficulty] = useState<RaceDifficulty>('normal')
  const [length, setLength] = useState<RaceLength>('normal')

  const choices = RACE_AIRCRAFT[kind]
  const aircraft = choices.includes(aircraftId) ? aircraftId : choices[0]
  const bases = useMemo(() => {
    const ac = getAircraft(aircraft)
    return AIRPORTS.filter((a) => a.class !== 'carrier' && runwayNeeded(ac, a.class) !== Infinity)
  }, [aircraft])
  const base = bases.some((b) => b.id === fromId) ? fromId : (bases.find((b) => b.id === HOME_AIRPORT_ID) ?? bases[0]).id
  const missing = missingLicences(progress, AIRCRAFT_NEEDS[aircraft] ?? [])
  const job = kind === 'reno' ? renoRace(aircraft, base, 3, undefined, false, { mode: raceMode, difficulty, length }) : rallyRace(aircraft, base, undefined, false, 6, { mode: raceMode, difficulty, length })
  const best = progress.bests[`race:${job.race!.key}`]
  const [leagueAircraft, setLeagueAircraft] = useState<AircraftId>('f22')
  const events = useMemo(() => leagueEvents(Date.now(), leagueAircraft), [leagueAircraft])
  const leagueMissing = missingLicences(progress, AIRCRAFT_NEEDS[leagueAircraft] ?? [])

  const fly = (j: typeof job, ac: AircraftId) => {
    selectAircraft(ac)
    startJob(j)
  }

  return (
    <div className="career-body">
      <div className="panel">
        <h3>Air races</h3>
        <div className="career-tabs">
          <button type="button" className={`btn ${kind === 'reno' ? 'primary' : ''}`} onClick={() => setKind('reno')}>
            Reno air race
          </button>
          <button type="button" className={`btn ${kind === 'rally' ? 'primary' : ''}`} onClick={() => setKind('rally')}>
            Rally race
          </button>
        </div>
        <div className="career-tabs" role="group" aria-label="Race mode">
          {RACE_MODES.map((m) => (
            <button key={m} type="button" className={`btn ${raceMode === m ? 'primary' : ''}`} aria-pressed={raceMode === m} onClick={() => setRaceMode(m)}>
              {m === 'timed' ? 'Timed' : 'Ranked'}
            </button>
          ))}
        </div>
        <div className="career-tabs" role="group" aria-label="Difficulty">
          {RACE_DIFFICULTIES.map((d) => (
            <button key={d} type="button" className={`btn ${difficulty === d ? 'primary' : ''}`} aria-pressed={difficulty === d} onClick={() => setDifficulty(d)}>
              {d === 'normal' ? 'Medium' : d[0].toUpperCase() + d.slice(1)}
            </button>
          ))}
        </div>
        <div className="career-tabs" role="group" aria-label="Race length">
          {RACE_LENGTHS.map((l) => (
            <button key={l} type="button" className={`btn ${length === l ? 'primary' : ''}`} aria-pressed={length === l} onClick={() => setLength(l)}>
              {LENGTH_SETTINGS[l].label} course
            </button>
          ))}
        </div>
        <p className="note">
          {raceMode === 'timed'
            ? `Timed: fly through every pylon before the clock runs out (${clock(job.race!.timeLimit ?? 0)}).`
            : `Ranked: race ${job.race!.rivals.length} AI rivals through the same pylons. You must finish first to win.`}
        </p>
        <div className="mission-pick">
          <label className="auth-field">
            Aircraft
            <select value={aircraft} onChange={(e) => setAircraftId(e.target.value as AircraftId)}>
              {choices.map((id) => (
                <option key={id} value={id}>
                  {getAircraft(id).name}
                </option>
              ))}
            </select>
          </label>
          <label className="auth-field">
            Start
            <select value={base} onChange={(e) => setFromId(e.target.value)}>
              {bases.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="note">{job.race!.briefing}</p>
        <p className="note">
          Par time {clock(job.race!.parTime)}
          {best ? ` · your best score ${best}` : ''}
        </p>
        {missing.length > 0 && <p className="auth-error">Needs: {missing.map((c) => c.name).join(', ')}</p>}
        {missing.map((c) => (
          <p key={c.id} className="note">
            {c.name}: {licenceGap(progress, c) || 'requirements met, it is awarded after your next flight'}.
          </p>
        ))}
        <button type="button" className="btn primary" disabled={missing.length > 0} onClick={() => fly(job, aircraft)}>
          {missing.length ? 'Locked' : `Race from ${getAirport(base).name}`}
        </button>
      </div>

      <div className="panel">
        <h3>Challenge League · this week</h3>
        <p className="note">Same course for everyone, with a board for each aircraft. {user ? 'Your best time goes on the board.' : 'Sign in to post your time.'}</p>
        <label className="auth-field">
          Fighter
          <select value={leagueAircraft} onChange={(e) => setLeagueAircraft(e.target.value as AircraftId)}>
            {FIGHTER_IDS.map((id) => (
              <option key={id} value={id}>
                {getAircraft(id).name}
              </option>
            ))}
          </select>
        </label>
        {leagueMissing.length > 0 && <p className="auth-error">Needs: {leagueMissing.map((c) => c.name).join(', ')}</p>}
      </div>
      <ul className="career-list">
        {events.map((e) => (
          <li key={e.key} className="panel">
            <h3>{e.name}</h3>
            <p className="note">{e.blurb}</p>
            <Board event={e.key} />
            <button type="button" className="btn primary" disabled={leagueMissing.length > 0} onClick={() => fly(e.job, leagueAircraft)}>
              {leagueMissing.length ? 'Locked' : 'Fly it'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
