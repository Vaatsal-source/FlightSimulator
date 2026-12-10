import { useEffect, useRef } from 'react'
import { useGameStore } from '../state/gameStore'
import { useMultiplayerStore } from '../state/multiplayerStore'
import { currentRadar } from '../state/radarFeed'
import { drawRadarScope } from '../world/cockpit/radarDraw'

const SIZE = 184

/**
 * A secondary radar for the dogfight, shown at the bottom right in every view, the cockpit included:
 * your aircraft at the centre, heading up, with only the enemies that are close or coming at you. See net/radarContacts.ts.
 */
export function DogfightRadar() {
  const mode = useMultiplayerStore((s) => s.mode)
  const status = useMultiplayerStore((s) => s.status)
  const screen = useGameStore((s) => s.screen)
  const canvas = useRef<HTMLCanvasElement>(null)
  const active = mode === 'dogfight' && status === 'inSky' && screen === 'flight'

  useEffect(() => {
    if (!active) return
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    el.width = SIZE * dpr
    el.height = SIZE * dpr
    ctx.scale(dpr, dpr)
    const R = SIZE / 2 - 8
    const c = SIZE / 2
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      ctx.clearRect(0, 0, SIZE, SIZE)
      ctx.fillStyle = 'rgba(6, 16, 12, 0.72)'
      ctx.beginPath()
      ctx.arc(c, c, R + 4, 0, Math.PI * 2)
      ctx.fill()
      const { contacts, locked } = currentRadar()
      drawRadarScope(ctx, c, c, R, contacts, locked)
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [active])

  if (!active) return null
  return (
    <div className="dogfight-radar" role="img" aria-label="Radar: enemies nearby and oncoming">
      <canvas ref={canvas} style={{ width: SIZE, height: SIZE }} />
      <span className="radar-title">Radar</span>
    </div>
  )
}
