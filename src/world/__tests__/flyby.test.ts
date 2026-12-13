import { expect, it } from 'vitest'
import { Vector3 } from 'three'
import { Flyby } from '../remote/Flyby'

const right = new Vector3(1, 0, 0)
const plane = (x: number, z: number, speed: number) => ({
  position: { x, y: 1200, z }, velocity: { x: 0, y: 0, z: speed }, onGround: false, crashed: false,
})

function passAt(x: number, speed: number, fps: number) {
  const fx = new Flyby()
  let sounds = 0
  let peak = 0
  for (let i = -fps; i <= 2 * fps; i++) {
    fx.observe(plane(0, -250 * i / fps, -250), plane(x, speed * i / fps, speed), right)
    if (fx.advance(1 / fps, false)) sounds++
    peak = Math.max(peak, fx.strength)
  }
  return { peak, sounds, fx }
}

it.each([20, 60, 120])('emphasises a close opposite pass once at %i FPS', fps => {
  const near = passAt(-30, 250, fps)
  expect(near.sounds).toBe(1)
  expect(near.peak).toBeGreaterThan(0.85)
  expect(near.fx.pan).toBeLessThan(0)
  expect(near.fx.strength).toBe(0)
  expect(passAt(30, 250, fps).fx.pan).toBeGreaterThan(0)
  expect(passAt(120, 250, fps).peak).toBeLessThan(near.peak)
  expect(passAt(30, -50, fps).peak).toBeLessThan(near.peak)
  expect(passAt(200, 250, fps).peak).toBe(0)
  expect(passAt(30, -250, fps).peak).toBe(0)
})

it('ignores grounded planes and drops pending flybys on reset', () => {
  const fx = new Flyby()
  const player = plane(0, 0, -250)
  const other = plane(20, 0, 250)
  fx.observe(player, { ...other, onGround: true }, right)
  expect(fx.advance(0.05, false)).toBe(false)
  fx.observe(player, other, right)
  expect(fx.advance(0.05, true)).toBe(false)
  expect(fx.strength).toBe(0)
})
