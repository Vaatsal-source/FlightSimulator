/**
 * The guided gate departure in the game: the procedure (game/departureProcedure.ts), whether it is on, what the pilot points at, and the messages. A driver
 * feeds it the flight twice a second and the cockpit's controls press into it; it turns what the procedure asks for into the ground commands the flight
 * session already understands, and into the crew's voices.
 */

import { create } from 'zustand'
import { say } from '../audio/crewVoice'
import { ArrivalProcedure } from '../game/arrivalProcedure'
import type { Procedure } from '../game/procedureTypes'
import { DepartureProcedure, HOTSPOT_LABEL, isEmergency, isExtra, type Effect, type HotspotId, type ProcedureInputs } from '../game/departureProcedure'
import { useGroundStore } from './groundStore'
import { getTelemetry } from './telemetry'

const ON_KEY = 'flysim-guided-departure'
const MODE_KEY = 'flysim-label-mode'

/** How the cockpit's controls are named: on hover only (normal), with the labels of the controls in use (training), or hover only and no hints (advanced). */
export type LabelMode = 'normal' | 'training' | 'advanced'
export const LABEL_MODES: readonly LabelMode[] = ['normal', 'training', 'advanced']

function loadMode(): LabelMode {
  try {
    const v = globalThis.localStorage?.getItem(MODE_KEY)
    return LABEL_MODES.find((m) => m === v) ?? 'normal'
  } catch {
    return 'normal'
  }
}

function loadOn(): boolean {
  try {
    return globalThis.localStorage?.getItem(ON_KEY) !== '0'
  } catch {
    return true
  }
}

interface ProcedureStore {
  /** The pilot wants the guided departure (a setting). */
  enabled: boolean
  labelMode: LabelMode
  setLabelMode(m: LabelMode): void
  setEnabled(on: boolean): void
  /** The procedure of this flight, or null when there is none (not a gate departure in an airliner, or switched off). */
  proc: Procedure | null
  /** Bumped on every change, so that the panel and the cockpit lights redraw. */
  version: number
  /** The control under the pointer, and where the pointer is (screen pixels). */
  hover: HotspotId | null
  hoverAt: { x: number; y: number }
  setHover(id: HotspotId | null, x?: number, y?: number): void
  /** The switches that have no effect on the aircraft of their own (they light their lamp): on or off. */
  free: Partial<Record<HotspotId, boolean>>
  /** The last refusal or step notice, shown for a few seconds. */
  notice: { text: string; bad: boolean; until: number } | null
  start(kind: 'departure' | 'arrival'): void
  stop(): void
  press(id: HotspotId): void
  tick(i: ProcedureInputs): void
}

function apply(effects: Effect[], notify: (text: string, bad: boolean) => void): void {
  for (const e of effects) {
    if (e.kind === 'cmd') useGroundStore.getState().send(e.cmd)
    else if (e.kind === 'say') say(e.line.who, e.line.text)
    else notify(e.text, false)
  }
}

export const useProcedure = create<ProcedureStore>()((set, get) => {
  const notify = (text: string, bad: boolean): void => set({ notice: { text, bad, until: performance.now() + (bad ? 5000 : 3500) } })
  return {
    enabled: loadOn(),
    labelMode: loadMode(),
    setLabelMode: (labelMode) => {
      try {
        globalThis.localStorage?.setItem(MODE_KEY, labelMode)
      } catch {
        /* private mode */
      }
      set({ labelMode })
    },
    setEnabled: (enabled) => {
      try {
        globalThis.localStorage?.setItem(ON_KEY, enabled ? '1' : '0')
      } catch {
        /* private mode */
      }
      set({ enabled })
    },
    proc: null,
    version: 0,
    hover: null,
    hoverAt: { x: 0, y: 0 },
    free: {},
    setHover: (hover, x = 0, y = 0) => {
      if (get().hover !== hover) set({ hover, hoverAt: { x, y } })
      else if (hover) set({ hoverAt: { x, y } })
    },
    notice: null,
    start: (kind) => {
      useGroundStore.getState().setGuided(kind === 'departure')
      set({ proc: kind === 'departure' ? new DepartureProcedure() : new ArrivalProcedure(), version: get().version + 1, notice: null, hover: null })
    },
    stop: () => {
      useGroundStore.getState().setGuided(false)
      set({ proc: null, version: get().version + 1, hover: null })
    },
    press: (id) => {
      const p = get().enabled ? get().proc : null
      // Every control of the flight deck works at any time; with the guided departure on, the ones it asks for work in its order.
      // A finished procedure (the departure ends at the hold line) leaves every control free: the parking brake, the engines, the lights.
      if (!p || !p.current || isExtra(id) || isEmergency(id)) return pressFree(id)
      const r = p.press(id, lastInputs)
      if (!r.ok) notify(r.reason ?? `${HOTSPOT_LABEL[id]}: not now.`, true)
      apply(r.effects, notify)
      set({ version: get().version + 1 })
    },
    tick: (i) => {
      const p = get().proc
      if (!p) return
      lastInputs = i
      const before = p.step
      const effects = p.update(i)
      apply(effects, notify)
      const n = get().notice
      if (p.step !== before || effects.length > 0 || (n && n.until < performance.now())) set({ version: get().version + 1, notice: n && n.until < performance.now() ? null : get().notice })
      else set({ version: get().version + 1 })
    },
  }
})

