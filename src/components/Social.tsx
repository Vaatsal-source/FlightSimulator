import { useCallback, useEffect, useRef, useState } from 'react'
import {
  chatMessages,
  chatSend,
  dogfightBoard,
  friendRemove,
  friendRequest,
  friendRespond,
  pilotProfile,
  pilotSearch,
  type ChatMessage,
  type DogfightRow,
  type FriendRow,
  type InviteData,
  type PilotCard,
  type PilotProfile,
} from '../career/api'
import { useCareerStore } from '../career/careerStore'
import { getToken } from '../career/neonAuth'
import { afRankFor } from '../career/airforce'
import { useGameStore } from '../state/gameStore'
import { useMultiplayerStore } from '../state/multiplayerStore'
import { useSocialStore, type PendingInvite } from '../state/socialStore'
import { AirForceBadge } from './AirForceBadge'
import { AF_RANKS } from '../career/airforce'

const WHERE_LABEL: Record<string, string> = { menu: 'in the menus', career: 'in Career', free: 'in Free Flight', race: 'in a Reno race', dogfight: 'in a dogfight', flying: 'flying' }
export const whereLabel = (where: string | null): string => (where ? (WHERE_LABEL[where] ?? 'online') : 'offline')

/** A pilot's picture (from the server), or their initial on a coloured disc. */
export function PilotAvatar({ name, src, size = 40, online }: { name: string; src?: string | null; size?: number; online?: boolean }) {
  const initial = (name.trim()[0] ?? 'P').toUpperCase()
  return (
    <span className="pilot-avatar" style={{ width: size, height: size }}>
      {src ? <img className="avatar" src={src} width={size} height={size} alt="" /> : <span className="avatar avatar-initial" style={{ width: size, height: size, fontSize: size * 0.46 }}>{initial}</span>}
      {online !== undefined && <span className={`presence-dot ${online ? 'on' : ''}`} aria-label={online ? 'online' : 'offline'} />}
    </span>
  )
}

const fmt = (n: number) => Math.round(Number.isFinite(n) ? n : 0).toLocaleString('en-US')

/** What an invitation is for, in words. */
export function inviteLabel(i: InviteData): string {
  if (i.mode === 'free') return 'Multiplayer free flight'
  if (i.mode === 'dogfight') return 'an online dogfight'
  return `a Reno race (${i.race ? `${i.race.mode}, ${i.race.difficulty}` : 'ranked, normal'})`
}

/** Take up an invitation: go to that multiplayer lobby, with the same race room chosen. */
export function joinInvite(i: InviteData): void {
  const mp = useMultiplayerStore.getState()
  if (mp.status !== 'idle' && mp.status !== 'error') mp.leaveSky()
  mp.setMode(i.mode, false)
  if (i.mode === 'race' && i.race) mp.setRaceSetup({ ...mp.raceSetup, ...i.race })
  useGameStore.getState().goToMultiplayer()
}

