import { useEffect, useLayoutEffect, useRef } from 'react'
import { useGameStore } from '../state/gameStore'
import { AuthChip } from './AuthPanel'
import { switchWorld } from '../state/worldSwitch'
import { IS_MAIN_WORLD } from '../config/worldId'

/** Where the landing page was scrolled to when it was left, so that coming back to it (Back to menu) lands on the same band. */
let lastScroll = Number(globalThis.sessionStorage?.getItem('skybound.menuScroll') ?? 0) || 0 // (kept across a switch of the map, which reloads the page)
import { TIMES_OF_DAY, WEATHERS, WEATHER_LABEL, type Weather } from '../world/types'
import './MainMenu.css'
import { IS_CITY_WORLD } from '../config/cityWorld'

/** The weather buttons of the landing page are small: the long names are shortened. */
const WEATHER_SHORT: Record<Weather, string> = { ...WEATHER_LABEL, partlyCloudy: 'Partly cloudy', thunderstorm: 'Storm' }

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
const photo = (name: string): string => `${import.meta.env.BASE_URL}hero/${name}.webp`

/** The time of day and weather every flight will use. */
function ReadyCard() {
  const timeOfDay = useGameStore((s) => s.settings.timeOfDay)
  const weather = useGameStore((s) => s.settings.weather)
  const updateSettings = useGameStore((s) => s.updateSettings)
  return (
    <section className="lp-card" aria-label="Ready to fly">
      <div className="ready-label">Ready to fly</div>
      <div className="lp-chips" role="radiogroup" aria-label="Time of day">
        {TIMES_OF_DAY.map((t) => (
          <button key={t} type="button" role="radio" aria-checked={t === timeOfDay} className={t === timeOfDay ? 'lp-chip active' : 'lp-chip'} onClick={() => updateSettings({ timeOfDay: t })}>
            {cap(t)}
          </button>
        ))}
      </div>
      <div className="lp-chips" role="radiogroup" aria-label="Weather">
        {WEATHERS.map((w) => (
          <button key={w} type="button" role="radio" aria-checked={w === weather} className={w === weather ? 'lp-chip active' : 'lp-chip'} onClick={() => updateSettings({ weather: w })}>
            {WEATHER_SHORT[w]}
          </button>
        ))}
      </div>
    </section>
  )
}

interface Section {
  id: string
  image: string
  /** Where in the photograph to look (CSS background-position). */
  focus?: string
  title: string
  text: string
  /** The big button over the photograph, and the small ones after it. */
  actions: { label: string; hint?: string; run(): void; primary?: boolean }[]
  /** A short line in a speech bubble beside the buttons, like a tip. */
  tip?: string
}

/** One band of the page: the photograph with its buttons, then the dark strip with the heading and the text. */
function Feature({ s, flip }: { s: Section; flip: boolean }) {
  return (
    <section id={s.id} className={`lp-feature reveal${flip ? ' flip' : ''}`} aria-labelledby={`${s.id}-title`}>
      <div className="lp-photo" style={{ backgroundImage: `url(${photo(s.image)})`, backgroundPosition: s.focus ?? 'center' }} role="img" aria-label="">
        <div className="lp-photo-shade" />
        <div className="lp-cta">
          {s.tip && <p className="lp-tip">{s.tip}</p>}
          {s.actions.map((a) => (
            <button key={a.label} type="button" className={a.primary ? 'lp-btn primary' : 'lp-btn'} onClick={a.run} title={a.hint}>
              {a.label}
            </button>
          ))}
        </div>
      </div>
      <div className="lp-strip">
        <h2 id={`${s.id}-title`}>{s.title}</h2>
        <p>{s.text}</p>
      </div>
    </section>
  )
}

