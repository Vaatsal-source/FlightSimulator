import { useState } from 'react'
import { useCareerStore } from '../career/careerStore'
import { useGameStore } from '../state/gameStore'
import { useMultiplayerStore } from '../state/multiplayerStore'
import { AuthChip, AuthDialog } from './AuthPanel'

interface Choice {
  id: 'free' | 'race' | 'dogfight'
  title: string
  blurb: string
  ready: boolean
}

const CHOICES: Choice[] = [
  { id: 'free', title: 'Free Flight', blurb: 'Share the sky with other pilots: fly together, see each other, and score by flying well.', ready: true },
  { id: 'race', title: 'Air / Rally Races', blurb: 'The Reno pylon race against other pilots, scored by finishing place. Solo rally races and the weekly league are in Career.', ready: true },
  { id: 'dogfight', title: 'Dogfight', blurb: 'Fighter jets and guns, first to ten kills wins.', ready: true },
]

/** Multiplayer: pick free flight, the races or the dogfight. Needs an account so progress is saved. */
export function MultiplayerHub() {
  const goToMainMenu = useGameStore((s) => s.goToMainMenu)
  const goToMultiplayer = useGameStore((s) => s.goToMultiplayer)
  const setMode = useMultiplayerStore((s) => s.setMode)
  const user = useCareerStore((s) => s.user)
  const [signIn, setSignIn] = useState(false)

  const choose = (c: Choice) => {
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
      <div className="fly-cards" aria-label="Multiplayer modes">
        {CHOICES.map((c) => (
          <button key={c.id} type="button" className="fly-card" aria-label={c.title} disabled={!c.ready} onClick={() => choose(c)}>
            <h3>{c.title}</h3>
            <p>{c.blurb}</p>
            <span className="fly-go">{c.id !== 'free' && !user ? 'Sign in to play' : 'Play'}</span>
          </button>
        ))}
      </div>
      {signIn && <AuthDialog onClose={() => setSignIn(false)} />}
    </div>
  )
}
