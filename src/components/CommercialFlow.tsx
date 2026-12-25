import { getAircraft, runwayNeeded } from '../config/aircraftCatalog'
import { AIRPORTS, AIRPORT_CLASS_LABEL, getAirport } from '../config/airports'
import { longestRunway, runwayEnds } from '../game/airportGeometry'
import { GAME_MODES, modeOffered } from '../game/modes'
import { say } from '../audio/crewVoice'
import { useGameStore, type Screen } from '../state/gameStore'
import { formatRunwayLength, formatTime } from './format'
import { Hangar } from './Hangar'

/** The pages of a commercial flight, in order: where from (and the runway the controller gives), in what, and how. */
const STEPS: { screen: Screen; label: string }[] = [
  { screen: 'commercialAirport', label: '1  Airport' },
  { screen: 'commercialAircraft', label: '2  Aircraft' },
  { screen: 'modeSelect', label: '3  Mode' },
]

function StepBar({ at }: { at: Screen }) {
  const here = STEPS.findIndex((s) => s.screen === at)
  return (
    <ol className="step-bar" aria-label="Steps of a commercial flight">
      {STEPS.map((s, i) => (
        <li key={s.screen} className={i === here ? 'on' : i < here ? 'done' : ''} aria-current={i === here ? 'step' : undefined}>
          {s.label}
        </li>
      ))}
    </ol>
  )
}

function Header({ title, sub, back, onBack }: { title: string; sub: string; back: string; onBack(): void }) {
  return (
    <div className="fly-top">
      <div>
        <h2 className="fly-title">{title}</h2>
        <p className="fly-sub">{sub}</p>
      </div>
      <button type="button" className="btn fly-back" onClick={onBack}>
        {back}
      </button>
    </div>
  )
}

/** What the controller says about the runway: the airport's ground controller gives one of the runways, at random. */
export function runwayCall(airportId: string, designator: string): string {
  const a = getAirport(airportId)
  return `${a.code} Ground: runway ${designator} for your departure. Taxi when ready.`
}

/** Step 1: the airport the flight takes off from. Choosing one, the controller gives a runway at random. */
export function CommercialAirport() {
  const goToMainMenu = useGameStore((s) => s.goToMainMenu)
  const goNext = useGameStore((s) => s.goToCommercialAircraft)
  const airportId = useGameStore((s) => s.airportId)
  const runwayEnd = useGameStore((s) => s.runwayEnd)
  const selectAirport = useGameStore((s) => s.selectAirport)
  const units = useGameStore((s) => s.settings.units)
  const airports = AIRPORTS.filter((a) => a.class !== 'carrier' && a.class !== 'seaport')

  const choose = (id: string) => {
    const ends = runwayEnds(getAirport(id))
    const end = ends[Math.floor(Math.random() * ends.length)]
    selectAirport(id, end.designator)
    say('atc', runwayCall(id, end.designator))
  }

  return (
    <div className="screen screen-scroll theme-warm fly-hub">
      <Header title="Where from?" sub="Choose the airport you take off from" back="Back" onBack={goToMainMenu} />
      <StepBar at="commercialAirport" />
      <div className="airport-cards" role="radiogroup" aria-label="Airport">
        {airports.map((a) => (
          <button key={a.id} type="button" role="radio" aria-checked={a.id === airportId} aria-label={`${a.code} ${a.name}`} className="airport-card" onClick={() => choose(a.id)}>
            <span className="airport-code">{a.code}</span>
            <b>{a.name}</b>
            <span className="meta">
              {AIRPORT_CLASS_LABEL[a.class]} · {a.runways.length} runway{a.runways.length === 1 ? '' : 's'} · longest {formatRunwayLength(longestRunway(a), units)}
            </span>
          </button>
        ))}
      </div>
      <div className="step-actions">
        {runwayEnd && airports.some((a) => a.id === airportId) ? (
          <div className="atc-box" role="status">
            <small>Air traffic control</small>
            <span>{runwayCall(airportId, runwayEnd)}</span>
          </div>
        ) : (
          <p className="fly-sub">The controller gives you a runway when you choose.</p>
        )}
      </div>
      <div className="step-actions">
        <button type="button" className="btn primary" disabled={!runwayEnd || !airports.some((a) => a.id === airportId)} onClick={goNext}>
          Choose the aircraft
        </button>
      </div>
    </div>
  )
}