/** The landing page: a hero with the play button, then one band for each part of the game, each over its own photograph. */
export function MainMenu() {
  const goToCommercialAirport = useGameStore((s) => s.goToCommercialAirport)
  const goToKeybindings = useGameStore((s) => s.goToKeybindings)
  const goToSettings = useGameStore((s) => s.goToSettings)
  const goToManual = useGameStore((s) => s.goToManual)
  const goToCredits = useGameStore((s) => s.goToCredits)
  const goToCareerHere = useGameStore((s) => s.goToCareer)
  const goToMultiplayerHere = useGameStore((s) => s.goToMultiplayerHub)
  // Career and Multiplayer are flown in the main world: from the Delhi map the page switches over first.
  const goToCareer = () => (IS_MAIN_WORLD ? goToCareerHere() : switchWorld('main', 'career'))
  const goToMultiplayerHub = () => (IS_MAIN_WORLD ? goToMultiplayerHere() : switchWorld('main', 'multiplayerHub'))
  const root = useRef<HTMLDivElement | null>(null)

  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    if (typeof el.scrollTo === 'function') el.scrollTo({ top: lastScroll, behavior: 'instant' })
    const save = (): void => {
      lastScroll = el.scrollTop
      try {
        globalThis.sessionStorage?.setItem('skybound.menuScroll', String(lastScroll))
      } catch {
        /* storage unavailable: the module variable still serves within the page */
      }
    }
    el.addEventListener('scroll', save, { passive: true })
    return () => {
      el.removeEventListener('scroll', save)
      save()
    }
  }, [])

  // Each band fades up as it scrolls into view.
  useEffect(() => {
    const el = root.current
    if (!el) return
    const items = Array.from(el.querySelectorAll<HTMLElement>('.reveal'))
    if (typeof IntersectionObserver === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      for (const i of items) i.classList.add('in')
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          ;(e.target as HTMLElement).classList.add('in')
          io.unobserve(e.target)
        }
      },
      { root: el, threshold: 0.12 },
    )
    for (const i of items) io.observe(i)
    return () => io.disconnect()
  }, [])

  const sections: Section[] = [
    {
      id: 'fly',
      image: 'a320-taxi',
      focus: 'center 60%',
      title: 'Fly the aircraft the way it is flown.',
      text: 'Airliners with a working flight deck, fighters, transports and light aircraft. Land at real runways, taxi to the gate, and fly with the first officer, the ground controller and the cabin crew on the radio.',
      // Straight to the choice of the airport (the Delhi map is loaded first when the page is on the other world).
      actions: [{ label: 'Fly', run: () => (IS_CITY_WORLD ? goToCommercialAirport() : switchWorld('delhi', 'commercialAirport')), primary: true }],
      tip: 'Choose the airport, then the aircraft and how you start.',
    },
    {
      id: 'career',
      image: 'regional-jet',
      focus: 'center 55%',
      title: 'Build a career.',
      text: 'Missions, races and licences pay XP and promotions, for airline and air force pilots alike. Sign in and your progress follows you from one machine to the next.',
      actions: [{ label: 'Open my career', run: goToCareer, primary: true }],
    },
    {
      id: 'multiplayer',
      image: 'wing-dusk',
      focus: 'center 60%',
      title: 'The sky is shared.',
      text: 'Free flight with other pilots, air races round gated courses, and dogfights with guns, missiles and flares: free for all or in teams.',
      actions: [{ label: 'Go online', run: () => goToMultiplayerHub(), primary: true }],
    },
    {
      id: 'learn',
      image: 'runway-night',
      focus: 'center 70%',
      title: 'Learn to fly, aircraft by aircraft.',
      text: 'The operating manual walks through every aircraft: what each control does, the speeds that matter, and how to take off and land it.',
      actions: [{ label: 'Operating Manual', run: goToManual, primary: true }],
    },
    {
      id: 'setup',
      image: 'terminal-window',
      focus: 'center 55%',
      title: 'Make it yours.',
      text: 'Quality, wind, units and the time of day; every key can be changed. The cockpit labels can name every control, or leave you to find them.',
      actions: [
        { label: 'Settings', run: goToSettings, primary: true },
        { label: 'Controls', run: goToKeybindings },
      ],
    },
  ]

  const jump = (id: string) => root.current?.querySelector(`#${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  return (
    <div className="screen main-menu landing" ref={root}>
      <header className="lp-nav">
        <button type="button" className="lp-logo" onClick={() => root.current?.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Skybound, to the top">
          <svg viewBox="0 0 120 40" aria-hidden="true">
            <path className="trail" d="M0 36 C30 34 60 24 100 8" />
            <path className="plane" d="M88 12 L112 3 L108 8 L118 6 L104 14 L98 22 L96 14 Z" />
          </svg>
          Skybound
        </button>
        <nav className="lp-links" aria-label="Sections">
          <button type="button" aria-label="Jump to Fly" onClick={() => jump('fly')}>Fly</button>
          <button type="button" aria-label="Jump to Multiplayer" onClick={() => jump('multiplayer')}>Multiplayer</button>
          <button type="button" aria-label="Jump to Learn" onClick={() => jump('learn')}>Learn</button>
          <button type="button" aria-label="Jump to Settings" onClick={() => jump('setup')}>Settings</button>
          <button type="button" aria-label="Credits page" onClick={goToCredits}>Credits</button>
        </nav>
        <AuthChip />
      </header>

      <section className="lp-hero" style={{ backgroundImage: `url(${photo('sunset-apron')})` }} aria-labelledby="lp-title">
        <div className="lp-hero-shade" />
        <div className="lp-hero-body">
          <p className="lp-kicker">Flight simulator</p>
          <h1 id="lp-title">Skybound</h1>
          <p className="lp-lead">Take off, fly and land it properly.</p>
        </div>
        <div className="lp-hero-setup">
          <ReadyCard />
        </div>
        <button type="button" className="lp-scroll" onClick={() => jump('fly')} aria-label="Scroll down">
          <span />
        </button>
      </section>

      {sections.map((s, i) => (
        <Feature key={s.id} s={s} flip={i % 2 === 1} />
      ))}

      <section className="lp-end reveal" style={{ backgroundImage: `url(${photo('tower-dusk')})` }} aria-label="About">
        <div className="lp-hero-shade" />
        <div className="lp-end-body">
          <h2>Skybound</h2>
          <p>A flight simulator that runs in your browser.</p>
          <button type="button" className="lp-btn" onClick={goToCredits}>
            Credits and licences
          </button>
        </div>
      </section>
    </div>
  )
}

