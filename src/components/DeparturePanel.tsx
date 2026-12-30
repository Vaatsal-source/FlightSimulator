import { useEffect, useRef, useState } from 'react'
import { ROLE_NAME, say, useCrewVoice } from '../audio/crewVoice'
import { hasBoeingCockpit, hasHeavyCockpit } from '../world/cockpit/heavyModel'
import { FlightCrew } from '../game/flightCrew'
import { runwayLandedOn } from '../game/runwayLanding'
import { nearestAirport } from '../game/airportGeometry'
import { isFighter } from '../config/aircraftCatalog'
import { useApproach } from '../state/approachStore'
import { useGameStore } from '../state/gameStore'
import { keyName, keysFor } from '../input/bindings'
import { getAirport } from '../config/airports'
import { useGroundStore } from '../state/groundStore'
import { HOTSPOT_LABEL, isEmergency } from '../game/departureProcedure'
import { registerLabelLayer } from './controlLabelLayer'
import { ROLE_COLOUR, style } from './departureStyle'
import { controlLit, useProcedure } from '../state/procedureStore'
import { getTelemetry, useTelemetry } from '../state/telemetry'
import './DeparturePanel.css'

const DEPARTURE_PHASES = ['coldDark', 'pushback', 'starting', 'taxi', 'holdShort']
/** From the touchdown to the shut-down aircraft at the stand. */
const ARRIVAL_PHASES_ON = ['rollout', 'vacating', 'taxiIn', 'parking', 'parked']
/** The ground phases of the departure: the guide stays with the flight through all of them, to the line-up and the take-off roll. */
const DEPARTURE_ALL = [...DEPARTURE_PHASES, 'lineUp', 'takeoff']

/** Which guided procedure applies to this flight now: the departure (a gate departure in an airliner whose flight deck can be operated) or the arrival at the gate. */
function useApplies(): 'departure' | 'arrival' | null {
  const t = useTelemetry()
  const aircraft = t.aircraftId
  const phase = t.ground?.phase ?? null
  const hasServices = t.ground?.services != null
  if (!hasBoeingCockpit(aircraft) || !hasServices || phase === null) return null
  return DEPARTURE_ALL.includes(phase) ? 'departure' : ARRIVAL_PHASES_ON.includes(phase) ? 'arrival' : null
}

/** Runs the procedure from the flight (twice a second) and speaks the controller's calls. Renders nothing. */
export function DepartureDriver() {
  const applies = useApplies()
  const has = useProcedure((s) => s.proc !== null)
  const haveKind = useProcedure((s) => s.proc?.kind ?? null)
  const atc = useTelemetry().ground?.atc ?? ''
  const lastAtc = useRef('')
  // Before a runway is crossed on the taxi: the crew asks, the controller clears the crossing, the first officer checks it is clear.
  const crossing = useTelemetry().ground?.crossing ?? null
  const crossed = useRef(new Set<string>())
  const crossFlight = useRef(-1)
  const flightNow = useGameStore((s) => s.flightId)
  useEffect(() => {
    if (crossFlight.current !== flightNow) { crossFlight.current = flightNow; crossed.current.clear() }
    if (!crossing || crossing.distance > 170 || crossed.current.has(crossing.name)) return
    crossed.current.add(crossing.name)
    say('me', `Ground, request to cross runway ${crossing.name}.`)
    say('atc', `Cross runway ${crossing.name}. Report vacated.`)
    say('fo', `Cleared to cross runway ${crossing.name}. Runway is clear on both sides.`)
  }, [crossing, flightNow])

  // The procedure of a flight is kept through everything on the ground (a taxi off the route, an engine shut down, the line-up, the bridge going back): it is dropped
  // only with the flight, or when the aircraft is in the air, and it is started again whenever there is none while one applies (so that a procedure lost
  // by a reload of the game's code is picked up again rather than the old panel taking over for the rest of the flight).
  const flightId = useGameStore((s) => s.flightId)
  useEffect(() => {
    const st = useProcedure.getState()
    if (has && getTelemetry().ground?.phase === 'airborne') return void st.stop()
    if (applies && !has) st.start(applies)
    else if (has && applies && applies !== haveKind) {
      st.stop()
      st.start(applies)
    }
  }, [applies, has, haveKind, flightId])

  useEffect(() => {
    useProcedure.getState().stop()
  }, [flightId])

  // A gate departure begins outside, at the gate, with the ground crew at work: the view walks round the aircraft until the pilot sits in the cockpit.
  const introFor = useRef(-1)
  useEffect(() => {
    if (applies !== 'departure' || introFor.current === flightId) return
    if (getTelemetry().ground?.phase !== 'coldDark') return
    introFor.current = flightId
    useGameStore.getState().setCameraMode('free')
  }, [applies, flightId])

  useEffect(() => () => useProcedure.getState().stop(), [])

  useEffect(() => {
    if (!has) return
    let lastSim = getTelemetry().simTime
    const id = window.setInterval(() => {
      const t = getTelemetry()
      const dt = Math.max(0, Math.min(1, t.simTime - lastSim))
      lastSim = t.simTime
      const g = t.ground
      useProcedure.getState().tick({
        dt,
        services: g?.services ?? null,
        engineRunning: t.engineRunning,
        engineStart: t.engineStart,
        tug: g?.tug ?? null,
        parkingBrake: t.parkingBrake,
        phase: g?.phase ?? 'coldDark',
      })
    }, 500)
    return () => window.clearInterval(id)
  }, [has])

  // The ground controller's calls, said aloud (the text is on the panel as well).
  useEffect(() => {
    if (!has || !atc || atc === lastAtc.current) return
    if (lastAtc.current !== '') say('atc', atc.replace(/^[A-Z]{3,4}\s(Ground|Tower):\s*/, '$1, '))
    lastAtc.current = atc
  }, [atc, has])
  return null
}

