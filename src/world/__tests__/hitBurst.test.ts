import { expect, it, vi } from 'vitest'
import { HitBurst } from '../effects/HitBurst'
import { PuffSystem } from '../effects/PuffSystem'

it.each([20, 60, 120])('trails the moving aircraft and hands off to the wreck at %i FPS', fps => {
  const hit = new HitBurst()
  const pools = { glow: new PuffSystem(64, true), smoke: new PuffSystem(64, false), blast: new PuffSystem(64, false) }
  const fire = vi.spyOn(pools.blast, 'spawn')
  const smoke = vi.spyOn(pools.smoke, 'spawn')
  const pose = {
    position: { x: 0, y: 100, z: 0 }, velocity: { x: 0, y: 0, z: -240 },
    orientation: { x: 0, y: 0, z: 0, w: 1 }, crashed: false,
  }
  hit.start(pose, pools)
  expect(pools.glow.busy).toBe(true)
  for (let i = 1; i <= fps * 2; i++) {
    pose.position.z = -240 * i / fps
    hit.update(pose, pools, 1 / fps)
  }
  expect(fire).toHaveBeenCalledTimes(26)
  expect(smoke).toHaveBeenCalledTimes(30)
  expect(smoke.mock.calls[29][0].z).toBeCloseTo(-230)
  hit.start(pose, pools)
  pose.crashed = true
  hit.update(pose, pools, 0.05)
  pose.crashed = false
  hit.update(pose, pools, 0.05)
  expect(fire).toHaveBeenCalledTimes(26)
  for (const pool of Object.values(pools)) pool.dispose()
})
