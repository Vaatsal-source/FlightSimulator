import { useGameStore } from '../state/gameStore'
import { ManualBody } from './HowItWorks'

/** The operating manual as a page of its own (from the main menu). */
export function OperatingManual() {
  const goToMainMenu = useGameStore((s) => s.goToMainMenu)
  return (
    <div className="screen screen-scroll theme-warm manual-page">
      <div className="fly-top">
        <div>
          <h2 className="fly-title">Operating manual</h2>
          <p className="fly-sub">How to fly every aircraft in Skybound</p>
        </div>
        <button type="button" className="btn fly-back" onClick={goToMainMenu}>
          Back to menu
        </button>
      </div>
      <div className="panel manual-body guide-panel">
        <ManualBody />
      </div>
    </div>
  )
}
