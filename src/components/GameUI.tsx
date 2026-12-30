import { hasPanelDeck } from '../world/cockpit/heavyModel'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { QUALITY_LEVELS } from '../config/quality'
import { GAME_MODES, modeOffered } from '../game/modes'
import { CAMERA_MODES, LESSON_MODES, type GameMode } from '../game/types'
import { useGameStore, type Units } from '../state/gameStore'
import { useTelemetry } from '../state/telemetry'
import { WIND_SETTINGS } from '../game/wind'
import { TIMES_OF_DAY, WEATHERS, WEATHER_LABEL } from '../world/types'
import { GEffects } from './GEffects'
import { RoomOwner } from './RoomOwner'
import { glocRule } from '../state/glocRule'
import { AirportPicker, SetupSummary } from './AirportPicker'
import { CarrierBanner, CatapultChoice } from './CarrierBanner'
import { ZoneWarning } from './ZoneWarning'
import { ForfeitTask, FreeJobs } from './FreeJobs'
import { AutopilotPanel } from './AutopilotPanel'
import { SocialToast } from './Social'
import { GliderVario } from './GliderVario'
import { useTerrainLoad } from '../state/terrainLoad'
import { IS_MAIN_WORLD, IS_WAR_WORLD } from '../config/worldId'
import { switchWorld } from '../state/worldSwitch'
import { watchArenaExit } from '../state/arenaExit'
import { isMilitary, isFighter } from '../config/aircraftCatalog'
import { AFTERBURNER_NOTE, ALL_BINDINGS } from './controlsData'
import { formatStat, formatTime } from './format'
import { FlightSchool } from './FlightSchool'
import { PageBackdrop } from './PageBackdrop'
import { CommercialAircraft, CommercialDestination, CommercialAirport, CommercialModes } from './CommercialFlow'
import { Hangar } from './Hangar'
import { HowItWorks } from './HowItWorks'
import { Hud } from './Hud'
import { GroundOpsPanel } from './GroundOpsPanel'
import { InstrumentPanel } from './Instruments'
import { MainMenu } from './MainMenu'
import { LightningFlash } from './LightningFlash'
import { SpeedVignette } from './SpeedVignette'
import { MultiplayerHud } from './MultiplayerHud'
import { DogfightRadar } from './DogfightRadar'
import { LockReticle, LockWarning } from './LockWarning'
import { useCrewVoice } from '../audio/crewVoice'
import { useProcedure, type LabelMode } from '../state/procedureStore'
import { ControlLabelLayer, CrewCaption, GateIntro, DepartureDriver, FlightCrewDriver, DeparturePanel, HotspotTip } from './DeparturePanel'
import { BattleVerdict } from './BattleVerdict'
import { CombatFeedback } from './CombatFeedback'
import { MultiplayerLobby } from './MultiplayerLobby'
import { MultiplayerHub } from './MultiplayerHub'
import { KeyBindingsPage } from './KeyBindings'
import { CareerScreen } from './CareerScreen'
import { OperatingManual } from './OperatingManual'
import { CreditsScreen } from './CreditsScreen'
import { exitToDogfightMenu, useMultiplayerStore } from '../state/multiplayerStore'
import { WorldMap } from './WorldMap'
import './GameUI.css'
import './Pages.css'
import { IS_CITY_WORLD } from '../config/cityWorld'

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** Where each challenge puts you: on the chosen runway, landing on it, or a fixed course. */
const MODE_WHERE: Partial<Record<GameMode, string>> = {
  freeFlight: 'Starts on your runway',
  gate: 'Starts at the gate',
  arrival: 'Lands on your runway',
  takeoff: 'Starts on your runway',
  landing: 'Lands on your runway',
  rings: 'Fixed course',
}

interface FlyCardProps {
  label: string
  tag: string
  title: string
  blurb: string
  points: string[]
  go: string
  onGo(): void
}

