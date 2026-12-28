/**
 * The guided gate arrival: from the roll-out to the shut-down aircraft at the stand, on the flight deck's own controls, the way the guided departure does it
 * (src/game/departureProcedure.ts) and with the same controls, voices and lamps. It adds no physics: the taxi route, the parking, the bridge, the doors and
 * the passengers are the flight session's. Pure: it is told what was pressed and how the aircraft and the stand stand, and says what to do about it.
 */

import { APU_START_S, type Effect, type HotspotId, type Line, type PressResult, type ProcedureInputs } from './departureProcedure'
import type { Procedure } from './procedureTypes'

export const ARRIVAL_PHASES = ['After landing', 'Taxi to the gate', 'At the gate'] as const

interface Target {
  id: HotspotId
  on: boolean
}

interface ArrivalStep {
  n: number
  phase: 1 | 2 | 3
  title: string
  text: string
  /** Controls to put in a state (all of them), or none for a step that waits for the aircraft or the ground crew. */
  targets: readonly Target[]
  done?: Line
  cabin?: string
}

const on = (id: HotspotId): Target => ({ id, on: true })
const off = (id: HotspotId): Target => ({ id, on: false })

export const ARRIVAL_STEPS: readonly ArrivalStep[] = [
  { n: 1, phase: 1, title: 'Vacate the runway', text: 'Slow down and leave the runway at the yellow lights.', targets: [], done: { who: 'fo', text: 'Runway vacated. Contact Ground.' } },
  { n: 2, phase: 1, title: 'Spoilers and flaps', text: 'Press the SPEED BRAKE lever to disarm the spoilers and the FLAPS lever to bring the flaps up.', targets: [off('spdbrk'), off('flaps')], done: { who: 'fo', text: 'Spoilers disarmed, flaps up.' } },
  { n: 3, phase: 1, title: 'Taxi light', text: 'Press the NOSE switch for the taxi light.', targets: [on('taxilight')], done: { who: 'fo', text: 'Taxi light on.' } },
  { n: 4, phase: 1, title: 'Start the APU', text: 'Press APU MASTER SW and then APU START: the APU will supply the aircraft at the gate.', targets: [on('apumaster'), on('apustart')], done: { who: 'fo', text: 'A P U start initiated.' } },
  { n: 5, phase: 1, title: 'Wait for the APU', text: 'The APU is starting up. Wait for it to be available.', targets: [], done: { who: 'fo', text: 'A P U available.' } },
  { n: 6, phase: 2, title: 'Taxi to the gate', text: 'Follow the yellow lights at 15 knots or less, and stop on the line with the nose square to the terminal.', targets: [], done: { who: 'so', text: 'Stand in sight. Marshaller has the stop signal.' } },
  { n: 7, phase: 2, title: 'Parking brake', text: 'Stopped on the line: press PARK BRK to set the parking brake.', targets: [on('parkbrk')], done: { who: 'fo', text: 'Parking brake set.' } },
  { n: 8, phase: 2, title: 'Shut the engines down', text: 'Press ENG 2 MASTER and ENG 1 MASTER to shut the engines down.', targets: [off('eng2'), off('eng1')], done: { who: 'fo', text: 'Both engines shut down.' } },
  { n: 9, phase: 3, title: 'Wait for the stand', text: 'The aircraft is being checked on the stand.', targets: [], done: { who: 'so', text: 'Chocks are in. The aircraft is parked.' } },
  { n: 10, phase: 3, title: 'Beacon off', text: 'Press BEACON to switch it off.', targets: [off('beacon')], done: { who: 'fo', text: 'Beacon off.' } },
  { n: 11, phase: 3, title: 'Seat belts off', text: 'Press SEAT BELTS to switch the sign off.', targets: [off('seatbelt')], done: { who: 'fo', text: 'Seat belt signs off.' }, cabin: 'Ladies and gentlemen, welcome to our destination. The seat belt sign is now off. Please take care when opening the overhead lockers. Thank you for flying with us.' },
  { n: 12, phase: 3, title: 'Ground power', text: 'Press EXT PWR: the ground crew has the power unit connected.', targets: [on('extpwr')], done: { who: 'so', text: 'Ground power connected.' } },
  { n: 13, phase: 3, title: 'APU off', text: 'Press APU START and APU MASTER SW to shut the APU down.', targets: [off('apustart'), off('apumaster')], done: { who: 'fo', text: 'A P U off.' } },
  { n: 14, phase: 3, title: 'Call the ground crew', text: 'Press the ground call: the jet bridge comes to the door, the doors open and the passengers get off.', targets: [on('gnd')], done: { who: 'so', text: 'Ground crew acknowledges. Bridge coming, doors to manual.' } },
  { n: 15, phase: 3, title: 'Wait for the passengers', text: 'The jet bridge is docking, the doors are opening and the passengers are leaving the aircraft.', targets: [], done: { who: 'so', text: 'All passengers are off the aircraft.' }, cabin: 'Cabin is empty and secure.' },
  { n: 16, phase: 3, title: 'Close up', text: 'Press the ground call again: the doors are closed and the bridge pulled back.', targets: [on('gnd')], done: { who: 'so', text: 'Closing doors, retracting the bridge.' } },
  { n: 17, phase: 3, title: 'Wait for the stand to clear', text: 'The doors are closing and the jet bridge is retracting.', targets: [], done: { who: 'so', text: 'Doors closed, bridge clear.' } },
  { n: 18, phase: 3, title: 'Batteries off', text: 'Press BAT 1 and BAT 2 to switch the aircraft off.', targets: [off('bat1'), off('bat2')], done: { who: 'fo', text: 'Batteries off. Shutdown complete. Thank you.' } },
]

