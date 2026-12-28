import { useEffect, useMemo, useRef, useState } from 'react'
import { getAircraft } from '../config/aircraftCatalog'
import { AIRPORTS, AIRPORT_CLASS_LABEL, type AirportDef } from '../config/airports'
import { WORLD } from '../config/world'
import { airportRunways, headingVector, longestRunway, runwayEnds } from '../game/airportGeometry'
import { liftSunFor, thermalsIn } from '../simulation/lift'
import { useTimeOfDay } from '../state/clockStore'
import { useGameStore } from '../state/gameStore'
import { useRaceGates } from '../state/raceCourse'
import { useBalloonStore } from '../state/balloonStore'
import { currentDominationMap, sitesOf } from '../game/domination'
import { strikeTargets } from '../game/searchDestroy'
import { createRemotePose } from '../net/remotePoses'
import { remotePoses } from '../state/multiplayerStore'
import { useMultiplayerStore } from '../state/multiplayerStore'
import { getTelemetry, useTelemetry } from '../state/telemetry'
import { getTerrainSampler } from '../world/terrain/terrainSampler'
import { LAKES } from '../world/terrain/heightField'
import { formatDistance, formatRunwayLength } from './format'
import { reliefImageUrl } from './mapData'
import { DELHI_MAP_SIZE, delhiMapUrl } from './delhiMap'
import { IS_CITY_WORLD } from '../config/cityWorld'
import { useLongHaul } from '../state/longHaulStore'
import { formatKm, routeNow } from '../game/longHaul'

/** The most the map zooms in: the view is down to 1/16 of the map's width. */
const MAX_ZOOM = 16
/** Width of the in-game map's first view (m): the scale bar then reads 20 km, which is 10.8 nm. */
const IN_GAME_VIEW_M = 75000
/** Graticule spacing (m). */
const GRID_M = 10000
/** How far beyond a threshold the clickable runway-end label sits (m). */
const END_LABEL_M = 3400
/** Length of the dashed final-approach line drawn before the chosen threshold (m). */
const APPROACH_LINE_M = 9000

interface MapViewProps {
  /** Prefix for test ids; the inline preview uses "preview" so it never collides with the overlay. */
  idPrefix?: string
  inline?: boolean
  canSelect: boolean
  /** Airports whose runway is too short for the chosen aircraft are dimmed. */
  minRunway?: number
  /** The same for a ship's deck; ships are dimmed when absent. */
  minDeck?: number
  showAircraft?: boolean
}

/** Name, class and longest runway of the airport under the pointer. */
function AirportTooltip({ a, below }: { a: AirportDef; below: boolean }) {
  const units = useGameStore((s) => s.settings.units)
  const title = `${a.code} ${a.name}`
  const sub = `${AIRPORT_CLASS_LABEL[a.class]} · ${formatRunwayLength(longestRunway(a), units)}`
  const w = Math.max(title.length, sub.length) * 640 + 1600
  const y = below ? a.center.z + 2600 : a.center.z - 2600 - 3400
  return (
    <g className="map-tooltip" pointerEvents="none" data-testid="map-tooltip">
      <rect x={a.center.x - w / 2} y={y} width={w} height={3400} rx={500} />
      <text x={a.center.x} y={y + 1450} fontSize={1150} textAnchor="middle" className="map-tooltip-title">
        {title}
      </text>
      <text x={a.center.x} y={y + 2800} fontSize={950} textAnchor="middle">
        {sub}
      </text>
    </g>
  )
}

/** The island map drawing, shared by the overlay and the inline preview. */
const mapPose = createRemotePose()

