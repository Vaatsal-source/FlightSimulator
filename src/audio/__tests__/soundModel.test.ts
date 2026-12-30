import { describe, expect, it } from 'vitest'
import { SPOOLDOWN_FULL, SPOOLDOWN_IDLE, SoundEventDetector, ENGINE_LOOP_AIR, ENGINE_LOOP_GROUND, engineLoopGain, soundLevels, spooldownSlice, type AudioFrame } from '../soundModel'

const DT = 1 / 60

function frame(over: Partial<AudioFrame> = {}): AudioFrame {
  return {
    engineKind: 'piston',
    n1: 0.26,
    afterburner: false,
    rpm: 700,
    spool: 0,
    engineRunning: true,
    throttle: 0,
    flaps: 0,
    airspeed: 0,
    groundSpeed: 0,
    verticalSpeed: 0,
    onGround: true,
    stallWarning: false,
    crashed: false,
    ringsPassed: 0,
    teleportId: 1,
    frozen: false,
    lessonStep: 0,
    ...over,
  }
}

describe('soundLevels', () => {
  it('raises engine pitch, volume and brightness with power', () => {
    const idle = soundLevels(frame())
    const full = soundLevels(frame({ rpm: 2700, spool: 1 }))
    expect(full.engineFreq).toBeGreaterThan(idle.engineFreq)
    expect(full.engineGain).toBeGreaterThan(idle.engineGain)
    expect(full.engineCutoff).toBeGreaterThan(idle.engineCutoff)
  })

  it('adds wind with airspeed and tyre rumble only on the ground', () => {
    expect(soundLevels(frame({ airspeed: 5 })).windGain).toBe(0)
    expect(soundLevels(frame({ airspeed: 60, onGround: false })).windGain).toBeGreaterThan(0.2)
    expect(soundLevels(frame({ groundSpeed: 20 })).rollGain).toBeGreaterThan(0)
    expect(soundLevels(frame({ groundSpeed: 20, onGround: false })).rollGain).toBe(0)
  })

  it('jets use a turbine whine and roar instead of the piston drone, afterburner adds a rumble', () => {
    const idle = soundLevels(frame({ engineKind: 'turbofan', n1: 0.25 }))
    const full = soundLevels(frame({ engineKind: 'turbofan', n1: 1 }))
    expect(idle.engineGain).toBe(0)
    expect(full.whineFreq).toBeGreaterThan(idle.whineFreq)
    expect(full.roarGain).toBeGreaterThan(idle.roarGain)
    expect(full.afterburnerGain).toBe(0)
    expect(soundLevels(frame({ engineKind: 'afterburningTurbofan', n1: 1, afterburner: true })).afterburnerGain).toBeGreaterThan(0)
    expect(soundLevels(frame()).whineGain + soundLevels(frame()).roarGain).toBe(0)
  })

  it('sounds the stall horn only when airborne', () => {
    expect(soundLevels(frame({ stallWarning: true, onGround: false })).hornOn).toBe(true)
    expect(soundLevels(frame({ stallWarning: true, onGround: true })).hornOn).toBe(false)
  })

  it('goes quiet once the engine stops or the aircraft crashes', () => {
    expect(soundLevels(frame({ engineRunning: false })).engineGain).toBe(0)
    const wreck = soundLevels(frame({ crashed: true, airspeed: 60, onGround: false, stallWarning: true }))
    expect(wreck.engineGain + wreck.windGain + wreck.rollGain).toBe(0)
    expect(wreck.hornOn).toBe(false)
  })
})

describe('SoundEventDetector', () => {
  it('reports a touchdown after a real flight with the sink rate', () => {
    const d = new SoundEventDetector()
    d.detect(frame({ onGround: false }), DT)
    for (let i = 0; i < 120; i++) d.detect(frame({ onGround: false, verticalSpeed: -1.5 }), DT)
    const events = d.detect(frame({ onGround: true, groundSpeed: 30 }), DT)
    expect(events).toEqual([{ type: 'touchdown', sink: 1.5, groundSpeed: 30 }])
  })

  it('ignores short hops (bounces on the take-off roll)', () => {
    const d = new SoundEventDetector()
    d.detect(frame(), DT)
    d.detect(frame({ onGround: false }), DT)
    expect(d.detect(frame({ onGround: true }), DT)).toEqual([])
  })

  it('clicks every 10% of throttle travel', () => {
    const d = new SoundEventDetector()
    d.detect(frame(), DT)
    expect(d.detect(frame({ throttle: 0.04 }), DT)).toEqual([])
    expect(d.detect(frame({ throttle: 0.06 }), DT)).toEqual([{ type: 'throttle' }])
    expect(d.detect(frame({ throttle: 0.07 }), DT)).toEqual([])
  })

  it('reports flaps, ring passes and the crash once', () => {
    const d = new SoundEventDetector()
    d.detect(frame({ onGround: false }), DT)
    expect(d.detect(frame({ onGround: false, flaps: 1 / 3 }), DT)).toEqual([{ type: 'flaps' }])
    expect(d.detect(frame({ onGround: false, flaps: 1 / 3, ringsPassed: 1 }), DT)).toEqual([{ type: 'ring' }])
    expect(d.detect(frame({ crashed: true, flaps: 1 / 3, ringsPassed: 1 }), DT)).toEqual([{ type: 'crash' }])
    expect(d.detect(frame({ crashed: true, flaps: 1 / 3, ringsPassed: 1 }), DT)).toEqual([])
  })

  it('stays silent while frozen and on a teleport', () => {
    const d = new SoundEventDetector()
    d.detect(frame(), DT)
    expect(d.detect(frame({ throttle: 0.5, frozen: true }), DT)).toEqual([])
    // A restart (new teleportId) must not replay a "throttle" or "touchdown" event.
    expect(d.detect(frame({ teleportId: 2, onGround: false, throttle: 0.9 }), DT)).toEqual([])
  })
})

