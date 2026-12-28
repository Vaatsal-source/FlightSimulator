import { useGameStore, type Screen } from '../state/gameStore'

/** The photograph behind each page between the landing page and a flight (public/bg/, see the Credits page for the photographers). */
const BACKDROPS: Partial<Record<Screen, { image: string; at?: string }>> = {
  flyHub: { image: 'hero/gate-night', at: 'center 40%' },
  commercialAirport: { image: 'bg/runway-widebody', at: 'center 62%' },
  commercialDestination: { image: 'bg/runway-widebody', at: 'center 62%' },
  commercialAircraft: { image: 'bg/apron-jets', at: 'center 40%' },
  modeSelect: { image: 'bg/gate-golden', at: 'center 40%' },
  commercial: { image: 'bg/gate-sunset' },
  flightSchool: { image: 'bg/fog-runway', at: 'center 58%' },
  multiplayer: { image: 'bg/dusk-departure' },
  multiplayerHub: { image: 'bg/night-lights' },
  career: { image: 'bg/sunset-sky' },
  manual: { image: 'bg/approach-lights' },
  credits: { image: 'bg/terminal-wet' },
  keybindings: { image: 'bg/wing-engine' },
  settings: { image: 'bg/landing-gear', at: 'center 55%' },
}

/** One photograph behind the page on screen. The pages themselves are transparent (theme-warm) and sit over it. */
export function PageBackdrop() {
  const screen = useGameStore((s) => s.screen)
  const b = BACKDROPS[screen]
  if (!b) return null
  return <div className="page-bg" aria-hidden="true" style={{ backgroundImage: `url(${import.meta.env.BASE_URL}${b.image}.webp)`, backgroundPosition: b.at ?? 'center' }} />
}
