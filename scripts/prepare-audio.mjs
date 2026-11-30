// Cuts the downloaded Freesound recordings (assets-src/audio) into the game's sound set in public/audio:
//   jet-power.wav        the engine running steadily, a seamless loop (pitched and levelled by the game from idle to full power)
//   engine-spooldown.wav the engine winding down: played once when the throttle is cut (a slice of it, by how far) or the engine is shut down
//                        (full power at 0.5 s into the clip, idle at 5.2 s; see soundModel.ts)
//   jet-roar.wav         a cabin roar at take-off power, a seamless loop  (plane-takeoff by xserra, CC BY 4.0)
//   touchdown-roar.wav   touchdown and reverse-thrust roar, one shot      (Landing ATR 72 by pmedig, CC BY 4.0)
// Each is mixed to mono, resampled to 32 kHz, faded or cross-faded, normalised and written as 16-bit WAV (a few MB in total, from 30 MB).
// Run: node scripts/prepare-audio.mjs
import fs from 'node:fs'

const SRC = 'assets-src/audio/'
const OUT = 'public/audio/'
const RATE = 32000

function readWav(file) {
  const b = fs.readFileSync(file)
  let p = 12
  let fmt = null
  while (p < b.length - 8) {
    const id = b.toString('ascii', p, p + 4)
    const size = b.readUInt32LE(p + 4)
    if (id === 'fmt ') fmt = { ch: b.readUInt16LE(p + 10), rate: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) }
    if (id === 'data') {
      const n = Math.floor(Math.min(size, b.length - p - 8) / (fmt.bits / 8) / fmt.ch)
      const mono = new Float32Array(n)
      for (let i = 0; i < n; i++) {
        let s = 0
        for (let c = 0; c < fmt.ch; c++) s += b.readInt16LE(p + 8 + (i * fmt.ch + c) * 2) / 32768
        mono[i] = s / fmt.ch
      }
      return { mono, rate: fmt.rate }
    }
    p += 8 + size + (size & 1)
  }
  throw new Error('no data in ' + file)
}

/** Resample with a windowed-sinc low-pass (enough for engine noise). */
function resample(x, from, to) {
  const ratio = from / to
  const n = Math.floor(x.length / ratio)
  const out = new Float32Array(n)
  const cutoff = Math.min(1, to / from) * 0.92
  const taps = 16
  for (let i = 0; i < n; i++) {
    const c = i * ratio
    const i0 = Math.floor(c)
    let sum = 0
    let norm = 0
    for (let k = -taps; k <= taps; k++) {
      const j = i0 + k
      if (j < 0 || j >= x.length) continue
      const d = (j - c) * cutoff
      const sinc = d === 0 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d)
      const w = 0.5 + 0.5 * Math.cos((Math.PI * (j - c)) / (taps + 1))
      const v = sinc * w
      sum += x[j] * v
      norm += v
    }
    out[i] = sum / (norm || 1)
  }
  return out
}

const slice = (x, from, to) => x.slice(Math.floor(from * RATE), Math.floor(to * RATE))

/** A seamless loop: the last `xf` seconds are blended (equal power) into the first, and dropped. */
function loopify(x, xf) {
  const n = Math.floor(xf * RATE)
  const len = x.length - n
  const out = x.slice(0, len)
  for (let i = 0; i < n; i++) {
    const t = i / n
    out[i] = x[i] * Math.sin((t * Math.PI) / 2) + x[len + i] * Math.cos((t * Math.PI) / 2)
  }
  return out
}

function fade(x, inS, outS) {
  const a = Math.floor(inS * RATE)
  const b = Math.floor(outS * RATE)
  for (let i = 0; i < a; i++) x[i] *= i / a
  for (let i = 0; i < b; i++) x[x.length - 1 - i] *= i / b
  return x
}

function normalise(x, peakDb = -1.5) {
  let peak = 0
  for (const v of x) peak = Math.max(peak, Math.abs(v))
  const k = Math.pow(10, peakDb / 20) / (peak || 1)
  for (let i = 0; i < x.length; i++) x[i] *= k
  return x
}

function writeWav(name, x) {
  const b = Buffer.alloc(44 + x.length * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + x.length * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(RATE, 24)
  b.writeUInt32LE(RATE * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(x.length * 2, 40)
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2)
  fs.writeFileSync(OUT + name, b)
  console.log(name.padEnd(22), (x.length / RATE).toFixed(1).padStart(5), 's', (b.length / 1024).toFixed(0).padStart(5), 'kB')
}

const engines = resample(readWav(SRC + '152540__minian89__two_jet_engines.wav').mono, 44100, RATE)
const takeoff = resample(readWav(SRC + '54955__xserra__plane-takeoff.wav').mono, 44100, RATE)
const landing = resample(readWav(SRC + '166417__pmedig__landing_atr_72_1.wav').mono, 44100, RATE)

fs.mkdirSync(OUT, { recursive: true })
// Seconds are into each file; chosen from its loudness over time (idle tail, steady full power, spool-down, steady take-off roar, touchdown).
writeWav('jet-power.wav', normalise(loopify(slice(engines, 18, 42), 2.0)))
writeWav('engine-spooldown.wav', normalise(fade(slice(engines, 66.5, 74.5), 0.05, 1.2)))
writeWav('jet-roar.wav', normalise(loopify(slice(takeoff, 34, 47), 2.0)))
writeWav('touchdown-roar.wav', normalise(fade(slice(landing, 4.2, 11.0), 0.02, 1.8)))
