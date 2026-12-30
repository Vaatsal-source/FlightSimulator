import { describe, expect, it } from 'vitest'
import { controlAuthority, gEffects, newGState, stepG, type GState } from '../gloc'

const run = (s: GState, g: number, seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) stepG(s, g, 1 / 60, () => 0.5)
  return s
}
const fx = (s: GState) => {
  const o = { grey: 0, tunnel: 0, black: 0, red: 0, blur: 0, muffle: 0 }
  gEffects(s, o)
  return o
}

describe('g effects on the pilot', () => {
  it('ordinary manoeuvring does nothing', () => {
    expect(fx(run(newGState(), 4, 60))).toEqual({ grey: 0, tunnel: 0, black: 0, red: 0, blur: 0, muffle: 0 })
  })

  it('a hard sustained pull greys out, and unloading in time clears it', () => {
    const s = run(newGState(), 9, 5)
    expect(fx(s).grey).toBeGreaterThan(0.5)
    expect(s.phase).toBe('awake')
    expect(fx(run(s, 1, 3)).grey).toBe(0)
  })

  it('keeping it on passes out: black with no control, then a gradual recovery of 20 to 30 s in all', () => {
    const s = run(newGState(), 9, 7.5)
    expect(s.phase).toBe('out')
    expect(fx(s).black).toBe(1)
    expect(controlAuthority(s)).toBe(0)
    run(s, 1, 12.5)
    expect(s.phase).toBe('recovering')
    expect(controlAuthority(s)).toBe(0)
    run(s, 1, 8)
    expect(controlAuthority(s)).toBeGreaterThan(0)
    expect(controlAuthority(s)).toBeLessThan(1)
    run(s, 1, 6)
    expect(s.phase).toBe('awake')
    expect(controlAuthority(s)).toBe(1)
    expect(fx(s).black).toBe(0)
  })

  it('negative g reds out, keeps the controls, and clears fast if unloaded in time', () => {
    const s = run(newGState(), -3, 3)
    expect(s.red).toBeGreaterThan(0.8)
    expect(s.phase).toBe('awake')
    expect(controlAuthority(s)).toBe(1)
    expect(run(s, 1, 2).red).toBe(0)
  })

  it('held until completely red goes black at once, then comes round in about 20 s', () => {
    const s = run(newGState(), -3, 5.5)
    expect(s.phase).toBe('out')
    expect(fx(s)).toMatchObject({ black: 1, red: 0, muffle: 1 })
    expect(controlAuthority(s)).toBe(0)
    run(s, 1, 10)
    expect(s.phase).toBe('recovering')
    run(s, 1, 10)
    expect(s.phase).toBe('awake')
    expect(controlAuthority(s)).toBe(1)
  })
})
