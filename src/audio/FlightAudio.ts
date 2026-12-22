/**
 * Procedural flight sounds (no audio files): engine/propeller drone, wind,
 * tyre rumble, stall horn, plus one-shots for throttle detents, flaps,
 * touchdown, ring passes and crashes. Driven once per frame by update().
 */

import { fxBus } from '../state/fxBus'
import { getAudioContext } from './context'
import { SoundEventDetector, groundGain, sampleLevels, soundLevels, spooldownSlice, type AudioFrame, type SoundEvent } from './soundModel'

interface Loop {
  src: AudioBufferSourceNode
  gain: GainNode
  /** Present on the engine loop: dulls it at low power. */
  filter: BiquadFilterNode | null
}

interface Graph {
  ctx: AudioContext
  master: GainNode
  noise: AudioBuffer
  engineOscs: OscillatorNode[]
  engineFilter: BiquadFilterNode
  engineGain: GainNode
  windFilter: BiquadFilterNode
  windGain: GainNode
  rollGain: GainNode
  hornGain: GainNode
  whineOsc: OscillatorNode
  whineGain: GainNode
  roarGain: GainNode
  afterburnerGain: GainNode
  rainGain: GainNode
  /** Recorded engine loops (public/audio): null until loaded, and they stay null if the files are absent (the synthesised sound is used). */
  power: Loop | null
  roar: Loop | null
  /** The engine on the ground (standing and taxiing), a loop. */
  ground: Loop | null
  /** Recorded one-shots. */
  spooldown: AudioBuffer | null
  touchdown: AudioBuffer | null
  start: AudioBuffer | null
  startFighter: AudioBuffer | null
  gear: AudioBuffer | null
  down: AudioBuffer | null
  landing: AudioBuffer | null
  sources: AudioScheduledSourceNode[]
}

const SMOOTH = 0.06

function makeNoise(ctx: AudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let seed = 12345
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    data[i] = (seed / 0x7fffffff) * 2 - 1
  }
  return buffer
}

function loopNoise(ctx: AudioContext, noise: AudioBuffer, sources: AudioScheduledSourceNode[], dest: AudioNode): void {
  const src = ctx.createBufferSource()
  src.buffer = noise
  src.loop = true
  src.connect(dest)
  src.start()
  sources.push(src)
}

