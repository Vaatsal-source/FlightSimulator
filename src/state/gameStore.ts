/**
 * Low-frequency application state: screens, overlays, pause, camera mode,
 * settings and best scores. High-frequency flight data lives in telemetry.ts.
 * Owned by the orchestrator; UI components call these actions directly.
 */

import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import { QUALITY_LEVELS, type Quality } from '../config/quality'
import { AIRCRAFT_IDS, getAircraft, runwayNeeded, type AircraftId } from '../config/aircraftCatalog'
import { AIRPORTS, HOME_AIRPORT_ID, getAirport } from '../config/airports'
import { getRunwayEnd, runwayEnds } from '../game/airportGeometry'
import type { Job } from '../game/jobs'
import { GAME_MODES } from '../game/modes'
import { CAMERA_MODES, type CameraMode, type FlightResult, type GameMode } from '../game/types'
import { WIND_SETTINGS, type WindSetting } from '../game/wind'
import { TIMES_OF_DAY, WEATHERS, type TimeOfDay, type Weather } from '../world/types'

/** The Multiplayer menu has three pages: the modes, the dogfight choices (single player / online / leaderboard) and the leaderboard. */
export type HubView = 'modes' | 'dogfight' | 'onlineMode' | 'raceMode' | 'board' | 'domination' | 'strike'
export type Screen = 'mainMenu' | 'flyHub' | 'commercialAirport' | 'commercialDestination' | 'commercialAircraft' | 'modeSelect' | 'commercial' | 'flightSchool' | 'multiplayer' | 'multiplayerHub' | 'career' | 'manual' | 'credits' | 'keybindings' | 'settings' | 'flight' | 'results'
/** Modal panels that can sit on top of any screen. */
export type Overlay = 'none' | 'settings' | 'controls' | 'howItWorks' | 'map'
/** imperial = knots, feet, ft/min. metric = km/h, metres, m/s. */
export type Units = 'imperial' | 'metric'

export interface Settings {
  quality: Quality
  /** Off removes the sun's shadows (aircraft, buildings, trees) for more frames per second. The low quality level has none either way. */
  shadows: boolean
  /** Fighters only: the pilot greys out, blacks out or reds out under hard g (game/gloc.ts). */
  gloc: boolean
  units: Units
  /** When true, Up/W pulls the nose up instead of pushing it down. */
  invertPitch: boolean
  showHud: boolean
  /** Cockpit instrument panel overlay. */
  showInstruments: boolean
  /** Camera used when a flight starts. */
  defaultCamera: CameraMode
  /** Free-look mouse sensitivity multiplier, 0.2..3. */
  mouseSensitivity: number
  /** Sound effects volume 0..1 (0 = muted). */
  masterVolume: number
  timeOfDay: TimeOfDay
  weather: Weather
  /** The weather keeps changing by itself during a flight (step by step, every few minutes); the chosen weather is put back afterwards. */
  dynamicWeather: boolean
  /** Strength of the wind (its direction depends on the airport). */
  wind: WindSetting
  /** 'auto' lowers the render resolution when frames run under about 55 fps (down to 65%); 'smooth' aims a little higher and may go down to 60%; 'native' always renders at full sharpness (unless there is no GPU). */
  resolution: 'auto' | 'smooth' | 'native'
  /** 'on' lets the game lower the quality tier by itself when it cannot keep up at the lowest resolution. */
  autoQuality: 'off' | 'on'
  /** Flight assists (tail-strike guard on the take-off roll). Always on in Flight School. */
  assists: boolean
  /** Spoken cockpit callouts ("Rotate", "50, 40, 30...", "Retard"). */
  voiceCallouts: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'medium',
  shadows: true,
  gloc: false,
  units: 'imperial',
  invertPitch: false,
  showHud: true,
  showInstruments: true,
  defaultCamera: 'chase',
  mouseSensitivity: 1,
  masterVolume: 0.6,
  timeOfDay: 'noon',
  weather: 'clear',
  dynamicWeather: false,
  wind: 'light',
  resolution: 'auto',
  autoQuality: 'off',
  assists: true,
  voiceCallouts: true,
}

export interface GameState {
  screen: Screen
  overlay: Overlay
  mode: GameMode
  /** Only meaningful while screen === 'flight'. */
  paused: boolean
  cameraMode: CameraMode
  /** Increments on every start and restart; the flight session resets when it changes. */
  flightId: number
  result: FlightResult | null
  /** True when `result` set a new best score for its mode. */
  newBest: boolean
  bestScores: Partial<Record<GameMode, number>>
  settings: Settings
  /** Airport where Free Flight and Take-off start and the Landing Challenge ends. */
  airportId: string
  /** Runway end designator at that airport, e.g. "36" or "09". */
  runwayEnd: string
  /** Aircraft to fly (persisted). */
  aircraftId: AircraftId
  /** The commercial job being flown (mode 'job'); kept so a retry flies the same one. */
  job: Job | null

