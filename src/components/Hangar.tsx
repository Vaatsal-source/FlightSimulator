import { getAircraft, type AircraftId, type AircraftInfo } from '../config/aircraftCatalog'
import { fleetRecord } from '../config/fleetInfo'
import { useGameStore } from '../state/gameStore'

/** Simple top-view silhouettes (viewBox 100x60, nose to the right). No logos. */
const SILHOUETTES: Partial<Record<AircraftId, string>> = {
  // Light single: straight high wing, small tail, prop disc.
  trainer: 'M8 30 L30 27 L38 6 L46 6 L46 27 L78 29 L92 30 L78 31 L46 33 L46 54 L38 54 L30 33 Z M8 22 L10 22 L10 38 L8 38 Z',
  // Delta-ish twin-tail fighter.
  f22: 'M96 30 L72 26 L50 8 L34 8 L42 26 L20 24 L8 18 L6 24 L14 30 L6 36 L8 42 L20 36 L42 34 L34 52 L50 52 L72 34 Z',
  // Narrow-body twin with swept wing.
  a220: 'M96 30 C90 27 80 27 70 27 L44 8 L36 8 L46 27 L14 27 L6 20 L4 20 L8 30 L4 40 L6 40 L14 33 L46 33 L36 52 L44 52 L70 33 C80 33 90 33 96 30 Z',
  // Narrow-body with sharklets.
  a320: 'M96 30 C90 27 80 27 70 27 L44 8 L36 8 L46 27 L14 27 L7 19 L5 19 L8 30 L5 41 L7 41 L14 33 L46 33 L36 52 L44 52 L70 33 C80 33 90 33 96 30 Z',
  // Wide-body twin, longer, bigger sweep.
  a350: 'M98 30 C92 27 82 27 70 27 L40 4 L30 4 L42 27 L12 27 L4 19 L2 19 L7 30 L2 41 L4 41 L12 33 L42 33 L30 56 L40 56 L70 33 C82 33 92 33 98 30 Z',
  // Business jet: aft engines, swept wing, T-tail.
  // The Warzone fighters share the delta-ish fighter outline; the C-17 a straight-winged four-engine transport.
  f18: 'M96 30 L72 26 L50 8 L34 8 L42 26 L20 24 L8 18 L6 24 L14 30 L6 36 L8 42 L20 36 L42 34 L34 52 L50 52 L72 34 Z',
  f35: 'M96 30 L72 26 L50 8 L34 8 L42 26 L20 24 L8 18 L6 24 L14 30 L6 36 L8 42 L20 36 L42 34 L34 52 L50 52 L72 34 Z',
  rafale: 'M96 30 L66 28 L46 10 L30 10 L38 27 L18 25 L6 20 L4 25 L12 30 L4 35 L6 40 L18 35 L38 33 L30 50 L46 50 L66 32 Z',
  mig23: 'M96 30 L72 26 L50 8 L34 8 L42 26 L20 24 L8 18 L6 24 L14 30 L6 36 L8 42 L20 36 L42 34 L34 52 L50 52 L72 34 Z',
  seaplane: 'M8 30 L30 27 L38 6 L46 6 L46 27 L78 29 L92 30 L78 31 L46 33 L46 54 L38 54 L30 33 Z M8 22 L10 22 L10 38 L8 38 Z M30 12 L62 12 L62 16 L30 16 Z M30 44 L62 44 L62 48 L30 48 Z',
  glider: 'M6 30 L40 28.5 L48 2 L52 2 L52 28 L94 29.5 L98 30 L94 30.5 L52 32 L52 58 L48 58 L40 31.5 Z',
  perlan: 'M4 30 L38 28.8 L46 0 L50 0 L50 28.4 L96 29.6 L98 30 L96 30.4 L50 31.6 L50 60 L46 60 L38 31.2 Z',
  c17: 'M98 30 C92 27 82 27 70 27 L40 4 L30 4 L42 27 L12 27 L4 19 L2 19 L7 30 L2 41 L4 41 L12 33 L42 33 L30 56 L40 56 L70 33 C82 33 92 33 98 30 Z',
  global8000: 'M96 30 C90 28 80 28 68 28 L46 10 L38 10 L48 28 L18 28 L10 20 L6 20 L8 28 L14 28 L14 32 L8 32 L6 40 L10 40 L18 32 L48 32 L38 50 L46 50 L68 32 C80 32 90 32 96 30 Z',
}