function build(ctx: AudioContext): Graph {
  const master = ctx.createGain()
  master.gain.value = 0
  master.connect(ctx.destination)
  const sources: AudioScheduledSourceNode[] = []
  const noise = makeNoise(ctx)

  // Engine: sawtooth fundamental, detuned square octave, sine sub, low-passed.
  const engineFilter = ctx.createBiquadFilter()
  engineFilter.type = 'lowpass'
  const engineGain = ctx.createGain()
  engineGain.gain.value = 0
  engineFilter.connect(engineGain).connect(master)
  const engineOscs = (['sawtooth', 'square', 'sine'] as const).map((type, i) => {
    const osc = ctx.createOscillator()
    osc.type = type
    const mix = ctx.createGain()
    mix.gain.value = [0.6, 0.25, 0.5][i]
    osc.connect(mix).connect(engineFilter)
    osc.start()
    sources.push(osc)
    return osc
  })

  // Wind: band-passed noise that opens up with airspeed.
  const windFilter = ctx.createBiquadFilter()
  windFilter.type = 'bandpass'
  windFilter.Q.value = 0.7
  const windGain = ctx.createGain()
  windGain.gain.value = 0
  windFilter.connect(windGain).connect(master)
  loopNoise(ctx, noise, sources, windFilter)

  // Tyre rumble on the ground.
  const rollFilter = ctx.createBiquadFilter()
  rollFilter.type = 'lowpass'
  rollFilter.frequency.value = 180
  const rollGain = ctx.createGain()
  rollGain.gain.value = 0
  rollFilter.connect(rollGain).connect(master)
  loopNoise(ctx, noise, sources, rollFilter)

  // Stall horn: a steady reedy tone, gated.
  const horn = ctx.createOscillator()
  horn.type = 'square'
  horn.frequency.value = 420
  const hornGain = ctx.createGain()
  hornGain.gain.value = 0
  horn.connect(hornGain).connect(master)
  horn.start()
  sources.push(horn)

  // Jets: a band-passed turbine whine, a broadband exhaust roar and an afterburner rumble.
  const whineOsc = ctx.createOscillator()
  whineOsc.type = 'sawtooth'
  const whineFilter = ctx.createBiquadFilter()
  whineFilter.type = 'bandpass'
  whineFilter.Q.value = 4
  const whineGain = ctx.createGain()
  whineGain.gain.value = 0
  whineOsc.connect(whineFilter).connect(whineGain).connect(master)
  whineOsc.start()
  sources.push(whineOsc)
  const roarFilter = ctx.createBiquadFilter()
  roarFilter.type = 'lowpass'
  roarFilter.frequency.value = 700
  const roarGain = ctx.createGain()
  roarGain.gain.value = 0
  roarFilter.connect(roarGain).connect(master)
  loopNoise(ctx, noise, sources, roarFilter)
  const abFilter = ctx.createBiquadFilter()
  abFilter.type = 'lowpass'
  abFilter.frequency.value = 140
  const afterburnerGain = ctx.createGain()
  afterburnerGain.gain.value = 0
  abFilter.connect(afterburnerGain).connect(master)
  loopNoise(ctx, noise, sources, abFilter)

  // Rain: a steady bright hiss, a little louder with speed (it hits the canopy harder).
  const rainFilter = ctx.createBiquadFilter()
  rainFilter.type = 'bandpass'
  rainFilter.frequency.value = 5200
  rainFilter.Q.value = 0.5
  const rainGain = ctx.createGain()
  rainGain.gain.value = 0
  rainFilter.connect(rainGain).connect(master)
  loopNoise(ctx, noise, sources, rainFilter)

  return {
    ctx,
    noise,
    sources,
    master,
    engineOscs,
    engineFilter,
    engineGain,
    windFilter,
    windGain,
    rollGain,
    hornGain,
    whineOsc,
    whineGain,
    roarGain,
    afterburnerGain,
    rainGain,
    power: null,
    roar: null,
    ground: null,
    spooldown: null,
    touchdown: null,
    start: null,
    startFighter: null,
    gear: null,
    down: null,
    landing: null,
  }
}

/** Recorded audio files, if the game has them: tried in this order, the first that exists and decodes is used. */
const FORMATS = ['wav', 'mp3', 'ogg']

