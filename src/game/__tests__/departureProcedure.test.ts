import { describe, expect, it } from 'vitest'
import { ADIRS_ALIGN_S, APU_START_S, CATERING_S, DepartureProcedure, STEPS, type Effect, type HotspotId, type ProcedureInputs } from '../departureProcedure'
import type { ServicesView } from '../gateServices'

type Sv = Pick<ServicesView, 'bridge' | 'stairs' | 'doorsOpen' | 'fuelled' | 'refuelling' | 'boarded' | 'paxService' | 'ready'>
const services = (o: Partial<Sv> = {}): ServicesView =>
  ({ bridge: 'retracted', stairs: 'retracted', doorsOpen: false, fuelled: false, refuelling: false, boarded: false, paxService: 'idle', ready: false, ...o }) as ServicesView

const inputs = (o: Partial<ProcedureInputs> = {}): ProcedureInputs => ({
  dt: 1,
  services: services(),
  engineRunning: false,
  engineStart: 0,
  tug: null,
  parkingBrake: true,
  phase: 'coldDark',
  ...o,
})

const cmds = (e: Effect[]) => e.filter((x): x is Extract<Effect, { kind: 'cmd' }> => x.kind === 'cmd').map((x) => x.cmd.type)

describe('the guided departure', () => {
  it('has thirty steps, numbered in order', () => {
    expect(STEPS).toHaveLength(30)
    STEPS.forEach((s, i) => expect(s.n).toBe(i + 1))
  })

  it('accepts only the control of the current step, and says why for the others', () => {
    const p = new DepartureProcedure()
    const bad = p.press('apustart')
    expect(bad.ok).toBe(false)
    expect(bad.reason).toMatch(/Step 1/)
    expect(p.step).toBe(0)
  })

  it('needs both batteries for the first step, and switches the battery on', () => {
    const p = new DepartureProcedure()
    const a = p.press('bat1')
    expect(a.ok).toBe(true)
    expect(p.step).toBe(0)
    const b = p.press('bat2')
    expect(p.step).toBe(1)
    expect(cmds([...a.effects, ...b.effects])).toContain('switch')
  })

  it('glows the controls still to press, and no others', () => {
    const p = new DepartureProcedure()
    expect(p.glowing().sort()).toEqual(['bat1', 'bat2'])
    p.press('bat1')
    expect(p.glowing()).toEqual(['bat2'])
  })

  it('walks the whole procedure when everything is done in order', () => {
    const p = new DepartureProcedure()
    const press = (id: HotspotId, i?: ProcedureInputs) => {
      const r = p.press(id, i)
      expect(r.ok, `${id} at step ${p.step + 1}: ${r.reason}`).toBe(true)
      return r
    }
    let sv = services()
    let tug: ProcedureInputs['tug'] = null
    let engineRunning = false
    const run = (seconds: number): Effect[] => {
      const out: Effect[] = []
      for (let s = 0; s < seconds; s++) out.push(...p.update(inputs({ services: sv, tug, engineRunning })))
      return out
    }
    press('bat1')
    press('bat2')
    press('extpwr')
    press('adirs1')
    press('adirs2')
    press('adirs3')
    expect(p.step).toBe(3)
    run(ADIRS_ALIGN_S - 2)
    expect(p.step).toBe(3)
    run(4)
    expect(p.step).toBe(4)
    press('rmp')
    press('mcdu')
    press('baro')
    press('ecam')
    expect(p.step).toBe(8)
    // The services: the call sends the bridge, then (docked) the doors, then the fuel and the passengers.
    press('gnd')
    expect(cmds(run(1))).toContain('bridge')
    sv = services({ bridge: 'docked' })
    expect(cmds(run(1))).toContain('doors')
    sv = services({ bridge: 'docked', doorsOpen: true })
    const c = cmds(run(1))
    expect(c).toContain('refuel')
    expect(c).toContain('passengers')
    sv = services({ bridge: 'docked', doorsOpen: true, fuelled: true, boarded: true })
    run(CATERING_S - 5)
    expect(p.step).toBe(9)
    run(20)
    expect(p.step).toBe(10)
    press('ecamsd')
    press('mcdu')
    press('fcu')
    press('gnd')
    expect(p.step).toBe(14)
    expect(cmds(run(1))).toContain('doors')
    sv = services({ bridge: 'docked', doorsOpen: false })
    expect(cmds(run(1))).toContain('bridge')
    sv = services({ bridge: 'retracted', ready: true })
    run(1)
    expect(p.step).toBe(15)
    press('apumaster')
    press('apustart')
    expect(p.press('extpwr').ok).toBe(false)
    run(APU_START_S + 1)
    expect(p.step).toBe(18)
    press('extpwr')
    press('apubleed')
    press('beacon')
    press('seatbelt')
    press('rmp')
    press('gnd')
    expect(p.step).toBe(24)
    // The brake can only be released once the tug is connected.
    expect(p.press('parkbrk', inputs({ tug: { stage: 'connecting', progress: 0.5 } })).ok).toBe(false)
    const rel = press('parkbrk', inputs({ tug: { stage: 'connecting', progress: 1 } }))
    expect(cmds(rel.effects)).toContain('brake')
    tug = { stage: 'pushing', progress: 0.5 }
    run(1)
    expect(p.step).toBe(25)
    // No engine start until the push is done and the tug has gone.
    expect(p.press('eng2', inputs({ tug })).ok).toBe(false)
    tug = null
    run(1)
    expect(p.step).toBe(26)
    expect(p.press('eng2', inputs()).ok).toBe(false) // the mode selector first
    press('engmode', inputs())
    expect(cmds(press('eng2', inputs()).effects)).toContain('engine')
    press('eng1', inputs())
    expect(p.step).toBe(27)
    engineRunning = true
    run(1)
    expect(p.step).toBe(28)
    press('flaps')
    press('spdbrk')
    press('taxilight')
    press('rmp')
    expect(p.done).toBe(true)
  })
})

describe('a pilot ahead of the guide', () => {
  it('can throw a plain switch of a later step, which is then done when its step comes', () => {
    const p = new DepartureProcedure()
    const first = p.current!.n
    const r = p.press('beacon', inputs())
    expect(r.ok).toBe(true)
    expect(cmds(r.effects)).toContain('switch')
    expect(p.current!.n).toBe(first)
    expect(p.lit('beacon')).toBe(true)
  })
  it('still refuses the controls that are not safe to throw early', () => {
    expect(new DepartureProcedure().press('eng2', inputs()).ok).toBe(false)
  })
})