/**
 * The talk of the whole flight on every airliner and heavy transport (the first officer, the second officer, the ground controller, and the cabin crew where
 * passengers are carried): said once a flight, from the line-up to the roll-out. The gate procedure talks the gate part of its own flights. Renders nothing.
 */
export function FlightCrewDriver() {
  const flightId = useGameStore((s) => s.flightId)
  const aircraft = useTelemetry().aircraftId
  const crewed = hasBoeingCockpit(aircraft) || hasHeavyCockpit(aircraft)
  const civil = hasBoeingCockpit(aircraft)
  useEffect(() => {
    useApproach.getState().reset()
    if (!crewed) return
    const crew = new FlightCrew()
    let lastSim = -1
    const id = window.setInterval(() => {
      const g = useGameStore.getState()
      const t = getTelemetry()
      // Not while paused or on the results screen (the clock does not run), and not in a crash.
      if (g.screen !== 'flight' || t.crashed || t.simTime === lastSim) return
      lastSim = t.simTime
      for (const line of crew.update({
        simTime: t.simTime,
        onGround: t.onGround,
        agl: t.heightAboveGround,
        altitude: t.altitude,
        verticalSpeed: t.verticalSpeed,
        groundSpeed: t.groundSpeed,
        throttle: t.throttle,
        engineRunning: t.engineRunning,
        passengers: civil && (t.loading?.pax ?? 0) > 0,
        gateFlight: t.ground !== null,
        onRunway: runwayLandedOn(t.position.x, t.position.z, t.headingDeg) !== null,
        approachRequested: useApproach.getState().requested,
      })) say(line.who, line.text)
    }, 500)
    return () => window.clearInterval(id)
  }, [crewed, civil, flightId])
  return null
}

/** The line at the top of the screen while the gate departure is seen from outside: where this is, how to sit in the cockpit and how to look round. */
export function GateIntro() {
  const proc = useProcedure((s) => (s.proc?.kind === 'departure' ? s.proc : null))
  const camera = useGameStore((s) => s.cameraMode)
  const flightId = useGameStore((s) => s.flightId)
  const seated = useRef(-1)
  const route = useGroundStore((s) => s.route)
  const airport = route ? getAirport(route.airportId).name : ''
  if (camera === 'cockpit') seated.current = flightId
  if (!proc || proc.step > 0 || seated.current === flightId) return null
  return (
    <div style={style.intro} role="status">
      <strong style={style.introTitle}>{airport ? `${airport}, cold and dark.` : 'Cold and dark at the gate.'} Press {keyName(keysFor('cameraCockpit')[0] ?? 'Digit2')} to sit in the cockpit.</strong>
      <span>Drag to walk around the aircraft. The ground crew is at work.</span>
    </div>
  )
}

/** What to do now, as a dialogue box: the step, the control to press and why. (The whole procedure is the thirty steps of the departure; only the current one is shown.) */
export function DeparturePanel() {
  const proc = useProcedure((s) => (s.enabled ? s.proc : null))
  useProcedure((s) => s.version)
  const notice = useProcedure((s) => s.notice)
  const mode = useProcedure((s) => s.labelMode)
  const muted = useCrewVoice((s) => s.muted)
  if (!proc) return null
  const cur = proc.current
  return (
    <aside className="departure" style={style.card} data-testid="departure" aria-label="Guided departure">
      <div style={style.top}>
        <span style={style.step}>{cur ? `Step ${cur.n} of ${proc.total}` : proc.kind === 'arrival' ? 'Arrival' : 'Departure'}</span>
        <span style={style.actions}>
          <button type="button" style={{ ...style.button, ...(muted ? style.buttonOn : null) }} aria-pressed={muted} title={muted ? 'Unmute the crew' : 'Mute the crew'} onClick={() => useCrewVoice.getState().setMuted(!muted)}>
            {muted ? 'Voices off' : 'Voices on'}
          </button>
        </span>
      </div>
      {cur ? (
        <>
          <small style={{ ...style.step, color: 'rgba(255,255,255,0.55)' }}>{proc.phaseName(cur.phase)}</small>
          <h3 style={style.title}>{cur.title}</h3>
          {mode !== 'advanced' && <p style={style.text}>{cur.text}</p>}
          {proc.progress !== null && <progress style={style.progress} value={proc.progress} max={1} aria-label="Progress" />}
        </>
      ) : (
        <>
          <h3 style={{ ...style.title, color: '#9be28f' }}>{proc.kind === 'arrival' ? 'Arrival procedure complete' : 'Departure procedure complete'}</h3>
          <p style={style.text}>{proc.kind === 'arrival' ? 'The aircraft is shut down at the gate.' : 'Taxi to the hold line, follow the yellow lights and stop short of the runway.'}</p>
        </>
      )}
      {notice && (
        <p style={notice.bad ? style.noticeBad : style.notice} role="status">
          {notice.text}
        </p>
      )}
    </aside>
  )
}

