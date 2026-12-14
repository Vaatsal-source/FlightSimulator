import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Color, Fog, LineSegments, BufferGeometry, Float32BufferAttribute, LineBasicMaterial, Vector3, type DirectionalLight, type Group, type HemisphereLight, type PerspectiveCamera } from 'three'
import { CARRIER_DECK, type CarrierShip } from '../../config/carrier'
import { QUALITY_PROFILES, type Quality } from '../../config/quality'
import { isSoftwareRenderer } from '../../session/gpuInfo'
import { AirMass, cloudCutFor } from '../../simulation/airMass'
import { createAircraftRig } from '../../world/aircraft'
import type { AircraftRig } from '../../world/aircraft/rigTypes'
import { Clouds } from '../../world/environment/Clouds'
import { CloudLayers } from '../../world/environment/CloudLayers'
import { AirContext } from '../../world/environment/airContext'
import { displayColor, environmentFor } from '../../world/environment/constants'
import { Sky } from '../../world/environment/Sky'
import { Water } from '../../world/environment/Water'
import { Carrier } from '../../world/airport/Carrier'
import { WaterSpray } from '../../world/effects/WaterSpray'
import { buildScene, sceneAircraft } from './menuScenes'
import { getTerrainSampler } from '../../world/terrain/terrainSampler'
import { TerrainSystem } from '../../world/terrain/TerrainSystem'
import { Airports } from '../../world/airport/Airports'
import { AirportModels } from '../../world/airport/AirportModels'
import { AirportProps } from '../../world/airport/AirportProps'
import { AirportWalls } from '../../world/airport/AirportWalls'
import { Seaports } from '../../world/airport/Seaports'
import { Windsocks } from '../../world/airport/Windsocks'
import { useTerrainLoad } from '../../state/terrainLoad'
import { clearOrbitInput, orbitInput } from './orbitInput'
import type { MenuSceneId } from './scenes'
import type { TimeOfDay, Weather } from '../../world/types'

/** Cruise speed the clouds drift past at (m/s), so the aircraft reads as flying. */
const CRUISE_MS = 85

const damp = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt))

/** A reasonable reading of how foggy or wet the air should be for a weather (what `AirMass.density` and `rain` hold). */
const MIST: Partial<Record<Weather, number>> = { fog: 0.34, haze: 0.1, overcast: 0.05, rain: 0.08, thunderstorm: 0.12 }
const RAIN: Partial<Record<Weather, number>> = { rain: 0.5, thunderstorm: 1 }

interface SceneProps {
  timeOfDay: TimeOfDay
  weather: Weather
  quality: Quality
  still: boolean
  sceneId: MenuSceneId
  inspect: boolean
  /** The picture is dark between two scenes (or while the ground of a scene streams in): the scene's clock waits. */
  hold: boolean
}

/** The one ship of the carrier scene: at the middle of the world with its bow towards -Z (the same ship the game draws, anywhere). */
const MENU_SHIP: CarrierShip = (() => {
  const fwd = { x: 0, z: -1 }
  const left = { x: -1, z: 0 }
  return {
    id: 'menu-carrier',
    code: 'MENU',
    name: 'Carrier',
    headingDeg: 0,
    deckCenter: { x: 0, z: 0 },
    fwd,
    left,
    origin: { x: -fwd.x * CARRIER_DECK.shipZ - left.x * CARRIER_DECK.shipX, z: -fwd.z * CARRIER_DECK.shipZ - left.z * CARRIER_DECK.shipX, rotationY: Math.PI },
  }
})()

const HOLD: number | null = (() => {
  const m = typeof window === 'undefined' ? null : /[?&]menut=(\d+(?:\.\d+)?)/.exec(window.location.search)
  return m ? Number(m[1]) : null
})()

const v1 = new Vector3()
const v2 = new Vector3()

