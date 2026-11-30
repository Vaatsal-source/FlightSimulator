import { useEffect, useRef } from 'react'
import { getTelemetry, subscribeTelemetry } from '../state/telemetry'

/**
 * A soft darkening of the screen edges that grows with speed: tunnel vision, the cheapest and most convincing sense of going fast.
 * It follows the telemetry directly (no React re-render) and is invisible on the ground and at low speed.
 */
export function SpeedVignette() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const apply = () => {
      const t = getTelemetry()
      const k = t.crashed || t.onGround ? 0 : Math.max(0, Math.min(1, (t.airspeed - 110) / 230))
      if (ref.current) ref.current.style.opacity = String(k * k * (3 - 2 * k) * 0.85)
    }
    apply()
    return subscribeTelemetry(apply)
  }, [])
  return <div ref={ref} className="speed-vignette" aria-hidden="true" />
}