/** The order of the arrival's ground phases, for "has it got that far". */
const PHASE_ORDER = ['final', 'rollout', 'vacating', 'taxiIn', 'parking', 'parked']
const atLeast = (p: string, q: string): boolean => PHASE_ORDER.indexOf(p) >= PHASE_ORDER.indexOf(q)

type Switches = Partial<Record<HotspotId, boolean>>

export class ArrivalProcedure implements Procedure {
  readonly kind = 'arrival' as const
  private index = 0
  /** How the controls stand when the aircraft has just landed. */
  private readonly sw: Switches = {
    bat1: true,
    bat2: true,
    beacon: true,
    seatbelt: true,
    eng1: true,
    eng2: true,
    flaps: true,
    spdbrk: true,
    adirs1: true,
    adirs2: true,
    adirs3: true,
    taxilight: false,
    apumaster: false,
    apustart: false,
    extpwr: false,
    gnd: false,
  }
  private apuT = -1
  private apuAvailable = false
  private engineRunning = true
  private brakeSet = false
  private groundCalled = false
  private closeCalled = false

  get total(): number {
    return ARRIVAL_STEPS.length
  }

  get step(): number {
    return this.index
  }

  get done(): boolean {
    return this.index >= ARRIVAL_STEPS.length
  }

  get current(): ArrivalStep | null {
    return ARRIVAL_STEPS[this.index] ?? null
  }

  phaseName(phase: number): string {
    return ARRIVAL_PHASES[phase - 1] ?? ''
  }

  get progress(): number | null {
    return this.current?.n === 5 ? (this.apuAvailable ? 1 : this.apuT < 0 ? 0 : Math.min(1, this.apuT / APU_START_S)) : null
  }

  lit(id: HotspotId): boolean | null {
    if (id === 'gnd') return null
    return id in this.sw ? !!this.sw[id] : null
  }

  private satisfied(t: Target): boolean {
    if (t.id === 'parkbrk') return this.brakeSet
    if (t.id === 'gnd') return false
    return !!this.sw[t.id] === t.on
  }

  glowing(): HotspotId[] {
    const s = this.current
    return s ? s.targets.filter((t) => !this.satisfied(t)).map((t) => t.id) : []
  }

