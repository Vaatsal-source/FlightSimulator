import { useEffect, useId, useState, type FormEvent } from 'react'
import { AIRCRAFT_IDS, getAircraft, isFighter, type AircraftId } from '../config/aircraftCatalog'
import { useCareerStore } from '../career/careerStore'
import { afRankFor } from '../career/airforce'
import { AirForceBadge } from './AirForceBadge'
import { dominationMapForWorld, DOMINATION_MAPS, POINTS_TO_WIN, type DominationMapId } from '../game/domination'
import { STRIKE_DIFFICULTIES, STRIKE_LEVELS, STRIKE_MINUTES, TARGET_COUNT } from '../game/searchDestroy'
import { LENGTH_SETTINGS, RACE_AIRCRAFT, RACE_LENGTHS, clock, normaliseRaceSetup, onlineRacePlan } from '../game/races'
import { cleanName, KILL_LIMIT_CHOICES, RACE_ROOM_DIFFICULTIES } from '../net/protocol'
import { DIFFICULTIES, SQUAD_MAX, SQUAD_MIN } from '../net/soloDogfight'
import { WINGMEN_MAX } from '../net/botMatch'
import { DOGFIGHT_MAPS, mapForWorld, type DogfightMap } from '../game/dogfightMaps'
import { arenaOfAirport } from '../config/arenas'
import { AIRPORTS } from '../config/airports'
import { HAS_BASES, IS_MAIN_WORLD, WORLD_ID } from '../config/worldId'
import { lobbyMap, switchToMap } from '../state/pendingStart'
import { BATTLE_AIRPORTS, COUNTRY_AIRPORTS, RED_AIRPORTS, SNOW_AIRPORTS, DESERT_AIRPORTS } from '../config/arenas'
import { NAVAL_SHIPS } from '../config/carrier'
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

