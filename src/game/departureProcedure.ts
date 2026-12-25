/**
 * The guided gate departure of an airliner: thirty steps from the cold and dark flight deck to the taxi. The pilot does it on the cockpit's own controls
 * (every step names the controls to press, and the one to press now glows); the ground crew, the cabin and the controller answer by voice. Pure: it is told what
 * was pressed and how the aircraft and the turnaround stand, and says what to do about it (commands for the existing ground systems, and lines to speak).
 * It adds no physics of its own: the bridge, the doors, the fuel, the passengers, the tug and the engines are the flight session's, as before.
 */

import type { GroundCommand } from '../state/groundStore'
import type { ServicesView } from './gateServices'
import type { Procedure } from './procedureTypes'

/** The pressable controls of the flight deck. */
export type HotspotId =
  | 'bat1'
  | 'bat2'
  | 'extpwr'
  | 'adirs1'
  | 'adirs2'
  | 'adirs3'
  | 'rmp'
  | 'mcdu'
  | 'baro'
  | 'ecam'
  | 'ecamsd'
  | 'gnd'
  | 'fcu'
  | 'apumaster'
  | 'apustart'
  | 'apubleed'
  | 'beacon'
  | 'seatbelt'
  | 'parkbrk'
  | 'eng1'
  | 'eng2'
  | 'flaps'
  | 'taxilight'
  | 'engmode'
  | 'spdbrk'
  | ExtraId
  | EmergencyId

/** The other switches of the overhead panel: free to press at any time, they only light their lamp. */
export const EXTRA_LABEL = {
  commercial: 'COMMERCIAL',
  galley: 'GALLEY & CAB',
  gen1: 'GEN 1',
  apugen: 'APU GEN',
  bustie: 'BUS TIE',
  acess: 'AC ESS FEED',
  gen2: 'GEN 2',
  pack1: 'PACK 1',
  pack2: 'PACK 2',
  bleed1: 'ENG 1 BLEED',
  bleed2: 'ENG 2 BLEED',
  ramair: 'RAM AIR',
  hotair: 'HOT AIR',
  aiwing: 'ANTI ICE WING',
  aieng1: 'ANTI ICE ENG 1',
  aieng2: 'ANTI ICE ENG 2',
  probe: 'PROBE/WINDOW HEAT',
  fp1: 'L TK PUMP 1',
  fp2: 'L TK PUMP 2',
  fxl: 'CTR TK L XFR',
  fmode: 'FUEL MODE SEL',
  fxr: 'CTR TK R XFR',
  fp3: 'R TK PUMP 1',
  fp4: 'R TK PUMP 2',
  strobe: 'STROBE',
  wing: 'WING lights',
  navlogo: 'NAV & LOGO',
  rwyoff: 'RWY TURN OFF',
  landl: 'LAND L',
  landr: 'LAND R',
  nosmoke: 'NO SMOKING',
  emerexit: 'EMER EXIT LT',
} as const
/** The guarded fire controls of the overhead panel: emergency controls, not part of any normal procedure. */
export const EMERGENCY_LABEL = { fire1: 'ENG 1 FIRE', fireapu: 'APU FIRE', fire2: 'ENG 2 FIRE' } as const
export type EmergencyId = keyof typeof EMERGENCY_LABEL
export const isEmergency = (id: HotspotId): id is EmergencyId => id in EMERGENCY_LABEL
export type ExtraId = keyof typeof EXTRA_LABEL
export const isExtra = (id: HotspotId): id is ExtraId => id in EXTRA_LABEL

