/**
 * Air traffic control in the game: the controller's state (game/atc.ts), the radio log, and the speech. A controller component feeds it the
 * flight twice a second; the panel reads it and sends the pilot's requests. Not used in a dogfight, a rally or the ring course.
 */

import { create } from 'zustand'
import { availableRequests, initialAtc, landingVerdict, request, tick, type AtcInput, type AtcMessage, type AtcRequest, type AtcState } from '../game/atc'
import { useGameStore } from './gameStore'
import { useMultiplayerStore } from './multiplayerStore'

const VOICE_KEY = 'flysim-atc-voice'

/** Whether this flight has air traffic control: every mode but the dogfight, the rally races and the ring course, unless it is switched off in Settings. */
export function atcAvailable(): boolean {
  const g = useGameStore.getState()
  if (g.screen !== 'flight' || !g.settings.atc) return false
  if (g.mode === 'rings') return false
  if (g.mode === 'job' && g.job?.race?.kind === 'rally') return false
  const mp = useMultiplayerStore.getState()
  if (mp.mode === 'dogfight' && mp.status !== 'idle') return false
  return true
}

export function useAtcAvailable(): boolean {
  const screen = useGameStore((s) => s.screen)
  const enabled = useGameStore((s) => s.settings.atc)
  const mode = useGameStore((s) => s.mode)
  const rally = useGameStore((s) => s.mode === 'job' && s.job?.race?.kind === 'rally')
  const dogfight = useMultiplayerStore((s) => s.mode === 'dogfight' && s.status !== 'idle')
  return enabled && screen === 'flight' && mode !== 'rings' && !rally && !dogfight
}

function loadVoice(): boolean {
  try {
    return globalThis.localStorage?.getItem(VOICE_KEY) !== '0'
  } catch {
    return true
  }
}

/** Say a transmission aloud with the browser's own voice, when there is one: ATC never depends on it. */
export function speak(text: string, volume: number): void {
  try {
    const ss = globalThis.speechSynthesis
    if (!ss || typeof SpeechSynthesisUtterance === 'undefined' || volume <= 0) return
    // Keep it real time: a call that is already queued behind another is dropped.
    if (ss.pending) ss.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.rate = 1.12
    u.pitch = 0.85
    u.volume = Math.min(1, volume)
    u.lang = 'en-US'
    ss.speak(u)
  } catch {
    // no speech: the text is on the panel
  }
}

interface AtcStore {
  atc: AtcState
  /** The latest flight numbers the controller was given. */
  input: AtcInput | null
  /** Read the transmissions aloud. */
  voice: boolean
  /** The panel shows the whole radio log and every request. */
  open: boolean
  setVoice(on: boolean): void
  toggleOpen(): void
  /** The controller's 2 Hz step. */
  update(input: AtcInput): void
  /** The pilot calls ATC. */
  ask(req: AtcRequest): void
  /** How a touchdown here stands with ATC (a bonus, a violation that cuts the flight's XP, or nothing); judged once per landing. For the career's recorder. */
  judgeLanding(x: number, z: number, headingDeg: number): 'bonus' | 'violation' | 'none'
  /** Instructions broken this flight. */
  violations(): number
  reset(): void
}

/** Speak what is new in the log (ATC's lines only). */
function announce(prev: AtcState, next: AtcState, on: boolean): void {
  if (!on || next.log === prev.log) return
  const volume = useGameStore.getState().settings.masterVolume
  const lastId = prev.log.length ? prev.log[prev.log.length - 1].id : 0
  next.log.filter((m: AtcMessage) => m.id > lastId && m.from === 'atc').forEach((m) => speak(m.text, volume))
}

export const useAtcStore = create<AtcStore>()((set, get) => ({
  atc: initialAtc(),
  input: null,
  voice: loadVoice(),
  open: false,
  setVoice: (voice) => {
    set({ voice })
    try {
      globalThis.localStorage?.setItem(VOICE_KEY, voice ? '1' : '0')
    } catch {
      // storage blocked
    }
    if (!voice) globalThis.speechSynthesis?.cancel()
  },
  toggleOpen: () => set({ open: !get().open }),
  update: (input) => {
    const prev = get().atc
    const next = tick(prev, input)
    announce(prev, next, get().voice)
    set({ atc: next, input })
  },
  ask: (req) => {
    const { atc: prev, input, voice } = get()
    if (!input || !availableRequests(prev, input).includes(req)) return
    const next = request(prev, req, input)
    announce(prev, next, voice)
    set({ atc: next })
  },
  judgeLanding: (x, z, headingDeg) => {
    const { atc } = get()
    if (atc.landingPaid) return 'none'
    const verdict = landingVerdict(atc, x, z, headingDeg)
    if (verdict !== 'none') set({ atc: { ...atc, landingPaid: true, violations: atc.violations + (verdict === 'violation' ? 1 : 0) } })
    return verdict
  },
  violations: () => get().atc.violations,
  reset: () => {
    globalThis.speechSynthesis?.cancel()
    set({ atc: initialAtc(), input: null })
  },
}))
