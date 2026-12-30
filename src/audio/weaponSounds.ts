/**
 * The recorded weapon sounds of the fighters (public/audio, CC licensed: see the Credits page). Each is fetched and decoded once on the
 * shared AudioContext. Every player returns false (or null) while its recording is not ready, so the caller can use the synthesised
 * sound instead (combatSounds.ts).
 */

import { getAudioContext } from './context'

const FILES = {
  launch: '151858__nhmwretched__missile-firing-fl.mp3',
  lock: '189327__alxy__missile-lock-on-sound.mp3',
  inbound: '882940__qvantor__missile-lock-warning.wav',
  gun: '474125__soundfxstudio__m134-minigun-firing.wav',
  impacts: '739538__harrisonlace__full-auto-impacts-future-weapon.wav',
  explosion: '456272__soundfxstudio__distance-explosion-sound.wav',
  locking: '873919__jonathanarcher__missile-lock.wav',
} as const
export type SampleName = keyof typeof FILES

/** The part of each recording that is used (seconds). */
export const LOCK_LOOP = { from: 0, to: 3 }
export const LOCKING_LOOP = { from: 0, to: 2 }
export const LOCKED_LOOP = { from: 4, to: 7 }
export const ENEMY_LOCKING_LOOP = { from: 9, to: 13 }
/** The lock tones sit under the rest, so that a hit and its blast are heard over them. */
const TONE_LEVEL = 0.55
/** The warning plays through once, then this stretch (the beep) repeats. */
export const INBOUND_LOOP = { from: 2, to: 3 }
/** Steady fire in the minigun recording, and steady hits in the impacts one. */
export const GUN_LOOP = { start: 4.5, from: 5, to: 7.5 }
export const IMPACT_LOOP = { start: 0.5, from: 0.5, to: 2.25 }
const EXPLOSION_S = 3

const buffers = new Map<SampleName, AudioBuffer | 'loading' | 'failed'>()