  selectAircraft(aircraftId: AircraftId): void

  /** Choose the airport (and optionally the runway end; defaults to its lower-numbered end). */
  selectAirport(airportId: string, runwayEnd?: string): void

  goToMainMenu(): void
  goToFlyHub(): void
  goToModeSelect(): void
  /** The steps of a commercial flight: the airport (and the runway the controller gives), then the aircraft, then the mode (`goToModeSelect`). */
  goToCommercialAirport(): void
  goToCommercialAircraft(): void
  goToCommercialDestination(): void
  goToCommercial(): void
  /** Start a commercial job: the airport and runway become its departure runway. */
  startJob(job: Job): void
  goToFlightSchool(): void
  goToMultiplayer(): void
  /** Multiplayer: choose free flight, air / rally races or dogfight. */
  /** Open the Multiplayer menu on one of its pages (the modes unless told otherwise). */
  goToMultiplayerHub(view?: HubView): void
  hubView: HubView
  setHubView(view: HubView): void
  /** Career mode: profile, missions, licences, achievements and the league. */
  goToCareer(): void
  goToManual(): void
  goToCredits(): void
  goToKeybindings(): void
  goToSettings(): void
  /** Back from the Career screen: to the screen it was opened from (the main menu or the Fly page). */
  leaveCareer(): void
  openOverlay(overlay: Exclude<Overlay, 'none'>): void
  closeOverlay(): void
  startFlight(mode: GameMode): void
  restartFlight(): void
  pause(): void
  resume(): void
  togglePause(): void
  quitToMenu(): void
  /** Back from the pause menu: to the last screen seen before the flight began (the lobby, the mode list, Career, Flight School...). */
  leaveFlight(): void
  /** Called by the session when a flight ends. Ignored unless a flight is running. */
  finishFlight(result: FlightResult): void
  setCameraMode(mode: CameraMode): void
  cycleCamera(): void
  updateSettings(patch: Partial<Settings>): void
  resetSettings(): void
  toggleHud(): void
  toggleInstruments(): void
  clearBestScores(): void
}

const memoryStorage = new Map<string, string>()

/** localStorage when available, in-memory otherwise (tests, private mode). */
const safeStorage: StateStorage = {
  getItem: (name) => {
    try {
      const value = globalThis.localStorage?.getItem(name)
      if (value != null) return value
    } catch {
      // storage blocked
    }
    return memoryStorage.get(name) ?? null
  },
  setItem: (name, value) => {
    memoryStorage.set(name, value)
    try {
      globalThis.localStorage?.setItem(name, value)
    } catch {
      // storage blocked or full
    }
  },
  removeItem: (name) => {
    memoryStorage.delete(name)
    try {
      globalThis.localStorage?.removeItem(name)
    } catch {
      // storage blocked
    }
  },
}

type PersistedSlice = Pick<GameState, 'settings' | 'bestScores' | 'aircraftId'>

const UNITS: readonly Units[] = ['imperial', 'metric']

function oneOf<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** Stored data may be stale or hand-edited: keep only valid fields, default the rest. */
export function sanitizeSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS
  if (!raw || typeof raw !== 'object') return d
  const r = raw as Record<string, unknown>
  const sens = r.mouseSensitivity
  const vol = r.masterVolume
  return {
    quality: oneOf(r.quality, QUALITY_LEVELS, d.quality),
    shadows: bool(r.shadows, d.shadows),
    gloc: bool(r.gloc, d.gloc),
    units: oneOf(r.units, UNITS, d.units),
    invertPitch: bool(r.invertPitch, d.invertPitch),
    showHud: bool(r.showHud, d.showHud),
    showInstruments: bool(r.showInstruments, d.showInstruments),
    defaultCamera: oneOf(r.defaultCamera, CAMERA_MODES, d.defaultCamera),
    mouseSensitivity:
      typeof sens === 'number' && Number.isFinite(sens) ? Math.min(3, Math.max(0.2, sens)) : d.mouseSensitivity,
    masterVolume: typeof vol === 'number' && Number.isFinite(vol) ? Math.min(1, Math.max(0, vol)) : d.masterVolume,
    timeOfDay: oneOf(r.timeOfDay, TIMES_OF_DAY, d.timeOfDay),
    weather: oneOf(r.weather, WEATHERS, d.weather),
    dynamicWeather: bool(r.dynamicWeather, d.dynamicWeather),
    wind: oneOf(r.wind, WIND_SETTINGS, d.wind),
    resolution: oneOf(r.resolution, ['auto', 'smooth', 'native'] as const, d.resolution),
    autoQuality: oneOf(r.autoQuality, ['off', 'on'] as const, d.autoQuality),
    assists: bool(r.assists, d.assists),
    voiceCallouts: bool(r.voiceCallouts, d.voiceCallouts),
  }
}