function FlyCard({ label, tag, title, blurb, points, go, onGo }: FlyCardProps) {
  return (
    <button type="button" className="fly-card" aria-label={label} onClick={onGo}>
      <span className="fly-card-tag">
        <span>{tag}</span>
      </span>
      <h3>{title}</h3>
      <p>{blurb}</p>
      <ul>
        {points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <span className="fly-go">{go}</span>
    </button>
  )
}

/** Fly: pick the kind of flying. */
function FlyHub() {
  const goToMainMenu = useGameStore((s) => s.goToMainMenu)
  const goToCommercialAirport = useGameStore((s) => s.goToCommercialAirport)
  const goToCareer = useGameStore((s) => s.goToCareer)
  return (
    <div className="screen screen-scroll theme-warm fly-hub">
      <div className="fly-top">
        <div>
          <h2 className="fly-title">Fly</h2>
          <p className="fly-sub">Choose where you fly</p>
        </div>
        <button type="button" className="btn fly-back" onClick={goToMainMenu}>
          Back to menu
        </button>
      </div>
      <div className="fly-cards" aria-label="Where to fly">
        <FlyCard
          label="Commercial Flight"
          tag="New Delhi"
          title="Commercial Flight"
          blurb="Real Delhi: Indira Gandhi International Airport and the city round it, in 3D. Pick the airport, the aircraft and how you start."
          points={['Airliners and business jets', 'Gate departure, cold and dark, or a quick departure on the runway', 'The controller gives you the runway']}
          go="Choose the airport"
          onGo={() => (IS_CITY_WORLD ? goToCommercialAirport() : switchWorld('delhi', 'commercialAirport'))}
        />
        <FlyCard
          label="Career"
          tag="Aviation career"
          title="Career"
          blurb="Earn experience, ranks and licences. Fly medevac, search and rescue, firefighting, cargo, VIP charter and airline missions."
          points={['Ranks from Student Pilot to Aviation Legend', 'Certifications unlock missions and aircraft', 'Achievements, logbook and league events']}
          go="Open career"
          onGo={() => (IS_MAIN_WORLD ? goToCareer() : switchWorld('main', 'career'))}
        />
      </div>
    </div>
  )
}

/** Modes that exist on both maps' pages; the gate modes and the ring course belong to the main island. */
const WAR_HIDDEN_MODES: readonly GameMode[] = ['arrival', 'rings']

/** The Warzone's single page: aircraft, airport and modes together (the commercial flight has a page for each). */
function WarModeSelect() {
  const startFlight = useGameStore((s) => s.startFlight)
  const goToFlyHub = useGameStore((s) => s.goToFlyHub)
  const bestScores = useGameStore((s) => s.bestScores)
  const aircraftId = useGameStore((s) => s.aircraftId)
  const selectAircraft = useGameStore((s) => s.selectAircraft)
  // The Warzone flies the military fleet only.
  useEffect(() => {
    if (IS_WAR_WORLD && !isMilitary(aircraftId)) selectAircraft('f22')
  }, [aircraftId, selectAircraft])
  return (
    <div className="screen screen-scroll theme-warm">
      <div className="mode-header">
        <h2>{IS_WAR_WORLD ? 'Warzone' : 'Commercial Flight'}</h2>
        <button type="button" className="btn" onClick={goToFlyHub}>
          Back
        </button>
      </div>
      <Hangar civil={!IS_WAR_WORLD} />
      <AirportPicker />
      <div className="mode-setup">
        <span className="ready-label">Your setup</span>
        <SetupSummary />
      </div>
      <div className="mode-grid">
        {GAME_MODES.filter((m) => m.kind === 'challenge' && !(IS_WAR_WORLD && WAR_HIDDEN_MODES.includes(m.id)) && modeOffered(m.id, aircraftId)).map((m) => {
          const best = bestScores[m.id]
          const where = MODE_WHERE[m.id]
          return (
            <article key={m.id} className="panel mode-card" aria-label={m.name}>
              <h3>{m.name}</h3>
              <p className="tagline">{m.tagline}</p>
              <ul className="objectives">
                {m.objectives.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
              <div className="mode-chips">
                {where && (
                  <span className={m.id === 'rings' ? 'chip fixed' : 'chip'} data-testid="mode-where">
                    {where}
                  </span>
                )}
                <span className="chip">{m.timeLimit === null ? 'No time limit' : `${formatTime(m.timeLimit)} limit`}</span>
                {best !== undefined && <span className="chip best">Best {Math.round(best)}</span>}
              </div>
              <button
                type="button"
                className="btn primary"
                aria-label={`Start ${m.name}`}
                onClick={() => startFlight(m.id)}
              >
                Start
              </button>
            </article>
          )
        })}
      </div>
    </div>
  )
}

/** The autopilot panel, except while the aircraft is on its stand with a turnaround to do: there the ground panel needs the room. */
function AutopilotUnlessAtStand() {
  const t = useTelemetry()
  const g = t.ground
  if (g?.services && ['coldDark', 'pushback', 'starting', 'parked', 'parking'].includes(g.phase)) return null
  return <AutopilotPanel />
}

function PauseMenu() {
  const resume = useGameStore((s) => s.resume)
  const restartFlight = useGameStore((s) => s.restartFlight)
  const openOverlay = useGameStore((s) => s.openOverlay)
  const quitToMenu = useGameStore((s) => s.quitToMenu)
  const mpStatus = useMultiplayerStore((s) => s.status)
  const mpMode = useMultiplayerStore((s) => s.mode)
  // Back returns to the last screen seen before the flight began. Leaving an online sky first, and a single-player dogfight goes to its lobby.
  const back = () => {
    if (mpStatus !== 'idle' && mpStatus !== 'error') {
      const mp = useMultiplayerStore.getState()
      if (mpMode === 'dogfight' && (mp.solo || mp.bots)) exitToDogfightMenu()
      else {
        useMultiplayerStore.getState().leaveSky()
        useGameStore.getState().leaveFlight()
      }
    } else useGameStore.getState().leaveFlight()
  }
  return (
    <div className="screen screen-center scrim" role="dialog" aria-modal="true" aria-label="Paused">
      <div className="panel menu-panel">
        <h2>Paused</h2>
        <div className="menu-buttons">
          <button type="button" className="btn primary" autoFocus onClick={resume}>
            Resume
          </button>
          <button type="button" className="btn" onClick={restartFlight}>
            Restart
          </button>
          <button type="button" className="btn" onClick={() => openOverlay('settings')}>
            Settings
          </button>
          <button type="button" className="btn" onClick={() => openOverlay('controls')}>
            Controls
          </button>
          <button type="button" className="btn" onClick={() => openOverlay('howItWorks')}>
            Operating Manual
          </button>
          <button type="button" className="btn" onClick={back}>
            Back
          </button>
          <button type="button" className="btn danger" onClick={quitToMenu}>
            Main Menu
          </button>
        </div>
        <RoomOwner />
      </div>
    </div>
  )
}

function Results() {
  const result = useGameStore((s) => s.result)
  const newBest = useGameStore((s) => s.newBest)
  const bestScores = useGameStore((s) => s.bestScores)
  const units = useGameStore((s) => s.settings.units)
  const restartFlight = useGameStore((s) => s.restartFlight)
  const goToModeSelect = useGameStore((s) => s.goToModeSelect)
  const goToFlightSchool = useGameStore((s) => s.goToFlightSchool)
  const goToCareer = useGameStore((s) => s.goToCareer)
  const quitToMenu = useGameStore((s) => s.quitToMenu)
  if (!result) return null
  const best = bestScores[result.mode]
  const isLesson = LESSON_MODES.includes(result.mode)
  return (
    <div className="screen screen-center scrim">
      <div className={`panel results-panel outcome-${result.outcome}`}>
        <div className="outcome-tag">{result.outcome === 'success' ? 'Success' : 'Failed'}</div>
        <h2>{result.headline}</h2>
        {result.reason &&
          (isLesson ? (
            <div className="coach-tip" data-testid="coach-tip">
              <div className="coach-tip-label">Coach&apos;s tip</div>
              <p>{result.reason}</p>
            </div>
          ) : (
            <p className="reason">{result.reason}</p>
          ))}
        <div className="score-row">
          <div className="score">
            <span className="score-label">Score</span>
            <span className="score-value" data-testid="result-score">
              {Math.round(result.score)}
            </span>
          </div>
          {newBest && <span className="badge">New best!</span>}
          {best !== undefined && (
            <div className="score">
              <span className="score-label">Best</span>
              <span className="score-value small" data-testid="result-best">
                {Math.round(best)}
              </span>
            </div>
          )}
        </div>
        <dl className="stats">
          <div>
            <dt>Time</dt>
            <dd>{formatTime(result.timeSec)}</dd>
          </div>
          {result.stats.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd>{formatStat(s, units)}</dd>
            </div>
          ))}
        </dl>
        <div className="menu-buttons row">
          <button type="button" className="btn primary" autoFocus onClick={restartFlight}>
            {isLesson ? 'Try again' : 'Retry'}
          </button>
          {isLesson ? (
            <button type="button" className="btn" onClick={goToFlightSchool}>
              Flight School
            </button>
          ) : result.mode === 'job' ? (
            <button type="button" className="btn" onClick={goToCareer}>
              Back to Career
            </button>
          ) : (
            <button type="button" className="btn" onClick={goToModeSelect}>
              Choose Mode
            </button>
          )}
          <button type="button" className="btn" onClick={quitToMenu}>
            Main Menu
          </button>
        </div>
      </div>
    </div>
  )
}

