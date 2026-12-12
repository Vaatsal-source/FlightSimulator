import { useState } from 'react'
import { useCareerStore } from '../career/careerStore'
import { useGameStore } from '../state/gameStore'
import { useMultiplayerStore } from '../state/multiplayerStore'
import { AuthChip, AuthDialog } from './AuthPanel'
import { DogfightLeaderboard } from './Social'

interface Choice {
  id: 'free' | 'race' | 'dogfight'
  title: string
  blurb: string
  ready: boolean
}

const CHOICES: Choice[] = [
  { id: 'free', title: 'Free Flight', blurb: 'Share the sky with other pilots: fly together, see each other, and score by flying well.', ready: true },
  { id: 'race', title: 'Air / Rally Races', blurb: 'The Reno pylon race against other pilots, scored by finishing place. Solo rally races and the weekly league are in Career.', ready: true },
  { id: 'dogfight', title: 'Dogfight', blurb: 'Fighter jets, guns and missiles. Play the computer on your own (a duel to the first kill, or Multi-Fight with new bandits all the time), or other pilots online (first to ten kills).', ready: true },
]

/** Multiplayer: pick free flight, the races or the dogfight. Needs an account so progress is saved. */
export function MultiplayerHub() {
  const goToMainMenu = useGameStore((s) => s.goToMainMenu)
  const goToMultiplayer = useGameStore((s) => s.goToMultiplayer)
  const setMode = useMultiplayerStore((s) => s.setMode)
  const user = useCareerStore((s) => s.user)
  const [signIn, setSignIn] = useState(false)
  /** The dogfight asks one more question: against other pilots online, or against the computer. */
  const [dogfight, setDogfight] = useState(false)
  /** The online dogfight leaderboard, shown in place of the dogfight choices. */
  const [board, setBoard] = useState(false)

  const choose = (c: Choice) => {
    if (c.id === 'dogfight') return setDogfight(true)
    if (c.id !== 'free' && !user) return setSignIn(true)
    setMode(c.id === 'free' ? 'free' : c.id)
    goToMultiplayer()
  }

  return (
    <div className="screen screen-scroll theme-red fly-hub">
      <div className="fly-top">
        <div>
          <h2 className="fly-title">Multiplayer</h2>
          <p className="fly-sub">{user ? `Signed in as ${user.username}` : 'Sign in to play online'}</p>
        </div>
        <AuthChip />
        <button type="button" className="btn fly-back" onClick={goToMainMenu}>
          Back
        </button>
      </div>
      {board ? (
        <DogfightLeaderboard onBack={() => setBoard(false)} />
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
              setMode('dogfight')
              goToMultiplayer()
            }}
          >
            <h3>Online</h3>
            <p>Dogfight other pilots in a shared sky.</p>
            <span className="fly-go">{user ? 'Play' : 'Sign in to play'}</span>
          </button>
          <div className="fly-card-stack">
            <button type="button" className="fly-card" aria-label="Leaderboard" onClick={() => setBoard(true)}>
              <h3>Leaderboard</h3>
              <span className="fly-go">View</span>
            </button>
            <button type="button" className="fly-card" aria-label="Back to modes" onClick={() => setDogfight(false)}>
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
