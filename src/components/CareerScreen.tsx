import { useState } from 'react'
import { ACHIEVEMENTS, isUnlocked } from '../career/achievements'
import { useCareerStore } from '../career/careerStore'
import { CERTIFICATIONS, certificationProgress, holds } from '../career/certifications'
import { MAX_LEVEL, levelProgress, rankFor, rankLevel, rankProgress, RANKS } from '../career/ranks'
import { Avatar } from './Avatar'
import { RankBadge } from './RankBadge'
import { useGameStore } from '../state/gameStore'
import { AuthChip } from './AuthPanel'
import { RacesPanel } from './RacesPanel'
import { MissionBoard } from './MissionBoard'

type Tab = 'profile' | 'missions' | 'races' | 'certs' | 'achievements' | 'logbook'
const TABS: { id: Tab; label: string }[] = [
  { id: 'profile', label: 'Profile' },
  { id: 'missions', label: 'Missions' },
  { id: 'races', label: 'Races & League' },
  { id: 'certs', label: 'Certifications' },
  { id: 'achievements', label: 'Achievements' },
  { id: 'logbook', label: 'Logbook' },
]

const fmt = (n: number) => Math.round(n).toLocaleString('en-US')
const hours = (s: number) => `${(s / 3600).toFixed(1)} h`

