import { describe, expect, it } from 'vitest'
import { ARRIVAL_STEPS, ArrivalProcedure } from '../arrivalProcedure'
import type { Effect, HotspotId, ProcedureInputs } from '../departureProcedure'
import type { ServicesView } from '../gateServices'

const services = (o: Partial<ServicesView> = {}): ServicesView =>
  ({ bridge: 'retracted', stairs: 'retracted', doorsOpen: false, fuelled: true, refuelling: false, boarded: true, deplaned: false, paxService: 'idle', ready: true, ...o }) as ServicesView

const inputs = (o: Partial<ProcedureInputs> = {}): ProcedureInputs => ({ dt: 1, services: services(), engineRunning: true, engineStart: 0, tug: null, parkingBrake: false, phase: 'rollout', ...o })
const cmds = (e: Effect[]) => e.filter((x): x is Extract<Effect, { kind: 'cmd' }> => x.kind === 'cmd').map((x) => x.cmd.type)

describe('the guided arrival', () => {
  it('walks from the roll-out to the shut-down aircraft at the gate', () => {
    const p = new ArrivalProcedure()
    expect(p.total).toBe(ARRIVAL_STEPS.length)
    let i = inputs()
    const run = (n = 1): Effect[] => {
      const out: Effect[] = []
      for (let k = 0; k < n; k++) out.push(...p.update(i))
      return out
    }
    const press = (id: HotspotId) => {
      const r = p.press(id, i)
      expect(r.ok, `${id} at step ${p.step + 1}: ${r.reason}`).toBe(true)
      return r
    }
    expect(p.press('apumaster').ok).toBe(false) // not yet
    run()
    expect(p.step).toBe(0)
    i = inputs({ phase: 'taxiIn' })
    run()
    expect(p.step).toBe(1)
    press('spdbrk')
    press('flaps')
    press('taxilight')
    press('apumaster')
    press('apustart')
    expect(p.step).toBe(4)
    run(30)
    expect(p.step).toBe(5)
    // The gate: the wait for the stand, the brake, the engines.
    i = inputs({ phase: 'parking' })
    run()
    expect(p.step).toBe(6)
    expect(p.press('parkbrk', inputs({ phase: 'taxiIn' })).ok).toBe(false)
    expect(cmds(press('parkbrk').effects)).toContain('brake')
    i = inputs({ phase: 'parking', parkingBrake: true })
    run()
    expect(p.step).toBe(7)
    press('eng1')
    expect(cmds(press('eng2').effects)).toContain('engine')
    expect(p.step).toBe(7) // the engines have not stopped yet
    i = inputs({ phase: 'parking', parkingBrake: true, engineRunning: false })
    run()
    expect(p.step).toBe(8)
    i = { ...i, phase: 'parked' }
    run()
    expect(p.step).toBe(9)
    press('beacon')
    press('seatbelt')
    press('extpwr')
    press('apustart')
    press('apumaster')
    expect(p.step).toBe(13)
    // The ground crew: the bridge, the doors, the passengers.
    press('gnd')
    expect(cmds(run())).toContain('bridge')
    i = { ...i, services: services({ bridge: 'docked' }) }
    expect(cmds(run())).toContain('doors')
    i = { ...i, services: services({ bridge: 'docked', doorsOpen: true }) }
    expect(cmds(run())).toContain('passengers')
    i = { ...i, services: services({ bridge: 'docked', doorsOpen: true, deplaned: true }) }
    run()
    expect(p.step).toBe(15)
    press('gnd')
    expect(cmds(run())).toContain('doors')
    i = { ...i, services: services({ bridge: 'docked', doorsOpen: false, deplaned: true }) }
    expect(cmds(run())).toContain('bridge')
    i = { ...i, services: services({ bridge: 'retracted', deplaned: true }) }
    run()
    expect(p.step).toBe(17)
    press('bat1')
    press('bat2')
    expect(p.done).toBe(true)
  })

  it('glows only the controls still to put right', () => {
    const p = new ArrivalProcedure()
    p.update(inputs({ phase: 'taxiIn' }))
    expect(p.glowing().sort()).toEqual(['flaps', 'spdbrk'])
    p.press('flaps')
    expect(p.glowing()).toEqual(['spdbrk'])
  })
})
