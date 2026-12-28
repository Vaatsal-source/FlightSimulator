/**
 * Every rebindable key of the game in one place: the defaults (the keys the game has always used) and the pilot's own choices, which
 * are kept in the browser. Keys are KeyboardEvent.code values, so the keyboard layout does not matter. The flight keyboard
 * (keyboard.ts) and the global hotkeys (hotkeys.ts) both ask `keysFor(action)` every time, so a change applies at once.
 */

import { create } from 'zustand'

export type BindingGroup = 'Flight' | 'Systems' | 'Ground and carrier' | 'Camera and views' | 'Dogfight' | 'Autopilot'

export interface BindingAction {
  id: string
  label: string
  group: BindingGroup
  defaults: readonly string[]
}

const A = (id: string, label: string, group: BindingGroup, ...defaults: string[]): BindingAction => ({ id, label, group, defaults })

export const BINDING_ACTIONS: readonly BindingAction[] = [
  A('pitchDown', 'Pitch: nose down', 'Flight', 'KeyW', 'ArrowUp'),
  A('pitchUp', 'Pitch: nose up', 'Flight', 'KeyS', 'ArrowDown'),
  A('rollLeft', 'Roll left', 'Flight', 'KeyA', 'ArrowLeft'),
  A('rollRight', 'Roll right', 'Flight', 'KeyD', 'ArrowRight'),
  A('yawLeft', 'Rudder / steering left', 'Flight', 'KeyQ'),
  A('yawRight', 'Rudder / steering right', 'Flight', 'KeyE'),
  A('precision', 'Fine roll and steering (hold)', 'Flight', 'ShiftLeft', 'ShiftRight'),
  A('throttleUp', 'Throttle up', 'Flight', 'KeyR', 'PageUp', 'Equal', 'NumpadAdd'),
  A('throttleDown', 'Throttle down', 'Flight', 'KeyF', 'PageDown', 'Minus', 'NumpadSubtract'),
  A('trimUp', 'Trim: nose up', 'Flight', 'Period'),
  A('trimDown', 'Trim: nose down', 'Flight', 'Comma'),
  A('flapsDown', 'Flaps: extend', 'Systems', 'BracketRight', 'KeyX'),
  A('flapsUp', 'Flaps: retract', 'Systems', 'BracketLeft', 'KeyZ'),
  A('gear', 'Landing gear up / down', 'Systems', 'KeyG'),
  A('speedbrake', 'Speed brake / spoilers (with Shift, one notch in)', 'Systems', 'KeyV'),
  A('drop', 'Drop the load (career missions: water on a fire, supplies)', 'Systems', 'KeyJ'),
  A('reverse', 'Reverse thrust / back up (hold, on the ground)', 'Systems', 'KeyY'),
  A('brakes', 'Brakes (hold)', 'Ground and carrier', 'KeyB', 'Space'),
  A('parkingBrake', 'Parking brake', 'Ground and carrier', 'KeyK'),
  A('engines', 'Engines: start / shut down', 'Ground and carrier', 'KeyN'),
  A('pushback', 'Call the tug: pushback', 'Ground and carrier', 'KeyT'),
  A('launch', 'Catapult launch (on the carrier)', 'Ground and carrier', 'KeyL'),
  A('cameraCycle', 'Camera: next', 'Camera and views', 'KeyC'),
  A('cameraChase', 'Camera: chase', 'Camera and views', 'Digit1'),
  A('cameraCockpit', 'Camera: cockpit', 'Camera and views', 'Digit2'),
  A('cameraFree', 'Camera: free', 'Camera and views', 'Digit3'),
  A('cameraEngine', 'Camera: engine', 'Camera and views', 'Digit4'),
  A('cameraWing', 'Camera: wing', 'Camera and views', 'Digit5'),
  A('toggleHud', 'Show / hide the HUD', 'Camera and views', 'KeyH'),
  A('toggleInstruments', 'Show / hide the instruments', 'Camera and views', 'KeyI'),
  A('map', 'World map', 'Camera and views', 'KeyM'),
  A('fireGuns', 'Guns (hold)', 'Dogfight', 'ShiftLeft'),
  A('missile', 'Missile / strike-run munition', 'Dogfight', 'KeyU'),
  A('flares', 'Flares', 'Dogfight', 'KeyO'),
  A('eject', 'Eject (hold, single-player dogfight)', 'Dogfight', 'Backspace'),
  A('autoTakeoff', 'Auto take-off', 'Autopilot', 'Digit8', 'Numpad8'),
  A('autoNav', 'Fly to the chosen airport', 'Autopilot', 'Digit7', 'Numpad7'),
  A('autoland', 'Autoland', 'Autopilot', 'Digit9', 'Numpad9'),
  A('landingAssist', 'Landing assist', 'Autopilot', 'Digit0', 'Numpad0'),
]

