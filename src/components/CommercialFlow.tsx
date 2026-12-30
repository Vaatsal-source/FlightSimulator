import { useState } from 'react'
import { getAircraft, runwayNeeded } from '../config/aircraftCatalog'
import { AIRPORTS, AIRPORT_CLASS_LABEL, getAirport } from '../config/airports'
import { longestRunway, runwayEnds } from '../game/airportGeometry'
import { GAME_MODES, modeOffered } from '../game/modes'
import { say } from '../audio/crewVoice'
import { useGameStore, type Screen } from '../state/gameStore'
import { formatRunwayLength, formatTime } from './format'
import { Hangar } from './Hangar'
import { useLongHaul } from '../state/longHaulStore'
import { switchWorld } from '../state/worldSwitch'
import { CITY_AIRPORTS, greatCircleM, fuelCheck, formatKm, otherCityAirport, planLongHaul } from '../game/longHaul'

/** The pages of a commercial flight, in order: where from (and the runway the controller gives), in what, and how. */
const STEPS: { screen: Screen; label: string }[] = [
  { screen: 'commercialAirport', label: '1  Airport' },
  { screen: 'commercialDestination', label: '2  Destination' },
  { screen: 'commercialAircraft', label: '3  Aircraft' },
  { screen: 'modeSelect', label: '4  Mode' },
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
  const goNext = useGameStore((s) => s.goToCommercialDestination)
  const airportId = useGameStore((s) => s.airportId)
  const runwayEnd = useGameStore((s) => s.runwayEnd)
  const selectAirport = useGameStore((s) => s.selectAirport)
  const units = useGameStore((s) => s.settings.units)
  const airports = AIRPORTS.filter((a) => a.class !== 'carrier' && a.class !== 'seaport')

  // The other city's airport is another map, which takes a reload of the page: so choosing it only marks it, and the game moves there
  // (once) when the pilot goes on.
  const [awayId, setAwayId] = useState<string | null>(null)
  const here = CITY_AIRPORTS.find((a) => airports.some((x) => x.id === a.id))
  const elsewhere = here ? CITY_AIRPORTS.filter((a) => a.id !== here.id) : []

  const away = elsewhere.find((a) => a.id === awayId)
  const local = airports.some((a) => a.id === airportId)

  const choose = (id: string) => {
    setAwayId(null)
    useLongHaul.getState().choose(null)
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
          <button key={a.id} type="button" role="radio" aria-checked={!away && a.id === airportId} aria-label={`${a.code} ${a.name}`} className="airport-card" onClick={() => choose(a.id)}>
            <span className="airport-code">{a.code}</span>
            <b>{a.name}</b>
            <span className="meta">
              {AIRPORT_CLASS_LABEL[a.class]} · {a.runways.length} runway{a.runways.length === 1 ? '' : 's'} · longest {formatRunwayLength(longestRunway(a), units)}
            </span>
          </button>
        ))}
        {here &&
          elsewhere.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={a.id === awayId} className="airport-card" aria-label={`${a.code} ${a.name}, ${a.country}`} onClick={() => setAwayId(a.id)}>
              <span className="airport-code">{a.code}</span>
              <b>{a.name}</b>
              <span className="meta">
                {a.country} · another map, {formatKm(greatCircleM(here, a))} away
              </span>
            </button>
          ))}
      </div>
      <div className="step-actions">
        {away ? (
          <p className="fly-sub">The {away.world === 'barcelona' ? 'Barcelona' : 'Delhi'} map loads when you go on, and its controller gives you a runway.</p>
        ) : runwayEnd && local ? (
          <div className="atc-box" role="status">
            <small>Air traffic control</small>
            <span>{runwayCall(airportId, runwayEnd)}</span>
          </div>
        ) : (
          <p className="fly-sub">The controller gives you a runway when you choose.</p>
        )}
      </div>
      <div className="step-actions">
        <button type="button" className="btn primary" disabled={!away && (!runwayEnd || !local)} onClick={() => (away ? switchWorld(away.world, 'commercialDestination') : goNext())}>
          Choose the destination
        </button>
      </div>
    </div>
  )
}