export const HOTSPOT_LABEL: Record<HotspotId, string> = {
  ...EXTRA_LABEL,
  ...EMERGENCY_LABEL,
  engmode: 'ENG MODE selector',
  spdbrk: 'SPEED BRAKE lever',
  bat1: 'BAT 1',
  bat2: 'BAT 2',
  extpwr: 'EXT PWR',
  adirs1: 'ADIRS 1',
  adirs2: 'ADIRS 2',
  adirs3: 'ADIRS 3',
  rmp: 'Radio panel',
  mcdu: 'MCDU',
  baro: 'EFIS baro',
  ecam: 'ECAM control',
  ecamsd: 'Lower ECAM',
  gnd: 'Ground call',
  fcu: 'FCU',
  apumaster: 'APU MASTER SW',
  apustart: 'APU START',
  apubleed: 'APU BLEED',
  beacon: 'BEACON',
  seatbelt: 'SEAT BELTS',
  parkbrk: 'PARK BRK',
  eng1: 'ENG 1 MASTER',
  eng2: 'ENG 2 MASTER',
  flaps: 'FLAPS lever',
  taxilight: 'NOSE light',
}

/** Who speaks: the controller, the first officer, the second officer (who also speaks for the ground crew and the cabin), and the captain (you). */
export type Role = 'atc' | 'fo' | 'so' | 'me' | 'cab'

export interface Line {
  who: Role
  text: string
}

export interface StepDef {
  n: number
  phase: 1 | 2 | 3 | 4
  title: string
  text: string
  /** Controls to press (all of them), or none for a step that waits for the aircraft or the ground crew. */
  targets: readonly HotspotId[]
  /** Said when the step is done. */
  done?: Line
}

export const PHASES = ['Cockpit preparation', 'Servicing', 'APU and pushback', 'Engine start and taxi'] as const

