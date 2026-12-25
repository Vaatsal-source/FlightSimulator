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
  /** 'auto' aims for 55-60 fps, 'smooth' aims a little higher with a lower floor, 'native' never lowers the resolution. */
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
        min: software ? 0.5 : mode === 'native' ? max : Math.min(max, mode === 'smooth' ? 0.6 : 0.65),
        start: software ? Math.min(max, 0.65) : max,
        // Auto and smooth both aim for 55-60 fps: they step down when frames run over about 18 ms (under 55 fps) and only climb back
        // with real headroom (over 70 fps). Smooth keeps a lower floor. They are still only called stuck, and the quality tier
        // lowered, when frames are really slow.
        ...(mode === 'native' ? {} : { slowMs: mode === 'smooth' ? 17.5 : 18.5, fastMs: 14, stuckMs: 31 }),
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

/** Holds the canvas at one resolution (no governor): used by the cockpit view, which should be as sharp and as even as it can be. */
export function FixedResolution({ dpr }: { dpr: number }) {
  const setDpr = useThree((s) => s.setDpr)
  useEffect(() => {
    setDpr(dpr)
    setPerfScale(dpr)
  }, [dpr, setDpr])
  return null
}

/** The exposure of the picture: a little more over the New Delhi map from outside (a bright day), the plain 1 in the cockpit, whose deck is lit as it always was. */
export function ViewExposure({ cockpit, bright }: { cockpit: boolean; bright: boolean }) {
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    gl.toneMappingExposure = bright && !cockpit ? 1.22 : 1
  }, [gl, cockpit, bright])
  return null
}
