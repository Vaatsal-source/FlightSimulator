import { useState } from 'react'
import { useCareerStore } from '../career/careerStore'
import { DEFAULT_STRIKE } from '../game/searchDestroy'
import { useGameStore } from '../state/gameStore'
import { useMultiplayerStore } from '../state/multiplayerStore'
import { AuthChip, AuthDialog } from './AuthPanel'
import { DogfightLeaderboard } from './Social'

interface Choice {
  id: 'free' | 'race' | 'dogfight' | 'domination' | 'strike'
  title: string
  blurb: string
  ready: boolean
}

const CHOICES: Choice[] = [
  { id: 'free', title: 'Free Flight', blurb: 'Share the sky with other pilots: fly together, see each other, and score by flying well. Fly in the public sky, or create a private room and share its code with friends.', ready: true },
  { id: 'race', title: 'Air / Rally Races', blurb: 'The Reno pylon race against other pilots, scored by finishing place. Solo rally races and the weekly league are in Career.', ready: true },
  { id: 'domination', title: 'Domination', blurb: 'Two teams, red and blue, on a map of their own: take off from your base and hold the three airbases. The team that holds them longest wins.', ready: true },
  { id: 'strike', title: 'Search & Destroy', blurb: 'Two teams, red and blue, hunt the marked targets on the ground with guns and missiles. The first team to destroy them all wins; when time runs out, the team with most hits wins. Pick the length and how hard the targets are to hit: the tougher, the more XP.', ready: true },
  { id: 'dogfight', title: 'Dogfight', blurb: 'Fighter jets, guns and missiles. Play the computer on your own (a duel to the first kill, or Multi-Fight with new bandits all the time), or other pilots online (a public sky with a running kill scoreboard, or a private room with the kill limit its creator sets).', ready: true },
]