/** The order Domination's maps are offered in: the dogfight's maps first, then the two older ones. */
const DOMINATION_ORDER: readonly DominationMapId[] = ['desert', 'country', 'battlefield', 'snow', 'red', 'island']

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
  const goToHub = useGameStore((s) => s.goToMultiplayerHub)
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
  const killLimit = useMultiplayerStore((s) => s.killLimit)
  const setKillLimit = useMultiplayerStore((s) => s.setKillLimit)
  const teams = useMultiplayerStore((s) => s.teams)
  const domination = useMultiplayerStore((s) => s.domination) && mode === 'dogfight' && !solo
  const strike = useMultiplayerStore((s) => s.strike)
  const bots = useMultiplayerStore((s) => s.bots) && domination
  const botSetup = useMultiplayerStore((s) => s.botSetup)
  const setBotSetup = useMultiplayerStore((s) => s.setBotSetup)
  const setStrike = useMultiplayerStore((s) => s.setStrike)
  const team = useMultiplayerStore((s) => s.team)
  const setTeam = useMultiplayerStore((s) => s.setTeam)
  const setRoomPrivate = useMultiplayerStore((s) => s.setRoomPrivate)
  // Hosting (a code made for you) or joining (a code you type); a saved code starts as hosting.
  const roomHost = useMultiplayerStore((s) => s.roomHost)
  const setRoomHost = useMultiplayerStore((s) => s.setRoomHost)
  const gloc = useGameStore((s) => s.settings.gloc)
  const updateSettings = useGameStore((s) => s.updateSettings)
  const hostGloc = useMultiplayerStore((s) => s.hostGloc)
  const setHostGloc = useMultiplayerStore((s) => s.setHostGloc)
  const setRoom = useMultiplayerStore((s) => s.setRoom)
  const setRaceSetup = useMultiplayerStore((s) => s.setRaceSetup)
  // The setup this pilot would make: the room's mode, difficulty and length, and the runway picked below (the room creator's choice).
  const raceStart = { airportId: airportId, runwayEnd: runwayEnd }
  const timeLimit = (() => {
    if (mode !== 'race') return 0
    try {
      return onlineRacePlan({ ...raceSetup, mode: 'timed', ...raceStart }, aircraftId).job.race!.timeLimit ?? 0
    } catch {
      return 0
    }
  })()
  const [raceError, setRaceError] = useState<string | null>(null)
  const progress = useCareerStore((s) => s.progress)
  const afRank = afRankFor(progress.stats.airForcePoints)
  const needsAccount = mode !== 'free' && !solo && !bots
  // The picked map. It starts as the world this page is running (the city from the island's page); another one is only loaded
  // when the pilot starts or joins. Races are flown on the island only.
  const hasMaps = (mode === 'dogfight' && !domination) || mode === 'race'
  const mapList = mode === 'race' ? DOGFIGHT_MAPS.filter((m) => m.id === 'island') : DOGFIGHT_MAPS
  const [picked, setPicked] = useState(() => {
    // A race's map is the one its saved runway is on.
    const saved = mode === 'race' ? arenaOfAirport(raceSetup.airportId) : undefined
    return mapForWorld(saved ?? (IS_MAIN_WORLD ? lobbyMap.world : WORLD_ID))
  })
  const [pickedBases, setPickedBases] = useState(() => {
    // A page still running a map that is no longer offered starts on the desert.
    const here = IS_MAIN_WORLD ? undefined : dominationMapForWorld(WORLD_ID)
    return here && DOMINATION_ORDER.includes(here.id) ? here : DOMINATION_MAPS.find((m) => m.id === 'desert')!
  })
  const [awayStart, setAwayStart] = useState<string | null>(null)
  const map: DogfightMap | undefined = hasMaps ? mapList.find((m) => m.id === picked?.id) ?? mapList[0] : undefined
  // The world the pick needs: another one (or the same arena laid out differently) has to be loaded first.
  const target = domination ? { world: pickedBases.world, bases: pickedBases.withBases ?? false } : map ? { world: map.world, bases: false } : null
  const away = target !== null && (target.world !== WORLD_ID || target.bases !== HAS_BASES)
  const allowed = mode === 'dogfight' ? AIRCRAFT_IDS.filter((id) => isFighter(id) && (map?.allows?.(id) ?? true)) : mode === 'race' ? RACE_AIRCRAFT.reno : AIRCRAFT_IDS

  // The race is flown at one field; the dogfight and free flight start where the pilot picks. A signed-in pilot flies under their account name.
  useEffect(() => {
    // A race starts from the airport and runway of its setup (the last one this pilot made).
    if (mode === 'race') {
      const start = normaliseRaceSetup(raceSetup)
      if (start && AIRPORTS.some((a) => a.id === start.airportId)) selectAirport(start.airportId, start.runwayEnd)
    }
    if (!allowed.includes(aircraftId)) selectAircraft(allowed[0])
    // The pilot name is never typed: a signed-in pilot flies under their account name, a guest (free flight only) under a made-up one.
    if (user) setPlayerName(user.username.slice(0, 16))
    else if (!cleanName(playerName)) setPlayerName(`Pilot${Math.floor(100 + Math.random() * 900)}`)
  }, [mode, user, map?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const length = getRunwayEnd(airportId, runwayEnd).runway.def.length
  const ahead = multiplayerRunwayAhead(length, aircraftId)
  const where = `runway ${runwayEnd} at ${getAirport(airportId).name}`
  const base = domination ? pickedBases.airports.find((a) => a.id === pickedBases.bases[team].airportId) ?? (away ? null : getAirport(pickedBases.bases[team].airportId)) : null
  const spawn = base
    ? `Spawn: the ${team} team's base, ${base.name} (runway ${pickedBases.bases[team].runwayEnd}${base.class === 'carrier' ? ', by catapult' : ''})`
    : ahead === length / 2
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

  /** Start places on the picked map that the chosen aircraft can use (another map's are read from its own list: its world is not loaded). */
  const fields: readonly { id: string; name: string; class: (typeof AIRPORTS)[number]['class'] }[] = !away || !map
    ? AIRPORTS.filter((a) => a.class !== 'carrier' || WORLD_ID === 'naval')
    : map.id === 'desert'
      ? DESERT_AIRPORTS
      : map.id === 'country'
        ? COUNTRY_AIRPORTS
        : map.id === 'naval'
          ? NAVAL_SHIPS.map((c) => ({ id: c.id, name: c.name, class: 'carrier' as const }))
          : map.id === 'snow'
            ? SNOW_AIRPORTS
            : map.id === 'red'
              ? RED_AIRPORTS
              : map.id === 'battlefield'
                ? BATTLE_AIRPORTS
                : []
  const starts = fields.filter((a) => runwayNeeded(getAircraft(aircraftId), a.class) !== Infinity)
  const startId = away && map ? (starts.find((a) => a.id === awayStart)?.id ?? map.airportId) : airportId
  /** The field a race starts from: the picked map's, which may not be loaded yet. */
  const raceFieldName = (away && map ? starts.find((a) => a.id === startId)?.name : undefined) ?? getAirport(airportId).name
  const raceRunway = away && mode === 'race' ? getRunwayEnd(startId, '').designator : runwayEnd
  const chooseMap = (m: DogfightMap) => {
    setAwayStart(null)
    lobbyMap.world = m.world
    // The island's start is picked on its own map, so that one world is loaded at once.
    if (m.id === 'island' && (m.world !== WORLD_ID || HAS_BASES)) return switchToMap(m.world, { go: false, aircraftId, airportId: null })
    setPicked(m)
    // A race starts from the picked field: this world's is selected straight away.
    if (mode === 'race' && m.world === WORLD_ID && !HAS_BASES) selectAirport(m.airportId, getRunwayEnd(m.airportId, '').designator)
  }
  const join = () => {
    setRaceError(null)
    if (!solo && mode === 'race' && !(roomPrivate && !roomHost)) {
      // The race takes off from the runway chosen here, for everybody in the room: it must be an airport runway.
      const setup = normaliseRaceSetup({ ...raceSetup, ...raceStart, ...(away ? { airportId: startId, runwayEnd: raceRunway } : {}) })
      if (!setup) return setRaceError('A race starts from an airport runway: pick an airport, not a ship or a seaport.')
      setRaceSetup(setup)
    }
    if (!solo && needsAccount && !user) setSignIn(true)
    else if (away && target) switchToMap(target.world, { go: true, aircraftId, airportId: domination ? null : startId, bases: target.bases })
    else if (solo) startSolo(aircraftId)
    else joinSky(aircraftId)
  }
  const onJoin = (e: FormEvent) => {
    e.preventDefault()
    join()
  }

  return (
    <div className="screen screen-scroll theme-warm">
      <div className="mode-header">
        <h2>{mode === 'race' ? 'Multiplayer · Reno race' : mode === 'dogfight' ? (solo ? 'Dogfight · single player' : domination ? `${bots ? 'Single player' : 'Multiplayer'} · ${strike ? 'Search & Destroy' : 'Domination'} · ${pickedBases.name} map` : 'Multiplayer · Dogfight') : 'Multiplayer'}</h2>
        <button type="button" className="btn" onClick={() => goToHub(mode === 'dogfight' ? (solo ? 'dogfight' : domination ? (strike ? 'strike' : 'domination') : 'onlineMode') : mode === 'race' ? 'raceMode' : 'modes')}>
          Back
        </button>
      </div>

      <form className="panel mp-lobby" role="region" aria-label="Multiplayer" onSubmit={onJoin} noValidate>
        {mode === 'race' && <p className="mp-intro">The Reno air race: pylons round {raceFieldName}, flown through the height window shown on each (medium and hard have a floor as well as a ceiling). Everyone takes off from the same runway. The round ends when the top three are in. Your finish counts for your career. {raceSetup.mode === 'timed' ? `Timed: fly through every pylon before the clock runs out (${clock(timeLimit)} in this aircraft).` : 'Ranked: first through the last pylon wins the round, scored by finishing place against the other pilots.'}</p>}
        {mode === 'race' && (
          <>
            <p className="note"><strong>{raceSetup.mode === 'timed' ? 'Timed race' : 'Ranked race'}</strong> (chosen on the previous page)</p>
            {roomPrivate && !roomHost ? (
              <p className="note">You are joining a room by its code: its creator chose the difficulty, the length and the runway, and you will start from there.</p>
            ) : (
              <>
                <div className="career-tabs" role="group" aria-label="Difficulty">
                  <span className="field-label">Difficulty</span>
                  {RACE_ROOM_DIFFICULTIES.map((d) => (
                    <button key={d} type="button" className={`btn ${raceSetup.difficulty === d ? 'primary' : ''}`} aria-pressed={raceSetup.difficulty === d} disabled={busy} onClick={() => setRaceSetup({ ...raceSetup, difficulty: d })}>
                      {d === 'normal' ? 'Medium' : d[0].toUpperCase() + d.slice(1)}
                    </button>
                  ))}
                </div>
                <div className="career-tabs" role="group" aria-label="Race length">
                  <span className="field-label">Race length</span>
                  {RACE_LENGTHS.map((l) => (
                    <button key={l} type="button" className={`btn ${raceSetup.length === l ? 'primary' : ''}`} aria-pressed={raceSetup.length === l} disabled={busy} onClick={() => setRaceSetup({ ...raceSetup, length: l })}>
                      {LENGTH_SETTINGS[l].label}
                    </button>
                  ))}
                </div>
                <p className="note">{raceSetup.length === 'small' ? 'Pylons close together: a short sprint round the field.' : raceSetup.length === 'normal' ? 'The standard course round the field.' : 'Pylons spread wide across the map, two laps: a long race, with a longer clock.'} The race starts from {raceFieldName}, runway {raceRunway} (choose below).</p>
              </>
            )}
          </>
        )}
        {mode === 'dogfight' && solo && <p className="mp-intro">One AI fighter against you. Hold Left Shift for guns. Choose a duel (the first kill ends it) or Multi-Fight (new bandits keep coming until you are shot down); your result counts for your career.</p>}
        {domination && strike && (
          <p className="mp-intro">
            Search &amp; Destroy: pick a team and take off from your base. {TARGET_COUNT} targets are marked on the ground across the map (look for the tall beams, and on your map). Destroy them with your guns or a missile: the targets are the same for both teams, but each team has its own list, so a target the other team has hit is still yours to hit. The first team to destroy all {TARGET_COUNT} wins; when the time runs out, the team with the most hits wins. Fly out of the play zone and you have ten seconds to return before you are destroyed. After you die you come back with 15 seconds of protection.
          </p>
        )}
        {domination && !strike && (
          <p className="mp-intro">
            Domination: pick a team and take off from your base. One airbase at a time goes live, picked at random: hold its zone (huge, so you can hold it at full speed) with no pilot of the other team inside and it fills; when it is full it is yours for good, scores a point a second, and the next airbase goes live. The team with most airbases when all three are taken wins, or the first to {POINTS_TO_WIN} points. Fly out of the play zone and you have ten seconds to return before you are destroyed. After you die you come back with 15 seconds of protection.
          </p>
        )}
        {mode === 'dogfight' && (
          <div className="mp-intro af-chip" aria-label="Military rank">
            <AirForceBadge rank={afRank} size={44} />
            <span>
              Military rank: <strong>{afRank.name}</strong> · {progress.stats.airForcePoints.toLocaleString('en-US')} points. Kills, wins and sorties raise it.
            </span>
          </div>
        )}
        {mode === 'dogfight' && !solo && !domination && <p className="mp-intro">Fighter jets only. Left Shift for guns. Crashes count as one kill. Locks pause for everyone for 15 seconds after any respawn. {roomPrivate ? (roomHost ? (killLimit === 0 ? 'Your room has no kill limit: a running scoreboard.' : `${teams ? 'The first team to' : 'First to'} ${killLimit} kills wins the match (you decide below).`) : 'The pilot who created the room decides how many kills win the match.') : 'The public sky has no kill limit: the scoreboard just counts kills.'}</p>}
        {mode === 'free' && <p className="mp-intro">
          One sky for everyone online. Your score is flying time times your multiplier: clean take-offs and soft
          landings raise it. Crash or touch another aircraft and it resets to zero. Hold Tab in flight to see
          everyone&apos;s score.
        </p>}
        {domination && (
          <div className="dg-maps" role="radiogroup" aria-label="Domination map">
            {DOMINATION_ORDER.map((id) => DOMINATION_MAPS.find((m) => m.id === id)!).map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={pickedBases.id === m.id} className={`dg-map ${pickedBases.id === m.id ? 'on' : ''}`} disabled={busy} onClick={() => setPickedBases(m)}>
                <img src={`${import.meta.env.BASE_URL}${m.image}`} alt={`Top view of the ${m.name} map`} loading="lazy" />
                <strong>{m.name}</strong>
                <em>Map view: {m.area}</em>
                <span>{m.blurb}</span>
              </button>
            ))}
          </div>
        )}
        {hasMaps && (
          <div className="dg-maps" role="radiogroup" aria-label="Map">
            {mapList.map((m) => (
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
          {bots && (
            <>
              <div className="field" role="radiogroup" aria-label="Battle">
                <span className="field-label">Battle</span>
                <div className="mp-difficulty">
                  {([['duel', 'Duel'], ['squad', 'Squadron']] as const).map(([b, label]) => (
                    <button key={b} type="button" role="radio" aria-checked={botSetup.battle === b} className={`btn ${botSetup.battle === b ? 'primary' : ''}`} disabled={busy} onClick={() => setBotSetup({ ...botSetup, battle: b })}>
                      {label}
                    </button>
                  ))}
                </div>
                {botSetup.battle === 'squad' && (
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
                <span className="note">{botSetup.battle === 'duel' ? 'One bandit.' : `${squadSize} bandits.`} Whoever is shot down, you included, comes back at their base: the match is won on the {strike ? 'targets' : 'airbases'}.</span>
              </div>
              <div className="field" role="radiogroup" aria-label="Wingmen">
                <span className="field-label">Wingmen</span>
                <div className="mp-difficulty">
                  {Array.from({ length: WINGMEN_MAX + 1 }, (_, n) => (
                    <button key={n} type="button" role="radio" aria-checked={botSetup.wingmen === n} className={`btn ${botSetup.wingmen === n ? 'primary' : ''}`} disabled={busy} onClick={() => setBotSetup({ ...botSetup, wingmen: n })}>
                      {n === 0 ? 'Alone' : n}
                    </button>
                  ))}
                </div>
                <span className="note">{botSetup.wingmen === 0 ? 'You against the bandits.' : 'AI wingmen fly on your team and report by radio (text on screen).'}</span>
              </div>
            </>
          )}
          {(solo || bots) && (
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
              {solo && (soloMode === 'squad' || (difficulty === 'easy' && soloMode === 'multi')) && (
                <label className="mp-repair">
                  <input type="checkbox" checked={repairOnKill} disabled={busy} onChange={(e) => setRepairOnKill(e.target.checked)} />
                  Repair my aircraft fully after every kill
                </label>
              )}
              <span className="note">{difficulty === 'easy' ? 'A slow, poor shot with one missile and no flares. You take less damage.' : difficulty === 'normal' ? 'A fair opponent: some missiles, a few flares.' : 'A quick, accurate pilot with all its weapons. G-LOC is always on.'}</span>
            </div>
          )}
          {(solo || bots) && (
            <div className="field" role="group" aria-label="G-LOC">
              <span className="field-label">G-LOC</span>
              <label className="mp-repair">
                <input type="checkbox" checked={difficulty === 'hard' || gloc} disabled={busy || difficulty === 'hard'} onChange={(e) => updateSettings({ gloc: e.target.checked })} />
                G-LOC on
              </label>
              <span className="note">{difficulty === 'hard' ? 'Always on in Hard, for you and the AI.' : 'Hard turns can grey you out and black you out, and the AI too.'}</span>
            </div>
          )}
          {!solo && !bots && (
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
                  ? hasMaps ? 'Everyone in this mode on the same map flies in the same sky.' : 'Everyone in this mode flies in the same sky.'
                  : roomHost
                    ? 'Send this code to your friends. They choose "Or join an existing room" and type it in. Only pilots with the same code and the same map meet.'
                    : 'Type the code your friend gave you (4 to 8 letters or digits), then join the sky.'}
              </span>
            </div>
          )}
          {!solo && mode === 'dogfight' && teams && (
            <div className="field" role="radiogroup" aria-label="Your team">
              <span className="field-label">Your team</span>
              <div className="mp-difficulty">
                {(['red', 'blue'] as const).map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={team === t} className={`btn ${team === t ? 'primary' : ''}`} disabled={busy} onClick={() => setTeam(t)}>
                    {t === 'red' ? 'Red team' : 'Blue team'}
                  </button>
                ))}
              </div>
              <span className="note">{bots ? 'Your wingmen fly for this team, the bandits for the other.' : "Two teams: pilots on your team can't hurt or lock you, and your team's kills add up."}</span>
            </div>
          )}
          {domination && strike && (bots || !(roomPrivate && !roomHost)) && (
            <>
              <div className="field" role="group" aria-label="Match length">
                <span className="field-label">Match length</span>
                <div className="mp-difficulty">
                  {STRIKE_MINUTES.map((m) => (
                    <button key={m} type="button" className={`btn ${strike.minutes === m ? 'primary' : ''}`} aria-pressed={strike.minutes === m} disabled={busy} onClick={() => setStrike({ ...strike, minutes: m })}>
                      {m} min
                    </button>
                  ))}
                </div>
                <span className="note">If time runs out before one team has destroyed every target, the team with the most hits wins. {!bots && 'Pilots only meet if they pick the same map, length and toughness (or use the same private room code).'}</span>
              </div>
              <div className="field" role="group" aria-label="Target toughness">
                <span className="field-label">Target toughness</span>
                <div className="mp-difficulty">
                  {STRIKE_DIFFICULTIES.map((d) => (
                    <button key={d} type="button" className={`btn ${strike.difficulty === d ? 'primary' : ''}`} aria-pressed={strike.difficulty === d} disabled={busy} onClick={() => setStrike({ ...strike, difficulty: d })}>
                      {STRIKE_LEVELS[d].label}
                    </button>
                  ))}
                </div>
                <span className="note">
                  {STRIKE_LEVELS[strike.difficulty].blurb} A hit within {STRIKE_LEVELS[strike.difficulty].radius} m of the target counts. Winning pays {STRIKE_LEVELS[strike.difficulty].xpFactor}× the usual win XP, and every target your team destroys pays XP too.
                </span>
              </div>
            </>
          )}
          {!solo && mode === 'dogfight' && !domination && roomPrivate && roomHost && (
            <div className="field" role="group" aria-label="Kills to win">
              <span className="field-label">Kills to win</span>
              <div className="mp-difficulty">
                {KILL_LIMIT_CHOICES.map((n) => (
                  <button key={n} type="button" className={`btn ${killLimit === n ? 'primary' : ''}`} aria-pressed={killLimit === n} disabled={busy} onClick={() => setKillLimit(n)}>
                    {n === 0 ? 'No limit' : n}
                  </button>
                ))}
              </div>
              <span className="note">{killLimit === 0 ? 'The match never ends: the scoreboard counts everyone’s kills.' : `The first pilot to ${killLimit} kills wins the match, then the scores start again.`}</span>
            </div>
          )}
          {!solo && !bots && mode === 'dogfight' && roomPrivate && roomHost && (
            <label className="mp-repair">
              <input type="checkbox" checked={hostGloc} disabled={busy} onChange={(e) => setHostGloc(e.target.checked)} />
              G-LOC for everyone in my room (only the room owner can change it)
            </label>
          )}
          <div className="mp-aircraft-col">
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
          <div className="mp-join-field">
            <button type="button" className="btn primary" disabled={busy} onClick={join}>
              {solo ? 'Start the dogfight' : bots ? 'Start the match' : needsAccount && !user ? 'Sign in to join' : 'Join the sky'}
            </button>
            <span className="mp-join-where">{away && map ? `Spawn: ${starts.find((a) => a.id === startId)?.name ?? map.name}, ${map.name} map` : spawn}</span>
            <p className="mp-status" role="status">
              {busy ? (slow ? 'Waking up the multiplayer server... this can take up to a minute.' : 'Connecting...') : ''}
            </p>
            {(errorMessage ?? raceError) && (
              <p className="mp-error" role="alert">
                {errorMessage ?? raceError}
              </p>
            )}
          </div>
          </div>
        </div>
      </form>

      {!domination && (mode !== 'race' || !(roomPrivate && !roomHost)) && (map ? map.id === 'island' && !away : !solo || IS_MAIN_WORLD) && <AirportPicker />}
      {map && map.id !== 'island' && !(mode === 'race' && roomPrivate && !roomHost) && (
        <div className="panel mp-lobby">
          <div className="field" role="radiogroup" aria-label="Start">
            <span className="field-label">Start from</span>
            <div className="mp-difficulty">
              {starts.map((a) => (
                <button key={a.id} type="button" role="radio" aria-checked={startId === a.id} className={`btn ${startId === a.id ? 'primary' : ''}`} disabled={busy} onClick={() => (away ? setAwayStart(a.id) : selectAirport(a.id))}>
                  {a.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {signIn && <AuthDialog onClose={() => setSignIn(false)} />}
    </div>
  )
}