function load(name: SampleName): AudioBuffer | null {
  const ctx = getAudioContext()
  if (!ctx) return null
  const have = buffers.get(name)
  if (have) return typeof have === 'string' ? null : have
  buffers.set(name, 'loading')
  void (async () => {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}audio/${FILES[name]}`)
      if (!res.ok) throw new Error(String(res.status))
      buffers.set(name, await ctx.decodeAudioData(await res.arrayBuffer()))
    } catch {
      buffers.set(name, 'failed')
    }
  })()
  return null
}

/** Fetch every recording ahead of the first shot. */
export function preloadWeaponSounds(): void {
  for (const name of Object.keys(FILES) as SampleName[]) load(name)
}

function ready(name: SampleName, volume: number): { ctx: AudioContext; buffer: AudioBuffer } | null {
  const ctx = getAudioContext()
  const buffer = load(name)
  return ctx && ctx.state === 'running' && buffer && volume > 0 ? { ctx, buffer } : null
}

function source(ctx: AudioContext, buffer: AudioBuffer, gain: number): { src: AudioBufferSourceNode; level: GainNode } {
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const level = ctx.createGain()
  level.gain.value = Math.min(1, gain)
  src.connect(level).connect(ctx.destination)
  return { src, level }
}

/** A short fade, so that cutting a sound off does not click. */
function fadeOut(ctx: AudioContext, s: { src: AudioBufferSourceNode; level: GainNode }, fade = 0.08): void {
  s.level.gain.setTargetAtTime(0, ctx.currentTime, fade / 3)
  s.src.stop(ctx.currentTime + fade)
}

export function playLaunch(volume: number): boolean {
  const r = ready('launch', volume)
  if (!r) return false
  source(r.ctx, r.buffer, volume).src.start()
  return true
}

let lastExplosion = -Infinity

/** A missile hit (on you or by you), an aircraft destroyed or the dogfight lost. Those often happen together: one blast for them. */
export function playExplosion(volume: number): boolean {
  const r = ready('explosion', volume)
  if (!r) return false
  if (r.ctx.currentTime - lastExplosion < 2.5) return true
  lastExplosion = r.ctx.currentTime
  const src = r.ctx.createBufferSource()
  src.buffer = r.buffer
  blastChain(r.ctx, src, r.ctx.destination, Math.min(1, volume), r.ctx.currentTime)
  src.start()
  src.stop(r.ctx.currentTime + EXPLOSION_S)
  return true
}

/**
 * The explosion recording is nearly all deep bass, which small speakers cannot play. So besides the recording itself, a driven copy of it
 * is mixed in: the overdrive makes overtones of that bass higher up, where it is heard. A limiter keeps the sum from clipping.
 */
export function blastChain(ctx: BaseAudioContext, src: AudioNode, out: AudioNode, volume: number, at: number): void {
  const level = ctx.createGain()
  level.gain.setValueAtTime(volume, at)
  level.gain.setValueAtTime(volume, at + EXPLOSION_S - 0.4)
  level.gain.linearRampToValueAtTime(0, at + EXPLOSION_S)
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -6
  limiter.ratio.value = 12
  limiter.attack.value = 0.003
  const drive = ctx.createWaveShaper()
  drive.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * 9))
  const audible = ctx.createBiquadFilter()
  audible.type = 'highpass'
  audible.frequency.value = 180
  const boost = ctx.createGain()
  boost.gain.value = 0.9
  src.connect(limiter)
  src.connect(drive).connect(audible).connect(boost).connect(limiter)
  limiter.connect(level).connect(out)
}

interface Held {
  s: { src: AudioBufferSourceNode; level: GainNode }
  timer: ReturnType<typeof setTimeout>
}
const held = new Map<SampleName, Held>()

/** A sound that goes on for as long as it keeps being asked for (every burst, every hit), and stops `holdMs` after the last time. */
function hold(name: SampleName, part: { start: number; from: number; to: number }, volume: number, holdMs: number): boolean {
  const r = ready(name, volume)
  if (!r) return false
  let h = held.get(name)
  if (h) clearTimeout(h.timer)
  const s = h?.s ?? source(r.ctx, r.buffer, volume)
  if (!h) {
    s.src.loop = true
    s.src.loopStart = part.from
    s.src.loopEnd = part.to
    s.src.start(0, part.start)
  }
  const timer = setTimeout(() => {
    held.delete(name)
    fadeOut(r.ctx, s)
  }, holdMs)
  held.set(name, (h = { s, timer }))
  return true
}

/** Guns fire a burst every 95 ms while the key is held. */
export const playGunfire = (volume: number): boolean => hold('gun', GUN_LOOP, volume, 160)
export const playImpacts = (volume: number): boolean => hold('impacts', IMPACT_LOOP, volume, 350)

/** A stretch of a recording, over and over, until the returned function is called. */
function repeat(name: SampleName, part: { from: number; to: number }, volume: number): (() => void) | null {
  const r = ready(name, volume)
  if (!r) return null
  const s = source(r.ctx, r.buffer, volume * TONE_LEVEL)
  s.src.loop = true
  s.src.loopStart = part.from
  s.src.loopEnd = part.to
  s.src.start(0, part.from)
  return () => fadeOut(r.ctx, s)
}

/** The enemy has a lock on you: 0:00 to 0:03. */
export const startLockAlarm = (volume: number) => repeat('lock', LOCK_LOOP, volume)
/** Your own seeker is closing on an enemy: 0:00 to 0:02. Once it has the lock: 0:04 to 0:07, until the lock is let go. */
export const startLockingTone = (volume: number) => repeat('locking', LOCKING_LOOP, volume)
export const startLockedTone = (volume: number) => repeat('locking', LOCKED_LOOP, volume)
/** The enemy's seeker is closing on you (not yet locked): 0:09 to 0:13 of the same recording. */
export const startEnemyLockingTone = (volume: number) => repeat('locking', ENEMY_LOCKING_LOOP, volume)

/** A missile is on its way: the whole warning, then its beeping stretch repeats, until the returned function is called. */
export function startInboundAlarm(volume: number): (() => void) | null {
  const r = ready('inbound', volume)
  if (!r) return null
  const t = r.ctx.currentTime
  const first = source(r.ctx, r.buffer, volume)
  first.src.start(t)
  const beep = source(r.ctx, r.buffer, volume)
  beep.src.loop = true
  beep.src.loopStart = INBOUND_LOOP.from
  beep.src.loopEnd = INBOUND_LOOP.to
  beep.src.start(t + r.buffer.duration, INBOUND_LOOP.from)
  return () => {
    fadeOut(r.ctx, first)
    fadeOut(r.ctx, beep)
  }
}