function Bar({ fraction }: { fraction: number }) {
  return (
    <div className="career-bar" aria-hidden="true">
      <span style={{ width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` }} />
    </div>
  )
}

/** Career: rank and experience, licences, achievements and the logbook. */
export function CareerScreen() {
  const leaveCareer = useGameStore((s) => s.leaveCareer)
  const progress = useCareerStore((s) => s.progress)
  const [tab, setTab] = useState<Tab>('profile')
  const rp = rankProgress(progress.xp)
  const lv = levelProgress(progress.xp)
  const user = useCareerStore((s) => s.user)
  const avatar = useCareerStore((s) => s.avatar)
  const error = useCareerStore((s) => s.error)
  const setAvatar = useCareerStore((s) => s.setAvatar)
  const s = progress.stats
  const missions = Object.values(s.missionsDone).reduce((a, b) => a + b, 0)

  return (
    <div className="screen screen-scroll theme-red career-screen">
      <div className="fly-top">
        <div>
          <h2 className="fly-title">Career</h2>
          <p className="fly-sub">
            {rp.rank.name} · Level {lv.level} · {fmt(progress.xp)} XP
          </p>
        </div>
        <AuthChip />
        <button type="button" className="btn fly-back" onClick={leaveCareer}>
          Back
        </button>
      </div>
      <div className="career-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`btn ${tab === t.id ? 'primary' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'profile' && (
        <div className="career-body">
          <div className="panel rank-card">
            <div className="rank-hero">
              <RankBadge rank={rp.rank} size={132} />
              <div className="rank-hero-text">
                <span className="rank-eyebrow">Current rank</span>
                <h3 className="rank-name">{rp.rank.name}</h3>
                <div className="rank-pilot">
                  <Avatar name={user?.username ?? 'Guest'} size={44} />
                  <div>
                    <strong>{user?.username ?? 'Guest pilot'}</strong>
                    <label className="avatar-change">
                      Change photo
                      <input type="file" accept="image/*" hidden onChange={(e) => void setAvatar(e.target.files?.[0] ?? null).then(() => (e.target.value = ''))} />
                    </label>
                    {avatar && (
                      <button type="button" className="avatar-remove" onClick={() => void setAvatar(null)}>
                        Remove
                      </button>
                    )}
                  </div>
                </div>
                {error && <p className="auth-error">{error}</p>}
              </div>
            </div>

            <div className="level-block">
              <div className="level-head">
                <span>
                  Level <strong>{lv.level}</strong> <span className="note">/ {MAX_LEVEL}</span>
                </span>
                <span className="note">{lv.span ? `${fmt(lv.into)} / ${fmt(lv.span)} XP to level ${lv.level + 1}` : 'Maximum level'}</span>
              </div>
              <Bar fraction={lv.fraction} />
            </div>

            <div className="level-block">
              <div className="level-head">
                <span>{rp.next ? `Next rank: ${rp.next.name}` : 'Top rank reached'}</span>
                <span className="note">{rp.next ? `${fmt(progress.xp)} / ${fmt(rp.next.xp)} XP · level ${rankLevel(rp.next)}` : `${fmt(progress.xp)} XP`}</span>
              </div>
              <Bar fraction={rp.fraction} />
            </div>
          </div>

          <div className="panel">
            <h3>Ranks</h3>
            <ul className="rank-ladder">
              {RANKS.map((r) => {
                const reached = progress.xp >= r.xp
                const current = r.id === rankFor(progress.xp).id
                return (
                  <li key={r.id} className={`${reached ? 'reached' : 'locked'} ${current ? 'current' : ''}`}>
                    <RankBadge rank={r} size={56} locked={!reached} />
                    <span className="rank-ladder-text">
                      <strong>{r.name}</strong>
                      <span className="note">
                        Level {rankLevel(r)} · {fmt(r.xp)} XP
                      </span>
                    </span>
                    {current && <span className="career-badge">You</span>}
                  </li>
                )
              })}
            </ul>
          </div>

          <div className="panel career-stats">
            <div><strong>{fmt(s.flights)}</strong> flights</div>
            <div><strong>{hours(s.airSeconds)}</strong> in the air</div>
            <div><strong>{fmt(s.distanceM / 1000)}</strong> km flown</div>
            <div><strong>{fmt(s.landings)}</strong> landings ({fmt(s.butterLandings)} smooth)</div>
            <div><strong>{fmt(s.autolands)}</strong> autolands</div>
            <div><strong>{fmt(missions)}</strong> missions done</div>
            <div><strong>{fmt(s.racesFinished)}</strong> races ({fmt(s.racesWon)} won)</div>
            <div><strong>{fmt(s.dogfightKills)}</strong> dogfight kills</div>
            <div><strong>{fmt(s.aircraftFlown.length)}</strong> aircraft flown</div>
          </div>
        </div>
      )}

      {tab === 'missions' && <MissionBoard />}

      {tab === 'races' && <RacesPanel />}

      {tab === 'certs' && (
        <ul className="career-list">
          {CERTIFICATIONS.map((c) => {
            const held = holds(progress, c.id)
            return (
              <li key={c.id} className={`panel ${held ? 'done' : ''}`}>
                <h3>
                  {c.name} {held && <span className="career-badge">Earned</span>}
                </h3>
                <p className="note">{c.description}</p>
                <p className="note">Unlocks: {c.unlocks}</p>
                {!held && (
                  <ul>
                    {c.needs.map((n) => (
                      <li key={n}>Needs {CERTIFICATIONS.find((x) => x.id === n)?.name ?? n}{holds(progress, n) ? ' ✓' : ''}</li>
                    ))}
                    {certificationProgress(progress, c).map((r) => (
                      <li key={r.label}>
                        {r.label}: {fmt(r.value)} / {fmt(r.target)}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {tab === 'achievements' && (
        <ul className="career-list">
          {ACHIEVEMENTS.map((a) => {
            const done = isUnlocked(progress, a)
            const p = a.progress(progress)
            return (
              <li key={a.id} className={`panel ${done ? 'done' : ''}`}>
                <h3>
                  {a.name} <span className="career-badge">{done ? 'Unlocked' : `+${a.xp} XP`}</span>
                </h3>
                <p className="note">{a.description}</p>
                {!done && <Bar fraction={p.target ? p.value / p.target : 0} />}
              </li>
            )
          })}
        </ul>
      )}

      {tab === 'logbook' && (
        <ul className="career-list">
          {progress.logbook.length === 0 && <li className="panel note">No flights logged yet. Fly, and they appear here.</li>}
          {progress.logbook.map((l) => (
            <li key={`${l.at}-${l.title}`} className="panel">
              <strong>{l.title}</strong> · {l.aircraft} · +{l.xp} XP{l.score !== null ? ` · score ${l.score}` : ''}
              <span className="note"> {new Date(l.at).toLocaleString()}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
