import { type CSSProperties, useEffect, useState } from 'react'
import { useGameStore } from '../state/gameStore'
import { AuthChip } from './AuthPanel'
import { TIMES_OF_DAY, WEATHERS, WEATHER_LABEL, type Weather } from '../world/types'

/** The weather buttons of the main menu are small: the long names are shortened. */
const WEATHER_SHORT: Record<Weather, string> = { ...WEATHER_LABEL, partlyCloudy: 'Partly cloudy', thunderstorm: 'Storm' }
import './MainMenu.css'

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

interface Action {
  label: string
  hint: string
  icon: string
  run(): void
}


/** Stroke paths for the 24 x 24 button icons. */
const BACKDROP = `${import.meta.env.BASE_URL}BackdropImageMenu.jpg`

const ICONS = {
  quick: 'M5 4l14 8-14 8z',
  pick: 'M4 6h16M4 12h10M4 18h16',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-1-3-2 .5-1.5-1.5.5-2-3-1-1 2h-2l-1-2-3 1 .5 2L6 8l-2-.5-1 3 2 1v2l-2 1 1 3 2-.5L7.5 18l-.5 2 3 1 1-2h2l1 2 3-1-.5-2 1.5-1.5 2 .5 1-3-2-1z',
  controls: 'M4 8h16v9H4zM8 12h2M14 12h2M7 5h10',
  help: 'M5 4h6a2 2 0 012 2v14a2 2 0 00-2-2H5zM19 4h-6a2 2 0 00-2 2v14a2 2 0 012-2h6z',
  multiplayer: 'M8 11a3 3 0 100-6 3 3 0 000 6zM16 11a3 3 0 100-6 3 3 0 000 6zM2 20c0-3 3-5 6-5s6 2 6 5M12 20c0-3 3-5 6-5s4 2 4 5',
} as const

function Icon({ path }: { path: string }) {
  return (
    <svg className="mm-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} />
    </svg>
  )
}

/** The time of day and weather every flight will use. */
function ReadyCard() {
  const timeOfDay = useGameStore((s) => s.settings.timeOfDay)
  const weather = useGameStore((s) => s.settings.weather)
  const updateSettings = useGameStore((s) => s.updateSettings)

  return (
    <section className="mm-card" aria-label="Ready to fly">
      <div className="mm-card-label">Ready to fly</div>
      <div className="mm-chips" role="radiogroup" aria-label="Time of day">
        {TIMES_OF_DAY.map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={t === timeOfDay}
            className={t === timeOfDay ? 'mm-chip active' : 'mm-chip'}
            onClick={() => updateSettings({ timeOfDay: t })}
          >
            {cap(t)}
          </button>
        ))}
      </div>
      <div className="mm-chips" role="radiogroup" aria-label="Weather">
        {WEATHERS.map((w) => (
          <button
            key={w}
            type="button"
            role="radio"
            aria-checked={w === weather}
            className={w === weather ? 'mm-chip active' : 'mm-chip'}
            onClick={() => updateSettings({ weather: w })}
          >
            {WEATHER_SHORT[w]}
          </button>
        ))}
      </div>
    </section>
  )
}

/** Title screen: a photograph of the sky, the game's name, a stack of angled buttons, and the flight setup. */
/**
 * The opening animation plays when the game is opened (each time the page loads), and not again when the menu comes back from another
 * page. It stays pending until a menu has been on screen; the effect below ends it (so React's double render in development shows it too).
 */
let introPending = true

export function MainMenu() {
  const goToFlyHub = useGameStore((s) => s.goToFlyHub)
  const goToMultiplayerHub = useGameStore((s) => s.goToMultiplayerHub)
  const goToKeybindings = useGameStore((s) => s.goToKeybindings)
  const goToSettings = useGameStore((s) => s.goToSettings)
  const goToManual = useGameStore((s) => s.goToManual)
  const [intro] = useState(() => introPending)
  useEffect(() => {
    introPending = false
  }, [])

  const actions: Action[] = [
    { label: 'Fly', hint: 'Commercial flights or your career', icon: ICONS.quick, run: goToFlyHub },
    { label: 'Multiplayer', hint: 'Free flight, air races or dogfights', icon: ICONS.multiplayer, run: () => goToMultiplayerHub() },
    { label: 'Settings', hint: 'Quality, wind, units and more', icon: ICONS.settings, run: () => goToSettings() },
    { label: 'Controls', hint: 'Every key, and change any of them', icon: ICONS.controls, run: () => goToKeybindings() },
    { label: 'Operating Manual', hint: 'Learn to fly, aircraft by aircraft', icon: ICONS.help, run: goToManual },
  ]

  return (
    <div className={`screen main-menu${intro ? '' : ' no-intro'}`}>
      <div className="mm-bg" style={{ backgroundImage: `url(${BACKDROP})` }} aria-hidden="true" />
      <div className="mm-shade" aria-hidden="true" />

      <header className="mm-top">
        <div className="mm-logo">
          <svg className="mm-swoosh" viewBox="0 0 120 40" aria-hidden="true">
            <path className="mm-swoosh-trail" d="M0 36 C30 34 60 24 100 8" />
            <path className="mm-swoosh-plane" d="M88 12 L112 3 L108 8 L118 6 L104 14 L98 22 L96 14 Z" />
          </svg>
          <h1 className="mm-title">FlySim</h1>
          <p className="mm-subtitle">
            <span /> Flight simulator <span />
          </p>
        </div>
        <AuthChip />
      </header>

      <nav className="mm-nav" aria-label="Main menu">
        {actions.map((a, i) => (
          <button
            key={a.label}
            type="button"
            className={i === 0 ? 'mm-btn primary' : 'mm-btn'}
            style={{ '--i': i } as CSSProperties}
            autoFocus={i === 0}
            aria-label={a.label}
            aria-describedby={`mm-hint-${i}`}
            onClick={a.run}
          >
            <Icon path={a.icon} />
            <span className="mm-btn-text">
              <span className="mm-btn-title">{a.label}</span>
              <span id={`mm-hint-${i}`} className="mm-btn-hint">
                {a.hint}
              </span>
            </span>
          </button>
        ))}
      </nav>

      <aside className="mm-setup">
        <ReadyCard />
      </aside>

      <footer className="mm-foot">
        <span className="mm-version">FlySim v0.1.0</span>
        <span className="mm-motto">The sky is just the beginning</span>
      </footer>
    </div>
  )
}
