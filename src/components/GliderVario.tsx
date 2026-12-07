import { useEffect, useRef } from 'react'
import { getAircraft } from '../config/aircraftCatalog'
import { useGameStore } from '../state/gameStore'
import { useTelemetry } from '../state/telemetry'

/** The scale of the bar (m/s each way). */
const RANGE = 5

/**
 * The glider's lift indicator: how fast the air under the wings is rising (green, up) or sinking (red, down), with a rising beep in a
 * thermal as a real variometer has, and the aircraft's own climb rate beside it. Only shown for the gliders.
 */
export function GliderVario() {
  const t = useTelemetry()
  const volume = useGameStore((s) => s.settings.masterVolume)
  const glider = getAircraft(t.aircraftId).glider === true
  const sound = volume > 0
  const audio = useRef<{ ctx: AudioContext; osc: OscillatorNode; gain: GainNode } | null>(null)

  // The beep: silent in still air, higher and faster the stronger the lift.
  useEffect(() => {
    if (!glider || !sound) return
    let ctx: AudioContext
    try {
      ctx = new AudioContext()
    } catch {
      return
    }
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    gain.gain.value = 0
    osc.type = 'sine'
    osc.frequency.value = 600
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    audio.current = { ctx, osc, gain }
    return () => {
      audio.current = null
      try {
        osc.stop()
        void ctx.close()
      } catch {
        // already closed
      }
    }
  }, [glider, sound])

  useEffect(() => {
    const a = audio.current
    if (!a) return
    const up = t.updraft
    const beeping = up > 0.4 && !t.onGround
    const pulse = Math.sin((t.simTime * (2 + up * 1.2)) * Math.PI * 2) > 0
    a.osc.frequency.setTargetAtTime(500 + up * 120, a.ctx.currentTime, 0.05)
    a.gain.gain.setTargetAtTime(beeping && pulse ? 0.05 * volume : 0, a.ctx.currentTime, 0.02)
  }, [t.updraft, t.simTime, t.onGround, volume])

  if (!glider || t.crashed) return null
  const lift = Math.max(-RANGE, Math.min(RANGE, t.updraft))
  const frac = (lift / RANGE) * 50
  const label = t.updraft > 0.8 ? (t.updraft > 3 ? 'STRONG LIFT' : 'LIFT') : t.updraft < -0.8 ? 'SINK' : 'CALM AIR'
  return (
    <aside className="vario" aria-label="Lift indicator">
      <div className="vario-title">Lift</div>
      <div className="vario-bar" role="img" aria-label={`Air ${t.updraft >= 0 ? 'rising' : 'sinking'} ${Math.abs(t.updraft).toFixed(1)} metres per second`}>
        <div className="vario-zero" />
        <div className={lift >= 0 ? 'vario-fill up' : 'vario-fill down'} style={lift >= 0 ? { bottom: '50%', height: `${frac}%` } : { top: '50%', height: `${-frac}%` }} />
      </div>
      <div className={`vario-value ${t.updraft > 0.8 ? 'up' : t.updraft < -0.8 ? 'down' : ''}`}>
        {t.updraft >= 0 ? '+' : ''}
        {t.updraft.toFixed(1)} m/s
      </div>
      <div className="vario-label">{label}</div>
    </aside>
  )
}