/** The showcase: the scene's aircraft and props move on their own path while the camera films them, or a visitor orbits them. */
function Showcase({ sceneId, inspect, still, timeOfDay, weather, hold, quality }: Pick<SceneProps, 'sceneId' | 'inspect' | 'still' | 'timeOfDay' | 'weather' | 'hold' | 'quality'>) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  const air = AIR
  const built = useMemo(() => buildScene(sceneId), [sceneId])
  const rigs = useRef<AircraftRig[]>([])
  const holder = useRef<Group>(null)
  const light = useRef<DirectionalLight>(null)
  const hemi = useRef<HemisphereLight>(null)
  const fog = useRef<Fog>(null)
  const clock = useRef(0)
  const look = useRef(environmentFor(timeOfDay, weather))
  const flash = useRef({ next: 6 + Math.random() * 8, level: 0 })
  // The inspect camera: how far round, how high and how far out the visitor has put it, and how much of the picture it has taken over.
  const orbit = useRef({ yaw: 0, pitch: 0.2, dist: 100, tYaw: 0, tPitch: 0.2, tDist: 100, weight: 0, was: false })
  const autoPos = useMemo(() => new Vector3(), [])
  const autoLook = useMemo(() => new Vector3(), [])

  // Build (and later dispose) the models of this scene's aircraft, and the scene's own props.
  useEffect(() => {
    const parent = holder.current
    const made = built.actors.map((a) => createAircraftRig(a.aircraftId, false))
    rigs.current = made
    for (const r of made) parent?.add(r.root)
    clock.current = 0
    invalidate()
    return () => {
      for (const r of made) {
        parent?.remove(r.root)
        r.dispose()
      }
      rigs.current = []
      built.dispose()
    }
  }, [built, invalidate])

  // Reduced motion: the picture is drawn again when the models have had time to arrive, and when anything changes.
  useEffect(() => {
    if (!still) return
    const t = window.setInterval(invalidate, 500)
    const stop = window.setTimeout(() => window.clearInterval(t), 8000)
    return () => {
      window.clearInterval(t)
      window.clearTimeout(stop)
    }
  }, [still, invalidate, timeOfDay, weather, sceneId])

  useEffect(() => {
    look.current = environmentFor(timeOfDay, weather)
  }, [timeOfDay, weather])

  const smooth = useRef({ sun: look.current.sunIntensity, hemi: look.current.hemiIntensity, fogK: look.current.fogScale, cut: cloudCutFor(weather), mist: 0 })
  const sunColor = useMemo(() => new Color(), [])
  const hemiSky = useMemo(() => new Color(), [])
  const hemiGround = useMemo(() => new Color(), [])
  const fogColor = useMemo(() => new Color(), [])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    // `?menut=9` holds a scene at that second (for pictures and tests; a machine too slow to run it live would otherwise crawl through it).
    if (HOLD !== null) clock.current = HOLD
    else if (!still && !hold) clock.current += dt
    const t = clock.current
    const k = look.current
    // Light, fog and cloud cover ease towards the new look instead of jumping.
    const s = smooth.current
    s.sun = damp(s.sun, k.sunIntensity, 3, dt)
    s.hemi = damp(s.hemi, k.hemiIntensity, 3, dt)
    s.fogK = damp(s.fogK, k.fogScale, 2.5, dt)
    s.cut = damp(s.cut, cloudCutFor(weather), 1.2, dt)
    s.mist = damp(s.mist, MIST[weather] ?? 0, 1.5, dt)
    air.cut = s.cut
    air.density = s.mist
    air.weather = weather
    air.rain = RAIN[weather] ?? 0
    if (!still) {
      // In the air the cloud field streams past as the aircraft flies; over the ground (an airport) it barely moves, as its shadows cross the
      // runway at wind speed and not at flying speed.
      air.dz += (built.world ? 3 : CRUISE_MS * 0.55) * dt
      air.dx += (built.world ? 2 : 9) * dt
    }
    fogColor.copy(displayColor(k.fogColor))
    if (fog.current) {
      fog.current.color.lerp(fogColor, 1 - Math.exp(-3 * dt))
      fog.current.near = 2000 * s.fogK
      fog.current.far = 26000 * s.fogK
    }
    sunColor.set(k.sunColor)
    hemiSky.set(k.hemiSkyColor)
    hemiGround.set(k.hemiGroundColor)
    // Lightning: a soft, rare flash in a thunderstorm (never faster than a few seconds apart, and never a hard strobe).
    let boost = 0
    if (weather === 'thunderstorm' && !still) {
      const f = flash.current
      f.next -= dt
      if (f.next <= 0) {
        f.level = 1
        f.next = 7 + Math.random() * 9
      }
      f.level = Math.max(0, f.level - dt * 2.2)
      boost = f.level * 1.6
    }
    if (hemi.current) {
      hemi.current.color.lerp(hemiSky, 1 - Math.exp(-3 * dt))
      hemi.current.groundColor.lerp(hemiGround, 1 - Math.exp(-3 * dt))
      hemi.current.intensity = s.hemi + boost
    }
    if (light.current) {
      light.current.color.lerp(sunColor, 1 - Math.exp(-3 * dt))
      light.current.intensity = s.sun * (1 - 0.6 * Math.min(1, s.mist * 2))
      light.current.position.copy(k.sunDirection).multiplyScalar(900).add(built.focus)
      light.current.target.position.copy(built.focus)
      light.current.target.updateMatrixWorld()
    }

    // The scene moves, and each model follows its state.
    built.update(t, dt)
    built.actors.forEach((a, i) => {
      a.state.frozen = still
      rigs.current[i]?.update(a.state, 'chase', dt)
    })

    // The camera: the scene's own shot, or (inspecting) the visitor's orbit round the scene's focus, blended in and out.
    built.camera(t, autoPos, autoLook)
    const o = orbit.current
    if (inspect && !o.was) {
      // Start from where the shot already is, so entering inspect does not jump.
      v1.copy(autoPos).sub(built.focus)
      o.dist = o.tDist = Math.max(8, v1.length())
      o.yaw = o.tYaw = Math.atan2(v1.x, v1.z)
      o.pitch = o.tPitch = Math.asin(Math.max(-1, Math.min(1, v1.y / o.dist)))
    }
    o.was = inspect
    o.tYaw += orbitInput.dyaw
    o.tPitch = Math.max(-1.35, Math.min(1.45, o.tPitch + orbitInput.dpitch))
    o.tDist = Math.max(built.distance * 0.3, Math.min(built.distance * 5, o.tDist * Math.exp(orbitInput.dzoom)))
    clearOrbitInput()
    o.yaw = damp(o.yaw, o.tYaw, 9, dt)
    o.pitch = damp(o.pitch, o.tPitch, 9, dt)
    o.dist = damp(o.dist, o.tDist, 9, dt)
    o.weight = damp(o.weight, inspect ? 1 : 0, 4, dt)
    if (o.weight > 0.002) {
      v2.set(Math.sin(o.yaw) * Math.cos(o.pitch), Math.sin(o.pitch), Math.cos(o.yaw) * Math.cos(o.pitch)).multiplyScalar(o.dist).add(built.focus)
      camera.position.copy(autoPos).lerp(v2, o.weight)
      v1.copy(autoLook).lerp(built.focus, o.weight)
      camera.lookAt(v1)
    } else {
      camera.position.copy(autoPos)
      camera.lookAt(autoLook)
    }
    // On a wide window the shot sits a little right of the middle, clear of the buttons; inspecting centres it.
    const wide = size.width / size.height > 1.45
    camera.setViewOffset(size.width, size.height, wide ? -size.width * 0.15 * (1 - o.weight) : 0, 0, size.width, size.height)
  })

  return (
    <>
      <fog ref={fog} attach="fog" args={[look.current.fogColor, 2000, 26000]} />
      <hemisphereLight ref={hemi} args={[look.current.hemiSkyColor, look.current.hemiGroundColor, look.current.hemiIntensity]} />
      <directionalLight ref={light} args={[look.current.sunColor, look.current.sunIntensity]} />
      <group ref={holder} />
      <primitive object={built.root} />
      {sceneId === 'carrier' && <Carrier ship={MENU_SHIP} drawDistance={60000} />}
      {sceneId === 'seaplane' && <WaterSpray renderState={built.actors[0].state} />}
      {built.world && <RealGround kind={built.world} quality={quality} timeOfDay={timeOfDay} weather={weather} />}
    </>
  )
}

