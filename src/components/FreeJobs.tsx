import { useEffect, useMemo, useRef, useState } from 'react'
import { getAirport } from '../config/airports'
import { nearestAirport, runwayAt } from '../game/airportGeometry'
import { JOB_KIND_LABEL, generateJobs, jobAirports, type Job } from '../game/jobs'
import { useGameStore } from '../state/gameStore'
import { useTelemetry } from '../state/telemetry'
import { formatDistance, formatTime } from './format'

interface Active {
  job: Job
  /** Sim time (s) the job was accepted. */
  since: number
}

interface Note {
  text: string
  good: boolean
}

/** A seeded roll, so the same stop shows the same list until the aircraft has flown a job. */
function mulberry(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Commercial jobs inside Free Flight: when you have stopped on an airport's runway or apron a task list drops down; accept one (only one at
 * a time), fly to its destination, land and stop there before the time runs out.
 */
export function FreeJobs() {
  const t = useTelemetry()
  const units = useGameStore((s) => s.settings.units)
  const flightId = useGameStore((s) => s.flightId)
  const [active, setActive] = useState<Active | null>(null)
  const [choice, setChoice] = useState(0)
  const [done, setDone] = useState(0)
  const [note, setNote] = useState<Note | null>(null)
  const [open, setOpen] = useState(true)
  const roll = useRef(0)

  // A new flight starts with no job.
  useEffect(() => {
    setActive(null)
    setNote(null)
    setDone(0)
    roll.current = 0
  }, [flightId])

  const stopped = t.onGround && !t.crashed && t.groundSpeed < 1
  const near = useMemo(() => (stopped ? nearestAirport(t.position.x, t.position.z) : null), [stopped, t.position.x, t.position.z])
  const here = near && near.distance < 4000 ? near.airport : null
  const onField = stopped && here !== null && (runwayAt(t.position.x, t.position.z, 120) !== null || near!.distance < 1500)
  const eligible = here !== null && jobAirports(t.aircraftId).some((a) => a.id === here.id)

  const jobs = useMemo(() => {
    if (!here || !eligible) return []
    const seed = (here.id.length * 7919 + here.code.charCodeAt(3) * 104729 + roll.current * 15485863 + done * 1299709) >>> 0
    return generateJobs(t.aircraftId, here.id, null, mulberry(seed), 3)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here?.id, eligible, t.aircraftId, done, flightId])

  // Progress of the accepted job: landed and stopped at the destination, or out of time.
  useEffect(() => {
    if (!active || t.crashed) return
    const left = active.job.timeLimit - (t.simTime - active.since)
    if (stopped && here && here.id === active.job.toId && onField) {
      const frac = Math.max(0, left / active.job.timeLimit)
      const pts = Math.round(300 + 700 * frac)
      setNote({ text: `Delivered: ${active.job.payload} to ${here.name}. +${pts} points`, good: true })
      setActive(null)
      setDone((n) => n + 1)
      return
    }
    if (left <= 0) {
      setNote({ text: `Out of time: ${active.job.payload} for ${getAirport(active.job.toId).name} was not delivered`, good: false })
      setActive(null)
    }
  }, [active, stopped, here, onField, t.simTime, t.crashed])

  useEffect(() => {
    if (!note) return
    const id = window.setTimeout(() => setNote(null), 9000)
    return () => window.clearTimeout(id)
  }, [note])

  const dest = active ? getAirport(active.job.toId) : null
  const left = active ? Math.max(0, Math.round(active.job.timeLimit - (t.simTime - active.since))) : 0
  const toGo = dest ? Math.hypot(dest.center.x - t.position.x, dest.center.z - t.position.z) : 0
  const show = active !== null || (onField && eligible && jobs.length > 0)
  if (!show && !note) return null

  const pick = jobs[Math.min(choice, jobs.length - 1)]
  return (
    <aside className="freejobs panel" aria-label="Tasks">
      {note && (
        <div className={note.good ? 'freejobs-note good' : 'freejobs-note bad'} role="status">
          {note.text}
        </div>
      )}
      {active && dest ? (
        <div className="freejobs-active">
          <div className="freejobs-title">
            {JOB_KIND_LABEL[active.job.kind]}: {active.job.payload}
          </div>
          <div>
            To {dest.code} {dest.name}
          </div>
          <div className="freejobs-meta">
            {formatDistance(toGo, units)} to go · {formatTime(left)} left
          </div>
          <button type="button" className="btn" onClick={() => setActive(null)}>
            Cancel task
          </button>
        </div>
      ) : (
        onField &&
        eligible &&
        jobs.length > 0 && (
          <div className="freejobs-list">
            <button type="button" className="freejobs-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              Tasks at {here!.code} {open ? '▾' : '▸'}
            </button>
            {open && (
              <>
                <label className="freejobs-label" htmlFor="freejobs-select">
                  Choose a task
                </label>
                <select id="freejobs-select" className="freejobs-select" value={Math.min(choice, jobs.length - 1)} onChange={(e) => setChoice(Number(e.target.value))}>
                  {jobs.map((j, i) => (
                    <option key={j.id} value={i}>
                      {JOB_KIND_LABEL[j.kind]}: {j.payload} to {getAirport(j.toId).code} ({formatDistance(j.distance, units)})
                    </option>
                  ))}
                </select>
                {pick && (
                  <div className="freejobs-meta">
                    {getAirport(pick.toId).name} · {formatTime(pick.timeLimit)} limit
                  </div>
                )}
                <button
                  type="button"
                  className="btn primary"
                  disabled={!pick}
                  onClick={() => {
                    if (pick) setActive({ job: pick, since: t.simTime })
                  }}
                >
                  Accept task
                </button>
              </>
            )}
          </div>
        )
      )}
    </aside>
  )
}
