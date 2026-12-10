import { useCareerStore } from '../career/careerStore'

/** "You earned…" panel after a flight, mission or race: XP, rank-ups, new licences and achievements. */
export function OutcomeToast() {
  const outcome = useCareerStore((s) => s.lastOutcome)
  const dismiss = useCareerStore((s) => s.dismissOutcome)
  if (!outcome) return null
  return (
    <div className="outcome-toast" role="status">
      <strong>+{outcome.xpGained} XP</strong> · {outcome.title}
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