/** The real world round an airport or seaport: its terrain, runways, buildings and (at a seaport) the pier and water runway. */
function RealGround({ kind, quality, timeOfDay, weather }: { kind: 'airport' | 'seaport'; quality: Quality; timeOfDay: TimeOfDay; weather: Weather }) {
  const profile = useMemo(() => ({ ...QUALITY_PROFILES[quality === 'high' ? 'medium' : quality], shadows: false }), [quality])
  const terrain = useMemo(() => getTerrainSampler(), [])
  return (
    <>
      <TerrainSystem terrain={terrain} profile={profile} weather={weather} timeOfDay={timeOfDay} />
      <Airports shadows={false} />
      {kind === 'airport' && (
        <>
          <AirportWalls shadows={false} />
          <AirportProps />
          <AirportModels />
          <Windsocks />
        </>
      )}
      {kind === 'seaport' && <Seaports />}
    </>
  )
}

const AIR = new AirMass()

/** Rain: a few hundred streaks that fall past the camera, only drawn while it is raining. */
function Rain({ weather, still }: { weather: Weather; still: boolean }) {
  const camera = useThree((s) => s.camera)
  const rain = useRef(0)
  const lines = useMemo(() => {
    const n = 700
    const pos = new Float32Array(n * 6)
    for (let i = 0; i < n; i++) {
      const x = (Math.random() - 0.5) * 160
      const y = (Math.random() - 0.5) * 100
      const z = (Math.random() - 0.5) * 160
      pos.set([x, y, z, x - 0.5, y - 5, z], i * 6)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(pos, 3))
    const m = new LineBasicMaterial({ color: 0xcfd9e8, transparent: true, opacity: 0, depthWrite: false, fog: false })
    return new LineSegments(g, m)
  }, [])
  useEffect(
    () => () => {
      lines.geometry.dispose()
      ;(lines.material as LineBasicMaterial).dispose()
    },
    [lines],
  )
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    rain.current = damp(rain.current, RAIN[weather] ?? 0, 1.4, dt)
    lines.visible = rain.current > 0.02
    ;(lines.material as LineBasicMaterial).opacity = 0.32 * rain.current
    lines.position.copy(camera.position)
    lines.position.y = camera.position.y - (still ? 0 : (performance.now() * 0.045) % 100)
  })
  return <primitive object={lines} />
}