/** Any pilot's public profile, with the friend buttons. */
export function PilotProfileDialog({ name, onClose, onMessage }: { name: string; onClose: () => void; onMessage?: (id: string) => void }) {
  const me = useCareerStore((s) => s.user)
  const refresh = useSocialStore((s) => s.refresh)
  const [profile, setProfile] = useState<PilotProfile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const token = me ? await getToken() : null
      setProfile(await pilotProfile(name, token ?? undefined))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the profile')
    }
  }, [name, me])
  useEffect(() => {
    void load()
  }, [load])

  const act = async (fn: (t: string) => Promise<{ note?: string } | unknown>) => {
    try {
      const token = await getToken()
      if (!token) return setError('Sign in first')
      const r = (await fn(token)) as { note?: string }
      setNote(r?.note ?? null)
      await load()
      void refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work')
    }
  }

  const af = profile ? afRankFor(profile.militaryPoints) : null
  return (
    <div className="screen screen-center scrim social-scrim" role="dialog" aria-modal="true" aria-label={`${name}'s profile`}>
      <div className="panel menu-panel pilot-profile">
        {!profile && !error && <p className="note">Loading…</p>}
        {error && <p className="auth-error">{error}</p>}
        {profile && af && (
          <>
            <div className="pilot-head">
              <PilotAvatar name={profile.name} src={profile.avatar} size={72} online={profile.online} />
              <div>
                <h2>{profile.name}</h2>
                <p className="note">
                  {profile.rank} · Level {profile.level}
                  {profile.airline ? ` · ${profile.airline}` : ''}
                </p>
                <p className="note">{profile.online ? `Online, ${whereLabel(profile.where)}` : 'Offline'}</p>
              </div>
              <AirForceBadge rank={af} size={72} />
            </div>
            <p>
              <strong>Military rank:</strong> {profile.militaryRank} · {fmt(profile.militaryPoints)} points
            </p>
            <dl className="stats">
              <div><dt>Kills</dt><dd>{fmt(profile.kills)}</dd></div>
              <div><dt>Shot down</dt><dd>{fmt(profile.deaths)}</dd></div>
              <div><dt>Matches won</dt><dd>{fmt(profile.wins)}</dd></div>
              <div><dt>Kill / death</dt><dd>{profile.deaths > 0 ? (profile.kills / profile.deaths).toFixed(2) : fmt(profile.kills)}</dd></div>
              <div><dt>Flights</dt><dd>{fmt(profile.flights)}</dd></div>
              <div><dt>Air time</dt><dd>{profile.airHours} h</dd></div>
              <div><dt>Landings</dt><dd>{fmt(profile.landings)}</dd></div>
              <div><dt>Races won</dt><dd>{fmt(profile.racesWon)}</dd></div>
              <div><dt>Achievements</dt><dd>{fmt(profile.achievements)}</dd></div>
            </dl>
            {note && <p className="note">{note}</p>}
            <div className="menu-buttons row">
              {profile.relation === 'none' && me && (
                <button type="button" className="btn primary" onClick={() => void act((t) => friendRequest(t, profile.name))}>
                  Add friend
                </button>
              )}
              {profile.relation === 'none' && !me && <span className="note">Sign in to add friends.</span>}
              {profile.relation === 'requested' && <span className="note">Friend request sent.</span>}
              {profile.relation === 'incoming' && (
                <>
                  <button type="button" className="btn primary" onClick={() => void act((t) => friendRespond(t, profile.id, true))}>
                    Accept request
                  </button>
                  <button type="button" className="btn" onClick={() => void act((t) => friendRespond(t, profile.id, false))}>
                    Decline
                  </button>
                </>
              )}
              {profile.relation === 'friend' && (
                <>
                  {onMessage && (
                    <button type="button" className="btn primary" onClick={() => { onMessage(profile.id); onClose() }}>
                      Message
                    </button>
                  )}
                  <button type="button" className="btn" onClick={() => void act((t) => friendRemove(t, profile.id))}>
                    Remove friend
                  </button>
                </>
              )}
              <button type="button" className="btn" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        )}
        {!profile && (
          <div className="menu-buttons row">
            <button type="button" className="btn" onClick={onClose}>
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/** The chat with one friend, with a row of buttons to invite them to play. */
function Chat({ friend, onClose }: { friend: FriendRow; onClose: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const meId = useCareerStore((s) => s.user)
  const raceSetup = useMultiplayerStore((s) => s.raceSetup)
  const log = useRef<HTMLDivElement>(null)
  const refresh = useSocialStore((s) => s.refresh)

  const load = useCallback(async () => {
    try {
      const token = await getToken()
      if (token) {
        const list = await chatMessages(token, friend.id)
        setMessages(Array.isArray(list) ? list : [])
      }
    } catch {
      // keep what is shown
    }
  }, [friend.id])
  useEffect(() => {
    void load().then(() => refresh())
    const t = setInterval(() => void load(), 5000)
    return () => clearInterval(t)
  }, [load, refresh])
  // Scroll the message list itself to its newest message. (scrollIntoView would also scroll the page's hidden outer containers, which
  // moves the whole screen out of sight.)
  useEffect(() => {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length])

  const send = async (body: string, invite?: InviteData) => {
    try {
      const token = await getToken()
      if (!token) return
      await chatSend(token, friend.id, body, invite)
      setText('')
      setError(null)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Not sent')
    }
  }

  return (
    <div className="panel chat">
      <div className="chat-head">
        <strong>{friend.name}</strong>
        <span className="note">{friend.online ? `online, ${whereLabel(friend.where)}` : 'offline'}</span>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="chat-log" aria-live="polite" ref={log}>
        {messages.length === 0 && <p className="note">No messages yet. Say hello.</p>}
        {messages.map((m) => (
          <div key={m.id} className={`chat-msg ${m.from === friend.id ? 'them' : 'me'}`}>
            {m.text && <span>{m.text}</span>}
            {m.invite && <em className="chat-invite">Invitation: {inviteLabel(m.invite)}</em>}
          </div>
        ))}
      </div>
      {!friend.online && <p className="note">{friend.name} is offline: they will see your message when they are back.</p>}
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim()) void send(text)
        }}
      >
        <input value={text} maxLength={280} onChange={(e) => setText(e.target.value)} placeholder="Write a message" aria-label="Message" />
        <button type="submit" className="btn primary" disabled={!text.trim()}>
          Send
        </button>
      </form>
      <div className="chat-invites" role="group" aria-label="Invite to play">
        <span className="note">Invite to:</span>
        <button type="button" className="btn" disabled={!friend.online} onClick={() => void send('Join me for some free flight!', { mode: 'free' })}>
          Free Flight
        </button>
        <button type="button" className="btn" disabled={!friend.online} onClick={() => void send(`Race with me!`, { mode: 'race', race: raceSetup })}>
          Reno race ({raceSetup.mode}, {raceSetup.difficulty})
        </button>
        <button type="button" className="btn" disabled={!friend.online} onClick={() => void send('Dogfight?', { mode: 'dogfight' })}>
          Dogfight
        </button>
      </div>
      {error && <p className="auth-error">{error}</p>}
      {meId === null && <p className="note">Sign in to chat.</p>}
    </div>
  )
}

/** Career: friends, requests, the pilot search, chats and invitations. */
export function FriendsPanel() {
  const user = useCareerStore((s) => s.user)
  const overview = useSocialStore((s) => s.overview)
  const refresh = useSocialStore((s) => s.refresh)
  const [name, setName] = useState('')
  const [found, setFound] = useState<{ id: string; name: string; avatar: string | null; online: boolean }[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [profile, setProfile] = useState<string | null>(null)
  const [chatWith, setChatWith] = useState<string | null>(null)

  useEffect(() => {
    void refresh()
  }, [refresh])
  useEffect(() => {
    const q = name.trim()
    if (q.length < 2) return setFound([])
    const t = setTimeout(() => void pilotSearch(q).then(setFound, () => setFound([])), 250)
    return () => clearTimeout(t)
  }, [name])

  if (!user) return <div className="career-body"><div className="panel"><p className="note">Sign in to add friends, see who is online and message them.</p></div></div>

  const act = async (fn: (t: string) => Promise<{ note?: string } | unknown>) => {
    try {
      const token = await getToken()
      if (!token) return
      const r = (await fn(token)) as { note?: string }
      setMessage(r?.note ?? null)
      await refresh()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'That did not work')
    }
  }
  const chatFriend = overview.friends.find((f) => f.id === chatWith) ?? null
  const row = (p: PilotCard) => (
    <>
      <PilotAvatar name={p.name} src={p.avatar} size={40} online={p.online} />
      <span className="friend-text">
        <button type="button" className="link-btn" onClick={() => setProfile(p.name)}>
          {p.name}
        </button>
        <span className="note">
          {p.rank} · Level {p.level} · {p.online ? `online, ${whereLabel(p.where)}` : 'offline'}
        </span>
      </span>
    </>
  )

  return (
    <div className="career-body">
      <div className="panel">
        <h3>Add a friend</h3>
        <form
          className="chat-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) void act((t) => friendRequest(t, name.trim())).then(() => setName(''))
          }}
        >
          <input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="Pilot name" aria-label="Pilot name" />
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            Send request
          </button>
        </form>
        {found.length > 0 && (
          <ul className="friend-list">
            {found.map((p) => (
              <li key={p.id}>
                <PilotAvatar name={p.name} src={p.avatar} size={32} online={p.online} />
                <button type="button" className="link-btn" onClick={() => setProfile(p.name)}>
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        {message && <p className="note" role="status">{message}</p>}
      </div>

      {overview.incoming.length > 0 && (
        <div className="panel">
          <h3>Friend requests</h3>
          <ul className="friend-list">
            {overview.incoming.map((p) => (
              <li key={p.id}>
                {row(p)}
                <span className="friend-actions">
                  <button type="button" className="btn primary" onClick={() => void act((t) => friendRespond(t, p.id, true))}>
                    Accept
                  </button>
                  <button type="button" className="btn" onClick={() => void act((t) => friendRespond(t, p.id, false))}>
                    Decline
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="panel">
        <h3>Friends ({overview.friends.length})</h3>
        {overview.friends.length === 0 && <p className="note">No friends yet. Add a pilot by name, or open someone's profile from a leaderboard.</p>}
        <ul className="friend-list">
          {overview.friends.map((f) => (
            <li key={f.id}>
              {row(f)}
              <span className="friend-actions">
                <button type="button" className="btn primary" onClick={() => setChatWith(f.id)}>
                  Message{f.unread > 0 ? ` (${f.unread})` : ''}
                </button>
                <button type="button" className="btn" onClick={() => void act((t) => friendRemove(t, f.id))}>
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
        {overview.outgoing.length > 0 && (
          <>
            <h4>Waiting for an answer</h4>
            <ul className="friend-list">
              {overview.outgoing.map((p) => (
                <li key={p.id}>
                  {row(p)}
                  <span className="friend-actions">
                    <button type="button" className="btn" onClick={() => void act((t) => friendRemove(t, p.id))}>
                      Cancel
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {chatFriend && <Chat friend={chatFriend} onClose={() => setChatWith(null)} />}
      {profile && <PilotProfileDialog name={profile} onClose={() => setProfile(null)} onMessage={(id) => setChatWith(id)} />}
    </div>
  )
}

/** An invitation from a friend, on any menu screen: join it or dismiss it. */
export function SocialToast() {
  const invites = useSocialStore((s) => s.invites)
  const dismiss = useSocialStore((s) => s.dismissInvite)
  const screen = useGameStore((s) => s.screen)
  const user = useCareerStore((s) => s.user)
  const latest: PendingInvite | undefined = invites[invites.length - 1]
  if (!latest || !user || screen === 'flight' || screen === 'results') return null
  return (
    <div className="outcome-toast social-toast" role="status">
      <strong>{latest.from.name}</strong> invites you to {inviteLabel(latest.invite)}.
      <div className="menu-buttons row">
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            dismiss(latest.messageId)
            joinInvite(latest.invite)
          }}
        >
          Join
        </button>
        <button type="button" className="btn" onClick={() => dismiss(latest.messageId)}>
          Not now
        </button>
      </div>
    </div>
  )
}

/** The online dogfight leaderboard: every pilot with their military rank, kills, kill / death ratio, matches won and times shot down. */
export function DogfightLeaderboard({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<DogfightRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [profile, setProfile] = useState<string | null>(null)
  const me = useCareerStore((s) => s.user)
  useEffect(() => {
    let live = true
    dogfightBoard(100).then(
      (r) => live && setRows(r),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [])
  return (
    <div className="dogfight-board">
      <div className="panel">
        <div className="chat-head">
          <h3>Dogfight leaderboard</h3>
          <button type="button" className="btn" onClick={onBack}>
            Back
          </button>
        </div>
        {failed && <p className="note">The leaderboard is offline.</p>}
        {!rows && !failed && <p className="note">Loading…</p>}
        {rows && rows.length === 0 && <p className="note">No dogfights have been flown online yet.</p>}
        {rows && rows.length > 0 && (
          <div className="board-wrap">
            <table className="board-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Pilot</th>
                  <th>Military rank</th>
                  <th>Kills</th>
                  <th>K/D</th>
                  <th>Won</th>
                  <th>Shot down</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const rank = AF_RANKS.find((x) => x.name === r.militaryRank) ?? AF_RANKS[0]
                  return (
                    <tr key={r.id} className={me?.username === r.name ? 'me' : undefined}>
                      <td>{r.rank}</td>
                      <td>
                        <PilotAvatar name={r.name} src={r.avatar} size={28} online={r.online} />{' '}
                        <button type="button" className="link-btn" onClick={() => setProfile(r.name)}>
                          {r.name}
                        </button>
                      </td>
                      <td>
                        <span className="board-rank">
                          <AirForceBadge rank={rank} size={28} /> {r.militaryRank}
                        </span>
                        <span className="note"> {fmt(r.points)} pts</span>
                      </td>
                      <td>{fmt(r.kills)}</td>
                      <td>{r.deaths > 0 ? (r.kills / r.deaths).toFixed(2) : fmt(r.kills)}</td>
                      <td>{fmt(r.wins)}</td>
                      <td>{fmt(r.deaths)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {profile && <PilotProfileDialog name={profile} onClose={() => setProfile(null)} />}
    </div>
  )
}
