import { RADAR_ALT_MARK_M, RADAR_RANGE_M, type RadarContact } from '../../net/radarContacts'

/**
 * Draw the radar scope on a canvas: rings, your aircraft at the centre, and a blip for each contact (red = closing, amber = moving
 * away) with a heading line, a distance label and an up/down arrow. A white ring marks a missile lock. Used by the head-up radar and
 * by the cockpit's right-hand display.
 */
export function drawRadarScope(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, contacts: RadarContact[], locked: boolean, scale = 1): void {
  ctx.save()
  ctx.strokeStyle = 'rgba(125, 255, 176, 0.4)'
  ctx.lineWidth = Math.max(1, scale)
  for (const f of [1 / 3, 2 / 3, 1]) {
    ctx.beginPath()
    ctx.arc(cx, cy, R * f, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.moveTo(cx, cy - R)
  ctx.lineTo(cx, cy + R)
  ctx.moveTo(cx - R, cy)
  ctx.lineTo(cx + R, cy)
  ctx.stroke()
  ctx.fillStyle = '#7dffb0'
  ctx.beginPath()
  ctx.moveTo(cx, cy - 7 * scale)
  ctx.lineTo(cx + 5 * scale, cy + 6 * scale)
  ctx.lineTo(cx, cy + 3 * scale)
  ctx.lineTo(cx - 5 * scale, cy + 6 * scale)
  ctx.closePath()
  ctx.fill()
  for (const c of contacts) {
    const x = cx + c.x * R
    const y = cy - c.y * R
    const colour = c.oncoming ? '#ff5a4a' : '#ffc14a'
    ctx.strokeStyle = colour
    ctx.lineWidth = 1.5 * scale
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.sin(c.course) * 14 * scale, y - Math.cos(c.course) * 14 * scale)
    ctx.stroke()
    ctx.fillStyle = colour
    ctx.beginPath()
    ctx.arc(x, y, 4.5 * scale, 0, Math.PI * 2)
    ctx.fill()
    if (locked) {
      ctx.strokeStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(x, y, 8 * scale, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.font = `${10 * scale}px monospace`
    ctx.fillStyle = '#d6ffe6'
    const arrow = c.dy > RADAR_ALT_MARK_M ? '▲' : c.dy < -RADAR_ALT_MARK_M ? '▼' : ''
    ctx.fillText(`${(c.dist / 1000).toFixed(1)}${arrow}`, x + 8 * scale, y + 12 * scale)
  }
  ctx.fillStyle = 'rgba(125, 255, 176, 0.75)'
  ctx.font = `${9 * scale}px monospace`
  ctx.fillText(`${RADAR_RANGE_M / 1000} km`, cx + R * 0.62, cy - R * 0.72)
  ctx.restore()
}
