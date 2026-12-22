/**
 * The voices of the departure: the ground controller, the first officer and the second officer (who also speaks for the ground crew and the cabin), said
 * aloud with the browser's own speech. Each role has its own voice, pitch and pace; the calls are said in order, never over each other. A mute button
 * (kept between sessions) silences them; the text is always on screen too, so nothing depends on the speech.
 */

import { create } from 'zustand'
import type { Role } from '../game/departureProcedure'

const MUTE_KEY = 'flysim-crew-voice-muted'

function loadMuted(): boolean {
  try {
    return globalThis.localStorage?.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

export const ROLE_NAME: Record<Role, string> = { atc: 'Ground control', fo: 'First officer', so: 'Second officer', me: 'You (captain)', cab: 'Cabin crew' }

/** Pitch and pace of each role, so that three voices can be told apart even when the browser has only one. */
const STYLE: Record<Role, { pitch: number; rate: number; volume: number; pick: number }> = {
  atc: { pitch: 0.8, rate: 1.12, volume: 0.9, pick: 0 },
  fo: { pitch: 1.05, rate: 1.02, volume: 1, pick: 1 },
  so: { pitch: 1.3, rate: 1.0, volume: 1, pick: 2 },
  me: { pitch: 0.95, rate: 1.0, volume: 1, pick: 3 },
  cab: { pitch: 1.4, rate: 0.95, volume: 1, pick: 4 },
}

interface VoiceState {
  muted: boolean
  setMuted(m: boolean): void
  /** The latest line, for the on-screen log. */
  log: { id: number; who: Role; text: string }[]
}

let nextId = 1

export const useCrewVoice = create<VoiceState>()((set) => ({
  muted: loadMuted(),
  setMuted: (muted) => {
    try {
      globalThis.localStorage?.setItem(MUTE_KEY, muted ? '1' : '0')
    } catch {
      /* private mode */
    }
    if (muted) cancelSpeech()
    set({ muted })
  },
  log: [],
}))

function cancelSpeech(): void {
  try {
    globalThis.speechSynthesis?.cancel()
  } catch {
    /* no speech */
  }
}

function voiceFor(role: Role): SpeechSynthesisVoice | null {
  try {
    const voices = (globalThis.speechSynthesis?.getVoices() ?? []).filter((v) => /^en/i.test(v.lang))
    if (voices.length === 0) return null
    return voices[STYLE[role].pick % voices.length]
  } catch {
    return null
  }
}

/** Say a line as one of the crew: it joins the queue, is logged on screen, and is spoken unless muted. */
export function say(role: Role, text: string): void {
  const st = useCrewVoice.getState()
  useCrewVoice.setState({ log: [...st.log.slice(-5), { id: nextId++, who: role, text }] })
  if (st.muted) return
  try {
    const ss = globalThis.speechSynthesis
    if (!ss || typeof SpeechSynthesisUtterance === 'undefined') return
    const u = new SpeechSynthesisUtterance(text)
    const style = STYLE[role]
    const v = voiceFor(role)
    if (v) u.voice = v
    u.pitch = style.pitch
    u.rate = style.rate
    u.volume = style.volume
    u.lang = 'en-US'
    ss.speak(u)
  } catch {
    /* the text is on screen */
  }
}