/** The crew's talk, as a caption over the bottom of the picture: who speaks, and what is said, exactly while it is said. */
export function CrewCaption() {
  const now = useCrewVoice((s) => s.now)
  if (!now) return null
  return (
    <div className="crew-caption" key={now.id} style={style.caption} role="status" aria-live="polite">
      <small style={{ ...style.captionWho, color: ROLE_COLOUR[now.who] }}>{ROLE_NAME[now.who]}</small>
      <span style={style.captionText}>{now.text}</span>
    </div>
  )
}

/** A small button that mutes the crew's voices (and unmutes them). The captions stay. */
export function CrewMuteButton() {
  const muted = useCrewVoice((s) => s.muted)
  const fighter = useGameStore((s) => isFighter(s.aircraftId))
  if (fighter) return null
  return (
    <button
      type="button"
      style={{ ...style.pill, ...(muted ? style.pillOff : null) }}
      aria-pressed={muted}
      title={muted ? 'Unmute the crew voices' : 'Mute the crew voices'}
      onClick={(e) => {
        useCrewVoice.getState().setMuted(!muted)
        e.currentTarget.blur()
      }}
    >
      <span style={style.pillIcon} aria-hidden="true">
        {muted ? '🔇' : '🔊'}
      </span>
      Crew voices {muted ? 'off' : 'on'}
    </button>
  )
}

/** Asks the tower for the approach: airborne near an airport, in an aircraft with a crew. The landing clearance and the landing calls are only made once it has been asked for. */
export function ApproachButton() {
  const t = useTelemetry()
  const requested = useApproach((s) => s.requested)
  const crewed = hasBoeingCockpit(t.aircraftId) || hasHeavyCockpit(t.aircraftId)
  if (!crewed || requested || t.onGround || t.crashed) return null
  const near = nearestAirport(t.position.x, t.position.z)
  if (near.distance > 25000) return null
  const name = near.airport.name
  return (
    <button
      type="button"
      style={{ ...style.pill, ...style.pillAccent }}
      title={`Ask ${name} for the approach`}
      onClick={(e) => {
        useApproach.getState().request()
        say('me', `${name} Tower, requesting the approach.`)
        say('atc', `${name} Tower, cleared for the approach. Report established on final.`)
        e.currentTarget.blur()
      }}
    >
      <span style={{ ...style.pillIcon, background: 'rgba(242,166,90,0.3)' }} aria-hidden="true">
        🛬
      </span>
      Request approach
    </button>
  )
}

/** The crew's buttons, together. */
export function CrewControls({ approach }: { approach: boolean }) {
  return (
    <div style={style.controls}>
      {approach && <ApproachButton />}
      <CrewMuteButton />
    </div>
  )
}

/** The layer the training labels are drawn on. */
export function ControlLabelLayer() {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    registerLabelLayer(ref.current)
    return () => registerLabelLayer(null)
  }, [])
  return <div className="cl-layer" style={style.layer} ref={ref} aria-hidden="true" />
}

/** The name and state of the control under the pointer (and, outside the guided departure, what a press did). */
export function HotspotTip() {
  const hover = useProcedure((s) => s.hover)
  const at = useProcedure((s) => s.hoverAt)
  const notice = useProcedure((s) => s.notice)
  const guided = useProcedure((s) => s.enabled && s.proc !== null)
  useProcedure((s) => s.version)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => tick((n) => n + 1), Math.max(0, notice.until - performance.now()) + 50)
    return () => window.clearTimeout(id)
  }, [notice])
  const lit = hover ? controlLit(hover) : null
  const showNotice = !guided && notice && notice.until > performance.now()
  return (
    <>
      {hover && (
        <div className="dp-tip" style={{ ...style.tip, ...(isEmergency(hover) ? style.tipEmergency : null), left: at.x + 14, top: at.y + 16 }} aria-hidden="true">
          <b>{HOTSPOT_LABEL[hover]}</b>
          {lit !== null && <span style={{ color: lit ? '#9be28f' : '#ff8a65' }}>{lit ? ' ON' : ' OFF'}</span>}
          {isEmergency(hover) && <span style={{ color: '#ff6a5e' }}> EMERGENCY</span>}
        </div>
      )}
      {showNotice && (
        <div className="dp-toast" style={style.toast} role="status">
          {notice.text}
        </div>
      )}
    </>
  )
}
