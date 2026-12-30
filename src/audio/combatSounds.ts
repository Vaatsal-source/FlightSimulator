/**
 * Short synthesised sounds for the dogfight: a tick when your shots land, a heavy thump when you are hit, missile and flare whooshes,
 * explosions and a warning tone. Made from oscillators and noise on the shared AudioContext, so there are no files to load. Silent
 * until the browser has allowed audio (after the first key or click).
 */

import type { CombatKind } from '../state/combatFx'
import { getAudioContext } from './context'
import { playExplosion, playGunfire, playImpacts, playLaunch } from './weaponSounds'

let noise: AudioBuffer | null = null

function noiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noise && noise.sampleRate === ctx.sampleRate) return noise
  const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  noise = b
  return b
}

/** A burst of filtered noise that fades out. */
function burst(ctx: AudioContext, out: AudioNode, t: number, dur: number, gain: number, f0: number, f1: number, type: BiquadFilterType = 'lowpass'): void {
  const src = ctx.createBufferSource()
  src.buffer = noiseBuffer(ctx)
  src.loop = true
  const filter = ctx.createBiquadFilter()
  filter.type = type
  filter.frequency.setValueAtTime(f0, t)
  filter.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(gain, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + dur)
  src.connect(filter).connect(g).connect(out)
  src.start(t)
  src.stop(t + dur + 0.05)
}

/** A tone that glides from one pitch to another and fades out. */
function tone(ctx: AudioContext, out: AudioNode, t: number, dur: number, gain: number, f0: number, f1: number, type: OscillatorType = 'sine'): void {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(f0, t)
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(gain, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + dur)
  o.connect(g).connect(out)
  o.start(t)
  o.stop(t + dur + 0.05)
}

/** Filtered wind rises on approach, then drops in pitch as the plane recedes. */
export function playFlyby(volume: number, pan: number): void {
  const ctx = getAudioContext()
  if (!ctx || ctx.state !== 'running' || volume <= 0) return
  const t = ctx.currentTime
  const gain = ctx.createGain()
  const stereo = ctx.createStereoPanner()
  stereo.pan.setValueAtTime(pan * 0.25, t)
  stereo.pan.linearRampToValueAtTime(pan * 0.92, t + 0.21)
  stereo.pan.linearRampToValueAtTime(pan * 0.35, t + 0.8)
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(volume * 0.48, t + 0.19)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.95)
  gain.connect(stereo).connect(ctx.destination)
  burst(ctx, gain, t, 2.2, 1, 3800, 120, 'bandpass')
  tone(ctx, gain, t, 1.3, 0.36, 240, 42)
}

/** The sonic boom as an aircraft passes Mach 1: a deep thump with a sharp crack on top and a rolling rumble after it. */
export function playSonicBoom(volume: number): void {
  const ctx = getAudioContext()
  if (!ctx || ctx.state !== 'running' || volume <= 0) return
  const master = ctx.createGain()
  master.gain.value = Math.min(1, volume) * 0.9
  master.connect(ctx.destination)
  const t = ctx.currentTime
  tone(ctx, master, t, 0.9, 0.9, 85, 30, 'sine')
  burst(ctx, master, t, 0.12, 1.0, 5000, 600, 'highpass')
  burst(ctx, master, t + 0.05, 1.6, 0.7, 900, 60)
}

/** When your last flare was heard: a held key streams a dozen a second, and each one is a short pop, not a pile of overlapping hisses. */
let lastFlareSound = 0

/** Play the sound for a dogfight event. `volume` is the player's master volume (0..1). */
export function playCombatSound(kind: CombatKind, volume: number): void {
  const ctx = getAudioContext()
  if (!ctx || ctx.state !== 'running' || volume <= 0) return
  // The recordings, where there is one; the synthesised sound below stands in until it has loaded.
  if ((kind === 'launchMine' || kind === 'launchEnemy') && playLaunch(kind === 'launchMine' ? volume : volume * 0.55)) return
  if (kind === 'gunFire' && playGunfire(volume)) return
  if (kind === 'hitMe' && playImpacts(volume)) return
  if ((kind === 'missileHitMe' || kind === 'explosionMe' || kind === 'missileHitEnemy' || kind === 'explosionEnemy') && playExplosion(volume)) return
  if (kind === 'flareMine') {
    const t = performance.now()
    if (t - lastFlareSound < 55) return
    lastFlareSound = t
  }
  const master = ctx.createGain()
  master.gain.value = Math.min(1, volume)
  master.connect(ctx.destination)
  const t = ctx.currentTime
  switch (kind) {
    case 'hitEnemy':
      // A bright metallic tick: your shots landed.
      tone(ctx, master, t, 0.09, 0.35, 1800, 1200, 'square')
      burst(ctx, master, t, 0.06, 0.2, 6000, 3000, 'highpass')
      break
    case 'missileHitEnemy':
      tone(ctx, master, t, 0.25, 0.4, 900, 300, 'triangle')
      burst(ctx, master, t, 0.35, 0.5, 3000, 200)
      break
    case 'hitMe':
      // Rounds hammering your airframe: a low thump and a rattle.
      tone(ctx, master, t, 0.18, 0.7, 120, 50, 'sine')
      burst(ctx, master, t, 0.22, 0.55, 2500, 300)
      break
    case 'missileHitMe':
      tone(ctx, master, t, 0.5, 0.8, 90, 35, 'sine')
      burst(ctx, master, t, 0.7, 0.8, 2000, 120)
      break
    case 'launchMine':
    case 'launchEnemy':
      burst(ctx, master, t, 0.9, kind === 'launchMine' ? 0.5 : 0.3, 400, 3000, 'bandpass')
      tone(ctx, master, t, 0.5, 0.2, 200, 700, 'sawtooth')
      break
    case 'flareMine':
      // A pop as the cartridge fires, then a short fizz as it ignites.
      tone(ctx, master, t, 0.05, 0.3, 700, 160, 'triangle')
      burst(ctx, master, t, 0.28, 0.3, 7000, 2500, 'highpass')
      break
    case 'flareEnemy':
      burst(ctx, master, t, 0.5, 0.2, 6000, 2500, 'highpass')
      break
    case 'explosionEnemy':
    case 'explosionMe':
      burst(ctx, master, t, 1.8, 0.9, 1800, 60)
      tone(ctx, master, t, 1.2, 0.8, 70, 28, 'sine')
      break
    case 'ejected':
      burst(ctx, master, t, 0.4, 0.6, 3000, 600, 'bandpass')
      tone(ctx, master, t, 0.3, 0.3, 300, 900, 'sawtooth')
      break
    case 'warning':
      // One beep of the missile alarm (LockWarning repeats it, four a second, for as long as the missile is on its trail): short, high, loud.
      tone(ctx, master, t, 0.11, 0.6, 1500, 1500, 'square')
      break
    case 'lockTone':
      // A lower two-note warble than the missile warning, so the two are told apart by ear.
      tone(ctx, master, t, 0.09, 0.22, 700, 700, 'square')
      tone(ctx, master, t + 0.11, 0.09, 0.22, 900, 900, 'square')
      break
    case 'gunFire':
      // A short cannon burst.
      burst(ctx, master, t, 0.12, 0.7, 2600, 300)
      tone(ctx, master, t, 0.1, 0.45, 180, 70, 'sawtooth')
      tone(ctx, master, t, 0.04, 0.3, 900, 400, 'square')
      break
    case 'noLock':
      tone(ctx, master, t, 0.12, 0.2, 400, 300, 'square')
      break
  }
}
