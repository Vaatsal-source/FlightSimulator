import { useEffect, useRef } from 'react'
import { fxBus } from '../state/fxBus'

/** The sky lighting up: a white flash over the whole view with each lightning strike, brightest for near ones. It reads fxBus directly. */
export function LightningFlash() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const l = fxBus.lightning
      const t = (performance.now() - l.at) / 1000
      let k = 0
      if (t >= 0 && t < 0.4) k = t < 0.06 ? 1 : t < 0.12 ? 0.15 : t < 0.2 ? 0.8 : t < 0.3 ? 0.25 : 0.08
      if (ref.current) ref.current.style.opacity = String(k * l.strength * 0.5)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return <div ref={ref} className="lightning-flash" aria-hidden="true" />
}
