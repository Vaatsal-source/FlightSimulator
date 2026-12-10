import { useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { authUrl } from '../career/neonAuth'
import { useCareerStore } from '../career/careerStore'
import { levelFor, rankFor } from '../career/ranks'
import { Avatar } from './Avatar'
import { useGameStore } from '../state/gameStore'

/** Sign in or create an account. A guest can play everything offline; an account saves progress on the server and unlocks multiplayer. */
export function AuthDialog({ onClose }: { onClose(): void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const busy = useCareerStore((s) => s.busy)
  const error = useCareerStore((s) => s.error)
  const hasServer = authUrl() !== null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const { login, register } = useCareerStore.getState()
    const ok = mode === 'login' ? await login(email.trim(), password) : await register(email.trim(), password, username.trim())
    if (ok) onClose()
  }

  return (
    <div className="screen screen-center scrim overlay" role="dialog" aria-modal="true" aria-label="Sign in">
      <form className="panel auth-panel" onSubmit={submit}>
        <h2>{mode === 'login' ? 'Sign in' : 'Create an account'}</h2>
        <p className="note">
          An account saves your rank, licences and achievements online and lets you play multiplayer. Without one, everything else still works and is saved on this device.
        </p>
        {!hasServer && <p className="auth-error">This build has no server to sign in to.</p>}
        <label className="auth-field">
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus maxLength={120} />
        </label>
        {mode === 'register' && (
          <label className="auth-field">
            Pilot name
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="nickname" maxLength={16} />
          </label>
        )}
        <label className="auth-field">
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} maxLength={128} />
        </label>
        {mode === 'register' && <p className="note">The pilot name is shown to other players (1 to 16 letters, digits or spaces); the password needs at least 8 characters.</p>}
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
        <div className="menu-buttons row">
          <button type="submit" className="btn primary" disabled={busy || !hasServer || !email.includes('@') || password.length < 8 || (mode === 'register' && username.trim().length < 1)}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
          <button type="button" className="btn" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
            {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  )
}

/** The pilot's card in the corner of the menu: picture, name, rank and level; sign in (or out) beside it. */
export function AuthChip() {
  const user = useCareerStore((s) => s.user)
  const xp = useCareerStore((s) => s.progress.xp)
  const sync = useCareerStore((s) => s.sync)
  const goToCareer = useGameStore((s) => s.goToCareer)
  const [open, setOpen] = useState(false)
  const rank = rankFor(xp)
  const level = levelFor(xp)
  const name = user?.username ?? 'Guest'
  return (
    <div className="auth-chip">
      <button type="button" className="pilot-card" onClick={goToCareer} title="Open your career">
        <Avatar name={name} size={44} />
        <span className="pilot-text">
          <strong>{name}</strong>
          <span>
            {rank.name} · Lv {level}
          </span>
        </span>
        {user && (
          <span className={`auth-sync ${sync}`} title={sync === 'synced' ? 'Saved online' : sync === 'saving' ? 'Saving…' : 'Offline: saved on this device'} aria-label={sync} />
        )}
      </button>
      {user ? (
        <button type="button" className="pilot-action" onClick={() => useCareerStore.getState().logout()}>
          Sign out
        </button>
      ) : (
        <button type="button" className="pilot-action primary" onClick={() => setOpen(true)}>
          Sign in
        </button>
      )}
      {open && createPortal(<AuthDialog onClose={() => setOpen(false)} />, document.body)}
    </div>
  )
}