/** Step 2: the aircraft. */
export function CommercialAircraft() {
  const back = useGameStore((s) => s.goToCommercialAirport)
  const next = useGameStore((s) => s.goToModeSelect)
  const airportId = useGameStore((s) => s.airportId)
  const runwayEnd = useGameStore((s) => s.runwayEnd)
  const aircraftId = useGameStore((s) => s.aircraftId)
  const units = useGameStore((s) => s.settings.units)
  const airport = getAirport(airportId)
  const aircraft = getAircraft(aircraftId)
  const needed = runwayNeeded(aircraft, airport.class)
  const longest = longestRunway(airport)
  return (
    <div className="screen screen-scroll theme-warm fly-hub">
      <Header title="Which aircraft?" sub={`${airport.code} ${airport.name} · runway ${runwayEnd}`} back="Back" onBack={back} />
      <StepBar at="commercialAircraft" />
      <Hangar civil military={false} />
      <div className="step-actions">
        {needed !== Infinity && longest < needed && (
          <p className="runway-warning" role="alert">
            {airport.code}'s longest runway is {formatRunwayLength(longest, units)}; the {aircraft.name} needs {formatRunwayLength(needed, units)}.
          </p>
        )}
        <button type="button" className="btn primary" onClick={next}>
          Choose the mode
        </button>
      </div>
    </div>
  )
}

/** Step 3: gate departure (cold and dark at the stand) or a quick departure (on the runway, ready to go). */
export function CommercialModes() {
  const back = useGameStore((s) => s.goToCommercialAircraft)
  const startFlight = useGameStore((s) => s.startFlight)
  const bestScores = useGameStore((s) => s.bestScores)
  const airportId = useGameStore((s) => s.airportId)
  const runwayEnd = useGameStore((s) => s.runwayEnd)
  const aircraftId = useGameStore((s) => s.aircraftId)
  const airport = getAirport(airportId)
  const gate = GAME_MODES.find((m) => m.id === 'gate')!
  const best = bestScores.gate
  return (
    <div className="screen screen-scroll theme-warm fly-hub">
      <Header title="How do you start?" sub={`${airport.code} runway ${runwayEnd} · ${getAircraft(aircraftId).name}`} back="Back" onBack={back} />
      <StepBar at="modeSelect" />
      <div className="fly-cards">
        <article className="fly-card" aria-label={gate.name}>
          <span className="fly-card-tag">
            <span>Cold and dark</span>
          </span>
          <h3>{gate.name}</h3>
          <p>{gate.description}</p>
          <ul>
            {gate.objectives.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
          <p className="fly-sub">
            {gate.timeLimit === null ? 'No time limit' : `${formatTime(gate.timeLimit)} limit`}
            {best !== undefined ? ` · Best ${Math.round(best)}` : ''}
          </p>
          {modeOffered('gate', aircraftId) ? (
            <button type="button" className="fly-go" aria-label={`Start ${gate.name}`} onClick={() => startFlight('gate')}>
              Start
            </button>
          ) : (
            <p className="runway-warning">This aircraft has no gate departure: choose an airliner.</p>
          )}
        </article>
        <article className="fly-card" aria-label="Quick Departure">
          <span className="fly-card-tag">
            <span>On the runway</span>
          </span>
          <h3>Quick Departure</h3>
          <p>You start on the runway the controller gave you, engines running and ready. Take off, fly where you like and land wherever you dare.</p>
          <ul>
            <li>No objectives, no time limit</li>
            <li>The flight ends only if you crash or quit</li>
          </ul>
          <button type="button" className="fly-go" aria-label="Start Quick Departure" onClick={() => startFlight('freeFlight')}>
            Start
          </button>
        </article>
      </div>
    </div>
  )
}
