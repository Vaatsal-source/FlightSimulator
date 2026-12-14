import { useEffect, useMemo, useRef, useState } from 'react'
import { getAirport } from '../config/airports'
import { nearestAirport, runwayAt } from '../game/airportGeometry'
import { JOB_KIND_LABEL, generateJobs, jobAirports, type Job } from '../game/jobs'
import { generateFreeTasks, MISSION_LABEL } from '../game/missions'
import { useGameStore } from '../state/gameStore'
import { useGroundStore } from '../state/groundStore'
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

/** The button of a free-flight gate-to-gate task in progress: give it up, no penalty. */
export function ForfeitTask() {
  const free = useGameStore((s) => s.mode === 'job' && s.job?.mission?.free === true)
  const result = useGameStore((s) => s.result)
  if (!free || result) return null
  return (
    <button
      type="button"
      className="btn forfeit-task"
      onClick={() => {
        if (window.confirm('Forfeit this task? Nothing is lost, you just earn no XP for it.')) useGroundStore.getState().send({ type: 'forfeit' })
      }}
    >
      Forfeit task
    </button>
  )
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

  // The career's missions for this aircraft as free tasks: no time limit, less XP, a Forfeit button. Gate to gate begins where the aircraft stands.
  const heading = t.headingDeg
  const tasks = useMemo(
    () => (onField && here ? generateFreeTasks(t.aircraftId, here.id, here.id.length * 31 + done * 7 + flightId, { x: t.position.x, z: t.position.z, headingDeg: heading }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onField, here?.id, t.aircraftId, done, flightId],
  )
  const startJob = useGameStore((s) => s.startJob)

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
  const hasList = onField && ((eligible && jobs.length > 0) || tasks.length > 0)
  const show = active !== null || hasList
  if (!show && !note) return null

  // The missions come first, then (for an aircraft with no missions) the plain deliveries.
  const options = tasks.length + jobs.length - 1
  const sel = Math.min(choice, Math.max(0, options))
  const task = sel < tasks.length ? tasks[sel] : undefined
  const pick = task ? undefined : jobs[sel - tasks.length]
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
        hasList && (
          <div className="freejobs-list">
            <button type="button" className="freejobs-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              Tasks at {here!.code} {open ? '▾' : '▸'}
            </button>
            {open && (
              <>
                <label className="freejobs-label" htmlFor="freejobs-select">
                  Choose a task
                </label>
                <select id="freejobs-select" className="freejobs-select" value={sel} onChange={(e) => setChoice(Number(e.target.value))}>
                  {tasks.map((j, i) => (
                    <option key={j.id} value={i}>
                      {MISSION_LABEL[j.mission!.kind]}: {j.mission!.title} ({formatDistance(j.distance, units)})
                    </option>
                  ))}
                  {jobs.map((j, i) => (
                    <option key={j.id} value={tasks.length + i}>
                      {JOB_KIND_LABEL[j.kind]}: {j.payload} to {getAirport(j.toId).code} ({formatDistance(j.distance, units)})
                    </option>
                  ))}
                </select>
                {task && (
                  <div className="freejobs-meta">
                    {task.mission!.briefing} {task.payload}. {task.mission!.fromHere ? 'You are on the ground here: taxi to the jet bridge first, then board. ' : ''}No time limit, reduced XP, and you can forfeit at any time.
                  </div>
                )}
                {pick && (
                  <div className="freejobs-meta">
                    {getAirport(pick.toId).name} · {formatTime(pick.timeLimit)} limit
                  </div>
                )}
                <button
                  type="button"
                  className="btn primary"
                  disabled={!pick && !task}
                  onClick={() => {
                    if (task) startJob(task)
                    else if (pick) setActive({ job: pick, since: t.simTime })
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
