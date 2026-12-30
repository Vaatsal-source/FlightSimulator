/**
 * The voices of the departure: the ground controller, the first officer and the second officer (who also speaks for the ground crew and the cabin), said
 * aloud with the browser's own speech. Each role has its own voice, pitch and pace; the calls are said in order, never over each other. A mute button
 * (kept between sessions) silences them; the text is always on screen too, so nothing depends on the speech.
 */

import { useGameStore } from '../state/gameStore'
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

/** How the browser's voice should say the abbreviations (it would read APU as a word, "a-pu"). The caption keeps the abbreviation. */
const SAY: [RegExp, string][] = [
  [/\bAPU\b/g, 'auxiliary power unit'],
  [/\bADIRS\b/g, 'A D I R S'],
  [/\bMCDU\b/g, 'M C D U'],
  [/\bECAM\b/g, 'E cam'],
  [/\bATIS\b/g, 'A T I S'],
]
export function spoken(text: string): string {
  return SAY.reduce((t, [re, to]) => t.replace(re, to), text)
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
  /** The line being said now (its caption is on the screen), or null. */
  now: { id: number; who: Role; text: string } | null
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
    if (muted) {
      cancelSpeech()
      // A line being spoken ends now; its caption stays for the time it takes to read.
    }
    set({ muted })
  },
  log: [],
  now: null,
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

interface Item {
  id: number
  who: Role
  text: string
  at: number
}

/** A line that has waited this long for its turn is dropped: it no longer matches what the pilot is doing. */
const STALE_MS = 14000
const queue: Item[] = []
let current: Item | null = null
let timer: ReturnType<typeof setTimeout> | null = null

function finish(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
  current = null
  useCrewVoice.setState({ now: null })
  // A short gap between two voices.
  timer = setTimeout(() => {
    timer = null
    pump()
  }, 250)
}

/** A Career race is flown without any spoken voices: the lines are still shown. */
export function inCareerRace(): boolean {
  const g = useGameStore.getState()
  return g.screen === 'flight' && !!g.job?.race
}

/** Speak (and show) the next line, one at a time, so that the caption is on the screen exactly while the line is being said. */
function pump(): void {
  if (current !== null || timer !== null) return
  const nowMs = performance.now()
  while (queue.length > 0 && nowMs - queue[0].at > STALE_MS) queue.shift()
  const item = queue.shift()
  if (!item) return
  current = item
  useCrewVoice.setState({ now: { id: item.id, who: item.who, text: item.text } })
  const muted = useCrewVoice.getState().muted
  const ss = globalThis.speechSynthesis
  const readTime = 1600 + item.text.length * 55
  if (muted || inCareerRace() || !ss || typeof SpeechSynthesisUtterance === 'undefined') {
    timer = setTimeout(finish, readTime)
    return
  }
  try {
    const u = new SpeechSynthesisUtterance(spoken(item.text))
    const style = STYLE[item.who]
    const v = voiceFor(item.who)
    if (v) u.voice = v
    u.pitch = style.pitch
    u.rate = style.rate
    u.volume = style.volume
    u.lang = 'en-US'
    const began = performance.now()
    // The caption stays at least for the time to read it: a browser that refuses to speak (before the first click, or with no voice) ends the line at once.
    const endSoon = (): void => {
      if (current !== item) return
      const left = readTime * 0.7 - (performance.now() - began)
      if (timer !== null) clearTimeout(timer)
      timer = left > 50 ? setTimeout(finish, left) : null
      if (left <= 50) finish()
    }
    u.onend = endSoon
    u.onerror = (ev) => {
      // Muting cancels the line being said: that one ends now.
      if (ev.error === 'interrupted' || ev.error === 'canceled') {
        if (current === item) finish()
      } else endSoon()
    }
    // If the browser never reports the end, the caption still goes.
    timer = setTimeout(() => {
      if (current === item) finish()
    }, readTime * 2.5 + 3000)
    ss.speak(u)
  } catch {
    timer = setTimeout(finish, readTime)
  }
}

/** Say a line as one of the crew: it takes its turn, is shown as a caption while it is said, and is spoken unless muted. */
export function say(role: Role, text: string): void {
  const id = nextId++
  const st = useCrewVoice.getState()
  useCrewVoice.setState({ log: [...st.log.slice(-30), { id, who: role, text }] })
  queue.push({ id, who: role, text, at: performance.now() })
  pump()
}