export function sanitizeBestScores(raw: unknown): Partial<Record<GameMode, number>> {
  const out: Partial<Record<GameMode, number>> = {}
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Record<string, unknown>
  for (const { id } of GAME_MODES) {
    const v = r[id]
    if (typeof v === 'number' && Number.isFinite(v)) out[id] = v
  }
  return out
}

/** The menu screen a flight was started from (see leaveFlight). */
let lastMenu: Screen = 'modeSelect'
export const getLastMenu = (): Screen => lastMenu
/** For a flight resumed after a reload (router.ts): the page has not seen the menu it was started from. */
export const setLastMenu = (screen: Screen): void => {
  lastMenu = screen
}

export const useGameStore = create<GameState>()(
  persist(
    (set, get) => ({
      screen: 'mainMenu',
      overlay: 'none',
      mode: 'freeFlight',
      paused: false,
      cameraMode: DEFAULT_SETTINGS.defaultCamera,
      flightId: 0,
      result: null,
      newBest: false,
      bestScores: {},
      settings: DEFAULT_SETTINGS,
      airportId: HOME_AIRPORT_ID,
      runwayEnd: runwayEnds(getAirport(HOME_AIRPORT_ID))[0].designator,

      aircraftId: 'a320',
      job: null,
      selectAircraft: (aircraftId) =>
        set((s) => {
          // An aircraft that cannot use the current field (airliners on a ship, a floatplane on a runway, a wheeled aircraft at a seaport) is moved to one it can.
          const here = getAirport(s.airportId)
          if (runwayNeeded(getAircraft(aircraftId), here.class) === Infinity) {
            const next = AIRPORTS.find((a) => runwayNeeded(getAircraft(aircraftId), a.class) !== Infinity && (getAircraft(aircraftId).floats ? a.class === 'seaport' : a.id === HOME_AIRPORT_ID))
            const target = next ?? getAirport(HOME_AIRPORT_ID)
            return { aircraftId, airportId: target.id, runwayEnd: runwayEnds(target)[0].designator }
          }
          return { aircraftId }
        }),

      selectAirport: (airportId, runwayEnd) => {
        // An aircraft that cannot use this kind of field (airliner on a ship, anything but a floatplane at a seaport) is refused.
        const a = getAirport(airportId)
        if (runwayNeeded(getAircraft(get().aircraftId), a.class) === Infinity) return
        set({ airportId, runwayEnd: getRunwayEnd(airportId, runwayEnd ?? '').designator })
      },

      goToMainMenu: () => set({ screen: 'mainMenu', overlay: 'none', paused: false, result: null, newBest: false }),
      goToFlyHub: () => set({ screen: 'flyHub', overlay: 'none', paused: false, result: null, newBest: false }),
      goToModeSelect: () =>
        set({ screen: 'modeSelect', overlay: 'none', paused: false, result: null, newBest: false }),
      goToCommercialAirport: () => set({ screen: 'commercialAirport', overlay: 'none', paused: false, result: null, newBest: false }),
      goToCommercialDestination: () => set({ screen: 'commercialDestination', overlay: 'none', paused: false, result: null, newBest: false }),
      goToCommercialAircraft: () => set({ screen: 'commercialAircraft', overlay: 'none', paused: false, result: null, newBest: false }),
      goToCommercial: () =>
        set({ screen: 'commercial', overlay: 'none', paused: false, result: null, newBest: false }),
      startJob: (job) =>
        set((s) => ({
          screen: 'flight',
          overlay: 'none',
          mode: 'job',
          job,
          airportId: job.fromId,
          runwayEnd: getRunwayEnd(job.fromId, job.fromEnd).designator,
          paused: false,
          result: null,
          newBest: false,
          cameraMode: s.settings.defaultCamera,
          flightId: s.flightId + 1,
        })),
      goToFlightSchool: () =>
        set({ screen: 'flightSchool', overlay: 'none', paused: false, result: null, newBest: false }),
      goToMultiplayer: () =>
        set({ screen: 'multiplayer', overlay: 'none', paused: false, result: null, newBest: false }),
      hubView: 'modes',
      setHubView: (hubView) => set({ hubView }),
      goToMultiplayerHub: (view) => set({ screen: 'multiplayerHub', hubView: view === 'dogfight' || view === 'onlineMode' || view === 'raceMode' || view === 'board' || view === 'domination' || view === 'strike' ? view : 'modes', overlay: 'none', paused: false, result: null, newBest: false }),
      goToCareer: () => {
        set({ screen: 'career', overlay: 'none', paused: false, result: null, newBest: false })
      },
      goToManual: () => set({ screen: 'manual', overlay: 'none', paused: false, result: null, newBest: false }),
      goToCredits: () => set({ screen: 'credits', overlay: 'none', paused: false, result: null, newBest: false }),
      goToSettings: () => set({ screen: 'settings', overlay: 'none', paused: false, result: null, newBest: false }),
      goToKeybindings: () => set({ screen: 'keybindings', overlay: 'none', paused: false, result: null, newBest: false }),
      leaveCareer: () => get().goToMainMenu(),
      openOverlay: (overlay) => set({ overlay }),
      closeOverlay: () => set({ overlay: 'none' }),

      startFlight: (mode) =>
        set((s) => {
          // The persisted aircraft may not suit the field (a floatplane on a runway): move to one it can use.
          const ac = getAircraft(s.aircraftId)
          const unfit = runwayNeeded(ac, getAirport(s.airportId).class) === Infinity
          const target = unfit ? (AIRPORTS.find((a) => ac.floats && a.class === 'seaport') ?? getAirport(HOME_AIRPORT_ID)) : null
          return {
            screen: 'flight' as const,
            overlay: 'none' as const,
            mode,
            paused: false,
            result: null,
            newBest: false,
            cameraMode: s.settings.defaultCamera,
            flightId: s.flightId + 1,
            ...(target ? { airportId: target.id, runwayEnd: runwayEnds(target)[0].designator } : {}),
          }
        }),

      /** Only from a running flight or its results; elsewhere there is nothing to restart. */
      restartFlight: () => {
        const s = get()
        if (s.screen !== 'flight' && s.screen !== 'results') return
        set({ screen: 'flight', overlay: 'none', paused: false, result: null, newBest: false, flightId: s.flightId + 1 })
      },

      pause: () => {
        if (get().screen === 'flight') set({ paused: true })
      },
      resume: () => set({ paused: false, overlay: 'none' }),
      togglePause: () => {
        const s = get()
        if (s.screen !== 'flight') return
        set(s.paused ? { paused: false, overlay: 'none' } : { paused: true })
      },

      leaveFlight: () => {
        const to = lastMenu
        const g = get()
        if (to === 'mainMenu') g.goToMainMenu()
        else if (to === 'flyHub') g.goToFlyHub()
        else if (to === 'flightSchool') g.goToFlightSchool()
        else if (to === 'multiplayer') g.goToMultiplayer()
        else if (to === 'multiplayerHub') g.goToMultiplayerHub()
        else if (to === 'career') g.goToCareer()
        else g.goToModeSelect()
      },
      quitToMenu: () => set({ screen: 'mainMenu', overlay: 'none', paused: false, result: null, newBest: false }),

      finishFlight: (result) => {
        const s = get()
        if (s.screen !== 'flight') return
        const best = s.bestScores[result.mode]
        const newBest = result.outcome === 'success' && (best === undefined || result.score > best)
        set({
          screen: 'results',
          overlay: 'none',
          paused: false,
          result,
          newBest,
          bestScores: newBest ? { ...s.bestScores, [result.mode]: result.score } : s.bestScores,
        })
      },

      setCameraMode: (cameraMode) => set({ cameraMode }),
      cycleCamera: () =>
        set((s) => ({
          cameraMode: CAMERA_MODES[(CAMERA_MODES.indexOf(s.cameraMode) + 1) % CAMERA_MODES.length],
        })),

      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      resetSettings: () => set({ settings: DEFAULT_SETTINGS }),
      toggleHud: () => set((s) => ({ settings: { ...s.settings, showHud: !s.settings.showHud } })),
      toggleInstruments: () =>
        set((s) => ({ settings: { ...s.settings, showInstruments: !s.settings.showInstruments } })),
      clearBestScores: () => set({ bestScores: {} }),
    }),
    {
      name: 'flysim-v1',
      storage: createJSONStorage(() => safeStorage),
      partialize: (s): PersistedSlice => ({ settings: s.settings, bestScores: s.bestScores, aircraftId: s.aircraftId }),
      // Validate field by field: settings added later get their defaults and
      // corrupt values never reach the renderer.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Record<keyof PersistedSlice, unknown>>
        const settings = sanitizeSettings(p.settings)
        return {
          ...current,
          bestScores: sanitizeBestScores(p.bestScores),
          aircraftId: oneOf(p.aircraftId, AIRCRAFT_IDS, current.aircraftId),
          settings,
          cameraMode: settings.defaultCamera,
        }
      },
    },
  ),
)

// Remember the menu a flight was started from, so Back in the pause menu returns there.
useGameStore.subscribe((s, prev) => {
  if (s.screen === 'flight' && prev.screen !== 'flight' && prev.screen !== 'results') lastMenu = prev.screen
})
