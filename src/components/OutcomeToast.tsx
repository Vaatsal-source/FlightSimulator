import { useEffect } from 'react'
import { useCareerStore } from '../career/careerStore'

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
  if (!outcome) return null
  return (
    <div className="outcome-toast" role="status">
      <strong>+{outcome.xpGained} XP</strong> · {outcome.title}
      {outcome.afGained > 0 && <div>Air Force: +{outcome.afGained} points</div>}
      {outcome.afRankUp && <div className="outcome-rank">Promoted in the Air Force to {outcome.afRankUp.name}!</div>}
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
