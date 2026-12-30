import { useEffect, useRef } from 'react'
import { fxBus } from '../state/fxBus'

/** Grey-out, tunnel vision, blackout and red-out over the whole view, instruments and all (values from fxBus, see game/gloc.ts). */
export function GEffects() {
  const grey = useRef<HTMLDivElement>(null)
  const tunnel = useRef<HTMLDivElement>(null)
  const black = useRef<HTMLDivElement>(null)
  const red = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let id = 0
    const tick = () => {
      id = requestAnimationFrame(tick)
      const g = fxBus.g
      // Hidden entirely when unused: a backdrop filter costs frames even at zero.
      const g1 = grey.current!.style
      g1.display = g.grey > 0.01 || g.blur > 0.1 ? 'block' : 'none'
      g1.backdropFilter = `grayscale(${g.grey.toFixed(2)}) brightness(${(1 - 0.25 * g.grey).toFixed(2)}) blur(${g.blur.toFixed(1)}px)`
      const t = tunnel.current!.style
      t.display = g.tunnel > 0.01 ? 'block' : 'none'
      const clear = 75 * (1 - g.tunnel)
      t.background = `radial-gradient(ellipse at center, transparent ${clear.toFixed(1)}%, #000 ${(clear + 30).toFixed(1)}%)`
      black.current!.style.display = g.black > 0.01 ? 'block' : 'none'
      black.current!.style.opacity = g.black.toFixed(2)
      const r = red.current!.style
      r.display = g.red > 0.01 ? 'block' : 'none'
      // Closes in from the edges, and clears from the middle outward.
      const open = 70 * (1 - g.red)
      // Completely red (the last of the way) is nearly solid.
      const full = g.red ** 4
      r.background = `radial-gradient(ellipse at center, rgba(${Math.round(150 + 55 * full)}, 0, 0, ${(0.82 * g.red + 0.16 * full).toFixed(2)}) ${open.toFixed(1)}%, rgba(${Math.round(120 + 55 * full)}, 0, 0, ${Math.min(0.99, 1.5 * g.red).toFixed(2)}) ${(open + 40).toFixed(1)}%)`
    }
    tick()
    return () => cancelAnimationFrame(id)
  }, [])
  return (
    <div className="g-effects" aria-hidden="true" data-testid="g-effects">
      <div ref={grey} />
      <div ref={tunnel} />
      <div ref={red} />
      <div ref={black} style={{ background: '#000' }} />
    </div>
  )
}