export const STEPS: readonly StepDef[] = [
  { n: 1, phase: 1, title: 'Batteries on', text: 'Press BAT 1 and BAT 2 on the overhead panel. The batteries give the first power.', targets: ['bat1', 'bat2'], done: { who: 'fo', text: 'Batteries one and two on. Electrical power established.' } },
  { n: 2, phase: 1, title: 'External power', text: 'Press EXT PWR: the ground crew has the power unit connected.', targets: ['extpwr'], done: { who: 'fo', text: 'External power available, bus tie closed. Both A C buses powered.' } },
  { n: 3, phase: 1, title: 'Align the ADIRS', text: 'Turn ADIRS 1, 2 and 3 to NAV on the overhead panel.', targets: ['adirs1', 'adirs2', 'adirs3'], done: { who: 'fo', text: 'Three inertial references to NAV, alignment started.' } },
  { n: 4, phase: 1, title: 'Wait for the alignment', text: 'The inertial references are aligning. This takes a little while.', targets: [], done: { who: 'fo', text: 'Alignment complete. Position set.' } },
  { n: 5, phase: 1, title: 'Get the weather', text: 'Press the radio panel to listen to the ATIS.', targets: ['rmp'] },
  { n: 6, phase: 1, title: 'Flight plan', text: 'Press the MCDU and confirm the flight plan: origin, destination and route.', targets: ['mcdu'], done: { who: 'fo', text: 'Flight plan loaded and checked.' } },
  { n: 7, phase: 1, title: 'Set the altimeter', text: 'Press the baro knob of the EFIS to set the altimeter to the airport pressure.', targets: ['baro'], done: { who: 'fo', text: 'Q N H set and cross-checked.' } },
  { n: 8, phase: 1, title: 'Check the systems', text: 'Press the ECAM control panel to review the aircraft status and the warnings.', targets: ['ecam'], done: { who: 'fo', text: 'Aircraft status reviewed. No outstanding defects.' } },
  { n: 9, phase: 2, title: 'Call for the services', text: 'The jet bridge is at the door and the trucks are in place. Press the ground call: the doors are already open, so the fuelling, the catering and the boarding begin.', targets: ['gnd'], done: { who: 'so', text: 'Ground crew acknowledges. Bridge, fuel and catering are on their way.' } },
  { n: 10, phase: 2, title: 'Wait for the servicing', text: 'Refuelling, catering and boarding are under way. Watch them from outside if you like.', targets: [], done: { who: 'so', text: 'Fuel, catering and boarding are complete.' } },
  { n: 11, phase: 2, title: 'Check the fuel', text: 'Press the lower ECAM to check the fuel quantity against the plan.', targets: ['ecamsd'], done: { who: 'fo', text: 'Fuel on board matches the plan.' } },
  { n: 12, phase: 2, title: 'Load sheet and take-off data', text: 'Press the MCDU to check the load sheet and enter the take-off data.', targets: ['mcdu'], done: { who: 'fo', text: 'Load sheet checked. Speeds computed, flaps one, trim set.' } },
  { n: 13, phase: 2, title: 'Departure briefing', text: 'Press the FCU to set the initial altitude, then brief the departure.', targets: ['fcu'], done: { who: 'fo', text: 'Departure briefing complete. Initial altitude set.' } },
  { n: 14, phase: 3, title: 'Close up', text: 'Press the ground call: the doors will be closed and the bridge pulled back.', targets: ['gnd'], done: { who: 'so', text: 'Cabin secure. Closing doors and retracting the bridge.' } },
  { n: 15, phase: 3, title: 'Wait for the doors and the bridge', text: 'The doors are closing and the jet bridge is retracting.', targets: [], done: { who: 'so', text: 'All doors closed, bridge clear, ground equipment clear.' } },
  { n: 16, phase: 3, title: 'APU master', text: 'Press APU MASTER SW on the overhead panel.', targets: ['apumaster'] },
  { n: 17, phase: 3, title: 'APU start', text: 'Press APU START.', targets: ['apustart'], done: { who: 'fo', text: 'A P U start initiated.' } },
  { n: 18, phase: 3, title: 'Wait for the APU', text: 'The APU is starting up. Wait for it to be available.', targets: [], done: { who: 'fo', text: 'A P U available.' } },
  { n: 19, phase: 3, title: 'External power off', text: 'Press EXT PWR to disconnect: the APU generator takes the load.', targets: ['extpwr'], done: { who: 'so', text: 'Ground power disconnected and removed.' } },
  { n: 20, phase: 3, title: 'APU bleed', text: 'Press APU BLEED for the engine start.', targets: ['apubleed'], done: { who: 'fo', text: 'APU bleed on. Pneumatics available.' } },
  { n: 21, phase: 3, title: 'Beacon', text: 'Press BEACON before anything moves.', targets: ['beacon'], done: { who: 'fo', text: 'Beacon on.' } },
  { n: 22, phase: 3, title: 'Seat belts', text: 'Press the SEAT BELTS sign.', targets: ['seatbelt'], done: { who: 'fo', text: 'Seat belt signs on. Before start checklist complete.' } },
  { n: 23, phase: 3, title: 'Request the pushback', text: 'Press the radio panel to ask Ground for the pushback.', targets: ['rmp'] },
  { n: 24, phase: 3, title: 'Confirm with the tug', text: 'Press the ground call: the tug connects and the crew confirms the pushback.', targets: ['gnd'], done: { who: 'so', text: 'Tug connected. Bypass pin in. Release the parking brake on my call.' } },
  { n: 25, phase: 3, title: 'Release the parking brake', text: 'Press PARK BRK to release it. The tug pushes the aircraft back.', targets: ['parkbrk'], done: { who: 'so', text: 'Brakes released. Pushing back.' } },
  { n: 26, phase: 4, title: 'Wait for the pushback', text: 'The tug is pushing the aircraft back and then disconnects.', targets: [], done: { who: 'so', text: 'Pushback complete. Tug disconnected. Bypass pin removed. Cleared to start engines.' } },
  { n: 27, phase: 4, title: 'Start engine 2', text: 'Turn the ENG MODE selector to IGN/START, then press ENG 2 MASTER on the pedestal.', targets: ['engmode', 'eng2'], done: { who: 'fo', text: 'Starting engine two.' } },
  { n: 28, phase: 4, title: 'Start engine 1', text: 'Press ENG 1 MASTER on the pedestal. Wait for the engines to stabilise.', targets: ['eng1'], done: { who: 'fo', text: 'Both engines stable. After start checks in progress.' } },
  { n: 29, phase: 4, title: 'After start', text: 'Press the FLAPS lever for take-off flaps, arm the SPEED BRAKE lever and press the NOSE switch for the taxi light.', targets: ['flaps', 'spdbrk', 'taxilight'], done: { who: 'fo', text: 'Flaps one, taxi light on. After start checklist complete.' } },
  { n: 30, phase: 4, title: 'Request the taxi', text: 'Press the radio panel to ask Ground for the taxi, then taxi to the hold line.', targets: ['rmp'] },
]

