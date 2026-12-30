import { describe, expect, it, vi } from 'vitest'
import { fxBus } from '../fxBus'
import { useGameStore } from '../gameStore'
import { dropFlares, fireMissile, setFiring, useMultiplayerStore } from '../multiplayerStore'
import { useTerrainLoad } from '../terrainLoad'
import { SoloDogfight } from '../../net/soloDogfight'

describe('weapons while passed out', () => {
  it('neither guns, missiles nor flares work, and they do again on coming round', () => {
    vi.useFakeTimers()
    const spies = (['fireGuns', 'fireMissile', 'dropFlares'] as const).map((name) => vi.spyOn(SoloDogfight.prototype, name).mockReturnValue([]))
    useTerrainLoad.setState({ ready: true })
    useGameStore.setState({ screen: 'flight', paused: false, overlay: 'none' })
    useMultiplayerStore.getState().setMode('dogfight', true)
    useMultiplayerStore.getState().startSoloDogfight('f16')
    const press = () => {
      setFiring(true)
      vi.advanceTimersByTime(300)
      setFiring(false)
      fireMissile()
      dropFlares()
    }
    fxBus.passedOut = true
    press()
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
    fxBus.passedOut = false
    press()
    for (const spy of spies) expect(spy).toHaveBeenCalled()
    useMultiplayerStore.getState().leaveSky()
    vi.useRealTimers()
  })
})