let lastInputs: ProcedureInputs | undefined

/** The procedure the pilot is following now: the flight's, unless the guide is switched off (its progress is kept for when it is switched on again). */
export const activeProc = (s: { enabled: boolean; proc: Procedure | null }): Procedure | null => (s.enabled ? s.proc : null)

/** The lamp of a control: the procedure's own when it has one, else the aircraft's real state, else the free switch. */
export function controlLit(id: HotspotId): boolean | null {
  return controlLitWith(id, useProcedure.getState(), getTelemetry())
}

/** The same, for a caller that has the store's state and the telemetry already (the cockpit asks for every control each frame). */
export function controlLitWith(id: HotspotId, st: Pick<ProcedureStore, 'enabled' | 'proc' | 'free'>, t: ReturnType<typeof getTelemetry>): boolean | null {
  const fromProc = (st.enabled ? st.proc : null)?.lit(id) ?? null
  if (fromProc !== null) return fromProc
  switch (id) {
    case 'bat1':
    case 'bat2':
      return t.cabin.battery
    case 'beacon':
      return t.cabin.beacon
    case 'seatbelt':
      return t.cabin.seatbelt
    case 'eng1':
    case 'eng2':
      return t.engineRunning
    case 'parkbrk':
      return t.parkingBrake
    case 'fire1':
    case 'fireapu':
    case 'fire2':
    case 'rmp':
    case 'mcdu':
    case 'baro':
    case 'ecam':
    case 'ecamsd':
    case 'gnd':
    case 'fcu':
      return null
    default:
      return !!st.free[id]
  }
}

/** A press outside the guided order: the controls that are the aircraft's own act on it, the others flip their lamp. */
function pressFree(id: HotspotId): void {
  const t = getTelemetry()
  const send = useGroundStore.getState().send
  const say2 = (text: string): void => useProcedure.setState({ notice: { text, bad: false, until: performance.now() + 2500 } })
  const label = HOTSPOT_LABEL[id]
  if (isEmergency(id)) {
    useProcedure.setState({ notice: { text: `${label}: an emergency control, not used in a normal departure.`, bad: true, until: performance.now() + 4000 } })
    return
  }
  if (id === 'bat1' || id === 'bat2') {
    send({ type: 'switch', name: 'battery', on: !t.cabin.battery })
    say2(`Battery ${t.cabin.battery ? 'off' : 'on'}`)
  } else if (id === 'beacon' || id === 'seatbelt') {
    const on = !t.cabin[id]
    send({ type: 'switch', name: id, on })
    say2(`${label} ${on ? 'on' : 'off'}`)
  } else if (id === 'eng1' || id === 'eng2') {
    send({ type: 'engine' })
    say2(t.engineRunning ? 'Engines stopping' : 'Engine start')
  } else if (id === 'parkbrk') {
    send({ type: 'brake' })
    say2(t.parkingBrake ? 'Parking brake released' : 'Parking brake set')
  } else if (controlLit(id) === null) {
    say2(`${label}`)
  } else {
    const on = !useProcedure.getState().free[id]
    useProcedure.setState({ free: { ...useProcedure.getState().free, [id]: on }, version: useProcedure.getState().version + 1 })
    say2(`${label} ${on ? 'on' : 'off'}`)
  }
}