function Scene({ timeOfDay, weather, quality, still, sceneId, inspect, hold }: SceneProps) {
  const profile = useMemo(() => ({ ...QUALITY_PROFILES[quality], shadows: false }), [quality])
  return (
    <AirContext.Provider value={AIR}>
      <Sky timeOfDay={timeOfDay} weather={weather} detail={profile.terrainDetail} />
      <Water profile={profile} timeOfDay={timeOfDay} weather={weather} />
      <CloudLayers profile={profile} timeOfDay={timeOfDay} weather={weather} />
      <Clouds profile={profile} timeOfDay={timeOfDay} weather={weather} />
      <Showcase sceneId={sceneId} inspect={inspect} still={still} timeOfDay={timeOfDay} weather={weather} hold={hold} quality={quality} />
      <Rain weather={weather} still={still} />
    </AirContext.Provider>
  )
}

/** The live 3D background of the main menu: one canvas, mounted only while the menu is on screen. */
export default function MenuBackground({ timeOfDay, weather, quality, still, sceneId, nextSceneId, inspect, onReady, onSoftware, onStarted }: Omit<SceneProps, 'hold'> & { nextSceneId: MenuSceneId; onReady(): void; onSoftware(): void; onStarted(): void }) {
  // A change of time, weather or scene dips the picture through the dark for a moment, and the new one is set while it is dark (the
  // lights, fog and cloud cover then ease in on top of it). A scene that stands in the real world keeps the dark until its ground has
  // streamed in, so nothing pops in on screen.
  const [shown, setShown] = useState({ timeOfDay, weather, sceneId })
  const [veil, setVeil] = useState(false)
  const [groundWait, setGroundWait] = useState(false)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    setVeil(true)
    const a = window.setTimeout(() => {
      setShown({ timeOfDay, weather, sceneId })
      if (sceneId === 'landing' || sceneId === 'seaplane') setGroundWait(true)
    }, 320)
    const b = window.setTimeout(() => setVeil(false), 480)
    // A newer choice (or leaving the menu) cancels this one; the next effect sets its own veil and look.
    return () => {
      window.clearTimeout(a)
      window.clearTimeout(b)
    }
  }, [timeOfDay, weather, sceneId])
  useEffect(() => {
    if (!groundWait) return
    let seenLoading = !useTerrainLoad.getState().ready
    const unsub = useTerrainLoad.subscribe((st) => {
      if (!st.ready) seenLoading = true
      else if (seenLoading) setGroundWait(false)
    })
    const give = window.setTimeout(() => setGroundWait(false), 16000)
    return () => {
      unsub()
      window.clearTimeout(give)
    }
  }, [groundWait])
  const dark = veil || groundWait
  // The scene's own clock starts when the picture comes back from the dark.
  const wasDark = useRef(true)
  useEffect(() => {
    if (wasDark.current && !dark) onStarted()
    wasDark.current = dark
  }, [dark, onStarted])
  // While one scene plays, the models of the next are fetched, so they are there when it begins.
  useEffect(() => {
    let alive = true
    const t = window.setTimeout(() => {
      if (!alive) return
      for (const id of sceneAircraft(nextSceneId)) createAircraftRig(id, false).dispose()
    }, 6000)
    return () => {
      alive = false
      window.clearTimeout(t)
    }
  }, [nextSceneId, sceneId])
  // Sharp: the menu draws one aircraft, so it can afford the display's own pixel density (up to 2x) whatever the flight quality is set to;
  // a lower resolution is what made the aircraft look smeared.
  const dpr = Math.max(1, Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, 2))
  const frames = useRef(0)
  return (
    <div className="mm-scene" aria-hidden="true">
      <Canvas
        dpr={dpr}
        frameloop={still && !inspect ? 'demand' : 'always'}
        // The water and the sky write logarithmic depth (as in a flight), so everything else must too.
        gl={{ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' }}
        camera={{ fov: 38, near: 1, far: 60000 }}
        onCreated={({ gl }) => {
          // No GPU (software rendering) would make the menu crawl: keep the photograph. `?menu3d=force` skips the check (for testing).
          if (isSoftwareRenderer(gl.getContext()) && !/[?&]menu3d=force/.test(window.location.search)) onSoftware()
        }}
      >
        <ReadySignal frames={frames} onReady={onReady} />
        <Scene timeOfDay={shown.timeOfDay} weather={shown.weather} sceneId={shown.sceneId} inspect={inspect} quality={quality} still={still} hold={dark} />
      </Canvas>
      <div className={dark ? 'mm-veil on' : 'mm-veil'} />
    </div>
  )
}

/** Tells the menu the first pictures are drawn, so the photograph behind can fade away. */
function ReadySignal({ frames, onReady }: { frames: { current: number }; onReady(): void }) {
  useFrame(() => {
    frames.current++
    if (frames.current === 4) onReady()
  })
  return null
}
