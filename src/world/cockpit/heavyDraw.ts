/**
 * Live displays drawn over the heavy transports' cockpit model: its primary flight display and the standby attitude indicator. The
 * layout, colours and type follow the model's own painted panel, so the live picture reads as the same instrument (the ADI ball and tapes
 * move; the frame, bezel and every other gauge stay the model's own art).
 */

import type { PanelState } from './canvasKit'

type Ctx = CanvasRenderingContext2D

const KT = 1.943844
const FT = 3.28084
/** Painted-panel colours (sampled from the model). */
const NAVY = '#01020e'
const SKY = '#5a8fb8'
const GROUND = '#55391f'
const WHITE = '#e8ecef'
const GREEN = '#35d234'
const AMBER = '#e8b73a'
const ORANGE = '#f08a24'
const FONT = '"Arial Narrow", "Roboto Condensed", Arial, sans-serif'

/** Texture sizes of the two displays (they follow the aspect of the painted screens). */
export const HEAVY_PFD_SIZE = { w: 512, h: 462 }
export const HEAVY_STANDBY_SIZE = { w: 256, h: 256 }

const rad = (d: number): number => (d * Math.PI) / 180

/** The attitude ball: sky and ground split by the horizon, pitch ladder, and the fixed aircraft symbol. `scale` is px per degree of pitch. */
function ball(ctx: Ctx, cx: number, cy: number, r: number, pitchDeg: number, bankDeg: number, scale: number, ladder: boolean): void {
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.clip()
  ctx.translate(cx, cy)
  ctx.rotate(rad(-bankDeg))
  const off = pitchDeg * scale
  ctx.fillStyle = SKY
  ctx.fillRect(-r * 2, -r * 2 + off, r * 4, r * 2)
  ctx.fillStyle = GROUND
  ctx.fillRect(-r * 2, off, r * 4, r * 2)
  ctx.strokeStyle = WHITE
  ctx.lineWidth = Math.max(1.5, r * 0.02)
  ctx.beginPath()
  ctx.moveTo(-r * 2, off)
  ctx.lineTo(r * 2, off)
  ctx.stroke()
  if (ladder) {
    ctx.fillStyle = WHITE
    ctx.font = `bold ${Math.round(r * 0.17)}px ${FONT}`
    ctx.textBaseline = 'middle'
    for (let p = -30; p <= 30; p += 5) {
      if (p === 0) continue
      const y = off - p * scale
      if (Math.abs(y) > r * 1.2) continue
      const half = r * (p % 10 === 0 ? 0.3 : 0.15)
      ctx.beginPath()
      ctx.moveTo(-half, y)
      ctx.lineTo(half, y)
      ctx.stroke()
      if (p % 10 === 0) {
        ctx.textAlign = 'right'
        ctx.fillText(String(Math.abs(p)), -half - r * 0.05, y)
        ctx.textAlign = 'left'
        ctx.fillText(String(Math.abs(p)), half + r * 0.05, y)
      }
    }
  }
  ctx.restore()
  // The painted ball has a thin blue rim along its upper edge.
  ctx.strokeStyle = '#3d6fe0'
  ctx.lineWidth = Math.max(2, r * 0.04)
  ctx.beginPath()
  ctx.arc(cx, cy, r - ctx.lineWidth / 2, Math.PI * 1.08, Math.PI * 1.92)
  ctx.stroke()
  // The aircraft symbol: a small orange delta over a short bar, fixed to the glass.
  ctx.save()
  ctx.translate(cx, cy)
  ctx.strokeStyle = ORANGE
  ctx.fillStyle = ORANGE
  ctx.lineWidth = Math.max(2, r * 0.035)
  ctx.beginPath()
  ctx.moveTo(0, -r * 0.2)
  ctx.lineTo(-r * 0.1, r * 0.02)
  ctx.lineTo(r * 0.1, r * 0.02)
  ctx.closePath()
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(-r * 0.2, r * 0.02)
  ctx.lineTo(r * 0.2, r * 0.02)
  ctx.stroke()
  ctx.restore()
}