/** The extra fleet shares the outline of the type it is closest to: fighters, narrow-bodies, wide-bodies and four-engine transports. */
function silhouetteFor(id: AircraftId): string {
  const own = SILHOUETTES[id]
  if (own) return own
  const cls = fleetRecord(id)?.cls
  if (cls === 'fighter') return SILHOUETTES.f18!
  if (cls === 'heavy') return SILHOUETTES.a350!
  if (cls === 'transport') return SILHOUETTES.c17!
  if (cls === 'turboprop') return SILHOUETTES.a220!
  return SILHOUETTES.a320!
}

export function AircraftIcon({ id }: { id: AircraftId }) {
  return (
    <svg className="aircraft-icon" viewBox="0 0 100 60" role="img" aria-label="" aria-hidden="true">
      <path d={silhouetteFor(id)} />
    </svg>
  )
}

function AircraftTile({ a, selected, onSelect }: { a: AircraftInfo; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      className={selected ? 'aircraft-tile selected' : 'aircraft-tile'}
      aria-pressed={selected}
      aria-label={`Select ${a.name}`}
      data-testid={`aircraft-card-${a.id}`}
      data-selected={selected ? 'true' : 'false'}
      onClick={onSelect}
    >
      <AircraftIcon id={a.id} />
      <span className="aircraft-tile-name">{a.name}</span>
      <span className="aircraft-sub">{a.role}</span>
    </button>
  )
}

/** Blurb, published specs and sources for the selected aircraft. */
function AircraftDetail({ a }: { a: AircraftInfo }) {
  return (
    <div className="aircraft-detail" data-testid="aircraft-detail" key={a.id}>
      <div>
        <h4>
          {a.manufacturer} {a.name}
        </h4>
        <p className="aircraft-blurb">{a.blurb}</p>
      </div>
      <dl className="aircraft-specs">
        {a.specs.map((s) => (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd>{s.value}</dd>
          </div>
        ))}
      </dl>
      <p className="aircraft-sources">Sources: {a.sources.join('; ')}</p>
    </div>
  )
}

/** The hangar's sections, in the order they are shown. Fighters and heavy military aircraft are the Warzone side; the rest is civil. */
const HANGAR_GROUPS: { title: string; military: boolean; ids: AircraftId[] }[] = [
  { title: 'Fighter aircraft', military: true, ids: ['f22', 'f18', 'f35', 'rafale', 'mig23', 'su27', 'su30', 'typhoon', 'mig29', 'f16', 'f117', 'mirage2000'] },
  { title: 'Heavy military aircraft', military: true, ids: ['c17', 'c130', 'c5', 'il76'] },
  { title: 'Civil aviation', military: false, ids: ['a220', 'a320', 'a321', 'a321neo', 'a330', 'a350', 'a380', 'b737', 'b747', 'atr72'] },
  { title: 'Gliders', military: true, ids: ['glider', 'perlan'] },
  { title: 'Seaplanes', military: true, ids: ['seaplane'] },
  { title: 'Jets', military: false, ids: ['global8000', 'crj900'] },
]

/** Aircraft no longer offered in the hangar (their code stays: the flight school and the races still fly the trainer). */
const HIDDEN_FROM_HANGAR: readonly AircraftId[] = ['trainer']

/** Aircraft picker ("hangar"): one tile per type and the selected one's details; the choice persists in the game store. */
export function Hangar({ military = true, civil = true }: { military?: boolean; civil?: boolean } = {}) {
  const aircraftId = useGameStore((s) => s.aircraftId)
  const selectAircraft = useGameStore((s) => s.selectAircraft)
  const groups = HANGAR_GROUPS.filter((g) => (g.military ? military : civil)).map((g) => ({
    title: g.title,
    list: g.ids.filter((id) => !HIDDEN_FROM_HANGAR.includes(id)).map((id) => getAircraft(id)),
  }))
  return (
    <section className="panel hangar" aria-label="Hangar">
      <h3>Aircraft</h3>
      {groups.map((g) => (
        <div key={g.title} role="group" aria-label={g.title}>
          <h4 className="aircraft-group">{g.title}</h4>
          <div className="aircraft-grid">
            {g.list.map((a) => (
              <AircraftTile key={a.id} a={a} selected={a.id === aircraftId} onSelect={() => selectAircraft(a.id)} />
            ))}
          </div>
        </div>
      ))}
      <AircraftDetail a={getAircraft(aircraftId)} />
    </section>
  )
}
