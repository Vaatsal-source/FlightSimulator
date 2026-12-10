import { useEffect, useId, useState, type FormEvent } from 'react'
import { AIRCRAFT_IDS, getAircraft, isFighter, type AircraftId } from '../config/aircraftCatalog'
import { useCareerStore } from '../career/careerStore'
import { RACE_AIRCRAFT } from '../game/races'
import { AuthDialog } from './AuthPanel'
import { getAirport } from '../config/airports'
import { getRunwayEnd } from '../game/airportGeometry'
import { multiplayerRunwayAhead } from '../game/spawns'
import { useGameStore } from '../state/gameStore'
import { useMultiplayerStore } from '../state/multiplayerStore'
import { AirportPicker } from './AirportPicker'
import { formatRunwayLength, shortAircraftName } from './format'
import './Multiplayer.css'

/** After this long still connecting, explain that the server may be waking up. */
const WAKE_HINT_MS = 4000

/** Multiplayer screen: pilot name, aircraft and airport, then join the one shared sky. */
export function MultiplayerLobby() {
  const status = useMultiplayerStore((s) => s.status)
  const errorMessage = useMultiplayerStore((s) => s.errorMessage)
  const playerName = useMultiplayerStore((s) => s.playerName)
  const setPlayerName = useMultiplayerStore((s) => s.setPlayerName)
  const joinSky = useMultiplayerStore((s) => s.joinSky)
  const clearError = useMultiplayerStore((s) => s.clearError)
  const aircraftId = useGameStore((s) => s.aircraftId)
  const selectAircraft = useGameStore((s) => s.selectAircraft)
  const airportId = useGameStore((s) => s.airportId)
  const runwayEnd = useGameStore((s) => s.runwayEnd)
  const goToMainMenu = useGameStore((s) => s.goToMultiplayerHub)
  const units = useGameStore((s) => s.settings.units)
  const uid = useId()
  const mode = useMultiplayerStore((s) => s.mode)
  const user = useCareerStore((s) => s.user)
  const selectAirport = useGameStore((s) => s.selectAirport)
  const [signIn, setSignIn] = useState(false)
  const needsAccount = mode !== 'free'
  const allowed = mode === 'dogfight' ? AIRCRAFT_IDS.filter(isFighter) : mode === 'race' ? RACE_AIRCRAFT.reno : AIRCRAFT_IDS

  // The race is flown at one field; the dogfight and free flight start where the pilot picks. A signed-in pilot flies under their account name.
  useEffect(() => {
    if (mode === 'race') selectAirport('central')
    if (!allowed.includes(aircraftId)) selectAircraft(allowed[0])
    if (user) setPlayerName(user.username.slice(0, 16))
  }, [mode, user]) // eslint-disable-line react-hooks/exhaustive-deps

  const length = getRunwayEnd(airportId, runwayEnd).runway.def.length
  const ahead = multiplayerRunwayAhead(length, aircraftId)
  const where = `runway ${runwayEnd} at ${getAirport(airportId).name}`
  const spawn =
    ahead === length / 2
      ? `Spawn: middle of ${where}`
      : `Spawn: ${where}, ${formatRunwayLength(ahead, units)} from its end (the ${shortAircraftName(getAircraft(aircraftId).name)} needs more than half)`

  const busy = status === 'connecting'
  // A free-tier server sleeps when idle and takes a while to wake: say so instead of looking stuck.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!busy) return
    const t = setTimeout(() => setSlow(true), WAKE_HINT_MS)
    return () => {
      clearTimeout(t)
      setSlow(false)
    }
  }, [busy])

  const join = () => (needsAccount && !user ? setSignIn(true) : joinSky(aircraftId))
  const onJoin = (e: FormEvent) => {
    e.preventDefault()
    join()
  }

  return (
    <div className="screen screen-scroll">
      <div className="mode-header">
        <h2>{mode === 'race' ? 'Multiplayer · Reno race' : mode === 'dogfight' ? 'Multiplayer · Dogfight' : 'Multiplayer'}</h2>
        <button type="button" className="btn" onClick={goToMainMenu}>
          Back
        </button>
      </div>

      <form className="panel mp-lobby" role="region" aria-label="Multiplayer" onSubmit={onJoin} noValidate>
        {mode === 'race' && <p className="mp-intro">The Reno air race: four pylons round Central, three laps, flown low. First through the last pylon wins the round. Your finish counts for your career.</p>}
        {mode === 'dogfight' && <p className="mp-intro">Fighter jets only. Hold J to fire the guns at whatever is on your nose. First to 10 kills wins the match.</p>}
        {mode === 'free' && <p className="mp-intro">
          One sky for everyone online. Your score is flying time times your multiplier: clean take-offs and soft
          landings raise it. Crash or touch another aircraft and it resets to zero. Hold Tab in flight to see
          everyone&apos;s score.
        </p>}
        <div className="mp-fields">
          <label className="field" htmlFor={`${uid}-name`}>
            <span className="field-label">Pilot name</span>
            <input
              id={`${uid}-name`}
              className="mp-input"
              value={playerName}
              maxLength={16}
              autoComplete="nickname"
              placeholder="Your call sign"
              disabled={busy || user !== null}
              onChange={(e) => {
                setPlayerName(e.target.value)
                clearError()
              }}
            />
          </label>
          <label className="field" htmlFor={`${uid}-aircraft`}>
            <span className="field-label">Aircraft</span>
            <select
              id={`${uid}-aircraft`}
              className="mp-input"
              value={aircraftId}
              disabled={busy}
              onChange={(e) => selectAircraft(e.target.value as AircraftId)}
            >
              {allowed.map((id) => (
                <option key={id} value={id}>
                  {getAircraft(id).name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </form>

      {mode !== 'race' && <AirportPicker />}

      <div className="panel mp-join-bar">
        <span className="mp-join-where">{spawn}</span>
        <button type="button" className="btn primary" disabled={busy} onClick={join}>
          {needsAccount && !user ? 'Sign in to join' : 'Join the sky'}
        </button>
        <p className="mp-status" role="status">
          {busy ? (slow ? 'Waking up the multiplayer server... this can take up to a minute.' : 'Connecting...') : ''}
        </p>
        {errorMessage && (
          <p className="mp-error" role="alert">
            {errorMessage}
          </p>
        )}
      </div>
      {signIn && <AuthDialog onClose={() => setSignIn(false)} />}
    </div>
  )
}
