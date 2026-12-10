import { useMemo, useState } from 'react'
import { CATALOGUE, FLYING_KEYS, FLYING_NOTES, KEY_RECIPES, NOT_FLYABLE, allManoeuvres } from '../game/manoeuvreCatalogue'
import { useGameStore } from '../state/gameStore'

const total = allManoeuvres().length

const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })

/** The fighter manoeuvre catalogue: a searchable reference page, separate from the Operating Manual. */
export function ManoeuvreCatalogue() {
  const goToMainMenu = useGameStore((s) => s.goToMainMenu)
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()

  const sections = useMemo(
    () =>
      CATALOGUE.map((s) => ({
        ...s,
        groups: s.groups
          .map((g) => ({ ...g, rows: q ? g.rows.filter((row) => `${row.name} ${row.text}`.toLowerCase().includes(q)) : g.rows }))
          .filter((g) => g.rows.length > 0),
      })).filter((s) => !q || s.groups.length > 0),
    [q],
  )
  const recipes = useMemo(() => (q ? KEY_RECIPES.filter((x) => `${x.name} ${x.start} ${x.steps.join(' ')}`.toLowerCase().includes(q)) : KEY_RECIPES), [q])
  const shown = recipes.length + sections.reduce((n, s) => n + s.groups.reduce((m, g) => m + g.rows.length, 0), 0)

  return (
    <div className="screen screen-scroll theme-red manual-page catalogue-page">
      <div className="fly-top">
        <div>
          <h2 className="fly-title">Manoeuvre catalogue</h2>
          <p className="fly-sub">{total} fighter manoeuvres, figures and tactics</p>
        </div>
        <button type="button" className="btn fly-back" onClick={goToMainMenu}>
          Back
        </button>
      </div>

      <div className="panel catalogue-intro">
        <p>
          A reference for fighter aerobatics, close-range dogfighting, defensive flying, energy management, high-angle-of-attack flying, formation flying and
          carrier operations. Some entries are real aircraft manoeuvres; others are combat positioning techniques, flight patterns or combinations of
          manoeuvres. Each section says what it means in FlySim today: this is a reference, and the game does not recognise or score the manoeuvres.
        </p>
        <label className="auth-field catalogue-search">
          Search the catalogue
          <input type="search" value={query} placeholder="e.g. loop, yo-yo, cobra, formation" onChange={(e) => setQuery(e.target.value)} />
        </label>
        {q && (
          <p className="note" role="status">
            {shown === 0 ? `Nothing matches "${query}".` : `${shown} match${shown === 1 ? '' : 'es'}`}
          </p>
        )}
      </div>

      <nav className="catalogue-jump" aria-label="Sections">
        {CATALOGUE.map((s) => (
          <button key={s.id} type="button" className="btn" onClick={() => jump(`cat-${s.id}`)}>
            {s.number}. {s.title}
          </button>
        ))}
        {recipes.length > 0 && (
          <button type="button" className="btn primary" onClick={() => jump('cat-keys')}>
            How to fly them (keyboard)
          </button>
        )}
      </nav>

      {recipes.length > 0 && (
        <section id="cat-keys" className="panel catalogue-section">
          <h3>How to fly them: keyboard instructions</h3>
          {!q && (
            <>
              <p>The manoeuvres the game can fly by hand, with the keys to press. Practise at altitude, in a fighter (F-22, F/A-18C, F-35, Rafale or MiG-23), with the gear up.</p>
              <table className="catalogue-table">
                <thead>
                  <tr>
                    <th scope="col">Key</th>
                    <th scope="col">What it does</th>
                  </tr>
                </thead>
                <tbody>
                  {FLYING_KEYS.map((k) => (
                    <tr key={k.name}>
                      <th scope="row">
                        <kbd>{k.name}</kbd>
                      </th>
                      <td>{k.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="catalogue-notes">
                {FLYING_NOTES.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </>
          )}
          <div className="catalogue-recipes">
            {recipes.map((rc) => (
              <article key={rc.name} className="catalogue-recipe">
                <h4>
                  {rc.name} {rc.checked && <span className="career-badge">Flown in the flight model</span>}
                </h4>
                <p>
                  <strong>Start:</strong> {rc.start}
                </p>
                <ol>
                  {rc.steps.map((st) => (
                    <li key={st}>{st}</li>
                  ))}
                </ol>
                {rc.tip && <p className="note">{rc.tip}</p>}
              </article>
            ))}
          </div>
          {!q && (
            <>
              <p className="note">
                Figures marked &quot;Flown in the flight model&quot; were run through the game&apos;s flight physics with these inputs and completed without a crash; how clean they
                look depends on your technique. The rest are standard techniques that I have not tested in FlySim.
              </p>
              <p className="catalogue-status">
                <strong>Cannot be flown:</strong> {NOT_FLYABLE}
              </p>
            </>
          )}
        </section>
      )}

      {sections.map((s) => (
        <section key={s.id} id={`cat-${s.id}`} className="panel catalogue-section">
          <h3>
            {s.number}. {s.title}
          </h3>
          <p>{s.intro}</p>
          <p className="catalogue-status">
            <strong>In FlySim:</strong> {s.inGame}
          </p>
          {s.groups.map((g, i) => (
            <div key={g.title ?? i} className="catalogue-group">
              {g.title && <h4>{g.title}</h4>}
              <table className="catalogue-table">
                <thead>
                  <tr>
                    <th scope="col">Manoeuvre</th>
                    <th scope="col">What happens</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((row) => (
                    <tr key={row.name}>
                      <th scope="row">{row.name}</th>
                      <td>{row.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      ))}

    </div>
  )
}