/** Multiplayer: pick free flight, the races or the dogfight. Needs an account so progress is saved. */
export function MultiplayerHub() {
  const goToMainMenu = useGameStore((s) => s.goToMainMenu)
  const goToMultiplayer = useGameStore((s) => s.goToMultiplayer)
  const setMode = useMultiplayerStore((s) => s.setMode)
  const user = useCareerStore((s) => s.user)
  const [signIn, setSignIn] = useState(false)
  // Which page of the menu is open lives in the store (and so in the address): the modes, the dogfight question (online or against the
  // computer) or the online leaderboard.
  const hubView = useGameStore((s) => s.hubView)
  const setHubView = useGameStore((s) => s.setHubView)
  const dogfight = hubView === 'dogfight'
  const onlineMode = hubView === 'onlineMode'
  const raceMode = hubView === 'raceMode'
  const raceSetup = useMultiplayerStore((s) => s.raceSetup)
  const setRaceSetup = useMultiplayerStore((s) => s.setRaceSetup)
  const setTeams = useMultiplayerStore((s) => s.setTeams)
  const setDomination = useMultiplayerStore((s) => s.setDomination)
  const setStrike = useMultiplayerStore((s) => s.setStrike)
  const setBots = useMultiplayerStore((s) => s.setBots)
  const board = hubView === 'board'
  const objective = hubView === 'domination' || hubView === 'strike' ? hubView : null
  // Domination or Search and Destroy, against AI pilots or other people. The map is chosen in the lobby.
  const openObjective = (kind: 'domination' | 'strike', bots: boolean) => {
    setMode('dogfight')
    setDomination(true)
    setStrike(kind === 'strike' ? DEFAULT_STRIKE : null)
    setBots(bots)
    goToMultiplayer()
  }

  const choose = (c: Choice) => {
    if (c.id === 'dogfight') return setHubView('dogfight')
    if (c.id === 'domination' || c.id === 'strike') return setHubView(c.id)
    if (c.id !== 'free' && !user) return setSignIn(true)
    if (c.id === 'race') return setHubView('raceMode')
    setMode(c.id === 'free' ? 'free' : c.id)
    goToMultiplayer()
  }

  return (
    <div className="screen screen-scroll theme-warm fly-hub">
      <div className="fly-top">
        <div>
          <h2 className="fly-title">Multiplayer</h2>
          <p className="fly-sub">{user ? `Signed in as ${user.username}` : 'Sign in to play online'}</p>
        </div>
        <AuthChip />
        <button type="button" className="btn fly-back" onClick={goToMainMenu}>
          Back to menu
        </button>
      </div>
      {raceMode ? (
        <div className="fly-cards" aria-label="Race type">
          {(['timed', 'ranked'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className="fly-card"
              aria-label={m === 'timed' ? 'Timed race' : 'Ranked race'}
              onClick={() => {
                setMode('race')
                setRaceSetup({ ...raceSetup, mode: m })
                goToMultiplayer()
              }}
            >
              <h3>{m === 'timed' ? 'Timed' : 'Ranked'}</h3>
              <p>{m === 'timed' ? 'Fly through every pylon before the clock runs out. The clock grows with the length of the course.' : 'Race the other pilots through the pylons: the round ends when the top three are in, scored by finishing place.'}</p>
              <span className="fly-go">Play</span>
            </button>
          ))}
          <div className="fly-card-stack">
            <button type="button" className="fly-card" aria-label="Back to modes" onClick={() => setHubView('modes')}>
              <h3>Back</h3>
              <span className="fly-go">Back</span>
            </button>
          </div>
        </div>
      ) : onlineMode ? (
        <div className="fly-cards" aria-label="Online dogfight">
          <button
            type="button"
            className="fly-card"
            aria-label="Free for all"
            onClick={() => {
              setMode('dogfight')
              setDomination(false)
              setTeams(false)
              goToMultiplayer()
            }}
          >
            <h3>Free for all</h3>
            <p>Everyone against everyone in a shared sky. Public room: no kill limit, a running scoreboard. Private room: the creator sets the kills that win.</p>
            <span className="fly-go">Play</span>
          </button>
          <button
            type="button"
            className="fly-card"
            aria-label="Teamed"
            onClick={() => {
              setMode('dogfight')
              setDomination(false)
              setTeams(true)
              goToMultiplayer()
            }}
          >
            <h3>Teamed</h3>
            <p>Two teams, red and blue. Pilots on one team cannot hurt or lock each other, and the kills of a team add up.</p>
            <span className="fly-go">Play</span>
          </button>
          <div className="fly-card-stack">
            <button type="button" className="fly-card" aria-label="Back to dogfight choices" onClick={() => setHubView('dogfight')}>
              <h3>Back</h3>
              <span className="fly-go">Back</span>
            </button>
          </div>
        </div>
      ) : objective ? (
        <div className="fly-cards" aria-label={objective === 'domination' ? 'Domination' : 'Search & Destroy'}>
          <button type="button" className="fly-card" aria-label="Single player" onClick={() => openObjective(objective, true)}>
            <h3>Single player</h3>
            <p>{objective === 'domination' ? 'Hold the three airbases against AI fighters' : 'Race AI fighters to destroy the marked targets'}: a duel or a squadron of bandits, alone or with AI wingmen on your radio. No account or server needed.</p>
            <span className="fly-go">Play</span>
          </button>
          <button type="button" className="fly-card" aria-label="Online" onClick={() => (user ? openObjective(objective, false) : setSignIn(true))}>
            <h3>Online</h3>
            <p>Red against blue with other pilots, in a public sky or a private room.</p>
            <span className="fly-go">{user ? 'Play' : 'Sign in to play'}</span>
          </button>
          <div className="fly-card-stack">
            <button type="button" className="fly-card" aria-label="Back to modes" onClick={() => setHubView('modes')}>
              <h3>Back</h3>
              <span className="fly-go">Back</span>
            </button>
          </div>
        </div>
      ) : board ? (
        <DogfightLeaderboard onBack={() => setHubView('dogfight')} />
      ) : dogfight ? (
        <div className="fly-cards" aria-label="Dogfight">
          <button
            type="button"
            className="fly-card"
            aria-label="Single player"
            onClick={() => {
              setMode('dogfight', true)
              goToMultiplayer()
            }}
          >
            <h3>Single player</h3>
            <p>Fight AI fighters: a duel to the first kill, Multi-Fight with new bandits until you are shot down, or a squadron of bandits at once. No account or server needed.</p>
            <span className="fly-go">Play</span>
          </button>
          <button
            type="button"
            className="fly-card"
            aria-label="Online"
            onClick={() => {
              if (!user) return setSignIn(true)
              setHubView('onlineMode')
            }}
          >
            <h3>Online</h3>
            <p>Dogfight other pilots in a shared sky.</p>
            <span className="fly-go">{user ? 'Play' : 'Sign in to play'}</span>
          </button>
          <div className="fly-card-stack">
            <button type="button" className="fly-card" aria-label="Leaderboard" onClick={() => setHubView('board')}>
              <h3>Leaderboard</h3>
              <span className="fly-go">View</span>
            </button>
            <button type="button" className="fly-card" aria-label="Back to modes" onClick={() => setHubView('modes')}>
              <h3>Back</h3>
              <span className="fly-go">Back</span>
            </button>
          </div>
        </div>
      ) : (
      <div className="fly-cards" aria-label="Multiplayer modes">
        {CHOICES.map((c) => (
          <button key={c.id} type="button" className="fly-card" aria-label={c.title} disabled={!c.ready} onClick={() => choose(c)}>
            <h3>{c.title}</h3>
            <p>{c.blurb}</p>
            <span className="fly-go">{c.id === 'race' && !user ? 'Sign in to play' : 'Play'}</span>
          </button>
        ))}
      </div>
      )}
      {signIn && <AuthDialog onClose={() => setSignIn(false)} />}
    </div>
  )
}
