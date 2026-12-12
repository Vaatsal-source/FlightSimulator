import { useEffect } from 'react'
import { useCareerStore } from '../career/careerStore'
import { useMultiplayerStore } from '../state/multiplayerStore'
import { useGameStore } from '../state/gameStore'

/** "You earned…" panel after a flight, mission or race: XP, rank-ups, new licences and achievements. */
export function OutcomeToast() {
  const outcome = useCareerStore((s) => s.lastOutcome)
  const dismiss = useCareerStore((s) => s.dismissOutcome)
  // Plain XP fades by itself (it arrives every minute or so while flying); a promotion, licence or achievement waits for OK.
  const plain = outcome !== null && !outcome.rankUp && outcome.certifications.length === 0 && outcome.achievements.length === 0 && !outcome.afRankUp
  useEffect(() => {
    if (!outcome || !plain) return
    const t = setTimeout(dismiss, 6000)
    return () => clearTimeout(t)
  }, [outcome, plain, dismiss])
  const inFlight = useGameStore((s) => s.screen === 'flight')
  const radar = useMultiplayerStore((s) => s.mode === 'dogfight' && s.status === 'inSky')
  if (!outcome || (inFlight && radar)) return null
  return (
    <div className="outcome-toast" role="status">
      <strong>+{outcome.xpGained} XP</strong> · {outcome.title}
      {outcome.afGained > 0 && <div>Military rank: +{outcome.afGained} points</div>}
      {outcome.afRankUp && <div className="outcome-rank">Military promotion: {outcome.afRankUp.name}!</div>}
      {outcome.rankUp && <div className="outcome-rank">Promoted to {outcome.rankUp.name}!</div>}
      {outcome.certifications.map((c) => (
        <div key={c.id}>Licence earned: {c.name}</div>
      ))}
      {outcome.achievements.map((a) => (
        <div key={a.id}>Achievement: {a.name}</div>
      ))}
      <button type="button" className="btn" onClick={dismiss}>
        OK
      </button>
    </div>
  )
}
