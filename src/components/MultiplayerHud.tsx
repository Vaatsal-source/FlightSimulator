import { useEffect, useState } from 'react'
import { getAircraft } from '../config/aircraftCatalog'
import { getAirport } from '../config/airports'
import { AirportPicker } from './AirportPicker'
import { useGameStore } from '../state/gameStore'
import { currentDominationMap, sitesOf } from '../game/domination'
import { holdEject, runwayTakenByOther, sendRaceReady, useMultiplayerStore } from '../state/multiplayerStore'
import { clock, renoRace } from '../game/races'
import { formatTime } from './format'
import './Multiplayer.css'

const formatScore = (score: number) => Math.floor(score).toLocaleString('en-US')
const formatMultiplier = (m: number) => `x${m.toFixed(2).replace(/0$/, '')}`

/** Your own score, always on the HUD while online, plus the latest take-off or landing grade. */
export function ScoreChip() {
  const myId = useMultiplayerStore((s) => s.myId)
  const mine = useMultiplayerStore((s) => s.leaderboard.find((e) => e.id === s.myId))
  const status = useMultiplayerStore((s) => s.status)
  const grade = useMultiplayerStore((s) => s.lastGrade)
  // Re-render when the grade expires.
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!grade) return
    const t = setTimeout(() => setTick((n) => n + 1), Math.max(0, grade.until - performance.now()))
    return () => clearTimeout(t)
  }, [grade])
  const mode = useMultiplayerStore((s) => s.mode)
  if (!myId || mode !== 'free') return null
  const showGrade = grade && performance.now() < grade.until

  return (
    <section className="panel mp-panel mp-chip" aria-label="Your score" data-testid="mp-score">
      <div className="mp-chip-row">
        <span className="mp-chip-score">{formatScore(mine?.score ?? 0)}</span>
        <span className="mp-chip-mult">{formatMultiplier(mine?.multiplier ?? 1)}</span>
      </div>
      <div className="mp-chip-time">{formatTime(mine?.seconds ?? 0)} in the air</div>
      {showGrade && (
        <p className={`mp-grade ${grade.delta >= 0 ? 'good' : 'bad'}`} role="status">
          {grade.label} {grade.delta >= 0 ? '+' : ''}
          {grade.delta.toFixed(2)} → {formatMultiplier(grade.multiplier)}
        </p>
      )}
      {status === 'reconnecting' ? (
        <p className="mp-panel-warn" role="status">
          Reconnecting...
        </p>
      ) : (
        <p className="mp-panel-note">Hold Tab: scoreboard</p>
      )}
    </section>
  )
}