async function loadBuffer(ctx: AudioContext, name: string): Promise<AudioBuffer | null> {
  for (const ext of FORMATS) {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}audio/${name}.${ext}`)
      // A missing file on a single-page host comes back as the page itself: only accept real audio.
      if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('audio')) continue
      return await ctx.decodeAudioData(await res.arrayBuffer())
    } catch {
      // not there, or not decodable: try the next one
    }
  }
  return null
}

function startLoop(g: Graph, buffer: AudioBuffer, filtered = false, from = 0, to = buffer.duration): Loop {
  const src = g.ctx.createBufferSource()
  src.buffer = buffer
  src.loop = true
  src.loopStart = from
  src.loopEnd = to
  const gain = g.ctx.createGain()
  gain.gain.value = 0
  let filter: BiquadFilterNode | null = null
  if (filtered) {
    filter = g.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 600
    src.connect(filter).connect(gain).connect(g.master)
  } else src.connect(gain).connect(g.master)
  src.start(0, from + Math.random() * (to - from))
  g.sources.push(src)
  return { src, gain, filter }
}

/** Start loading every recording; each one is used as soon as it arrives. */
/**
 * The recordings (public/audio) and the parts of them that are used. Each recording has a stretch that is cut away: the engine starts end in a long
 * spin-down that sounds like a shutdown rather than an engine that stays on, and the taxi recording has a break at 1:29.
 */
const SAMPLE = {
  /** The jet in the air: a steady loop of the engine, pitched and levelled by fan speed. */
  air: 'freesound_community-jet-engine-6753',
  /** On the ground, standing, taxiing and waiting to take off: the loop stops before the break at 1:29. */
  ground: 'freesound_community-plane-taxing-59330',
  groundLoop: [2, 88],
  /** The airliner's engine start: its spin-down (the last 25 s of the file) is cut. */
  start: 'derrickmckinnon-jet-engine-starting-303626',
  startPlay: [0, 44],
  /** The fighter's start has a sound of its own; its last seconds (the engine winding down) are cut. */
  startFighter: 'freesound_community-f16-fighter-jet-start-upaif-14690',
  startFighterPlay: [0, 40],
  gear: 'arunangshubanerjee-cockpit-sound-of-landing-gear-deployment-aviation-audio-328162',
  gearPlay: [1.5, 11.5],
  down: 'freesound_community-jet-engine-powering-down-101014',
  landing: 'freesound_community-plane-landing-23118',
  landingPlay: [14, 24],
} as const

function loadSamples(g: Graph): void {
  void loadBuffer(g.ctx, SAMPLE.air)
    .then((b) => b ?? loadBuffer(g.ctx, 'jet-power'))
    .then((b) => b && (g.power = startLoop(g, b, true, 0.3, b.duration - 0.3)))
  void loadBuffer(g.ctx, SAMPLE.ground).then((b) => b && (g.ground = startLoop(g, b, false, SAMPLE.groundLoop[0], Math.min(b.duration, SAMPLE.groundLoop[1]))))
  void loadBuffer(g.ctx, SAMPLE.start).then((b) => (g.start = b))
  void loadBuffer(g.ctx, SAMPLE.startFighter).then((b) => (g.startFighter = b))
  void loadBuffer(g.ctx, SAMPLE.gear).then((b) => (g.gear = b))
  void loadBuffer(g.ctx, SAMPLE.down).then((b) => (g.down = b))
  void loadBuffer(g.ctx, SAMPLE.landing).then((b) => (g.landing = b))
  void loadBuffer(g.ctx, 'jet-roar').then((b) => b && (g.roar = startLoop(g, b)))
  void loadBuffer(g.ctx, 'engine-spooldown').then((b) => (g.spooldown = b))
  void loadBuffer(g.ctx, 'touchdown-roar').then((b) => (g.touchdown = b))
}

/** Play part of a recorded one-shot once, from `offset` for `duration` seconds, with short fades so the cut is clean. */
function playSlice(g: Graph, buffer: AudioBuffer, offset: number, duration: number, gain: number, fadeOut = 0.5): void {
  const t = g.ctx.currentTime
  const len = Math.min(duration, buffer.duration - offset)
  if (len <= 0.05) return
  const src = g.ctx.createBufferSource()
  src.buffer = buffer
  const env = g.ctx.createGain()
  env.gain.setValueAtTime(0.0001, t)
  env.gain.linearRampToValueAtTime(gain, t + 0.12)
  env.gain.setValueAtTime(gain, t + Math.max(0.12, len - fadeOut))
  env.gain.linearRampToValueAtTime(0.0001, t + len)
  src.connect(env).connect(g.master)
  src.start(t, offset, len)
}

/** Play a recorded one-shot at a level, optionally pitched. */
function playBuffer(g: Graph, buffer: AudioBuffer, gain: number, rate = 1): void {
  const src = g.ctx.createBufferSource()
  src.buffer = buffer
  src.playbackRate.value = rate
  const env = g.ctx.createGain()
  env.gain.value = gain
  src.connect(env).connect(g.master)
  src.start()
}

/** Short decaying burst of filtered noise. */
function noiseBurst(g: Graph, type: BiquadFilterType, freq: number, gain: number, duration: number): void {
  const t = g.ctx.currentTime
  const src = g.ctx.createBufferSource()
  src.buffer = g.noise
  const filter = g.ctx.createBiquadFilter()
  filter.type = type
  filter.frequency.value = freq
  const env = g.ctx.createGain()
  env.gain.setValueAtTime(gain, t)
  env.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  src.connect(filter).connect(env).connect(g.master)
  src.start(t, Math.random() * 1.5, duration)
}

/** A clap of thunder: a long low rumble that swells and rolls away, a sharp crack in front of it when it is near. */
function thunder(g: Graph, power: number): void {
  const t = g.ctx.currentTime
  const dur = 2.5 + 4 * power
  const src = g.ctx.createBufferSource()
  src.buffer = g.noise
  src.loop = true
  const low = g.ctx.createBiquadFilter()
  low.type = 'lowpass'
  low.frequency.setValueAtTime(420 + 500 * power, t)
  low.frequency.exponentialRampToValueAtTime(90, t + dur)
  const env = g.ctx.createGain()
  const peak = 0.25 + 0.75 * power
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(peak, t + 0.15 + 0.5 * (1 - power))
  // A rolling second swell.
  env.gain.exponentialRampToValueAtTime(peak * 0.45, t + dur * 0.45)
  env.gain.exponentialRampToValueAtTime(peak * 0.7, t + dur * 0.6)
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(low).connect(env).connect(g.master)
  src.start(t, Math.random() * 1.5)
  src.stop(t + dur + 0.1)
  if (power > 0.55) noiseBurst(g, 'bandpass', 1400, 0.5 * power, 0.25)
}

/** Pitched tone with an exponential decay, optionally sliding in pitch. */
function tone(g: Graph, type: OscillatorType, from: number, to: number, gain: number, duration: number, delay = 0): void {
  const t = g.ctx.currentTime + delay
  const osc = g.ctx.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(from, t)
  osc.frequency.exponentialRampToValueAtTime(to, t + duration)
  const env = g.ctx.createGain()
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(gain, t + 0.01)
  env.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  osc.connect(env).connect(g.master)
  osc.start(t)
  osc.stop(t + duration + 0.05)
}

function play(g: Graph, e: SoundEvent): void {
  switch (e.type) {
    case 'throttle':
      noiseBurst(g, 'bandpass', 2600, 0.15, 0.04)
      break
    case 'flaps':
      // Electric flap motor whine.
      tone(g, 'sawtooth', 160, 210, 0.06, 1.2)
      break
    case 'throttleCut': {
      // The recorded wind-down, once, the part of it that matches how far the throttle came back.
      const slice = g.spooldown ? spooldownSlice(e.from, e.to) : null
      if (g.spooldown && slice) playSlice(g, g.spooldown, slice.offset, slice.duration, slice.gain)
      break
    }
    case 'engineStop':
      // Shut down on the ground: the engine powers down (the recording of that, when there is one).
      if (g.down) playBuffer(g, g.down, 0.8)
      else if (g.spooldown) playBuffer(g, g.spooldown, 0.7)
      break
    case 'engineStart': {
      const buf = e.fighter ? g.startFighter ?? g.start : g.start
      const [from, to] = e.fighter && g.startFighter ? SAMPLE.startFighterPlay : SAMPLE.startPlay
      if (buf) playSlice(g, buf, from, to - from, 0.85, 3)
      break
    }
    case 'gear':
      if (g.gear) playSlice(g, g.gear, SAMPLE.gearPlay[0], SAMPLE.gearPlay[1], 0.6, 1.2)
      break
    case 'touchdown': {
      const firm = Math.min(1, e.sink / 3)
      // The recorded touchdown: the thump and the roar of the roll-out, louder for a firmer landing at speed.
      if (g.touchdown && e.groundSpeed > 20) playBuffer(g, g.touchdown, Math.min(0.9, 0.3 + 0.3 * firm + e.groundSpeed / 250), 0.9 + Math.min(0.25, e.groundSpeed / 400))
      // The landing recording: the roar of the roll-out after the thump.
      if (g.landing && e.groundSpeed > 25) playSlice(g, g.landing, SAMPLE.landingPlay[0], SAMPLE.landingPlay[1], Math.min(0.8, 0.3 + e.groundSpeed / 220), 3)
      tone(g, 'sine', 90, 40, 0.25 + 0.5 * firm, 0.3)
      if (e.groundSpeed > 15) noiseBurst(g, 'bandpass', 1800, 0.12 + 0.2 * firm, 0.35)
      break
    }
    case 'step':
      // Lesson step done: a soft rising two-note chime.
      tone(g, 'triangle', 660, 660, 0.12, 0.18)
      tone(g, 'triangle', 990, 990, 0.12, 0.3, 0.1)
      break
    case 'apOff':
      // Autopilot disconnect: a short descending three-note warning.
      tone(g, 'square', 1175, 1175, 0.07, 0.14)
      tone(g, 'square', 988, 988, 0.07, 0.14, 0.15)
      tone(g, 'square', 784, 784, 0.07, 0.22, 0.3)
      break
    case 'ring':
      tone(g, 'sine', 880, 880, 0.2, 0.25)
      tone(g, 'sine', 1320, 1320, 0.2, 0.4, 0.12)
      break
    case 'crash':
      noiseBurst(g, 'lowpass', 900, 0.9, 1.6)
      tone(g, 'sine', 70, 25, 0.8, 0.9)
      break
  }
}

export class FlightAudio {
  private graph: Graph | null = null
  private volume = 0.6
  private readonly detector = new SoundEventDetector()

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume))
  }

  update(frame: AudioFrame, dt: number): void {
    const events = this.detector.detect(frame, dt)
    const ctx = getAudioContext()
    if (!ctx || ctx.state !== 'running') return
    if (!this.graph) {
      this.graph = build(ctx)
      loadSamples(this.graph)
    }
    const g = this.graph
    const t = ctx.currentTime
    const lv = soundLevels(frame)

    g.master.gain.setTargetAtTime(frame.frozen ? 0 : this.volume, t, 0.08)
    g.engineOscs[0].frequency.setTargetAtTime(lv.engineFreq, t, SMOOTH)
    g.engineOscs[1].frequency.setTargetAtTime(lv.engineFreq * 2.01, t, SMOOTH)
    g.engineOscs[2].frequency.setTargetAtTime(lv.engineFreq / 2, t, SMOOTH)
    g.engineFilter.frequency.setTargetAtTime(lv.engineCutoff, t, SMOOTH)
    g.engineGain.gain.setTargetAtTime(lv.engineGain, t, SMOOTH)
    g.windFilter.frequency.setTargetAtTime(lv.windFreq, t, SMOOTH)
    g.windGain.gain.setTargetAtTime(lv.windGain, t, 0.15)
    g.rollGain.gain.setTargetAtTime(lv.rollGain, t, SMOOTH)
    g.hornGain.gain.setTargetAtTime(lv.hornOn ? 0.06 : 0, t, 0.02)
    g.whineOsc.frequency.setTargetAtTime(lv.whineFreq, t, 0.15)
    // With the recorded engine loaded, the synthesised jet steps back (a trace of the whine stays); the piston trainer keeps its own.
    const recorded = g.power !== null
    const sm = sampleLevels(frame)
    const live = frame.frozen ? 0 : 1
    if (g.ground) g.ground.gain.gain.setTargetAtTime(groundGain(frame) * live, t, 0.5)
    if (g.power) {
      // On the ground the ground recording carries the engine; the airborne loop joins as the aircraft speeds up and takes over in the air.
      const airMix = frame.onGround && g.ground ? 0.2 + 0.8 * Math.min(1, Math.max(frame.airspeed, frame.groundSpeed) / 70) : 1
      g.power.src.playbackRate.setTargetAtTime(sm.powerRate, t, 0.2)
      g.power.gain.gain.setTargetAtTime(sm.powerGain * airMix * live, t, 0.25)
      g.power.filter?.frequency.setTargetAtTime(sm.powerCutoff, t, 0.25)
    }
    if (g.roar) {
      g.roar.src.playbackRate.setTargetAtTime(sm.roarRate, t, 0.3)
      g.roar.gain.gain.setTargetAtTime(sm.roarGain * live, t, sm.roarGain > 0 ? 0.12 : 0.5)
    }
    g.whineGain.gain.setTargetAtTime(lv.whineGain * (recorded ? 0.3 : 1), t, 0.15)
    g.roarGain.gain.setTargetAtTime(lv.roarGain * (recorded ? 0.15 : 1), t, 0.2)
    // The afterburner lights with a thump and fades out slowly.
    g.afterburnerGain.gain.setTargetAtTime(lv.afterburnerGain * (g.roar ? 0.25 : 1), t, lv.afterburnerGain > 0 ? 0.08 : 0.4)

    // Rain, and the thunder that is due (the strike was seen a few seconds ago; sound takes its time).
    g.rainGain.gain.setTargetAtTime(frame.frozen ? 0 : fxBus.rain * (0.06 + 0.1 * Math.min(1, frame.airspeed / 120)), t, 0.4)
    if (fxBus.thunder.length > 0) {
      const now = performance.now()
      for (let i = fxBus.thunder.length - 1; i >= 0; i--) {
        if (fxBus.thunder[i].due <= now) {
          if (!frame.frozen) thunder(g, fxBus.thunder[i].power)
          fxBus.thunder.splice(i, 1)
        }
      }
    }

    if (!frame.frozen) for (const e of events) play(g, e)
  }

  dispose(): void {
    const g = this.graph
    this.graph = null
    if (!g) return
    for (const src of g.sources) {
      try {
        src.stop()
      } catch {
        // already stopped
      }
    }
    g.master.disconnect()
  }
}
