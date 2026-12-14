import { type CSSProperties, type PointerEvent as ReactPointerEvent, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useGameStore } from '../state/gameStore'
import { AuthChip } from './AuthPanel'
import { TIMES_OF_DAY, WEATHERS, WEATHER_LABEL, type Weather } from '../world/types'

/** The weather buttons of the main menu are small: the long names are shortened. */
const WEATHER_SHORT: Record<Weather, string> = { ...WEATHER_LABEL, partlyCloudy: 'Partly cloudy', thunderstorm: 'Storm' }
import { menuScenes, SCENE_SECONDS } from './menu/scenes'
import { orbitInput } from './menu/orbitInput'
import { SilentBoundary } from './menu/SilentBoundary'
import { webglAvailable } from './menu/webgl'
import './MainMenu.css'

// The live 3D background is its own chunk: the menu is up first, and the scene fades in when it has drawn.
const MenuBackground = lazy(() => import('./menu/MenuBackground'))

/** The scene the menu was showing when it was last left, so coming back carries on with the next one instead of starting over. */
let lastScene = 0

const reducedMotion = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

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
  credits: 'M12 3l2.6 5.4 5.9.9-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.3l5.9-.9z',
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
 * The opening animation plays once, when the game is opened in a browser tab. It is not played again when the menu comes back from another
 * page, nor when the page reloads inside the tab (the maps are worlds of their own, so choosing one, or leaving it, reloads the page).
 * It stays pending until a menu has been on screen; the effect below ends it (so React's double render in development shows it too).
 */
const SEEN_KEY = 'flysim-intro-seen'
const seenInTab = (): boolean => {
  try {
    return sessionStorage.getItem(SEEN_KEY) === '1'
  } catch {
    return false
  }
}
let introPending = true

export function MainMenu() {
  const goToFlyHub = useGameStore((s) => s.goToFlyHub)
  const goToMultiplayerHub = useGameStore((s) => s.goToMultiplayerHub)
  const goToKeybindings = useGameStore((s) => s.goToKeybindings)
  const goToSettings = useGameStore((s) => s.goToSettings)
  const goToManual = useGameStore((s) => s.goToManual)
  const goToCredits = useGameStore((s) => s.goToCredits)
  const timeOfDay = useGameStore((s) => s.settings.timeOfDay)
  const weather = useGameStore((s) => s.settings.weather)
  const quality = useGameStore((s) => s.settings.quality)
  // The 3D scene is used when this machine can draw it; otherwise (and until it has drawn) the photograph stays.
  const [scene3d, setScene3d] = useState(() => webglAvailable())
  const [sceneReady, setSceneReady] = useState(false)
  const [still] = useState(reducedMotion)
  // The showcase scenes take turns; a visitor can pick one, or inspect the one on screen from every side.
  const scenes = menuScenes()
  const [sceneIndex, setSceneIndexRaw] = useState(() => (lastScene + 1) % scenes.length)
  const setSceneIndex = (i: number | ((n: number) => number)) =>
    setSceneIndexRaw((n) => {
      const next = typeof i === 'function' ? i(n) : i
      lastScene = next
      return next
    })
  // Bumped each time a scene's picture comes back from the dark: the scene's time on screen counts from there.
  const [startKey, setStartKey] = useState(0)
  const [inspect, setInspect] = useState(false)
  const showing = scene3d && sceneReady
  useEffect(() => {
    // `?menut=` (a scene held at one second, for pictures) also holds the rotation.
    if (!showing || inspect || still || /[?&]menut=/.test(window.location.search)) return
    // The next scene is brought in just before this one would loop, so no scene is ever seen to start over.
    const timer = window.setTimeout(() => setSceneIndex((i) => (i + 1) % scenes.length), (SCENE_SECONDS - 1.2) * 1000)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `scenes` and the setter are stable for the life of the menu
  }, [showing, inspect, still, sceneIndex, startKey])
  useEffect(() => {
    if (!inspect) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspect(false)
      else if (e.key === 'ArrowLeft') orbitInput.dyaw -= 0.12
      else if (e.key === 'ArrowRight') orbitInput.dyaw += 0.12
      else if (e.key === 'ArrowUp') orbitInput.dpitch += 0.08
      else if (e.key === 'ArrowDown') orbitInput.dpitch -= 0.08
      else if (e.key === '+' || e.key === '=') orbitInput.dzoom -= 0.12
      else if (e.key === '-') orbitInput.dzoom += 0.12
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inspect])
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pointers.current.get(e.pointerId)
    if (!p) return
    const others = [...pointers.current.entries()].filter(([id]) => id !== e.pointerId).map(([, v]) => v)
    if (others.length > 0) {
      // Two fingers: pinch to zoom.
      const before = Math.hypot(p.x - others[0].x, p.y - others[0].y)
      const after = Math.hypot(e.clientX - others[0].x, e.clientY - others[0].y)
      if (before > 0 && after > 0) orbitInput.dzoom += Math.log(before / after)
    } else {
      orbitInput.dyaw -= (e.clientX - p.x) * 0.006
      orbitInput.dpitch += (e.clientY - p.y) * 0.005
    }
    p.x = e.clientX
    p.y = e.clientY
  }
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId)
  }
  const scene = scenes[sceneIndex % scenes.length]
  const nextScene = scenes[(sceneIndex + 1) % scenes.length]
  const [intro] = useState(() => introPending && !seenInTab())
  useEffect(() => {
    introPending = false
    try {
      sessionStorage.setItem(SEEN_KEY, '1')
    } catch {
      // storage blocked: the animation may play again after a reload
    }
  }, [])

  const actions: Action[] = [
    { label: 'Fly', hint: 'Commercial flights or your career', icon: ICONS.quick, run: goToFlyHub },
    { label: 'Multiplayer', hint: 'Free flight, air races or dogfights', icon: ICONS.multiplayer, run: () => goToMultiplayerHub() },
    { label: 'Settings', hint: 'Quality, wind, units and more', icon: ICONS.settings, run: () => goToSettings() },
    { label: 'Controls', hint: 'Every key, and change any of them', icon: ICONS.controls, run: () => goToKeybindings() },
    { label: 'Operating Manual', hint: 'Learn to fly, aircraft by aircraft', icon: ICONS.help, run: goToManual },
    { label: 'Credits', hint: 'Who made it, and every licence', icon: ICONS.credits, run: goToCredits },
  ]

  return (
    <div className={`screen main-menu${intro ? '' : ' no-intro'}${inspect ? ' inspecting' : ''}`}>
      {/* The photograph is only the fallback for a machine that cannot draw the 3D scene; otherwise the menu waits on plain navy. */}
      {!scene3d && <div className="mm-bg" style={{ backgroundImage: `url(${BACKDROP})` }} aria-hidden="true" />}
      {scene3d && (
        <SilentBoundary onError={() => setScene3d(false)}>
          <Suspense fallback={null}>
            <div className={`mm-stage${sceneReady ? ' ready' : ''}`}>
              <MenuBackground
                timeOfDay={timeOfDay}
                weather={weather}
                sceneId={scene.id}
                nextSceneId={nextScene.id}
                onStarted={() => setStartKey((k) => k + 1)}
                inspect={inspect}
                quality={quality}
                still={still}
                onReady={() => setSceneReady(true)}
                onSoftware={() => {
                  setScene3d(false)
                  setSceneReady(false)
                }}
              />
            </div>
          </Suspense>
        </SilentBoundary>
      )}
      <div className="mm-shade" aria-hidden="true" />
      {inspect && (
        <div
          className="mm-inspect-layer"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onWheel={(e) => {
            orbitInput.dzoom += Math.max(-0.4, Math.min(0.4, e.deltaY * 0.0012))
          }}
          aria-label="3D view: drag to look around, scroll or pinch to zoom"
        />
      )}

      <header className="mm-top">
        <div className="mm-logo">
          <svg className="mm-swoosh" viewBox="0 0 120 40" aria-hidden="true">
            <path className="mm-swoosh-trail" d="M0 36 C30 34 60 24 100 8" />
            <path className="mm-swoosh-plane" d="M88 12 L112 3 L108 8 L118 6 L104 14 L98 22 L96 14 Z" />
          </svg>
          <h1 className="mm-title">Skybound</h1>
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

      {showing && (
        <div className="mm-scenes" aria-label="Background scenes">
          <p className="mm-scene-caption">
            <strong>{scene.title}</strong> <span>{scene.caption}</span>
          </p>
          <div className="mm-scene-row">
            <div className="mm-dots-row" role="group" aria-label="Choose a scene">
              {scenes.map((m, i) => (
                <button key={m.id} type="button" className={i === sceneIndex ? 'mm-dot on' : 'mm-dot'} aria-label={m.title} aria-pressed={i === sceneIndex} title={m.title} onClick={() => setSceneIndex(i)} />
              ))}
            </div>
            <button type="button" className={inspect ? 'mm-inspect-btn on' : 'mm-inspect-btn'} aria-pressed={inspect} onClick={() => setInspect((v) => !v)}>
              {inspect ? 'Exit inspect' : 'Inspect 360°'}
            </button>
          </div>
          {inspect && <p className="mm-inspect-hint">Drag to look around · scroll or pinch to zoom · arrow keys and + / − work too · Esc to exit</p>}
        </div>
      )}

    </div>
  )
}
