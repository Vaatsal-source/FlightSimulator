import { useMemo, useState } from 'react'
import { useCareerStore } from '../career/careerStore'
import { AIRCRAFT_NEEDS, licenceGap, MISSION_NEEDS, missingLicences } from '../career/certifications'
import { AIRCRAFT, getAircraft, isFighter, runwayNeeded, type AircraftId } from '../config/aircraftCatalog'
import { AIRPORTS, getAirport, HOME_AIRPORT_ID } from '../config/airports'
import { generateMissionBoard, MISSION_LABEL, missionKindsFor, militaryBases } from '../game/missions'
import { useGameStore } from '../state/gameStore'

/** Career missions: pick an aircraft and a base, then take a job from the board. A mission needs the licences listed on it. */
export function MissionBoard() {
  const progress = useCareerStore((s) => s.progress)
  const startJob = useGameStore((s) => s.startJob)
  const selectAircraft = useGameStore((s) => s.selectAircraft)
  const storeAircraft = useGameStore((s) => s.aircraftId)
  const storeAirport = useGameStore((s) => s.airportId)
  const [aircraftId, setAircraftId] = useState<AircraftId>(missionKindsFor(storeAircraft).length ? storeAircraft : 'trainer')
  const [fromId, setFromId] = useState(storeAirport)
  const [seed, setSeed] = useState(1)

  const aircraft = AIRCRAFT.filter((a) => missionKindsFor(a.id).length > 0)
  const bases = useMemo(() => {
    const ac = getAircraft(aircraftId)
    // A fighter's missions are military work: they start from an air base or a carrier, nowhere else.
    if (isFighter(aircraftId)) return militaryBases(aircraftId)
    return AIRPORTS.filter((a) => a.class !== 'carrier' && runwayNeeded(ac, a.class) !== Infinity)
  }, [aircraftId])
  const base = bases.some((b) => b.id === fromId) ? fromId : (bases.find((b) => b.id === HOME_AIRPORT_ID) ?? bases[0]).id
  const board = useMemo(() => generateMissionBoard(aircraftId, base, seed, progress.completedMissions), [aircraftId, base, seed, progress.completedMissions])
  const aircraftMissing = missingLicences(progress, AIRCRAFT_NEEDS[aircraftId] ?? [])

  return (
    <div className="career-body">
      <div className="panel mission-pick">
        <label className="auth-field">
          Aircraft
          <select value={aircraftId} onChange={(e) => setAircraftId(e.target.value as AircraftId)}>
            {aircraft.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="auth-field">
          Base
          <select value={base} onChange={(e) => setFromId(e.target.value)}>
            {bases.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn" onClick={() => setSeed((n) => n + 1)}>
          New offers
        </button>
      </div>
      {aircraftMissing.length > 0 && <p className="auth-error">This aircraft needs: {aircraftMissing.map((c) => c.name).join(', ')}</p>}
      <ul className="career-list">
        {board.length === 0 && <li className="panel note">No missions for this aircraft at this base. Try another base.</li>}
        {board.map((job) => {
          const m = job.mission!
          const missing = [...missingLicences(progress, MISSION_NEEDS[m.kind]), ...aircraftMissing]
          const locked = missing.length > 0
          return (
            <li key={m.id} className="panel">
              <h3>
                {m.title} <span className="career-badge">{MISSION_LABEL[m.kind]}</span>
              </h3>
              <p className="note">{m.briefing}</p>
              <p className="note">
                {job.payload} · {Math.round(job.distance / 1000)} km · {Math.round(job.timeLimit / 60)} min · {m.stages.length} step{m.stages.length === 1 ? '' : 's'}
              </p>
              {locked && <p className="auth-error">Needs: {[...new Set(missing.map((c) => c.name))].join(', ')}</p>}
              {locked &&
                [...new Map(missing.map((c) => [c.id, c])).values()].map((c) => (
                  <p key={c.id} className="note">
                    {c.name}: {licenceGap(progress, c) || 'requirements met, it is awarded after your next flight'}. (Your rank is a title for XP; licences are earned by flying.)
                  </p>
                ))}
              <button
                type="button"
                className="btn primary"
                disabled={locked}
                onClick={() => {
                  selectAircraft(aircraftId)
                  startJob(job)
                }}
              >
                {locked ? 'Locked' : `Fly from ${getAirport(job.fromId).name}`}
              </button>
            </li>
          )
        })}
      </ul>
      {storeAircraft !== aircraftId && <p className="note">Starting a mission selects the {getAircraft(aircraftId).name}.</p>}
    </div>
  )
}
