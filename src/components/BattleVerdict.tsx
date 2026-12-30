import { useEffect, useState } from 'react'
import { exitToDogfightMenu, useMultiplayerStore } from '../state/multiplayerStore'
import { useGameStore } from '../state/gameStore'

/** Seconds before the pilot is taken back to the dogfight menu, and the pause before the panel appears (to see the explosion). */
export const VERDICT_EXIT_S = 20
export const VERDICT_DELAY_MS = 2200

/**
 * The end of a single-player battle: the verdict (won or lost), what the pilot did, an Exit button and a countdown after which the
 * game goes back to the dogfight menu by itself. Shown for a duel won or lost and for a Multi-Fight that ended with the pilot shot down.
 */
export function BattleVerdict() {
  const bots = useMultiplayerStore((s) => s.bots)
  const solo = useMultiplayerStore((s) => s.solo)
  const winnerTeam = useMultiplayerStore((s) => s.combat?.winnerTeam ?? null)
  const team = useMultiplayerStore((s) => s.team)
  const winner = useMultiplayerStore((s) => s.combat?.winner ?? null)
  const target = useMultiplayerStore((s) => s.combat?.target ?? 1)
  const myId = useMultiplayerStore((s) => s.myId)
  const kills = useMultiplayerStore((s) => s.combat?.entries.find((e) => e.id === s.myId)?.kills ?? 0)
  const score = useMultiplayerStore((s) => s.soloView?.score ?? 0)
  const xp = useMultiplayerStore((s) => s.battleXp)
  const difficulty = useMultiplayerStore((s) => s.difficulty)
  const paused = useGameStore((s) => s.paused)
  const [shown, setShown] = useState(false)
  const [left, setLeft] = useState(VERDICT_EXIT_S)
  const over = (solo || bots) && winner !== null

  // The panel comes up a moment after the end, so the last explosion is seen first; the countdown starts when it does.
  useEffect(() => {
    if (!over) {
      setShown(false)
      setLeft(VERDICT_EXIT_S)
      return
    }
    const t = setTimeout(() => setShown(true), VERDICT_DELAY_MS)
    return () => clearTimeout(t)
  }, [over])

  useEffect(() => {
    if (!shown || paused) return
    const id = setInterval(() => setLeft((n) => n - 1), 1000)
    return () => clearInterval(id)
  }, [shown, paused])

  useEffect(() => {
    if (shown && left <= 0) exitToDogfightMenu()
  }, [shown, left])

  if (!over || !shown) return null
  const won = bots ? winnerTeam === team : winner === myId
  const multi = target === 0
  const title = multi ? 'Battle over' : won ? 'Victory' : 'Defeat'
  const line = multi
    ? `You were shot down after destroying ${kills} bandit${kills === 1 ? '' : 's'}.`
    : won
      ? target > 1
        ? `You shot down all ${target} bandits.`
        : 'You shot down the bandit.'
      : target > 1
        ? `You were shot down after destroying ${kills} of ${target} bandits.`
        : 'You were shot down.'
  return (
    <div className="screen screen-center scrim battle-verdict-scrim" role="dialog" aria-modal="true" aria-label="Battle result">
      <div className={`panel menu-panel battle-verdict ${multi ? 'over' : won ? 'won' : 'lost'}`}>
        <h2>{title}</h2>
        <p className="bv-line">{line}</p>
        <dl className="bv-stats">
          <div>
            <dt>{multi ? 'Bandits destroyed' : 'Kills'}</dt>
            <dd>{kills}</dd>
          </div>
          <div>
            <dt>Score</dt>
            <dd>{score}</dd>
          </div>
          <div>
            <dt>XP earned</dt>
            <dd>+{xp}</dd>
          </div>
          <div>
            <dt>Difficulty</dt>
            <dd>{difficulty === 'easy' ? 'Easy' : difficulty === 'normal' ? 'Normal' : 'Hard'}</dd>
          </div>
        </dl>
        <div className="menu-buttons">
          <button type="button" className="btn primary" autoFocus onClick={exitToDogfightMenu}>
            Exit
          </button>
        </div>
        <p className="bv-timer" role="timer" aria-live="off">
          Back to the dogfight menu in {Math.max(0, left)} s
        </p>
        <div className="bv-bar" aria-hidden="true">
          <span style={{ width: `${(Math.max(0, left) / VERDICT_EXIT_S) * 100}%` }} />
        </div>
      </div>
    </div>
  )
}
