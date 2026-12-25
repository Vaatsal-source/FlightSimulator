import { useEffect, useState } from 'react'
import { BINDING_ACTIONS, BINDING_GROUPS, isCustom, keyName, RESERVED_CODES, usedBy, useBindingsStore } from '../input/bindings'
import { useGameStore } from '../state/gameStore'
import { AFTERBURNER_NOTE } from './controlsData'

/** The Customise keys page: every key of the game, its default and the pilot's own choice. Click Change, then press the new key. */
export function KeyBindingsPage() {
  const goToMainMenu = useGameStore((s) => s.goToMainMenu)
  const overrides = useBindingsStore((s) => s.overrides)
  const setKeys = useBindingsStore((s) => s.set)
  const reset = useBindingsStore((s) => s.reset)
  const [waiting, setWaiting] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  // While an action waits for its key, the next key press is the answer (Escape cancels); nothing else reacts to it.
  useEffect(() => {
    if (!waiting) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.code === 'Escape') {
        setWaiting(null)
        setMessage(null)
        return
      }
      if (RESERVED_CODES.includes(e.code)) {
        setMessage(`${keyName(e.code)} is kept for the game itself (pause and menus). Press another key, or Escape to cancel.`)
        return
      }
      const clash = usedBy(e.code, waiting)
      setKeys(waiting, [e.code])
      setWaiting(null)
      setMessage(clash.length ? `${keyName(e.code)} is now also used by: ${clash.map((c) => c.label).join(', ')}.` : null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [waiting, setKeys])

  const changed = Object.keys(overrides).length

  return (
    <div className="screen screen-scroll theme-warm fly-hub">
      <div className="fly-top">
        <div>
          <h2 className="fly-title">Controls</h2>
          <p className="fly-sub">Click Change next to an action, then press the key you want. The defaults are always one click away.</p>
        </div>
        <button type="button" className="btn" disabled={changed === 0} onClick={() => { reset(); setMessage(null) }}>
          Reset all
        </button>
        <button type="button" className="btn fly-back" onClick={goToMainMenu}>
          Back to menu
        </button>
      </div>
      <p className="note keys-message" role="status">
        {waiting ? `Press the new key for “${BINDING_ACTIONS.find((a) => a.id === waiting)?.label}” (Escape cancels)…` : (message ?? '')}
      </p>
      <div className="keys-groups">
        {BINDING_GROUPS.map((group) => (
          <section key={group} className="panel keys-group" aria-label={group}>
            <h3>{group}</h3>
            <table className="controls-table">
              <tbody>
                {BINDING_ACTIONS.filter((a) => a.group === group).map((a) => {
                  const keys = overrides[a.id] ?? a.defaults
                  const custom = isCustom(a.id)
                  return (
                    <tr key={a.id} className={custom ? 'custom' : undefined}>
                      <th scope="row">{a.label}</th>
                      <td>
                        {keys.length === 0 ? <em>unbound</em> : keys.map((c) => <kbd key={c}>{keyName(c)}</kbd>)}
                        {custom && <span className="note"> (default: {a.defaults.map(keyName).join(' / ')})</span>}
                      </td>
                      <td className="keys-actions">
                        <button type="button" className={`btn ${waiting === a.id ? 'primary' : ''}`} onClick={() => { setMessage(null); setWaiting(waiting === a.id ? null : a.id) }}>
                          {waiting === a.id ? 'Press a key…' : 'Change'}
                        </button>
                        <button type="button" className="btn" disabled={!custom} onClick={() => reset(a.id)}>
                          Default
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
        ))}
        <section className="panel keys-group" aria-label="Other controls">
          <h3>Mouse and other controls</h3>
          <p className="note">Hold the mouse button and drag to look around in the cockpit and the free camera. In the cockpit the view stays where you turn it; double-click to look straight ahead again. Click the cockpit and panel buttons (battery, beacon, seat belts, pushback, engine start) to use them. Escape or P pauses, Tab (held) shows the multiplayer scoreboard. These cannot be changed.</p>
          <p className="note">{AFTERBURNER_NOTE}</p>
        </section>
      </div>
    </div>
  )
}