/** The cabin crew's announcements, said after the step they belong to. */
const CABIN: Record<number, string> = {
  10: 'Boarding is complete. The cabin is secure and the doors are ready to close.',
  15: 'Doors are closed and crossed checked. Cabin crew, doors to automatic.',
  22: 'Ladies and gentlemen, welcome aboard. For your safety, please fasten your seat belts, stow your tray tables and return your seat backs to the upright position. Thank you.',
  29: 'Cabin crew, please be seated for take-off.',
}

/** Seconds (simulation time) the references take to align, and the APU to start. Short enough to be a pause, not a wait. */
export const ADIRS_ALIGN_S = 30
export const APU_START_S = 18
/** Seconds the catering truck takes at the door. */
export const CATERING_S = 40

export interface CockpitSwitches {
  bat1: boolean
  bat2: boolean
  extpwr: boolean
  adirs1: boolean
  adirs2: boolean
  adirs3: boolean
  apumaster: boolean
  apustart: boolean
  apubleed: boolean
  beacon: boolean
  seatbelt: boolean
  eng1: boolean
  eng2: boolean
  flaps: boolean
  taxilight: boolean
  engmode: boolean
  spdbrk: boolean
}

export type Catering = 'idle' | 'arriving' | 'loading' | 'leaving' | 'done'

/** What the flight and the turnaround are doing, as the session reports it. */
export interface ProcedureInputs {
  dt: number
  services: ServicesView | null
  engineRunning: boolean
  /** 0..1 during a start. */
  engineStart: number
  tug: { stage: 'connecting' | 'pushing' | 'disconnecting'; progress: number } | null
  parkingBrake: boolean
  /** The ground phase of the flight, for the end of the procedure. */
  phase: string
}

export type Effect = { kind: 'cmd'; cmd: GroundCommand } | { kind: 'say'; line: Line } | { kind: 'notice'; text: string }

export interface PressResult {
  ok: boolean
  /** Why not, when it was refused. */
  reason?: string
  effects: Effect[]
}

/** The state a target must reach for its step (a switch on, or off for the second EXT PWR). */
function wanted(step: StepDef, id: HotspotId): boolean {
  return !(step.n === 19 && id === 'extpwr')
}

/** The plain switches that may be thrown ahead of their step. */
const AHEAD_OK = new Set<HotspotId>(['bat1', 'bat2', 'beacon', 'seatbelt', 'adirs1', 'adirs2', 'adirs3', 'taxilight'])

export class DepartureProcedure implements Procedure {
  readonly kind = 'departure' as const
  private index = 0
  readonly sw: CockpitSwitches = {
    bat1: false,
    bat2: false,
    extpwr: false,
    adirs1: false,
    adirs2: false,
    adirs3: false,
    apumaster: false,
    apustart: false,
    apubleed: false,
    beacon: false,
    seatbelt: false,
    eng1: false,
    eng2: false,
    flaps: false,
    taxilight: false,
    engmode: false,
    spdbrk: false,
  }
  /** One-shot controls pressed during the current step. */
  private pressed = new Set<HotspotId>()
  private alignT = -1
  private apuT = -1
  private _apuAvailable = false
  private _aligned = false
  private cateringT = 0
  private _catering: Catering = 'idle'
  private callServices = false
  private closeCalled = false
  private sawPush = false
  private engineRunning = false
  private time = 0
  /** Set by the session's own view: the doors have been opened once, so that closing them is a new job. */
  private doorsWereOpen = false