const byId = new Map(BINDING_ACTIONS.map((a) => [a.id, a]))
export const BINDING_GROUPS: readonly BindingGroup[] = ['Flight', 'Systems', 'Ground and carrier', 'Camera and views', 'Dogfight', 'Autopilot']

/** Keys the game keeps for itself: pausing and leaving a menu, the scoreboard, and moving the focus. They cannot be assigned. */
export const RESERVED_CODES: readonly string[] = ['Escape', 'Tab', 'Enter', 'F5', 'F11', 'F12', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'ContextMenu', 'KeyP']

const STORAGE_KEY = 'flysim-keybindings'

function load(): Record<string, string[]> {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? '{}') as unknown
    const out: Record<string, string[]> = {}
    if (raw && typeof raw === 'object') {
      for (const [id, codes] of Object.entries(raw as Record<string, unknown>)) {
        if (byId.has(id) && Array.isArray(codes) && codes.every((c) => typeof c === 'string' && c.length < 24 && !RESERVED_CODES.includes(c))) out[id] = codes as string[]
      }
    }
    return out
  } catch {
    return {}
  }
}

function save(overrides: Record<string, string[]>): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(overrides))
  } catch {
    // storage blocked: the choices last for this visit
  }
}

interface BindingsState {
  /** Only the actions the pilot changed: action id -> its keys. */
  overrides: Record<string, string[]>
  /** Give an action these keys (an empty list leaves it unbound). */
  set(id: string, codes: string[]): void
  /** Back to the default keys of one action, or of all of them. */
  reset(id?: string): void
}

export const useBindingsStore = create<BindingsState>()((set, get) => ({
  overrides: load(),
  set: (id, codes) => {
    if (!byId.has(id) || codes.some((c) => RESERVED_CODES.includes(c))) return
    const overrides = { ...get().overrides, [id]: [...new Set(codes)] }
    // Setting the defaults back is the same as having no choice at all.
    const def = byId.get(id)!.defaults
    if (overrides[id].length === def.length && overrides[id].every((c, i) => c === def[i])) delete overrides[id]
    save(overrides)
    set({ overrides })
  },
  reset: (id) => {
    const overrides = { ...get().overrides }
    if (id) delete overrides[id]
    else for (const k of Object.keys(overrides)) delete overrides[k]
    save(overrides)
    set({ overrides })
  },
}))

/** The keys an action answers to now: the pilot's choice, else the default. */
export function keysFor(id: string): readonly string[] {
  return useBindingsStore.getState().overrides[id] ?? byId.get(id)?.defaults ?? []
}

/** Whether `code` is one of the action's keys. */
export const isBound = (id: string, code: string): boolean => keysFor(id).includes(code)

/** Whether the action has been changed from its defaults. */
export const isCustom = (id: string): boolean => id in useBindingsStore.getState().overrides

/** The other actions that already use this key (a warning, not a block: a key may be shared on purpose). */
export function usedBy(code: string, exceptId: string): BindingAction[] {
  return BINDING_ACTIONS.filter((a) => a.id !== exceptId && keysFor(a.id).includes(code))
}

const NAMES: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Space: 'Space',
  ShiftLeft: 'Left Shift',
  ShiftRight: 'Right Shift',
  BracketLeft: '[',
  BracketRight: ']',
  Equal: '=',
  Minus: '-',
  Period: '.',
  Comma: ',',
  Backquote: '`',
  Backslash: '\\\\',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Backspace: 'Backspace',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -',
}

/** A key code as the pilot reads it: KeyW -> W, Digit8 -> 8, Numpad8 -> Num 8. */
export function keyName(code: string): string {
  if (NAMES[code]) return NAMES[code]
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit\d$/.test(code)) return code.slice(5)
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`
  return code
}