/** Everyone online, by score. Shown while Tab is held. */
export function Scoreboard() {
  const visible = useMultiplayerStore((s) => s.boardVisible)
  const roster = useMultiplayerStore((s) => s.roster)
  const entries = useMultiplayerStore((s) => s.leaderboard)
  const flashUntil = useMultiplayerStore((s) => s.resetFlashUntil)
  const myId = useMultiplayerStore((s) => s.myId)
  const room = useMultiplayerStore((s) => (s.roomPrivate ? s.room : ''))
  if (!visible || !myId) return null

  const now = performance.now()
  const rows = [...entries]
    .sort((a, b) => b.score - a.score)
    .map((e) => {
      const pilot = roster.find((p) => p.id === e.id)
      return {
        ...e,
        name: pilot?.name ?? '?',
        aircraft: pilot ? getAircraft(pilot.aircraftId).name : '',
        flashing: now < (flashUntil[e.id] ?? 0),
      }
    })

  return (
    <div className="mp-scoreboard-wrap">
      <section className="panel mp-scoreboard" aria-label="Scoreboard" data-testid="mp-scoreboard">
        <h2>
          {room ? `Room ${room}` : 'Online'} · {rows.length} {rows.length === 1 ? 'pilot' : 'pilots'}
        </h2>
        <table className="mp-board">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Pilot</th>
              <th scope="col">Aircraft</th>
              <th scope="col" className="num">
                Score
              </th>
              <th scope="col" className="num">
                Multiplier
              </th>
              <th scope="col" className="num">
                Flying time
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr
                // A new key on every reset restarts the flash animation.
                key={`${r.id}:${r.resets}`}
                className={[r.id === myId ? 'me' : '', r.flashing ? 'reset' : ''].join(' ').trim() || undefined}
                aria-current={r.id === myId ? 'true' : undefined}
              >
                <td className="rank">{i + 1}</td>
                <td className="mp-name">
                  {r.name}
                  {r.id === myId && <span className="mp-you"> (you)</span>}
                </td>
                <td className="mp-aircraft">{r.aircraft}</td>
                <td className="num">{formatScore(r.score)}</td>
                <td className="num">{formatMultiplier(r.multiplier)}</td>
                <td className="num">{formatTime(r.seconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mp-panel-note">
          Score = flying time × multiplier. Clean take-offs and soft landings raise the multiplier; a crash or a
          mid-air collision resets it all.
        </p>
      </section>
    </div>
  )
}

/** After a crash online: respawn on your runway instead of the results screen. */
export function CrashPanel() {
  const reason = useMultiplayerStore((s) => s.crashReason)
  const respawn = useMultiplayerStore((s) => s.respawn)
  const quitToMenu = useGameStore((s) => s.quitToMenu)
  const solo = useMultiplayerStore((s) => s.solo)
  const battleOver = useMultiplayerStore((s) => s.combat?.winner != null)
  const mode = useMultiplayerStore((s) => s.mode)
  const roster = useMultiplayerStore((s) => s.roster)
  const airportId = useGameStore((s) => s.airportId)
  const runwayEnd = useGameStore((s) => s.runwayEnd)
  const [choosing, setChoosing] = useState(false)
  const online = mode === 'dogfight' && !solo
  // Another pilot starts from the chosen runway: a respawn there is refused (the roster changes as pilots come and go).
  const taken = online && roster.length > 0 && runwayTakenByOther(airportId, runwayEnd)
  // In a single-player battle that has ended, the verdict panel takes over (BattleVerdict).
  if (!reason || (solo && battleOver)) return null
  const midAir = reason.startsWith('Mid-air collision')
  const ejected = reason.startsWith('Ejected')
  const destroyed = reason.startsWith('Your aircraft was destroyed')
  return (
    <div className="screen screen-center scrim" role="dialog" aria-modal="true" aria-label="Crashed">
      <div className="panel menu-panel mp-crash">
        <h2>{ejected ? 'You ejected' : destroyed ? 'Aircraft destroyed' : 'Crashed'}</h2>
        <p>{reason}</p>
        {!solo && (
          <p className="mp-intro">{online ? 'Locks pause for everyone for 15 seconds after any respawn.' : midAir ? 'Both pilots crashed and both scores were reset.' : 'Your score was reset.'}</p>
        )}
        {online && (
          <div className="mp-respawn-where">
            <span>
              Respawn at {getAirport(airportId).name}, runway {runwayEnd}
            </span>
            <button type="button" className="btn" aria-expanded={choosing} onClick={() => setChoosing((c) => !c)}>
              {choosing ? 'Done' : 'Choose where'}
            </button>
            {taken && <span className="mp-error" role="alert">Another pilot starts from that runway. Pick a different one (the airport can be the same).</span>}
            {choosing && (
              <div className="mp-respawn-picker">
                <AirportPicker />
              </div>
            )}
          </div>
        )}
        <div className="menu-buttons">
          <button type="button" className="btn primary" autoFocus disabled={taken} onClick={respawn}>
            Respawn
          </button>
          <button type="button" className="btn danger" onClick={quitToMenu}>
            Leave
          </button>
        </div>
      </div>
    </div>
  )
}

/** The connection died mid-flight: carry on alone or go back to the menu. */
export function ConnectionLostPanel() {
  const message = useMultiplayerStore((s) => s.errorMessage)
  const continueSolo = useMultiplayerStore((s) => s.continueSolo)
  const quitToMenu = useGameStore((s) => s.quitToMenu)
  return (
    <div className="screen screen-center scrim" role="dialog" aria-modal="true" aria-label="Connection lost">
      <div className="panel menu-panel mp-crash">
        <h2>Connection lost</h2>
        <p>{message ?? 'Lost the connection to the multiplayer server.'}</p>
        <div className="menu-buttons">
          <button type="button" className="btn primary" autoFocus onClick={continueSolo}>
            Fly solo
          </button>
          <button type="button" className="btn" onClick={quitToMenu}>
            Main Menu
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * The multiplayer overlays on the flight: the Tab scoreboard and the crash or
 * connection-lost dialogs. (Your own score chip lives in the HUD, see Hud.tsx.)
 */
/** Race standings or the dogfight's health and kills, instead of the free-flight score. */
export function ModeHud() {
  const mode = useMultiplayerStore((s) => s.mode)
  const myId = useMultiplayerStore((s) => s.myId)
  const roster = useMultiplayerStore((s) => s.roster)
  const race = useMultiplayerStore((s) => s.race)
  const raceSetup = useMultiplayerStore((s) => s.raceSetup)
  const aircraftId = useGameStore((s) => s.aircraftId)
  const combat = useMultiplayerStore((s) => s.combat)
  const lastHit = useMultiplayerStore((s) => s.lastHit)
  const view = useMultiplayerStore((s) => s.soloView)
  const notice = useMultiplayerStore((s) => s.notice)
  const solo = useMultiplayerStore((s) => s.solo)
  const ejecting = useMultiplayerStore((s) => s.ejecting)
  const myTeam = useMultiplayerStore((s) => s.team)
  // Search and Destroy: targets this team has destroyed, and a message for a moment after each new one.
  const mineDone = combat?.strike?.done[myTeam].length ?? 0
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    if (mineDone === 0) return
    setFlash(true)
    const t = setTimeout(() => setFlash(false), 2500)
    return () => clearTimeout(t)
  }, [mineDone])
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!lastHit) return
    const t = setTimeout(() => setTick((n) => n + 1), Math.max(0, lastHit.until - performance.now()))
    return () => clearTimeout(t)
  }, [lastHit])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setTick((n) => n + 1), Math.max(0, notice.until - performance.now()))
    return () => clearTimeout(t)
  }, [notice])
  if (!myId || mode === 'free') return null
  const name = (id: string) => roster.find((p) => p.id === id)?.name ?? '?'

  if (mode === 'race') {
    const rows = [...(race?.entries ?? [])].sort((a, b) => (a.place ?? 99) - (b.place ?? 99) || b.gate - a.gate)
    const setup = race?.setup ?? raceSetup
    const timed = setup.mode === 'timed'
    const me = rows.find((r) => r.id === myId)
    // Timed rooms: the clock of this pilot's aircraft, counting down from their lift-off.
    const limit = timed ? (renoRace(aircraftId, 'central', 3, undefined, false, { mode: 'timed', difficulty: setup.difficulty }).race!.timeLimit ?? 0) : 0
    const left = me?.elapsedMs == null ? limit : Math.max(0, limit - me.elapsedMs / 1000)
    return (
      <section className="panel mp-panel mp-chip" aria-label="Race standings">
        <div className="mp-chip-row">
          <strong>
            Reno race · {timed ? 'Timed' : 'Ranked'} · {setup.difficulty}
          </strong>
          <span className="mp-chip-mult">round {race?.round ?? 1}</span>
        </div>
        {race?.phase === 'waiting' && (
          <div className="mp-wait">
            <p className="mp-panel-note">
              Waiting for every pilot to be ready: {rows.filter((r) => r.ready).length} of {rows.length} ready. The race starts when all of them are.
            </p>
            <button type="button" className={`btn ${me?.ready ? '' : 'primary'}`} onClick={() => sendRaceReady(!me?.ready)}>
              {me?.ready ? 'Not ready' : 'Ready'}
            </button>
          </div>
        )}
        {race?.phase === 'countdown' && <p className="mp-panel-note mp-countdown">Race starts in {Math.max(1, Math.ceil((race.countdownMs ?? 0) / 1000))}…</p>}
        {race?.phase === 'racing' && me?.sitOut && <p className="mp-panel-note">A race is under way: you fly in the next round.</p>}
        {race?.phase === 'racing' && me && !me.sitOut && !me.place && !me.failed && (
          <p className="mp-panel-note">
            Next: pylon {(me.gate % 4) + 1} of 4, lap {Math.min(3, Math.floor(me.gate / 4) + 1)} of 3. Look for the tall yellow column.
          </p>
        )}
        {timed && race?.phase === 'racing' && me && !me.sitOut && !me.place && !me.failed && <p className="mp-panel-note">Time left {clock(left)}</p>}
        {timed && me?.failed && <p className="mp-panel-note">Out of time. The next round starts soon.</p>}
        <ol className="mp-mini">
          {rows.map((r) => (
            <li key={r.id} className={r.id === myId ? 'me' : undefined}>
              {name(r.id)} {r.sitOut ? '· next round' : race?.phase !== 'racing' ? (r.ready ? '· ready' : '· not ready') : r.failed ? '· out of time' : r.place ? r.timeMs === null ? `· P${r.place} (race over)` : `· P${r.place} ${(Math.round(r.timeMs / 100) / 10).toFixed(1)} s` : `· gate ${r.gate}/${race?.gates ?? 0}`}
            </li>
          ))}
        </ol>
        <p className="mp-panel-note">Fly the four pylons low, three laps.{timed ? ' Finish before the clock runs out.' : ' Come first to win the round.'}</p>
      </section>
    )
  }

  const mine = combat?.entries.find((e) => e.id === myId)
  const teamOf = (id: string) => roster.find((p) => p.id === id)?.team
  const rows = [...(combat?.entries ?? [])].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
  const shown = lastHit && performance.now() < lastHit.until ? lastHit.text : null
  const said = notice && performance.now() < notice.until ? notice.text : null
  const integrity = Math.round(mine?.health ?? 100)
  const critical = integrity <= 25
  return (
    <section className="panel mp-panel mp-chip" aria-label="Dogfight">
      <div className="mp-chip-row">
        <strong>Dogfight</strong>
        <span className="mp-chip-mult">{combat?.target === 0 ? (solo ? 'Multi-Fight' : 'no kill limit') : combat?.target === 1 ? 'first kill wins' : solo ? `squadron of ${combat?.target}` : `first to ${combat?.target ?? 10}`}</span>
      </div>
      <div className={`mp-integrity ${critical ? 'critical' : ''}`}>
        <span>Aircraft integrity</span>
        <strong>{integrity}%</strong>
      </div>
      <div className="mp-health" role="progressbar" aria-label="Aircraft integrity" aria-valuenow={integrity} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${integrity}%` }} />
      </div>
      {critical && integrity > 0 && <p className="mp-grade bad">{solo ? 'Critical: hold Backspace to eject' : 'Critical: break off and use your flares'}</p>}
      {view && (
        <>
          <div className="mp-ammo">
            <span title="Missiles (U)">Missiles {view.missiles_left}/4</span>
            <span title="Flares (O): as many as you like until they run out, then a reload">Flares {view.flares_left}/15{view.flares_left === 0 && view.flareWait > 0 ? ` · reload ${Math.ceil(view.flareWait)} s` : ''}</span>
            {solo && <span title="Score">Score {view.score}</span>}
          </div>
          <p className={`mp-lock ${view.lock >= 1 ? 'locked' : view.lock > 0 ? 'tracking' : ''}`}>
            {view.lock >= 1 ? 'Locked' : view.lock > 0 ? 'Locking…' : 'No lock'}
            {view.missiles_left <= 0 ? ' · Empty' : view.missileWait > 0 ? ` · Cooldown ${Math.ceil(view.missileWait)} s` : ' · Ready'}
          </p>
          {view.inbound && <p className="mp-warn flash">MISSILE INBOUND: flares (O)</p>}
        </>
      )}
      {combat?.strike && (
        <div className="mp-domination" aria-label="Search and Destroy">
          <p className="mp-team-score">
            <span className="mp-team red">Red {combat.strike.done.red.length}</span> / {combat.strike.total} <span className="mp-team blue">Blue {combat.strike.done.blue.length}</span>
          </p>
          <p className="mp-panel-note">
            Time left {Math.floor(combat.strike.remainingS / 60)}:{String(combat.strike.remainingS % 60).padStart(2, '0')} · {combat.strike.difficulty} targets · your team: {mineDone}/{combat.strike.total}
          </p>
          {flash && <p className="mp-grade good">Target destroyed: {mineDone} of {combat.strike.total}</p>}
        </div>
      )}
      {combat?.domination && (
        <div className="mp-domination" aria-label="Domination">
          <p className="mp-team-score">
            <span className="mp-team red">Red {combat.domination.points.red}</span> / {combat.domination.target} <span className="mp-team blue">Blue {combat.domination.points.blue}</span>
          </p>
          <ul className="mp-sites">
            {sitesOf(currentDominationMap()).map((site) => {
              const st = combat.domination!.sites.find((s) => s.id === site.id)
              const who = st?.contested ? 'contested' : (st?.owner ?? 'none')
              return (
                <li key={site.id} className={`mp-site ${who}${st?.active ? ' live' : ''}${st && !st.active && !st.locked ? ' waiting' : ''}`}>
                  <span>{site.name}</span>
                  <span className="mp-site-bars" aria-hidden="true">
                    <i className="red" style={{ width: `${Math.round((st?.red ?? 0) * 50)}%` }} />
                    <i className="blue" style={{ width: `${Math.round((st?.blue ?? 0) * 50)}%` }} />
                  </span>
                  <span>{st?.locked ? `held by ${st.owner}` : st?.active ? (who === 'none' ? 'LIVE: take it' : who === 'contested' ? 'contested' : who) : 'next'}</span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {combat?.teamKills && !combat.domination && !combat.strike && (
        <p className="mp-team-score">
          <span className="mp-team red">Red {combat.teamKills.red}</span> : <span className="mp-team blue">{combat.teamKills.blue} Blue</span>
        </p>
      )}
      <ol className="mp-mini">
        {rows.map((r) => (
          <li key={r.id} className={r.id === myId ? 'me' : undefined}>
            {teamOf(r.id) && <span className={`mp-team ${teamOf(r.id)}`}>{teamOf(r.id) === 'red' ? 'Red' : 'Blue'}</span>} {name(r.id)} · {r.kills} kills · {r.deaths} deaths
          </li>
        ))}
      </ol>
      {combat?.winner && (
        <p className="mp-grade good">
          {combat.target === 0
            ? `Battle over: ${mine?.kills ?? 0} bandit${mine?.kills === 1 ? '' : 's'} destroyed${view && solo ? `. Your final score: ${view.score}` : ''}`
            : solo && combat.target > 1
              ? combat.winner === myId
                ? `Squadron destroyed: all ${combat.target} bandits down${view ? `. Your final score: ${view.score}` : ''}`
                : `You were shot down after destroying ${mine?.kills ?? 0} of ${combat.target} bandits${view ? `. Your final score: ${view.score}` : ''}`
              : combat.strike && !combat.winnerTeam
                ? 'Time is up: a draw'
                : combat.winnerTeam
                ? `${combat.winnerTeam === 'red' ? 'Red' : 'Blue'} team wins the match`
                : `${name(combat.winner)} wins the match${view && solo ? `. Your final score: ${view.score}` : ''}`}
        </p>
      )}
      {shown && <p className="mp-grade">{shown}</p>}
      {said && <p className="mp-grade bad">{said}</p>}
      <p className="mp-panel-note">Left Shift guns · U missile · O flares{solo ? ' · hold Backspace to eject' : ''}</p>
      {solo && (
        <button
          type="button"
          className={`btn danger mp-eject ${ejecting ? 'holding' : ''}`}
          onPointerDown={() => holdEject(true)}
          onPointerUp={() => holdEject(false)}
          onPointerLeave={() => holdEject(false)}
        >
          {ejecting ? 'Ejecting…' : 'Eject (hold)'}
        </button>
      )}
    </section>
  )
}

/** The wingmen's radio, as dialogue boxes (no voice). */
function Comms() {
  const comms = useMultiplayerStore((s) => s.comms)
  if (!comms.length) return null
  return (
    <div className="comms" role="log" aria-label="Wingman radio">
      {comms.map((c) => (
        <p key={c.id} className="comms-line">
          <strong>{c.from}</strong>
          {c.text}
        </p>
      ))}
    </div>
  )
}

export function MultiplayerHud() {
  const connectionLost = useMultiplayerStore((s) => s.connectionLost)
  if (connectionLost) return <ConnectionLostPanel />
  return (
    <>
      <ModeHud />
      <Scoreboard />
      <CrashPanel />
      <Comms />
    </>
  )
}
