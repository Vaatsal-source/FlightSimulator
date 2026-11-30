import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { setPerfScale } from './perfStats'
import { ResolutionGovernor } from './resolutionGovernor'

/** Seconds at the lowest resolution and still slow before the quality tier is lowered. */
const STUCK_AFTER = 10

/**
 * Keeps the frame rate up by changing how many pixels the canvas renders (the
 * governor decides, from the frame times). Mounted inside the Canvas.
 */
export function AdaptiveResolution({
  max,
  software,
  mode,
  onStuck,
}: {
  max: number
  software: boolean
  /** 'auto' keeps frames under about 31 ms, 'smooth' aims for 60 fps (lower floor), 'native' never lowers the resolution. */
  mode: 'auto' | 'smooth' | 'native'
  /** Called when the frames are still too slow at the lowest resolution: lower the quality tier. */
  onStuck?: () => void
}) {
  const setDpr = useThree((s) => s.setDpr)
  // A software renderer starts at a low resolution instead of finding its way down over several seconds.
  const governor = useMemo(
    () =>
      new ResolutionGovernor({
        max,
        // A real GPU never goes much below native: a blurry cockpit is worse than a few lost frames. No GPU: down to half.
        min: software ? 0.5 : mode === 'native' ? max : Math.min(max, mode === 'smooth' ? 0.7 : 0.85),
        start: software ? Math.min(max, 0.65) : max,
        // Smooth mode steps down above about 52 fps and only climbs back with real headroom (over 65 fps); it is still only called
        // stuck, and the quality tier lowered, when frames are really slow.
        ...(mode === 'smooth' ? { slowMs: 19, fastMs: 15, stuckMs: 31 } : {}),
      }),
    [max, software, mode],
  )
  const applied = useRef(0)

  useEffect(() => {
    applied.current = governor.current
    setDpr(governor.current)
    setPerfScale(governor.current)
  }, [governor, setDpr])

  useFrame((_, delta) => {
    const r = governor.frame(delta * 1000)
    if (governor.stuckSeconds > STUCK_AFTER && onStuck) {
      governor.resetStuck()
      onStuck()
    }
    if (Math.abs(r - applied.current) > 0.01) {
      applied.current = r
      setDpr(r)
      setPerfScale(r)
    }
  })
  return null
}