  get total(): number {
    return STEPS.length
  }

  phaseName(phase: number): string {
    return PHASES[phase - 1] ?? ''
  }

  /** Progress of the wait that has one: the alignment (step 4), the APU start (step 18). */
  get progress(): number | null {
    const n = this.current?.n
    return n === 4 ? this.alignProgress : n === 18 ? this.apuProgress : null
  }

  /** The current step (0-based), or STEPS.length when finished. */
  get step(): number {
    return this.index
  }

  get done(): boolean {
    return this.index >= STEPS.length
  }

  get current(): StepDef | null {
    return STEPS[this.index] ?? null
  }

  /** The ground crew has been called for the servicing (the trucks come). */
  get servicesCalled(): boolean {
    return this.callServices
  }

  get aligned(): boolean {
    return this._aligned
  }

  get apuAvailable(): boolean {
    return this._apuAvailable
  }

  get catering(): Catering {
    return this._catering
  }

  /** 0..1 progress of the alignment and the APU start, for the indicators. */
  get alignProgress(): number {
    return this._aligned ? 1 : this.alignT < 0 ? 0 : Math.min(1, this.alignT / ADIRS_ALIGN_S)
  }

  get apuProgress(): number {
    return this._apuAvailable ? 1 : this.apuT < 0 ? 0 : Math.min(1, this.apuT / APU_START_S)
  }

  /** The controls that should glow now: the targets of the current step that are not yet in their wanted state. */
  glowing(): HotspotId[] {
    const s = this.current
    if (!s) return []
    return s.targets.filter((id) => !this.satisfied(s, id))
  }

  private isOn(id: HotspotId): boolean {
    return this.sw[id as keyof CockpitSwitches] ?? false
  }

  private satisfied(s: StepDef, id: HotspotId): boolean {
    const toggle = id in this.sw
    // The second engine counts when it runs, not when its switch is pressed.
    if (s.n === 28 && id === 'eng1') return this.sw.eng1 && this.engineRunning
    if (toggle) return this.isOn(id) === wanted(s, id)
    return this.pressed.has(id)
  }

  /** The cockpit's own light for a control: on, off or (for the momentary ones) null. */
  lit(id: HotspotId): boolean | null {
    return id in this.sw ? this.isOn(id) : null
  }

  /** Press a control. Only the controls of the current step work; the rest say why not. */
  press(id: HotspotId, inputs?: ProcedureInputs): PressResult {
    const s = this.current
    if (!s) return { ok: false, reason: 'The departure procedure is complete.', effects: [] }
    if (!s.targets.includes(id) && AHEAD_OK.has(id) && id in this.sw && STEPS.slice(this.index + 1).some((x) => x.targets.includes(id))) {
      // The pilot is ahead of the guide: a plain switch of a later step works now, and that step is done when it comes.
      const key = id as keyof CockpitSwitches
      this.sw[key] = !this.sw[key]
      const effects: Effect[] = []
      this.afterToggle(key, effects)
      this.advance(effects)
      return { ok: true, effects }
    }
    if (!s.targets.includes(id)) {
      const waiting = s.targets.length === 0
      return { ok: false, reason: waiting ? `Not yet: ${s.title.toLowerCase()}. ${s.text}` : `Not now. Step ${s.n}: ${s.title}.`, effects: [] }
    }
    const refusal = this.refuse(s, id, inputs)
    if (refusal) return { ok: false, reason: refusal, effects: [] }
    const effects: Effect[] = []
    if (id in this.sw) {
      const key = id as keyof CockpitSwitches
      this.sw[key] = !this.sw[key]
      this.afterToggle(key, effects)
    } else {
      this.pressed.add(id)
      this.afterPress(s, id, effects)
    }
    this.advance(effects)
    return { ok: true, effects }
  }