interface SegmentedProps<T extends string> {
  disabled?: boolean
  label: string
  value: T
  options: readonly T[]
  /** Button text for options whose name is not just the value capitalised. */
  names?: Partial<Record<T, string>>
  onChange(value: T): void
}

function Segmented<T extends string>({ label, value, options, names, disabled, onChange }: SegmentedProps<T>) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={o === value}
          className={o === value ? 'seg-btn active' : 'seg-btn'}
          disabled={disabled}
          onClick={() => onChange(o)}
        >
          {names?.[o] ?? cap(o)}
        </button>
      ))}
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      {children}
    </div>
  )
}

const UNITS: readonly Units[] = ['imperial', 'metric']

/** Every setting and the reset buttons, shared by the Settings page (main menu) and the pop-up in the pause menu. */
function SettingsFields() {
  const labelMode = useProcedure((s) => s.labelMode)
  const crewMuted = useCrewVoice((s) => s.muted)
  const settings = useGameStore((s) => s.settings)
  const fighter = useGameStore((s) => isFighter(s.aircraftId))
  // Re-rendered when what decides G-LOC changes.
  useMultiplayerStore(() => JSON.stringify(glocRule()))
  const setRoomGloc = useMultiplayerStore((s) => s.setRoomGloc)
  const gloc = glocRule()
  const updateSettings = useGameStore((s) => s.updateSettings)
  const resetSettings = useGameStore((s) => s.resetSettings)
  const clearBestScores = useGameStore((s) => s.clearBestScores)
  const [confirming, setConfirming] = useState(false)
  const uid = useId()
  return (
    <>
        <Field label="Graphics quality">
          <Segmented
            label="Graphics quality"
            value={settings.quality}
            options={QUALITY_LEVELS}
            onChange={(quality) => updateSettings({ quality })}
          />
        </Field>
        <Field label="Shadows">
          <Segmented
            label="Shadows"
            value={settings.shadows ? 'on' : 'off'}
            options={['off', 'on'] as const}
            onChange={(v) => updateSettings({ shadows: v === 'on' })}
          />
          <span className="note">Off: faster on laptop graphics. Low graphics quality has no shadows either way.</span>
        </Field>
        <Field label="G-LOC Enabled">
          <Segmented
            label="G-LOC Enabled"
            value={gloc.on && fighter ? 'on' : 'off'}
            options={['off', 'on'] as const}
            disabled={!fighter || !gloc.canChange}
            onChange={(v) => (gloc.by === 'room' ? setRoomGloc(v === 'on') : updateSettings({ gloc: v === 'on' }))}
          />
          <span className="note">
            {!fighter
              ? 'Choose a fighter aircraft to turn this on.'
              : gloc.by === 'hard'
                ? 'Always on in Hard.'
                : gloc.by === 'room'
                  ? gloc.canChange
                    ? 'You own this room: this applies to everyone in it.'
                    : 'The room owner decides this for everyone.'
                  : 'Grey-out, blackout and red-out from hard manoeuvres.'}
          </span>
        </Field>
        <Field label="Units">
          <Segmented
            label="Units"
            value={settings.units}
            options={UNITS}
            onChange={(units) => updateSettings({ units })}
          />
        </Field>
        <Field label="Time of day">
          <Segmented
            label="Time of day"
            value={settings.timeOfDay}
            options={TIMES_OF_DAY}
            onChange={(timeOfDay) => updateSettings({ timeOfDay })}
          />
        </Field>
        <Field label="Weather">
          <Segmented
            label="Weather"
            value={settings.weather}
            options={WEATHERS}
            names={WEATHER_LABEL}
            onChange={(weather) => updateSettings({ weather })}
          />
        </Field>
        <Field label="Dynamic weather">
          <Segmented
            label="Dynamic weather"
            value={settings.dynamicWeather ? 'on' : 'off'}
            options={['off', 'on'] as const}
            onChange={(v) => updateSettings({ dynamicWeather: v === 'on' })}
          />
          <span className="note">On: the weather changes by itself as you fly, one step at a time, and your chosen weather is back when the flight ends.</span>
        </Field>
        <Field label="Wind">
          <Segmented
            label="Wind"
            value={settings.wind}
            options={WIND_SETTINGS}
            onChange={(wind) => updateSettings({ wind })}
          />
        </Field>
        <Field label="Resolution">
          <Segmented
            label="Resolution"
            value={settings.resolution}
            options={['auto', 'smooth', 'native'] as const}
            onChange={(resolution) => updateSettings({ resolution })}
          />
        </Field>
        <Field label="Auto quality">
          <Segmented
            label="Auto quality"
            value={settings.autoQuality}
            options={['off', 'on'] as const}
            onChange={(autoQuality) => updateSettings({ autoQuality })}
          />
        </Field>
        <Field label="Default camera">
          <Segmented
            label="Default camera"
            value={settings.defaultCamera}
            options={CAMERA_MODES}
            onChange={(defaultCamera) => updateSettings({ defaultCamera })}
          />
        </Field>
        <label className="check">
          <input type="checkbox" checked={!crewMuted} onChange={(e) => useCrewVoice.getState().setMuted(!e.target.checked)} />
          Crew voices (first officer, second officer, ground control, cabin crew)
        </label>
        <label className="check">
          Cockpit labels
          <select value={labelMode} onChange={(e) => useProcedure.getState().setLabelMode(e.target.value as LabelMode)}>
            <option value="normal">Normal: names on hover</option>
            <option value="training">Training: labels on the controls in use</option>
            <option value="advanced">Advanced: hover only, no hints</option>
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.assists}
            onChange={(e) => updateSettings({ assists: e.target.checked })}
          />
          Flight assists (tail-strike guard)
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.voiceCallouts}
            onChange={(e) => updateSettings({ voiceCallouts: e.target.checked })}
          />
          Voice callouts
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.invertPitch}
            onChange={(e) => updateSettings({ invertPitch: e.target.checked })}
          />
          Invert pitch
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.showHud}
            onChange={(e) => updateSettings({ showHud: e.target.checked })}
          />
          Show HUD
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.showInstruments}
            onChange={(e) => updateSettings({ showInstruments: e.target.checked })}
          />
          Show instruments
        </label>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-sens`}>
            Mouse sensitivity: {settings.mouseSensitivity.toFixed(1)}x
          </label>
          <input
            id={`${uid}-sens`}
            type="range"
            min={0.2}
            max={3}
            step={0.1}
            value={settings.mouseSensitivity}
            onChange={(e) => updateSettings({ mouseSensitivity: Number(e.target.value) })}
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-vol`}>
            Sound volume: {settings.masterVolume === 0 ? 'muted' : `${Math.round(settings.masterVolume * 100)}%`}
          </label>
          <input
            id={`${uid}-vol`}
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.masterVolume}
            onChange={(e) => updateSettings({ masterVolume: Number(e.target.value) })}
          />
        </div>
        <div className="menu-buttons row">
          <button type="button" className="btn" onClick={resetSettings}>
            Reset to defaults
          </button>
          {confirming ? (
            <span className="confirm" role="group" aria-label="Confirm clearing best scores">
              <span>Clear all best scores?</span>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  clearBestScores()
                  setConfirming(false)
                }}
              >
                Yes, clear
              </button>
              <button type="button" className="btn" onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </span>
          ) : (
            <button type="button" className="btn" onClick={() => setConfirming(true)}>
              Clear best scores
            </button>
          )}
        </div>
    </>
  )
}

