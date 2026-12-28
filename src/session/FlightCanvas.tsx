import { nextWeather, WEATHER_PERIOD } from '../game/dynamicWeather'
import { MissionBeacon } from './MissionBeacon'
import { Canvas } from '@react-three/fiber'
import { useCallback, useEffect, useRef, useState } from 'react'
import { FlightAudio } from '../audio/FlightAudio'
import { QUALITY_PROFILES } from '../config/quality'
import { WIND_SETTINGS } from '../game/wind'
import { liftSunFor } from '../simulation/lift'
import { useTimeOfDay } from '../state/clockStore'
import { isBound } from '../input/bindings'
import { KeyboardControls } from '../input/keyboard'
import { useGameStore } from '../state/gameStore'
import { inMultiplayer, sendRespawn, useMultiplayerStore } from '../state/multiplayerStore'
import { FlightWorld } from '../world/FlightWorld'
import { getTerrainSampler } from '../world/terrain/terrainSampler'
import { FlightSession } from './FlightSession'
import { AdaptiveResolution, FixedResolution, ViewExposure } from './AdaptiveResolution'
import { isSoftwareRenderer } from './gpuInfo'
import { setPerfScale } from './perfStats'
import { PerfOverlay, PerfProbe } from './PerfOverlay'
import { SimulationDriver } from './SimulationDriver'
import { IS_CITY_WORLD } from '../config/cityWorld'

/** How much finer than the display the picture may be drawn (the governor steps it down when the frame rate suffers). */
/** The cockpit view's fixed render scale (pixels per CSS pixel) on any quality above low. */
const COCKPIT_SUPERSAMPLE = 1.5
const SUPERSAMPLE: Record<'low' | 'medium' | 'high', number> = { low: 1, medium: 1.5, high: 2 }

function flightKeysActive(): boolean {
  const s = useGameStore.getState()
  return s.screen === 'flight' && !s.paused && s.overlay === 'none'
}