  /** A press that is refused for a reason of the aircraft, not of the order. */
  private refuse(s: StepDef, id: HotspotId, i?: ProcedureInputs): string | null {
    if (id === 'extpwr' && s.n === 2 && !(this.sw.bat1 && this.sw.bat2)) return 'Batteries first.'
    if (id === 'extpwr' && s.n === 19 && !this._apuAvailable) return 'The APU is not available yet: the aircraft would lose its power.'
    if (s.n === 17 && !this.sw.apumaster) return 'Switch on the APU master first.'
    if (s.n === 25 && i && (i.tug === null || i.tug.progress < 1)) return 'The tug is not connected yet.'
    if ((id === 'eng1' || id === 'eng2') && i && (i.tug !== null || !this.sawPush)) return 'Not until the pushback is finished and the tug is clear.'
    if ((id === 'eng1' || id === 'eng2') && !this.sw.engmode) return 'Turn the ENG MODE selector to IGN/START first.'
    return null
  }

  private afterToggle(key: keyof CockpitSwitches, out: Effect[]): void {
    const cmd = (name: 'battery' | 'beacon' | 'seatbelt', on: boolean): void => void out.push({ kind: 'cmd', cmd: { type: 'switch', name, on } })
    if (key === 'bat1' || key === 'bat2') cmd('battery', this.sw.bat1 || this.sw.bat2)
    if (key === 'beacon') cmd('beacon', this.sw.beacon)
    if (key === 'seatbelt') cmd('seatbelt', this.sw.seatbelt)
    if ((key === 'adirs1' || key === 'adirs2' || key === 'adirs3') && this.sw.adirs1 && this.sw.adirs2 && this.sw.adirs3 && this.alignT < 0) this.alignT = 0
    if (key === 'apustart' && this.sw.apustart) this.apuT = 0
    if (key === 'eng2' && this.sw.eng2) out.push({ kind: 'cmd', cmd: { type: 'engine' } })
  }

  private afterPress(s: StepDef, id: HotspotId, out: Effect[]): void {
    if (s.n === 5) out.push({ kind: 'say', line: { who: 'atc', text: 'Information Alpha. Wind calm. Visibility ten kilometres. Few clouds. Temperature fifteen. Q N H one zero one three. Departure runway as assigned.' } })
    if (s.n === 9) {
      this.callServices = true
      this._catering = 'arriving'
    }
    if (s.n === 14) this.closeCalled = true
    if (s.n === 23) {
      out.push({ kind: 'say', line: { who: 'me', text: 'Ground, request pushback and start.' } })
      out.push({ kind: 'say', line: { who: 'atc', text: 'Pushback approved, face the taxiway. Report ready to taxi.' } })
      out.push({ kind: 'say', line: { who: 'me', text: 'Pushback approved, facing the taxiway. Will report ready.' } })
    }
    if (s.n === 24) out.push({ kind: 'cmd', cmd: { type: 'pushback' } })
    if (s.n === 25) out.push({ kind: 'cmd', cmd: { type: 'brake' } })
    if (s.n === 30) {
      out.push({ kind: 'say', line: { who: 'me', text: 'Ground, ready to taxi.' } })
      out.push({ kind: 'say', line: { who: 'atc', text: 'Taxi to the holding point via the assigned route. Hold short of the runway. Report at the hold.' } })
      out.push({ kind: 'say', line: { who: 'me', text: 'Taxi to the holding point, hold short, will report.' } })
    }
    void id
  }