/** The pop-up over a flight (pause menu). */
function SettingsPanel() {
  const closeOverlay = useGameStore((s) => s.closeOverlay)
  return (
    <div className="screen screen-center scrim overlay" role="dialog" aria-modal="true" aria-label="Settings">
      <div className="panel dialog-panel">
        <h2>Settings</h2>
        <SettingsFields />
        <div className="menu-buttons row">
          <button type="button" className="btn primary" onClick={closeOverlay}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}

/** The Settings page of the main menu, with its own address. */
function SettingsPage() {
  const goToMainMenu = useGameStore((s) => s.goToMainMenu)
  return (
    <div className="screen screen-scroll theme-warm manual-page">
      <div className="fly-top">
        <div>
          <h2 className="fly-title">Settings</h2>
          <p className="fly-sub">Quality, wind, units and more. Changes apply at once and are remembered.</p>
        </div>
        <button type="button" className="btn fly-back" onClick={goToMainMenu}>
          Back to menu
        </button>
      </div>
      <div className="panel settings-page">
        <SettingsFields />
      </div>
    </div>
  )
}

function ControlsPanel() {
  const closeOverlay = useGameStore((s) => s.closeOverlay)
  const goToKeybindings = useGameStore((s) => s.goToKeybindings)
  return (
    <div className="screen screen-center scrim overlay" role="dialog" aria-modal="true" aria-label="Controls">
      <div className="panel dialog-panel">
        <h2>Controls</h2>
        <table className="controls-table">
          <thead>
            <tr>
              <th scope="col">Action</th>
              <th scope="col">Keys</th>
            </tr>
          </thead>
          <tbody>
            {ALL_BINDINGS.map(({ action, keys }) => (
              <tr key={action}>
                <th scope="row">{action}</th>
                <td>{keys}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="note">Hold the mouse button and drag to look around in free camera mode.</p>
        <p className="note">{AFTERBURNER_NOTE}</p>
        <p className="note">The list shows the default keys. If you changed some, they are on the Customise keys page.</p>
        <div className="menu-buttons row">
          <button type="button" className="btn primary" autoFocus onClick={closeOverlay}>
            Close
          </button>
          <button type="button" className="btn" onClick={goToKeybindings}>
            Customise keys
          </button>
        </div>
      </div>
    </div>
  )
}

/** All DOM UI. Renders from store state; HUD and instruments subscribe to telemetry themselves. */
import { FlightLoading } from './FlightLoading'
import { LongHaulPanel } from './LongHaulPanel'

export function GameUI() {
  // In a dogfight arena, leaving it (the multiplayer hub, the main menu...) returns the page to the main world and its plain address.
  useEffect(() => watchArenaExit(), [])
  const screen = useGameStore((s) => s.screen)
  const overlay = useGameStore((s) => s.overlay)
  const paused = useGameStore((s) => s.paused)
  const terrainReady = useTerrainLoad((s) => s.ready)
  const mode = useGameStore((s) => s.mode)
  const showHud = useGameStore((s) => s.settings.showHud)
  const weather = useGameStore((s) => s.settings.weather)
  // The 3D flight deck replaces the flat gauges in the cockpit view.
  const showInstruments = useGameStore((s) => s.settings.showInstruments && (s.cameraMode !== 'cockpit' || hasPanelDeck(s.aircraftId)))
  // The dogfight (online or against the AI) is about the fight: no airport tasks.
  const inDogfight = useMultiplayerStore((s) => s.mode === 'dogfight' && (s.status === 'inSky' || s.status === 'reconnecting'))
  // Career missions are flown by hand: no autopilot panel.
  // Career missions and races, and every online mode (free flight, races, dogfights): flown by hand.
  const inMission = useGameStore((s) => s.mode === 'job' && (!!s.job?.mission || !!s.job?.race))
  // The online race is about the pylons: no airport tasks (ground operations, ATC, jobs).
  const inOnlineRace = useMultiplayerStore((s) => s.mode === 'race' && (s.status === 'inSky' || s.status === 'reconnecting'))
  // Domination is about the airbases: no airport tasks (ground operations, ATC, jobs) and no autopilot either.
  const inDominationSky = useMultiplayerStore((s) => s.mode === 'dogfight' && s.domination && !s.solo && (s.status === 'inSky' || s.status === 'reconnecting'))
  const onlineSky = useMultiplayerStore((s) => s.status === 'inSky' || s.status === 'reconnecting')
  const online = useMultiplayerStore(
    (s) => s.status === 'inSky' || s.status === 'reconnecting' || s.connectionLost,
  )

  return (
    <div className="game-ui">
      <PageBackdrop />
      {screen === 'mainMenu' && <MainMenu />}
      {screen === 'flyHub' && <FlyHub />}
      {screen === 'commercialAirport' && <CommercialAirport />}
      {screen === 'commercialDestination' && <CommercialDestination />}
      {screen === 'commercialAircraft' && <CommercialAircraft />}
      {screen === 'modeSelect' && (IS_WAR_WORLD ? <WarModeSelect /> : <CommercialModes />)}
      {screen === 'flightSchool' && <FlightSchool />}
      {screen === 'multiplayer' && <MultiplayerLobby />}
      {screen === 'multiplayerHub' && <MultiplayerHub />}
      {screen === 'career' && <CareerScreen />}
      {screen === 'manual' && <OperatingManual />}
      {screen === 'credits' && <CreditsScreen />}
      {screen === 'keybindings' && <KeyBindingsPage />}
      {screen === 'settings' && <SettingsPage />}
      {screen === 'flight' && (
        <>
          <SpeedVignette />
          <LongHaulPanel />
          <FlightLoading />
          {weather === 'thunderstorm' && <LightningFlash />}
          {showHud && <Hud />}
          {showHud && !inDogfight && !inMission && !onlineSky && <AutopilotUnlessAtStand />}
          {showInstruments && <InstrumentPanel />}
          {!inOnlineRace && !inDominationSky && <GroundOpsPanel />}
          <GliderVario />
          {!terrainReady && (
            <div className="terrain-loading" role="status">
              Loading terrain…
            </div>
          )}
          <ForfeitTask />
          <CarrierBanner />
          {inDominationSky && <ZoneWarning />}
          <CatapultChoice />
          {mode === 'freeFlight' && !IS_WAR_WORLD && !inDogfight && !inOnlineRace && <FreeJobs />}
          {online && <MultiplayerHud />}
          {!inOnlineRace && !inDominationSky && <DepartureDriver />}
          {!inOnlineRace && !inDominationSky && <FlightCrewDriver />}
          {!inOnlineRace && !inDominationSky && <DeparturePanel />}
          <HotspotTip />
          {!inOnlineRace && !inDominationSky && <GateIntro />}
          <CrewCaption />
          <ControlLabelLayer />
          {inDogfight && <DogfightRadar />}
          {inDogfight && <LockWarning />}
          {inDogfight && <BattleVerdict />}
          {inDogfight && terrainReady && !paused && overlay === 'none' && <LockReticle />}
          {inDogfight && <CombatFeedback />}
          <GEffects />
          {paused && <PauseMenu />}
        </>
      )}
      {screen === 'results' && <Results />}
      <SocialToast />
      {overlay === 'settings' && <SettingsPanel />}
      {overlay === 'controls' && <ControlsPanel />}
      {overlay === 'howItWorks' && <HowItWorks />}
      {overlay === 'map' && <WorldMap />}
    </div>
  )
}