export function MapView({ idPrefix = 'map', inline = false, canSelect, minRunway = 0, minDeck, showAircraft = true }: MapViewProps) {
  const t = useTelemetry()
  const airportId = useGameStore((s) => s.airportId)
  const runwayEnd = useGameStore((s) => s.runwayEnd)
  const units = useGameStore((s) => s.settings.units)
  const selectAirport = useGameStore((s) => s.selectAirport)
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  // The Delhi map is the real city: its map is a picture drawn from OpenStreetMap, 24 km across.
  const delhi = IS_CITY_WORLD
  const size = delhi ? DELHI_MAP_SIZE : WORLD.terrainSize
  const half = size / 2
  // Zoom and pan: the view is a square window of the map (centre and width in metres).
  // The in-game map opens zoomed in on the aircraft, with the scale bar at 10.8 nm (20 km); the map from the menus shows the whole world.
  const [view, setView] = useState<{ cx: number; cz: number; w: number }>(() => {
    if (!showAircraft || canSelect) return { cx: 0, cz: 0, w: size }
    const w = delhi ? 9000 : IN_GAME_VIEW_M
    const lim = size / 2 - w / 2
    return { w, cx: Math.max(-lim, Math.min(lim, t.position.x)), cz: Math.max(-lim, Math.min(lim, t.position.z)) }
  })
  const svgRef = useRef<SVGSVGElement>(null)
  // A long-haul flight's way to its destination, which is far off this map: a line from the aircraft along the course.
  const lh = useLongHaul()
  const route = showAircraft && !canSelect && lh.plan && !lh.arrival ? routeNow(lh.plan, lh.flownM) : null
  const drag = useRef<{ x: number; y: number; cx: number; cz: number; moved: boolean } | null>(null)
  const k = view.w / size
  /** Marker and label scale: they shrink as the map zooms in, but not as fast as the map grows, so they stay readable. */
  // (The markers were drawn for the 300 km island: on the Delhi map, 24 km across, they are scaled down in proportion.)
  const f = Math.pow(k, 0.6) * (size / WORLD.terrainSize)
  const clampView = (v: { cx: number; cz: number; w: number }) => {
    const w = Math.min(size, Math.max(size / MAX_ZOOM, v.w))
    const lim = half - w / 2
    return { w, cx: Math.max(-lim, Math.min(lim, v.cx)), cz: Math.max(-lim, Math.min(lim, v.cz)) }
  }
  /** Zoom by `factor` (> 1 = in) keeping the map point under (fx, fz), each 0..1 across the view, where it is. */
  const zoomBy = (factor: number, fx = 0.5, fz = 0.5) =>
    setView((v) => {
      const w = Math.min(size, Math.max(size / MAX_ZOOM, v.w / factor))
      const px = v.cx - v.w / 2 + fx * v.w
      const pz = v.cz - v.w / 2 + fz * v.w
      return clampView({ w, cx: px - (fx - 0.5) * w, cz: pz - (fz - 0.5) * w })
    })
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomBy(e.deltaY < 0 ? 1.25 : 0.8, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- zoomBy only uses setView and constants
  }, [])
  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return
    drag.current = { x: e.clientX, y: e.clientY, cx: view.cx, cz: view.cz, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current
    if (!d || (e.buttons & 1) === 0) return
    const r = e.currentTarget.getBoundingClientRect()
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 5) return
    d.moved = true
    setView((v) => clampView({ w: v.w, cx: d.cx - (dx / r.width) * v.w, cz: d.cz - (dy / r.height) * v.w }))
  }
  const onPointerUp = () => {
    // The click that ends a drag must not select anything: clear the flag after it has been delivered.
    window.setTimeout(() => {
      drag.current = null
    }, 0)
  }
  const wasDrag = () => drag.current?.moved === true
  /** Airports matching the search box (name, ICAO-style code or class), best matches first. */
  const q = query.trim().toLowerCase()
  const found = q
    ? AIRPORTS.filter((a) => `${a.name} ${a.code} ${a.id} ${AIRPORT_CLASS_LABEL[a.class]}`.toLowerCase().includes(q))
        .sort((a, b) => Number(b.name.toLowerCase().startsWith(q) || b.code.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q) || a.code.toLowerCase().startsWith(q)))
        .slice(0, 7)
    : []
  /** Show an airport: centre and zoom the map on it, and choose it when the map is for choosing. */
  const goTo = (a: AirportDef) => {
    setView(clampView({ w: Math.min(view.w, size / 10), cx: a.center.x, cz: a.center.z }))
    setHoverId(a.id)
    setQuery('')
    if (canSelect) selectAirport(a.id)
  }
  const vx = view.cx - view.w / 2
  /** A round length that fills about a quarter of the view. */
  const scaleM = [500, 1000, 2000, 5000, 10000, 20000, 50000].filter((m) => m <= view.w * 0.28).pop() ?? 500
  const vz = view.cz - view.w / 2
  const current = AIRPORTS.find((a) => a.id === airportId)
  const ends = current ? runwayEnds(current) : []
  const chosen = ends.find((e) => e.designator === runwayEnd)
  const approachDir = chosen ? headingVector(chosen.headingDeg) : null
  const hovered = AIRPORTS.find((a) => a.id === hoverId)
  // The pylons of the race being flown (the in-game map only): the course as a line, each pylon numbered, the next one lit.
  const raceCourse = useRaceGates()
  const balloons = useBalloonStore((s) => s.list)
  const dominationOn = useMultiplayerStore((s) => s.mode === 'dogfight' && s.domination && !s.solo)
  const dominationView = useMultiplayerStore((s) => s.combat?.domination)
  const strike = useMultiplayerStore((s) => s.strike)
  const myTeam = useMultiplayerStore((s) => s.team)
  const strikeDone = useMultiplayerStore((s) => s.combat?.strike?.done[s.team])
  const roster = useMultiplayerStore((s) => s.roster)
  const myId = useMultiplayerStore((s) => s.myId)
  const pylons = useMemo(() => {
    if (!raceCourse || !showAircraft) return []
    const list = raceCourse.gates.filter((g, i) => raceCourse.gates.findIndex((o) => o.x === g.x && o.z === g.z) === i)
    return list
  }, [raceCourse, showAircraft])
  // A glider's lift stations: the thermals over land near the aircraft (and all in view when zoomed in), only while the sun makes them.
  const isGlider = showAircraft && getAircraft(t.aircraftId).glider === true
  const timeOfDay = useTimeOfDay()
  const weather = useGameStore((s) => s.settings.weather)
  const sun = liftSunFor(timeOfDay, weather)
  const near = 40000
  const useView = view.w <= 100000
  const bx0 = useView ? Math.min(vx, t.position.x - near) : t.position.x - near
  const bx1 = useView ? Math.max(vx + view.w, t.position.x + near) : t.position.x + near
  const bz0 = useView ? Math.min(vz, t.position.z - near) : t.position.z - near
  const bz1 = useView ? Math.max(vz + view.w, t.position.z + near) : t.position.z + near
  // Re-built when the aircraft moves a couple of kilometres, not every frame.
  const qx = Math.round(t.position.x / 2000)
  const qz = Math.round(t.position.z / 2000)
  const thermals = useMemo(
    () => {
      if (!isGlider || sun <= 0.02) return []
      const all = thermalsIn(bx0, bz0, bx1, bz1, getTerrainSampler())
      // Zoomed out: a circle round the aircraft; zoomed in: everything in view.
      return useView ? all : all.filter((th) => Math.hypot(th.x - t.position.x, th.z - t.position.z) <= near)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the box follows qx/qz and the view
    [isGlider, sun > 0.02, qx, qz, vx, vz, view.w],
  )
  // The markers are the same until the thermals, the zoom or the sun change: do not redraw hundreds of them every telemetry tick.
  const thermalMarks = useMemo(
    () =>
      thermals.length > 0 ? (
        <g className="map-thermals" data-testid="map-thermals">
          {thermals.map((th) => (
            <g key={`${th.x},${th.z}`}>
              <title>{`Lift station: thermal up to ${(th.strength * sun).toFixed(1)} m/s`}</title>
              <circle cx={th.x} cy={th.z} r={Math.max(th.radius, 650 * f)} className="map-thermal" style={{ opacity: 0.25 + 0.5 * Math.min(1, (th.strength * sun) / 5) }} />
              <path d={`M ${th.x} ${th.z + 700 * f} L ${th.x} ${th.z - 700 * f} M ${th.x - 450 * f} ${th.z - 250 * f} L ${th.x} ${th.z - 750 * f} L ${th.x + 450 * f} ${th.z - 250 * f}`} className="map-thermal-arrow" strokeWidth={170 * f} />
            </g>
          ))}
        </g>
      ) : null,
    [thermals, sun, f],
  )
  const gridLines: number[] = []
  for (let v = -half + GRID_M; v < half; v += GRID_M) gridLines.push(v)

  return (
    <div className="map-zoom-wrap">
    <div className="map-search">
      <input
        type="search"
        value={query}
        placeholder="Find an airport (name or code)"
        aria-label="Find an airport"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && found[0]) goTo(found[0])
          if (e.key === 'Escape' && query) {
            setQuery('')
            e.stopPropagation()
          }
        }}
      />
      {found.length > 0 && (
        <ul className="map-search-results" role="listbox" aria-label="Matching airports">
          {found.map((a) => (
            <li key={a.id}>
              <button type="button" role="option" aria-selected="false" onClick={() => goTo(a)}>
                <strong>{a.code}</strong> {a.name} <span>{AIRPORT_CLASS_LABEL[a.class]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q && found.length === 0 && <p className="map-search-none">No airport matches “{query}”.</p>}
    </div>
    <svg
      ref={svgRef}
      className={inline ? 'world-map inline' : 'world-map'}
      viewBox={`${vx} ${vz} ${view.w} ${view.w}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
      style={{ touchAction: 'none', cursor: k < 1 ? 'grab' : undefined }}
      role="img"
      aria-label={inline ? 'Island map preview' : 'Island map'}
      data-testid={inline ? `${idPrefix}` : 'world-map'}
    >
      <rect x={-half} y={-half} width={size} height={size} className="map-sea" />
      <g className="map-land" data-testid={`${idPrefix}-land`}>
        <image href={delhi ? delhiMapUrl() : reliefImageUrl()} x={-half} y={-half} width={size} height={size} preserveAspectRatio="none" />
        {LAKES.map((l) => (
          <circle key={`${l.x},${l.z}`} cx={l.x} cy={l.z} r={l.radius} className="map-lake" />
        ))}
      </g>
      <g className="map-grid">
        {gridLines.map((v) => (
          <g key={v}>
            <line x1={v} y1={-half} x2={v} y2={half} />
            <line x1={-half} y1={v} x2={half} y2={v} />
          </g>
        ))}
      </g>
      {chosen && approachDir && (
        <line
          className="map-approach-line"
          x1={chosen.threshold.x - approachDir.x * APPROACH_LINE_M}
          y1={chosen.threshold.z - approachDir.z * APPROACH_LINE_M}
          x2={chosen.threshold.x}
          y2={chosen.threshold.z}
        />
      )}
      {AIRPORTS.map((a) => {
        const active = a.id === airportId
        const short = longestRunway(a) < (a.class === 'carrier' ? (minRunway > 0 ? (minDeck ?? Infinity) : 0) : minRunway)
        const cls = ['map-airport', active ? 'active' : '', short ? 'short' : '', a.id === hoverId ? 'hover' : '']
        return (
          <g
            key={a.id}
            data-testid={`${idPrefix}-airport-${a.code}`}
            data-active={active ? 'true' : 'false'}
            data-short={short ? 'true' : 'false'}
            className={cls.filter(Boolean).join(' ')}
            style={{ cursor: canSelect ? 'pointer' : 'default' }}
            onClick={canSelect ? () => !wasDrag() && selectAirport(a.id) : undefined}
            onPointerEnter={() => setHoverId(a.id)}
            onPointerLeave={() => setHoverId((h) => (h === a.id ? null : h))}
          >
            <circle cx={a.center.x} cy={a.center.z} r={2200 * f} className="map-hit" />
            <circle cx={a.center.x} cy={a.center.z} r={(active ? 2100 : 1500) * f} className="map-ring" />
            {airportRunways(a).map(({ rect: r, index }) => {
              const d = headingVector(r.headingDeg)
              const hl = r.length / 2
              return (
                <line
                  key={index}
                  x1={r.cx - d.x * hl}
                  y1={r.cz - d.z * hl}
                  x2={r.cx + d.x * hl}
                  y2={r.cz + d.z * hl}
                  className="map-runway"
                  strokeWidth={(index === 0 ? 420 : 300) * Math.max(f, 0.5 * (size / WORLD.terrainSize))}
                />
              )
            })}
            {delhi &&
              !canSelect &&
              runwayEnds(a).map((e) => {
                const d = headingVector(e.headingDeg)
                return (
                  <text key={e.designator} x={e.threshold.x - d.x * 1300 * f} y={e.threshold.z - d.z * 1300 * f + 900 * f} fontSize={2600 * f} strokeWidth={500 * f} textAnchor="middle" className="map-rwy-label">
                    {e.designator}
                  </text>
                )
              })}
            {chosen && active && (
              <g
                data-testid={`${idPrefix}-approach-arrow`}
                transform={`translate(${chosen.threshold.x} ${chosen.threshold.z}) rotate(${chosen.headingDeg}) scale(${size / WORLD.terrainSize})`}
              >
                <polygon points="0,-1400 -900,900 0,350 900,900" className="map-approach" />
              </g>
            )}
            <text x={a.center.x} y={a.center.z - 2800 * f} className="map-label" fontSize={1800 * f} textAnchor="middle">
              {a.code}
            </text>
          </g>
        )
      })}
      {canSelect &&
        current &&
        ends.map((e) => {
          const d = headingVector(e.headingDeg)
          const x = e.threshold.x - d.x * END_LABEL_M * f
          const z = e.threshold.z - d.z * END_LABEL_M * f
          const on = e.designator === runwayEnd
          return (
            <g
              key={e.designator}
              className={on ? 'map-end active' : 'map-end'}
              data-testid={`${idPrefix}-end-${e.designator}`}
              onClick={() => !wasDrag() && selectAirport(current.id, e.designator)}
            >
              <title>{`Use runway ${e.designator}`}</title>
              <circle cx={x} cy={z} r={1350 * f} />
              <text x={x} y={z + 480 * f} fontSize={1300 * f} textAnchor="middle">
                {e.designator}
              </text>
            </g>
          )
        })}
      {showAircraft && dominationOn && (
        <g className="map-domination" data-testid="map-domination">
          {/* The edge of the play zone: beyond it the aircraft has ten seconds to turn back. */}
          <circle cx={0} cy={0} r={currentDominationMap().playRadius} className="map-playzone" strokeWidth={220 * f} />
          {strike &&
            strikeTargets(currentDominationMap().id).map((t, i) => {
              const done = strikeDone?.includes(t.id) ?? false
              return (
                <g key={t.id} className={`map-target ${done ? 'done' : ''} ${myTeam}`}>
                  <title>{done ? `Target ${i + 1}: destroyed` : `Target ${i + 1}: destroy it`}</title>
                  <circle cx={t.x} cy={t.z} r={650 * f} className="map-target-ring" strokeWidth={130 * f} />
                  <circle cx={t.x} cy={t.z} r={210 * f} className="map-target-dot" />
                  <path d={`M ${t.x - 1000 * f} ${t.z} H ${t.x + 1000 * f} M ${t.x} ${t.z - 1000 * f} V ${t.z + 1000 * f}`} className="map-target-cross" strokeWidth={110 * f} />
                </g>
              )
            })}
          {!strike &&
            sitesOf(currentDominationMap()).map((site) => {
            const st = dominationView?.sites.find((s) => s.id === site.id)
            const cls = (st?.contested ? 'contested' : (st?.owner ?? 'none')) + (st && !st.active && !st.locked ? ' waiting' : '')
            return (
              <g key={site.id}>
                <title>{`${site.name}: ${st?.owner ? `held by ${st.owner}` : 'nobody holds it'}`}</title>
                <circle cx={site.x} cy={site.z} r={site.radius} className={`map-site ${cls}`} />
                <text x={site.x} y={site.z + 500 * f} fontSize={1500 * f} textAnchor="middle" className="map-pylon-num">
                  {site.name}
                </text>
              </g>
            )
          })}
        </g>
      )}
      {showAircraft && balloons.length > 0 && (
        <g className="map-balloons" data-testid="map-balloons">
          {balloons.map((b) => (
            <g key={b.id}>
              <title>Hot air balloon: fly to it for bonus XP</title>
              <circle cx={b.x} cy={b.z} r={1000 * f} className="map-balloon" style={{ fill: `hsl(${b.hue} 80% 55%)` }} />
              <text x={b.x} y={b.z + 420 * f} fontSize={1250 * f} textAnchor="middle" className="map-pylon-num">
                ★
              </text>
            </g>
          ))}
        </g>
      )}
      {pylons.length > 0 && (
        <g className="map-pylons" data-testid="map-pylons">
          <polyline points={[...pylons, pylons[0]].map((g) => `${g.x},${g.z}`).join(' ')} className="map-pylon-line" strokeWidth={260 * f} />
          {pylons.map((g, i) => (
            <g key={`${g.x},${g.z}`}>
              <title>{`Pylon ${i + 1}${g.minAgl ? `: fly between ${g.minAgl} and ${g.maxAgl} m` : `: fly under ${g.maxAgl} m`}`}</title>
              <circle cx={g.x} cy={g.z} r={Math.max(g.radius, 900 * f)} className="map-pylon-zone" />
              <circle cx={g.x} cy={g.z} r={900 * f} className="map-pylon" />
              <text x={g.x} y={g.z + 420 * f} fontSize={1200 * f} textAnchor="middle" className="map-pylon-num">
                {i + 1}
              </text>
            </g>
          ))}
        </g>
      )}
      {hovered && <AirportTooltip a={hovered} below={hovered.center.z < -half + 9000} />}
      {thermalMarks}
      {showAircraft && dominationOn && (
        <g data-testid="map-pilots">
          {/* The other pilots of a Domination or Search and Destroy match, in their team's colour with their name (the map is redrawn as they move). */}
          {roster
            .filter((p) => p.id !== myId)
            .map((p) => {
              if (!remotePoses.sample(p.id, performance.now(), mapPose)) return null
              const q = mapPose.orientation
              // The nose points along -Z rotated by the aircraft's orientation; the map's heading is 0 = north (-Z), clockwise.
              const heading = (Math.atan2(-2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)) * 180) / Math.PI
              const colour = p.team === 'red' ? '#ff5a5a' : p.team === 'blue' ? '#5aa0ff' : '#e8eef8'
              return (
                <g key={p.id} transform={`translate(${mapPose.position.x} ${mapPose.position.z})`}>
                  <title>{`${p.name}${p.team ? ` (${p.team} team)` : ''}`}</title>
                  <polygon points="0,-1500 -900,1100 0,550 900,1100" fill={colour} stroke="#0b1220" strokeWidth={120 * f} transform={`rotate(${heading}) scale(${Math.max(f, 0.35 * (size / WORLD.terrainSize))})`} />
                  <text y={-2300 * Math.max(f, 0.35)} fontSize={1500 * f} textAnchor="middle" fill={colour} stroke="#0b1220" strokeWidth={80 * f} paintOrder="stroke" className="map-pylon-num">
                    {p.name}
                  </text>
                </g>
              )
            })}
        </g>
      )}
      {route && (
        <g transform={`translate(${t.position.x} ${t.position.z})`} data-testid="map-route">
          <line x2={Math.sin((route.course * Math.PI) / 180) * size * 2} y2={-Math.cos((route.course * Math.PI) / 180) * size * 2} className="map-route" strokeWidth={view.w * 0.006} />
          <text x={Math.sin((route.course * Math.PI) / 180) * view.w * 0.22} y={-Math.cos((route.course * Math.PI) / 180) * view.w * 0.22} fontSize={view.w * 0.028} strokeWidth={view.w * 0.007} textAnchor="middle" className="map-route-label">
            {route.to.code} {String(Math.round(route.course) % 360).padStart(3, '0')}° · {formatKm(route.leftM)}
          </text>
        </g>
      )}
      {showAircraft && (
        <g data-testid="map-aircraft" transform={`translate(${t.position.x} ${t.position.z}) rotate(${t.headingDeg})`}>
          <polygon points="0,-1700 -1000,1200 0,600 1000,1200" className="map-aircraft" transform={`scale(${Math.max(f, 0.35 * (size / WORLD.terrainSize)) * (delhi ? 0.6 : 1)})`} />
        </g>
      )}
      <g className="map-scale" data-testid={`${idPrefix}-scale`} transform={`translate(${vx + view.w * 0.04} ${vz + view.w * 0.96})`}>
        <rect x={0} y={0} width={scaleM} height={view.w * 0.006} />
        <text x={0} y={-view.w * 0.012} fontSize={view.w * 0.03}>
          {formatDistance(scaleM, units)}
        </text>
      </g>
      <g className="map-north" data-testid={`${idPrefix}-north`} transform={`translate(${vx + view.w * 0.95} ${vz + view.w * 0.08}) scale(${(view.w / size) * (size / WORLD.terrainSize)})`}>
        <polygon points="0,-3000 1000,1000 0,300 -1000,1000" />
        <text x={0} y={3200} fontSize={1800} textAnchor="middle">
          N
        </text>
      </g>
    </svg>
    <div className="map-zoom" role="group" aria-label="Map zoom">
      <button type="button" className="btn" aria-label="Zoom in" onClick={() => zoomBy(1.6)} disabled={k <= 1 / MAX_ZOOM + 1e-9}>
        +
      </button>
      <button type="button" className="btn" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.6)} disabled={k >= 1}>
        −
      </button>
      <button type="button" className="btn" aria-label="Reset zoom" onClick={() => setView({ cx: 0, cz: 0, w: size })} disabled={k >= 1}>
        ⤢
      </button>
      <button
        type="button"
        className="btn"
        aria-label="Centre on the aircraft"
        onClick={() => setView((v) => clampView({ w: Math.min(v.w, size / 4), cx: showAircraft ? t.position.x : (current?.center.x ?? 0), cz: showAircraft ? t.position.z : (current?.center.z ?? 0) }))}
      >
        ◎
      </button>
    </div>
    </div>
  )
}

/** Inline (non-overlay) map for the airport picker. Clicking an airport selects it. */
export function MapPreview({ minRunway, minDeck }: { minRunway: number; minDeck?: number }) {
  return (
    <div className="map-preview">
      <MapView inline idPrefix="preview" canSelect minRunway={minRunway} minDeck={minDeck} showAircraft={false} />
    </div>
  )
}

/** Full-island map overlay. Click an airport to select it when not in flight. */
export function WorldMap() {
  const screen = useGameStore((s) => s.screen)
  const closeOverlay = useGameStore((s) => s.closeOverlay)
  const canSelect = screen !== 'flight'

  return (
    <div className="screen screen-center scrim overlay" role="dialog" aria-modal="true" aria-label="World map">
      <div className="panel map-panel">
        <div className="picker-head">
          <h2>Map</h2>
          <button type="button" className="btn primary" autoFocus onClick={closeOverlay}>
            Close
          </button>
        </div>
        <MapView canSelect={canSelect} />
        <p className="note">
          {canSelect
            ? 'Click an airport to select it, then a runway number to choose the end.'
            : 'Press M or Close to return to the flight.'}
          {!canSelect && getAircraft(getTelemetry().aircraftId).glider === true && ' Orange circles with arrows are lift stations (thermals); they need sun, so none show at night.'}
        </p>
      </div>
    </div>
  )
}