  /** Whether every target of the step is in its state, then on to the next. */
  private advance(out: Effect[]): void {
    for (;;) {
      const s = this.current
      if (!s || s.targets.length === 0 || !s.targets.every((id) => this.satisfied(s, id))) return
      this.complete(s, out)
    }
  }

  private complete(s: StepDef, out: Effect[]): void {
    // The first officer's switch-by-switch call-outs are not spoken; the ground crew, the cabin and the controller are.
    if (s.done && s.done.who !== 'fo') out.push({ kind: 'say', line: s.done })
    const cabin = CABIN[s.n]
    if (cabin) out.push({ kind: 'say', line: { who: 'cab', text: cabin } })
    this.index++
    this.pressed.clear()
    const next = this.current
    if (next) out.push({ kind: 'notice', text: `Step ${next.n}: ${next.title}` })
  }

  /** Advance the clocks and the waiting steps from how the aircraft and the turnaround stand; returns the commands and the lines. */
  update(i: ProcedureInputs): Effect[] {
    const out: Effect[] = []
    this.time += i.dt
    this.engineRunning = i.engineRunning
    if (i.tug?.stage === 'pushing') this.sawPush = true
    if (this.alignT >= 0 && !this._aligned) {
      this.alignT += i.dt
      if (this.alignT >= ADIRS_ALIGN_S) this._aligned = true
    }
    if (this.sw.apustart && !this._apuAvailable) {
      this.apuT += i.dt
      if (this.apuT >= APU_START_S) {
        this._apuAvailable = true
        this.sw.apustart = true
      }
    }
    this.runServices(i, out)
    const s = this.current
    if (s && s.targets.length === 0 && this.waitDone(s, i)) this.complete(s, out)
    this.advance(out)
    return out
  }

  /** The ground crew's work after a call: the bridge, the doors, the fuel, the passengers, the catering; then the closing up. */
  private runServices(i: ProcedureInputs, out: Effect[]): void {
    const sv = i.services
    if (!sv) return
    const cmd = (c: GroundCommand): void => void out.push({ kind: 'cmd', cmd: c })
    if (sv.doorsOpen) this.doorsWereOpen = true
    if (this.callServices && !this.closeCalled) {
      if (sv.bridge === 'retracted' && sv.stairs === 'retracted') cmd({ type: 'bridge' })
      else if (sv.bridge === 'docked' && !sv.doorsOpen && !this.doorsWereOpen) cmd({ type: 'doors' })
      else if (sv.doorsOpen) {
        if (!sv.fuelled && !sv.refuelling) cmd({ type: 'refuel' })
        if (!sv.boarded && sv.paxService === 'idle') cmd({ type: 'passengers' })
      }
      if (this._catering === 'arriving' && sv.bridge === 'docked') {
        this._catering = 'loading'
        this.cateringT = 0
      }
      if (this._catering === 'loading') {
        this.cateringT += i.dt
        if (this.cateringT >= CATERING_S) this._catering = 'leaving'
      } else if (this._catering === 'leaving') {
        this.cateringT += i.dt
        if (this.cateringT >= CATERING_S + 8) this._catering = 'done'
      }
    }
    if (this.closeCalled) {
      if (sv.refuelling) cmd({ type: 'refuel' })
      else if (sv.doorsOpen && sv.paxService === 'idle') cmd({ type: 'doors' })
      else if (!sv.doorsOpen && sv.bridge === 'docked') cmd({ type: 'bridge' })
    }
  }

  private waitDone(s: StepDef, i: ProcedureInputs): boolean {
    const sv = i.services
    switch (s.n) {
      case 4:
        return this._aligned
      case 10:
        return !!sv && sv.fuelled && sv.boarded && this._catering === 'done'
      case 15:
        return !!sv && !sv.doorsOpen && sv.bridge === 'retracted' && sv.ready
      case 18:
        return this._apuAvailable
      case 26:
        return this.sawPush && i.tug === null
      default:
        return false
    }
  }

}