/** The 3D view plus the simulation; mounted while a flight or its results are on screen. */
export function FlightCanvas() {
  const mode = useGameStore((s) => s.mode)
  const flightId = useGameStore((s) => s.flightId)
  const cameraMode = useGameStore((s) => s.cameraMode)
  const quality = useGameStore((s) => s.settings.quality)
  const invertPitch = useGameStore((s) => s.settings.invertPitch)
  const mouseSensitivity = useGameStore((s) => s.settings.mouseSensitivity)

  const resolution = useGameStore((s) => s.settings.resolution)
  // The most pixels per CSS pixel this display and quality level allow; the governor lowers it when frames run long. On a 1x display the
  // picture is drawn at 1.5x (medium) or 2x (high) and scaled down, which is what makes an aircraft seen from the chase camera sharp instead of
  // blocky (not in the "native" resolution mode, which never renders more than the display's own pixels).
  const device = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
  const maxDpr = Math.max(1, Math.min(device, QUALITY_PROFILES[quality].maxDpr), resolution === 'native' ? 0 : SUPERSAMPLE[quality])
  // The cockpit view is never thinned by the governor: it is drawn at one fixed, fine resolution (at least 2x the display's pixels, unless the quality is
  // low or there is no GPU) so that the panel and its screens stay sharp and the frame time does not wander with the resolution.
  const [software, setSoftware] = useState(false)
  const cockpitDpr = software || quality === 'low' || resolution === 'native' ? maxDpr : Math.max(maxDpr, COCKPIT_SUPERSAMPLE)
  // The city maps outside the cockpit are drawn at the screen's own pixels (antialiased), not supersampled: supersampling was up to four times the
  // pixels to shade, more than a laptop's graphics can at a playable rate.
  const cityDpr = cameraMode === 'cockpit' ? cockpitDpr : Math.min(device, maxDpr)
  // Still slow at the lowest resolution: step the quality tier down (high, medium, low), at most once in 20 s.
  const lastLowered = useRef(0)
  const lowerQuality = useCallback(() => {
    const now = performance.now()
    if (now - lastLowered.current < 20000) return
    if (useGameStore.getState().settings.autoQuality !== 'on') return
    const q = useGameStore.getState().settings.quality
    const next = q === 'high' ? 'medium' : q === 'medium' ? 'low' : null
    if (!next) return
    lastLowered.current = now
    useGameStore.getState().updateSettings({ quality: next })
  }, [])

  // No GPU (software rendering): start on the lowest quality once, so the first flight is playable.
  useEffect(() => {
    if (!software) return
    try {
      if (localStorage.getItem('flysim-auto-low')) return
      localStorage.setItem('flysim-auto-low', '1')
    } catch {
      // storage blocked: the governor still lowers the resolution
    }
    if (useGameStore.getState().settings.quality !== 'low') useGameStore.getState().updateSettings({ quality: 'low' })
  }, [software])

  // One ground for physics and rendering at every quality level.
  const terrain = getTerrainSampler()
  const timeOfDay = useTimeOfDay()
  const weather = useGameStore((s) => s.settings.weather)
  // The aircraft is fixed while the canvas is mounted (it can only change from the menus).
  const [session] = useState(
    () =>
      new FlightSession({
        mode,
        terrain,
        aircraft: useGameStore.getState().aircraftId,
        job: mode === 'job' ? useGameStore.getState().job : null,
        multiplayerStart: inMultiplayer(),
        // Online a crash shows the respawn panel, not the results screen.
        onFinish: (result) => {
          if (inMultiplayer()) useMultiplayerStore.getState().reportCrash(result.reason ?? result.headline)
          else useGameStore.getState().finishFlight(result)
        },
      }),
  )

  useEffect(() => {
    session.setTerrain(terrain)
  }, [session, terrain])

  // Thermals need sun: strongest at noon, weak in the morning and evening, none at night, and less under cloud.
  useEffect(() => {
    session.air.weather = weather
    session.setLiftSun(liftSunFor(timeOfDay, weather))
  }, [session, timeOfDay, weather])

  const masterVolume = useGameStore((s) => s.settings.masterVolume)
  const [audio] = useState(() => new FlightAudio())
  useEffect(() => {
    audio.setVolume(masterVolume)
  }, [audio, masterVolume])
  useEffect(() => () => audio.dispose(), [audio])

  const airportId = useGameStore((s) => s.airportId)
  const runwayEnd = useGameStore((s) => s.runwayEnd)

  // Declared before the reset effect so a fresh flight starts with the right wind.
  const wind = useGameStore((s) => s.settings.wind)
  useEffect(() => {
    // A thunderstorm brings its own wind: one step stronger than the setting (never more than strong).
    session.setWindSetting(weather === 'thunderstorm' ? WIND_SETTINGS[Math.min(WIND_SETTINGS.length - 1, WIND_SETTINGS.indexOf(wind) + 1)] : wind)
  }, [session, wind, weather])

  // Start and every restart: back to the spawn, no stale state.
  useEffect(() => {
    // Online uses the multiplayer start; after a lost connection (flying solo) back to the usual line-up.
    const online = inMultiplayer()
    session.setMultiplayerStart(online, online ? useMultiplayerStore.getState().slot : 0)
    session.setJob(mode === 'job' ? useGameStore.getState().job : null)
    session.reset(mode, { airportId, runwayEnd })
    // Multiplayer: every (re)spawn restarts the server's collision grace window.
    if (online) sendRespawn()
    // A focused menu button would otherwise eat Space (brakes).
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }, [session, mode, flightId, airportId, runwayEnd])

  // Career flights (missions and races), and any flight with Dynamic weather switched on, have weather that changes as you fly; the
  // player's own setting is put back afterwards. Not in the shared online skies, where everyone sees the same weather.
  const dynamicWeather = useGameStore((s) => s.settings.dynamicWeather)
  useEffect(() => {
    const job = useGameStore.getState().job
    const career = mode === 'job' && !!(job?.mission || job?.race)
    if (!career && !(dynamicWeather && !inMultiplayer())) return
    const original = useGameStore.getState().settings.weather
    const timer = window.setInterval(() => {
      const now = useGameStore.getState().settings.weather
      useGameStore.getState().updateSettings({ weather: nextWeather(now, Math.random()) })
    }, WEATHER_PERIOD * 1000)
    return () => {
      window.clearInterval(timer)
      useGameStore.getState().updateSettings({ weather: original })
    }
  }, [mode, flightId, dynamicWeather])

  useEffect(() => {
    session.keyboard.invertPitch = invertPitch
  }, [session, invertPitch])

  const assists = useGameStore((s) => s.settings.assists)
  useEffect(() => {
    session.setAssists(assists)
  }, [session, assists])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !KeyboardControls.isFlightKey(e.code)) return
      if (!flightKeysActive()) {
        // A flight key still held from the flight (e.g. Space for brakes) must
        // not auto-repeat into a button focused by the next screen.
        if (e.repeat || session.keyboard.isHeld(e.code)) e.preventDefault()
        return
      }
      const mp = useMultiplayerStore.getState()
      if (isBound('fireGuns', e.code) && mp.mode === 'dogfight' && (mp.status === 'inSky' || mp.status === 'reconnecting')) return
      session.keyboard.keyDown(e.code, e.repeat, e.shiftKey)
      e.preventDefault()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      const wasHeld = session.keyboard.isHeld(e.code)
      session.keyboard.keyUp(e.code)
      if (wasHeld || (KeyboardControls.isFlightKey(e.code) && flightKeysActive())) e.preventDefault()
    }
    const onBlur = () => session.keyboard.releaseAll()
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      session.dispose()
    }
  }, [session])

  return (
    <div className="flight-canvas" style={{ position: 'absolute', inset: 0 }}>
      <Canvas
        // three 0.186 removed PCFSoftShadowMap; R3F's default `shadows` would warn and fall back.
        shadows="percentage"
        dpr={IS_CITY_WORLD ? cityDpr : maxDpr}
        onCreated={({ gl }) => {
          const soft = isSoftwareRenderer(gl.getContext())
          setPerfScale(maxDpr, soft)
          setSoftware(soft)
        }}
        // MSAA is on at every quality: without it the edges of the runway markings, the wires and the window grids of the city crawl.
        gl={{ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' }}
        camera={{ fov: 65, near: 0.2, far: 60000 }}
      >
        <SimulationDriver session={session} audio={audio} />
        <PerfProbe />
        <ViewExposure cockpit={cameraMode === 'cockpit'} bright={IS_CITY_WORLD} />
        {cameraMode === 'cockpit' || IS_CITY_WORLD ? (
          // The Delhi map is drawn at one fixed, fine resolution in every view: a governor that thinned it under the load of the city made the whole picture grainy.
          <FixedResolution dpr={cameraMode === 'cockpit' ? cockpitDpr : cityDpr} />
        ) : (
          <AdaptiveResolution max={maxDpr} software={software} mode={resolution} onStuck={lowerQuality} />
        )}
        <MissionBeacon />
        <FlightWorld
          air={session.air}
          renderState={session.renderState}
          terrain={terrain}
          quality={quality}
          cameraMode={cameraMode}
          rings={mode === 'rings' ? session.ringView : null}
          mouseSensitivity={mouseSensitivity}
          timeOfDay={timeOfDay}
          weather={weather}
        />
      </Canvas>
      <PerfOverlay />
    </div>
  )
}