/** The roll scale on the ball's top edge and the bank pointer. */
function rollScale(ctx: Ctx, cx: number, cy: number, r: number, bankDeg: number): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.strokeStyle = WHITE
  ctx.fillStyle = WHITE
  ctx.lineWidth = Math.max(1.5, r * 0.02)
  for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
    const big = a === 0 || Math.abs(a) === 30 || Math.abs(a) === 60
    const r0 = r * 1.04
    const r1 = r * (big ? 1.17 : 1.11)
    const s = Math.sin(rad(a))
    const c = Math.cos(rad(a))
    ctx.beginPath()
    ctx.moveTo(s * r0, -c * r0)
    ctx.lineTo(s * r1, -c * r1)
    ctx.stroke()
  }
  // Sky pointer (fixed) and the ground pointer (turns with the ball).
  ctx.beginPath()
  ctx.moveTo(0, -r * 1.02)
  ctx.lineTo(-r * 0.07, -r * 1.16)
  ctx.lineTo(r * 0.07, -r * 1.16)
  ctx.closePath()
  ctx.fill()
  ctx.rotate(rad(-bankDeg))
  ctx.beginPath()
  ctx.moveTo(0, -r * 1.0)
  ctx.lineTo(-r * 0.06, -r * 0.9)
  ctx.lineTo(r * 0.06, -r * 0.9)
  ctx.closePath()
  ctx.stroke()
  ctx.restore()
}

/** A vertical tape: `value` at the middle, a tick every `step`, a number every `label` ticks. */
function tape(ctx: Ctx, x0: number, x1: number, cy: number, h: number, value: number, step: number, perStep: number, every: number, side: 'left' | 'right', min: number): void {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x0, cy - h / 2, x1 - x0, h)
  ctx.clip()
  ctx.strokeStyle = WHITE
  ctx.fillStyle = WHITE
  ctx.lineWidth = 2
  ctx.font = `bold 19px ${FONT}`
  ctx.textBaseline = 'middle'
  const span = (h / 2 / perStep) * step + step
  const first = Math.ceil((value - span) / step) * step
  const edge = side === 'left' ? x1 : x0
  for (let v = first; v <= value + span; v += step) {
    if (v < min) continue
    const y = cy - ((v - value) / step) * perStep
    const major = Math.round(v / step) % every === 0
    ctx.beginPath()
    ctx.moveTo(edge, y)
    ctx.lineTo(edge + (side === 'left' ? -(major ? 16 : 9) : major ? 16 : 9), y)
    ctx.stroke()
    if (major) {
      ctx.textAlign = side === 'left' ? 'right' : 'left'
      ctx.fillText(String(Math.round(v)), side === 'left' ? x1 - 22 : x0 + 22, y)
    }
  }
  ctx.restore()
}