describe('the recorded engine loop', () => {
  const jet = (o: Partial<AudioFrame>) => engineLoopGain(frame({ engineKind: 'afterburningTurbofan', engineRunning: true, ...o }))

  it('is low on the ground and full in the air', () => {
    expect(jet({ onGround: true })).toBe(ENGINE_LOOP_GROUND)
    expect(jet({ onGround: false })).toBe(ENGINE_LOOP_AIR)
  })

  it('is silent for a piston, a stopped engine or a wreck', () => {
    expect(engineLoopGain(frame({ engineRunning: true }))).toBe(0)
    expect(jet({ engineRunning: false })).toBe(0)
    expect(jet({ crashed: true })).toBe(0)
  })

  it('an engine shut down on the ground sounds the spool-down once', () => {
    const d = new SoundEventDetector()
    d.detect(frame({ engineKind: 'afterburningTurbofan', engineRunning: true }), DT)
    const events = d.detect(frame({ engineKind: 'afterburningTurbofan', engineRunning: false }), DT)
    expect(events).toContainEqual({ type: 'engineStop' })
    expect(d.detect(frame({ engineKind: 'afterburningTurbofan', engineRunning: false }), DT)).toEqual([])
  })
})

describe('throttle cuts', () => {
  const run = (throttles: number[]) => {
    const d = new SoundEventDetector()
    d.detect(frame({ engineKind: 'afterburningTurbofan', throttle: throttles[0] }), DT)
    return throttles.slice(1).flatMap((throttle) => d.detect(frame({ engineKind: 'afterburningTurbofan', throttle }), DT)).filter((e) => e.type === 'throttleCut')
  }

  it('a cut sounds once, however long the throttle then stays low', () => {
    const cuts = run([1, 0.6, 0.6, 0.6, 0.6, 0.6])
    expect(cuts).toEqual([{ type: 'throttleCut', from: 1, to: 0.6 }])
  })

  it('a slow, continuous cut sounds in steps along the way, never twice for the same stretch', () => {
    const cuts = run([1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5]) as { from: number; to: number }[]
    expect(cuts.length).toBeGreaterThan(1)
    for (let i = 1; i < cuts.length; i++) expect(cuts[i].from).toBeCloseTo(cuts[i - 1].to, 5)
    expect(cuts[0].from).toBe(1)
    expect(cuts[cuts.length - 1].to).toBeGreaterThanOrEqual(0.5)
  })

  it('raising the throttle makes no cut sound, and a tiny cut is ignored', () => {
    expect(run([0.3, 0.6, 1])).toEqual([])
    expect(run([1, 0.96, 0.93])).toEqual([])
  })
})

describe('spool-down slices', () => {
  it('play more of the recording for a bigger cut, starting where that power is in it', () => {
    const small = spooldownSlice(1, 0.8)!
    const big = spooldownSlice(1, 0)!
    expect(big.duration).toBeGreaterThan(small.duration * 3)
    expect(big.gain).toBeGreaterThan(small.gain)
    // A cut from full power starts at the full-power point; the whole range ends at the idle point.
    expect(small.offset).toBeCloseTo(SPOOLDOWN_FULL, 5)
    expect(big.offset + big.duration).toBeCloseTo(SPOOLDOWN_IDLE, 5)
    // A cut from half power starts further into the recording.
    expect(spooldownSlice(0.5, 0)!.offset).toBeGreaterThan(SPOOLDOWN_FULL + 1)
  })

  it('there is none for a cut too small to hear', () => {
    expect(spooldownSlice(0.5, 0.45)).toBeNull()
  })
})
