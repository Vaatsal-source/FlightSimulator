import { useEffect, useId, useState, type FormEvent } from 'react'
import { AIRCRAFT_IDS, getAircraft, isFighter, type AircraftId } from '../config/aircraftCatalog'
import { useCareerStore } from '../career/careerStore'
import { afRankFor } from '../career/airforce'
import { AirForceBadge } from './AirForceBadge'
import { RACE_AIRCRAFT, clock, renoRace } from '../game/races'
import { RACE_ROOM_DIFFICULTIES, RACE_ROOM_MODES } from '../net/protocol'
import { DIFFICULTIES, SQUAD_MAX, SQUAD_MIN } from '../net/soloDogfight'
import { DOGFIGHT_MAPS, mapForWorld, type DogfightMap } from '../game/dogfightMaps'
import { AIRPORTS } from '../config/airports'
import { IS_MAIN_WORLD, WORLD_ID } from '../config/worldId'
import { switchWorld } from '../state/worldSwitch'
import { runwayNeeded } from '../config/aircraftCatalog'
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
/** A fresh private-room code: six letters and digits, without the look-alikes. */
function newRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
}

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
  const solo = useMultiplayerStore((s) => s.solo)
  const difficulty = useMultiplayerStore((s) => s.difficulty)
  const setDifficulty = useMultiplayerStore((s) => s.setDifficulty)
  const soloMode = useMultiplayerStore((s) => s.soloMode)
  const setSoloMode = useMultiplayerStore((s) => s.setSoloMode)
  const repairOnKill = useMultiplayerStore((s) => s.repairOnKill)
  const squadSize = useMultiplayerStore((s) => s.squadSize)
  const setSquadSize = useMultiplayerStore((s) => s.setSquadSize)
  const setRepairOnKill = useMultiplayerStore((s) => s.setRepairOnKill)
  const startSolo = useMultiplayerStore((s) => s.startSoloDogfight)
  const raceSetup = useMultiplayerStore((s) => s.raceSetup)
  const room = useMultiplayerStore((s) => s.room)
  const roomPrivate = useMultiplayerStore((s) => s.roomPrivate)
  const setRoomPrivate = useMultiplayerStore((s) => s.setRoomPrivate)
  // Hosting (a code made for you) or joining (a code you type); a saved code starts as hosting.
  const [roomHost, setRoomHost] = useState(true)
  const setRoom = useMultiplayerStore((s) => s.setRoom)
  const setRaceSetup = useMultiplayerStore((s) => s.setRaceSetup)
  // The online race is flown on the main island only: the other maps have no Central airfield.
  const timeLimit = mode === 'race' ? (renoRace(aircraftId, 'central', 3, undefined, false, { mode: 'timed', difficulty: raceSetup.difficulty }).race!.timeLimit ?? 0) : 0
  const progress = useCareerStore((s) => s.progress)
  const afRank = afRankFor(progress.stats.airForcePoints)
  const needsAccount = mode !== 'free' && !solo
  // The map is the world this page is running.
  const map: DogfightMap | undefined = solo ? mapForWorld(WORLD_ID) : undefined
  const allowed = mode === 'dogfight' ? AIRCRAFT_IDS.filter((id) => isFighter(id) && (map?.allows?.(id) ?? true)) : mode === 'race' ? RACE_AIRCRAFT.reno : AIRCRAFT_IDS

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

  /** Another map is another world: the page reloads into it (and comes back to this lobby). The same world just moves the start. */
  const chooseMap = (m: DogfightMap) => {
    if (m.world !== WORLD_ID) return switchWorld(m.world, 'dogfight')
  }
  /** Start places in this world that the chosen aircraft can use. */
  const starts = AIRPORTS.filter((a) => runwayNeeded(getAircraft(aircraftId), a.class) !== Infinity && (a.class !== 'carrier' || WORLD_ID === 'naval'))
  const join = () => (solo ? startSolo(aircraftId) : needsAccount && !user ? setSignIn(true) : joinSky(aircraftId))
  const onJoin = (e: FormEvent) => {
    e.preventDefault()
    join()
  }

  return (
    <div className="screen screen-scroll">
      <div className="mode-header">
        <h2>{mode === 'race' ? 'Multiplayer · Reno race' : mode === 'dogfight' ? (solo ? 'Dogfight · single player' : 'Multiplayer · Dogfight') : 'Multiplayer'}</h2>
        <button type="button" className="btn" onClick={goToMainMenu}>
          Back
        </button>
      </div>

      <form className="panel mp-lobby" role="region" aria-label="Multiplayer" onSubmit={onJoin} noValidate>
        {mode === 'race' && <p className="mp-intro">The Reno air race: four pylons round Central, three laps, flown low. Your finish counts for your career. {raceSetup.mode === 'timed' ? `Timed: fly through every pylon before the clock runs out (${clock(timeLimit)} in this aircraft).` : 'Ranked: first through the last pylon wins the round, scored by finishing place against the other pilots.'}</p>}
        {mode === 'race' && (
          <>
            <div className="career-tabs" role="group" aria-label="Race mode">
              {RACE_ROOM_MODES.map((m) => (
                <button key={m} type="button" className={`btn ${raceSetup.mode === m ? 'primary' : ''}`} aria-pressed={raceSetup.mode === m} disabled={busy} onClick={() => setRaceSetup({ ...raceSetup, mode: m })}>
                  {m === 'timed' ? 'Timed' : 'Ranked'}
                </button>
              ))}
            </div>
            <div className="career-tabs" role="group" aria-label="Difficulty">
              {RACE_ROOM_DIFFICULTIES.map((d) => (
                <button key={d} type="button" className={`btn ${raceSetup.difficulty === d ? 'primary' : ''}`} aria-pressed={raceSetup.difficulty === d} disabled={busy} onClick={() => setRaceSetup({ ...raceSetup, difficulty: d })}>
                  {d[0].toUpperCase() + d.slice(1)}
                </button>
              ))}
            </div>
          </>
        )}
        {mode === 'dogfight' && solo && <p className="mp-intro">One AI fighter against you. Take off, find it and hold J to fire the guns when it is on your nose. It shoots back. Choose a duel (the first kill ends it) or Multi-Fight (new bandits keep coming until you are shot down); your result counts for your career.</p>}
        {mode === 'dogfight' && (
          <div className="mp-intro af-chip" aria-label="Military rank">
            <AirForceBadge rank={afRank} size={44} />
            <span>
              Military rank: <strong>{afRank.name}</strong> · {progress.stats.airForcePoints.toLocaleString('en-US')} points. Kills, wins and sorties raise it.
            </span>
          </div>
        )}
        {mode === 'dogfight' && !solo && <p className="mp-intro">Fighter jets only. Hold J to fire the guns at whatever is on your nose. First to 10 kills wins the match.</p>}
        {mode === 'free' && <p className="mp-intro">
          One sky for everyone online. Your score is flying time times your multiplier: clean take-offs and soft
          landings raise it. Crash or touch another aircraft and it resets to zero. Hold Tab in flight to see
          everyone&apos;s score.
        </p>}
        {solo && (
          <div className="dg-maps" role="radiogroup" aria-label="Map">
            {DOGFIGHT_MAPS.map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={map?.id === m.id} className={`dg-map ${map?.id === m.id ? 'on' : ''}`} disabled={busy} onClick={() => chooseMap(m)}>
                <img src={`${import.meta.env.BASE_URL}${m.image}`} alt={`Map of ${m.name}`} loading="lazy" />
                <strong>{m.name}</strong>
                <em>Map view: {m.area}</em>
                <span>{m.blurb}</span>
              </button>
            ))}
          </div>
        )}
        <div className="mp-fields solo-fields">
          {solo && (
            <div className="field" role="radiogroup" aria-label="Battle">
              <span className="field-label">Battle</span>
              <div className="mp-difficulty">
                {([['duel', 'Duel'], ['multi', 'Multi-Fight'], ['squad', 'Squadron']] as const).map(([m, label]) => (
                  <button key={m} type="button" role="radio" aria-checked={soloMode === m} className={`btn ${soloMode === m ? 'primary' : ''}`} disabled={busy} onClick={() => setSoloMode(m)}>
                    {label}
                  </button>
                ))}
              </div>
              {soloMode === 'squad' && (
                <div className="mp-squad" role="group" aria-label="Number of bandits">
                  <span className="field-label">Bandits at once</span>
                  <div className="mp-difficulty">
                    {Array.from({ length: SQUAD_MAX - SQUAD_MIN + 1 }, (_, i) => SQUAD_MIN + i).map((n) => (
                      <button key={n} type="button" className={`btn ${squadSize === n ? 'primary' : ''}`} aria-pressed={squadSize === n} disabled={busy} onClick={() => setSquadSize(n)}>
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <span className="note">
                {soloMode === 'duel'
                  ? 'One bandit. The battle ends at the first kill, yours or its.'
                  : soloMode === 'multi'
                    ? 'A new bandit takes the place of each one you shoot down, and the battle goes on until you are shot down.'
                    : `${squadSize} bandits attack at once. You win by shooting down all of them; you lose if you are shot down first.`}
              </span>
            </div>
          )}
          {solo && (
            <div className="field" role="radiogroup" aria-label="Difficulty">
              <span className="field-label">Difficulty</span>
              <div className="mp-difficulty">
                {DIFFICULTIES.map((d) => (
                  <button key={d} type="button" role="radio" aria-checked={difficulty === d} className={`btn ${difficulty === d ? 'primary' : ''}`} disabled={busy} onClick={() => setDifficulty(d)}>
                    {d === 'easy' ? 'Easy' : d === 'normal' ? 'Normal' : 'Hard'}
                  </button>
                ))}
              </div>
              {/* A duel ends at the first kill, so there is nothing to repair after one. Multi-Fight offers the repair on easy only; a squadron offers it on every difficulty. */}
              {(soloMode === 'squad' || (difficulty === 'easy' && soloMode === 'multi')) && (
                <label className="mp-repair">
                  <input type="checkbox" checked={repairOnKill} disabled={busy} onChange={(e) => setRepairOnKill(e.target.checked)} />
                  Repair my aircraft fully after every kill
                </label>
              )}
              <span className="note">{difficulty === 'easy' ? 'A slow, poor shot with one missile and no flares. You take less damage.' : difficulty === 'normal' ? 'A fair opponent: some missiles, a few flares.' : 'A quick, accurate pilot with all its weapons.'}</span>
            </div>
          )}
          {!solo && (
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
          )}
          {!solo && (
            <div className="field" role="group" aria-label="Room">
              <span className="field-label">Room</span>
              <div className="mp-difficulty">
                <button type="button" className={`btn ${!roomPrivate ? 'primary' : ''}`} aria-pressed={!roomPrivate} disabled={busy} onClick={() => { setRoomPrivate(false); clearError() }}>
                  Public room
                </button>
                <button type="button" className={`btn ${roomPrivate && roomHost ? 'primary' : ''}`} aria-pressed={roomPrivate && roomHost} disabled={busy} onClick={() => { setRoomHost(true); setRoomPrivate(true); setRoom(newRoomCode()); clearError() }}>
                  Create a room
                </button>
                <button type="button" className={`btn ${roomPrivate && !roomHost ? 'primary' : ''}`} aria-pressed={roomPrivate && !roomHost} disabled={busy} onClick={() => { setRoomHost(false); setRoomPrivate(true); setRoom(''); clearError() }}>
                  Or join an existing room
                </button>
              </div>
              {roomPrivate && (
                <div className="mp-room">
                  <input className="mp-input" aria-label="Room code" placeholder={roomHost ? 'Code' : 'Enter code'} value={room} maxLength={8} readOnly={roomHost} autoFocus={!roomHost} disabled={busy} onChange={(e) => { setRoom(e.target.value); clearError() }} />
                  {roomHost && (
                    <button type="button" className="btn" disabled={busy} onClick={() => setRoom(newRoomCode())}>
                      New code
                    </button>
                  )}
                </div>
              )}
              <span className="note">
                {!roomPrivate
                  ? 'Everyone in this mode flies in the same sky.'
                  : roomHost
                    ? 'Send this code to your friends. They choose "Or join an existing room" and type it in. Only pilots with the same code meet.'
                    : 'Type the code your friend gave you (4 to 8 letters or digits), then join the sky.'}
              </span>
            </div>
          )}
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

      {mode !== 'race' && (!solo || IS_MAIN_WORLD) && <AirportPicker />}
      {solo && !IS_MAIN_WORLD && (
        <div className="panel mp-lobby">
          <div className="field" role="radiogroup" aria-label="Start">
            <span className="field-label">Start from</span>
            <div className="mp-difficulty">
              {starts.map((a) => (
                <button key={a.id} type="button" role="radio" aria-checked={airportId === a.id} className={`btn ${airportId === a.id ? 'primary' : ''}`} disabled={busy} onClick={() => selectAirport(a.id)}>
                  {a.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="panel mp-join-bar">
        <span className="mp-join-where">{spawn}</span>
        <button type="button" className="btn primary" disabled={busy} onClick={join}>
          {solo ? 'Start the dogfight' : needsAccount && !user ? 'Sign in to join' : 'Join the sky'}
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