/** The primary flight display: the ball, roll scale, speed and altitude tapes, and the readouts round them. */
export function drawHeavyPfd(ctx: Ctx, w: number, _h: number, ps: PanelState): void {
  const t = ps.t
  const k = w / 316
  ctx.save()
  ctx.scale(k, k)
  const W = 316
  const H = 285
  ctx.fillStyle = NAVY
  ctx.fillRect(0, 0, W, H)
  ctx.restore()
  ctx.save()
  ctx.scale(k, k)
  // The ball, centred where the painted one is.
  const cx = 157
  const cy = 110
  const r = 72
  ctx.save()
  ctx.scale(1 / k, 1 / k)
  ball(ctx, cx * k, cy * k, r * k, t.pitchDeg, t.bankDeg, 3.3 * k * 1.0, true)
  rollScale(ctx, cx * k, cy * k, r * k, t.bankDeg)
  ctx.restore()
  ctx.restore()

  const ias = Math.max(0, t.airspeed * KT)
  const alt = t.altitude * FT
  const agl = t.heightAboveGround * FT
  // Speed tape (left): 20 kt per label, ticks every 10.
  ctx.save()
  const tapeH = 200 * k
  const midY = 121 * k
  tape(ctx, 4 * k, 58 * k, midY, tapeH, ias, 10, 17 * k, 2, 'left', 0)
  // Speed readout box with an arrow, in green.
  ctx.fillStyle = NAVY
  ctx.strokeStyle = GREEN
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(4 * k, midY - 17 * k)
  ctx.lineTo(48 * k, midY - 17 * k)
  ctx.lineTo(55 * k, midY)
  ctx.lineTo(48 * k, midY + 17 * k)
  ctx.lineTo(4 * k, midY + 17 * k)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = GREEN
  ctx.font = `bold ${Math.round(27 * k)}px ${FONT}`
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(Math.round(ias)).padStart(3, '0'), 45 * k, midY + k)
  // Altitude tape (right): 500 ft per label, ticks every 100.
  tape(ctx, 246 * k, 312 * k, midY, tapeH, alt, 100, 11 * k, 5, 'right', -2000)
  ctx.fillStyle = NAVY
  ctx.strokeStyle = WHITE
  ctx.beginPath()
  ctx.moveTo(312 * k, midY - 17 * k)
  ctx.lineTo(262 * k, midY - 17 * k)
  ctx.lineTo(246 * k, midY)
  ctx.lineTo(262 * k, midY + 17 * k)
  ctx.lineTo(312 * k, midY + 17 * k)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = WHITE
  ctx.font = `bold ${Math.round(24 * k)}px ${FONT}`
  ctx.textAlign = 'right'
  ctx.fillText(String(Math.round(alt / 10) * 10), 306 * k, midY + k)
  ctx.restore()

  // Readouts under the ball: ground speed and Mach on the left, radio height, vertical speed and load factor on the right.
  ctx.font = `bold ${Math.round(17 * k)}px ${FONT}`
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  const row = (x: number, y: number, label: string, value: string, labelColour: string, valueColour: string): void => {
    ctx.fillStyle = labelColour
    ctx.fillText(label, x * k, y * k)
    ctx.fillStyle = valueColour
    ctx.textAlign = 'right'
    ctx.fillText(value, (x + 44) * k, y * k)
    ctx.textAlign = 'left'
  }
  row(5, 224, 'GS', String(Math.round(t.groundSpeed * KT)), GREEN, GREEN)
  row(5, 240, 'M', t.mach.toFixed(2), GREEN, GREEN)
  row(250, 224, 'RA', agl < 2500 ? String(Math.max(0, Math.round(agl))) : '', AMBER, AMBER)
  row(250, 240, 'VV', String(Math.round(t.verticalSpeed * FT * 60)), AMBER, AMBER)
  ctx.fillStyle = GREEN
  ctx.textAlign = 'right'
  ctx.fillText(`${t.gForce.toFixed(2)} G`, 308 * k, 264 * k)
  // Heading strip along the bottom.
  ctx.fillStyle = WHITE
  ctx.textAlign = 'center'
  ctx.font = `bold ${Math.round(15 * k)}px ${FONT}`
  const hdg = ((t.headingDeg % 360) + 360) % 360
  for (let d = -30; d <= 30; d += 10) {
    const v = (Math.round(hdg / 10) * 10 + d + 360) % 360
    const x = 158 + ((Math.round(hdg / 10) * 10 + d - hdg) / 10) * 48
    if (x < 40 || x > 276) continue
    ctx.fillText(String(v / 10).padStart(2, '0'), x * k, 278 * k)
  }
  ctx.strokeStyle = AMBER
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(158 * k, 266 * k)
  ctx.lineTo(154 * k, 258 * k)
  ctx.lineTo(162 * k, 258 * k)
  ctx.closePath()
  ctx.stroke()
}

/** The standby attitude indicator: a plain ball under the painted bezel. */
export function drawHeavyStandby(ctx: Ctx, w: number, _h: number, ps: PanelState): void {
  ctx.fillStyle = '#101113'
  ctx.fillRect(0, 0, w, w)
  const r = w * 0.47
  ball(ctx, w / 2, w / 2, r, ps.t.pitchDeg, ps.t.bankDeg, r * 0.032, true)
  rollScale(ctx, w / 2, w / 2, r * 0.92, ps.t.bankDeg)
}