  press(id: HotspotId, inputs?: ProcedureInputs): PressResult {
    const s = this.current
    if (!s) return { ok: false, reason: 'The arrival procedure is complete.', effects: [] }
    const target = s.targets.find((t) => t.id === id)
    if (!target) return { ok: false, reason: s.targets.length === 0 ? `Not yet: ${s.title.toLowerCase()}. ${s.text}` : `Not now. Step ${s.n}: ${s.title}.`, effects: [] }
    const effects: Effect[] = []
    if (id === 'parkbrk') {
      if (inputs && inputs.phase !== 'parking' && inputs.phase !== 'parked') return { ok: false, reason: 'Not until you are on the stand.', effects }
      if (inputs && inputs.parkingBrake) this.brakeSet = true
      else effects.push({ kind: 'cmd', cmd: { type: 'brake' } })
    } else if (id === 'gnd') {
      if (s.n === 14) this.groundCalled = true
      else this.closeCalled = true
      this.sw.gnd = true
    } else {
      if (s.n === 13 && id === 'apumaster' && this.sw.apustart) return { ok: false, reason: 'Press APU START off first.', effects }
      this.sw[id] = !this.sw[id]
      if (id === 'beacon') effects.push({ kind: 'cmd', cmd: { type: 'switch', name: 'beacon', on: !!this.sw.beacon } })
      if (id === 'seatbelt') effects.push({ kind: 'cmd', cmd: { type: 'switch', name: 'seatbelt', on: !!this.sw.seatbelt } })
      if (id === 'bat1' || id === 'bat2') effects.push({ kind: 'cmd', cmd: { type: 'switch', name: 'battery', on: !!(this.sw.bat1 || this.sw.bat2) } })
      if (id === 'eng2' && !this.sw.eng2 && this.engineRunning) effects.push({ kind: 'cmd', cmd: { type: 'engine' } })
      if (id === 'apustart' && this.sw.apustart) this.apuT = 0
    }
    this.advance(effects)
    return { ok: true, effects }
  }

  private targetsDone(s: ArrivalStep): boolean {
    if (s.targets.length === 0) return false
    if (!s.targets.every((t) => (t.id === 'gnd' ? (s.n === 14 ? this.groundCalled : this.closeCalled) : this.satisfied(t)))) return false
    // The engines have really stopped, not only their switches.
    if (s.n === 8 && this.engineRunning) return false
    return true
  }

  private advance(out: Effect[]): void {
    for (;;) {
      const s = this.current
      if (!s || !this.targetsDone(s)) return
      this.complete(s, out)
    }
  }

  private complete(s: ArrivalStep, out: Effect[]): void {
    if (s.done) out.push({ kind: 'say', line: s.done })
    if (s.cabin) out.push({ kind: 'say', line: { who: 'cab', text: s.cabin } })
    this.index++
    const next = this.current
    if (next) out.push({ kind: 'notice', text: `Step ${next.n}: ${next.title}` })
  }

  update(i: ProcedureInputs): Effect[] {
    const out: Effect[] = []
    this.engineRunning = i.engineRunning
    this.brakeSet = i.parkingBrake
    if (this.sw.apustart && !this.apuAvailable) {
      this.apuT += i.dt
      if (this.apuT >= APU_START_S) this.apuAvailable = true
    }
    const sv = i.services
    if (sv) {
      const cmd = (c: Extract<Effect, { kind: 'cmd' }>['cmd']): void => void out.push({ kind: 'cmd', cmd: c })
      if (this.groundCalled && !this.closeCalled) {
        if (sv.bridge === 'retracted' && sv.stairs === 'retracted') cmd({ type: 'bridge' })
        else if (sv.bridge === 'docked' && !sv.doorsOpen && !sv.deplaned) cmd({ type: 'doors' })
        else if (sv.doorsOpen && sv.paxService === 'idle' && !sv.deplaned) cmd({ type: 'passengers' })
      }
      if (this.closeCalled) {
        if (sv.doorsOpen && sv.paxService === 'idle') cmd({ type: 'doors' })
        else if (!sv.doorsOpen && sv.bridge === 'docked') cmd({ type: 'bridge' })
      }
    }
    const s = this.current
    if (s && s.targets.length === 0 && this.waitDone(s, i)) this.complete(s, out)
    this.advance(out)
    return out
  }

  private waitDone(s: ArrivalStep, i: ProcedureInputs): boolean {
    const sv = i.services
    switch (s.n) {
      case 1:
        return atLeast(i.phase, 'taxiIn')
      case 5:
        return this.apuAvailable
      case 6:
        return atLeast(i.phase, 'parking')
      case 9:
        return i.phase === 'parked'
      case 15:
        return !!sv && sv.doorsOpen && sv.deplaned && sv.paxService === 'idle'
      case 17:
        return !!sv && !sv.doorsOpen && sv.bridge === 'retracted' && sv.stairs === 'retracted'
      default:
        return false
    }
  }
}

