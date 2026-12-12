import { expect, it } from 'vitest'
import { fxBus, type WreckKind } from '../../state/fxBus'
import { emitCrashFireball } from '../effects/blast'
import { PuffSystem } from '../effects/PuffSystem'

function simulate(kind: WreckKind, fps: number) {
  const fire = new PuffSystem(100, false, true)
  const event = { ...fxBus.crash, kind, size: 20, speed: 120 }
  const velocity = { x: 120, y: 0, z: 0 }
  let follows = false
  for (let frame = 1; frame <= fps * 3; frame++) {
    const t = frame / fps
    const position = { x: velocity.x * t, y: 2, z: 0 }
    emitCrashFireball(fire, event, position, velocity, t, 1 / fps)
    fire.update(1 / fps)
    if (t === 0.5) {
      const geometry = fire.mesh.geometry
      for (let i = 0; i < 100; i++) {
        if (geometry.getAttribute('aAlpha').getX(i) > 0.4 &&
          Math.abs(geometry.getAttribute('aPos').getX(i) - position.x) < 10) follows = true
      }
    }
  }
  const faded = !fire.mesh.visible
  fire.dispose()
  return { follows, faded }
}

it.each([20, 60, 120])('keeps the burst near the moving wreck and fades at %i FPS', fps => {
  expect(simulate('impact', fps)).toEqual({ follows: true, faded: true })
  expect(simulate('skid', fps)).toEqual({ follows: true, faded: true })
  expect(simulate('ditch', fps)).toEqual({ follows: false, faded: true })
})