/** Step 2: the airport the flight lands at: one of this map's (an ordinary flight) or the other city's (a long-haul flight there). */
export function CommercialDestination() {
  const back = useGameStore((s) => s.goToCommercialAirport)
  const next = useGameStore((s) => s.goToCommercialAircraft)
  const airportId = useGameStore((s) => s.airportId)
  const units = useGameStore((s) => s.settings.units)
  const plan = useLongHaul((s) => s.plan)
  const airports = AIRPORTS.filter((a) => a.class !== 'carrier' && a.class !== 'seaport')
  const from = getAirport(airportId)
  const other = otherCityAirport(airportId)
  const longHaul = planLongHaul(airportId, 'airline')
  return (
    <div className="screen screen-scroll theme-warm fly-hub">
      <Header title="Where to?" sub={`From ${from.code} ${from.name}: choose the airport you land at`} back="Back" onBack={back} />
      <StepBar at="commercialDestination" />
      <div className="airport-cards" role="radiogroup" aria-label="Destination">
        {airports.map((a) => (
          <button key={a.id} type="button" role="radio" aria-checked={!plan && a.id === airportId} aria-label={`${a.code} ${a.name}`} className="airport-card" onClick={() => useLongHaul.getState().choose(null)}>
            <span className="airport-code">{a.code}</span>
            <b>{a.name}</b>
            <span className="meta">
              {AIRPORT_CLASS_LABEL[a.class]} · {a.runways.length} runway{a.runways.length === 1 ? '' : 's'} · longest {formatRunwayLength(longestRunway(a), units)} · fly where you like
            </span>
          </button>
        ))}
        {other && longHaul && (
          <button type="button" role="radio" aria-checked={!!plan} aria-label={`${other.code} ${other.name}, ${other.country}`} className="airport-card" onClick={() => useLongHaul.getState().choose(longHaul)}>
            <span className="airport-code">{other.code}</span>
            <b>{other.name}</b>
            <span className="meta">
              {other.country} · long haul, {formatKm(longHaul.distanceM)} · time acceleration or skip, lands on the {other.world === 'barcelona' ? 'Barcelona' : 'Delhi'} map
            </span>
          </button>
        )}
      </div>
      <div className="step-actions">
        <button type="button" className="btn primary" onClick={next}>
          Choose the aircraft
        </button>
      </div>
    </div>
  )
}

/** Step 3: the aircraft. */
export function CommercialAircraft() {
  const back = useGameStore((s) => s.goToCommercialDestination)
  const next = useGameStore((s) => s.goToModeSelect)
  const lhPlan = useLongHaul((s) => s.plan)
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
        {lhPlan && !fuelCheck(aircraftId, lhPlan.distanceM).ok && (
          <p className="runway-warning" role="alert">
            The {aircraft.name} cannot fly {formatKm(lhPlan.distanceM)} to {lhPlan.toId.toUpperCase()}: choose the A350 or the Global 8000.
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
  const lhPlan = useLongHaul((s) => s.plan)
  const airport = getAirport(airportId)
  const gate = GAME_MODES.find((m) => m.id === 'gate')!
  const best = bestScores.gate
  return (
    <div className="screen screen-scroll theme-warm fly-hub">
      <Header title="How do you start?" sub={`${airport.code} runway ${runwayEnd} · ${getAircraft(aircraftId).name}${lhPlan ? ` · to ${lhPlan.toId.toUpperCase()}, ${formatKm(lhPlan.distanceM)}` : ''}`} back="Back" onBack={back} />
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
            <button type="button" className="fly-go" aria-label={`Start ${gate.name}`} onClick={() => { useLongHaul.getState().setArrival(null); startFlight('gate') }}>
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
          <button type="button" className="fly-go" aria-label="Start Quick Departure" onClick={() => { useLongHaul.getState().setArrival(null); startFlight('freeFlight') }}>
            Start
          </button>
        </article>
      </div>
    </div>
  )
}
