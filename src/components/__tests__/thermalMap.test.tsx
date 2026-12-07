// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MapView } from '../WorldMap'
import { useGameStore } from '../../state/gameStore'
import { thermalsIn } from '../../simulation/lift'
import { getTerrainSampler } from '../../world/terrain/terrainSampler'
import { publishTelemetry, getTelemetry } from '../../state/telemetry'

afterEach(cleanup)

describe('lift stations on the map', () => {
  it('there are plenty of thermals over the land for a glider to hop between', () => {
    const t = getTerrainSampler()
    const near = thermalsIn(-30000, -30000, 30000, 30000, t)
    expect(near.length).toBeGreaterThan(30)
    for (const th of near) expect(th.strength).toBeGreaterThanOrEqual(2.2)
  })

  it('are drawn for a glider in the daytime, not for other aircraft and not at night', () => {
    const set = (aircraftId: 'glider' | 'trainer', timeOfDay: 'noon' | 'night') => {
      useGameStore.getState().updateSettings({ timeOfDay, weather: 'clear' })
      publishTelemetry({ ...getTelemetry(), aircraftId, position: { x: 0, y: 1500, z: 0 } })
    }
    set('glider', 'noon')
    const a = render(<MapView canSelect={false} />)
    expect(a.queryByTestId('map-thermals')).not.toBeNull()
    cleanup()
    set('trainer', 'noon')
    expect(render(<MapView canSelect={false} />).queryByTestId('map-thermals')).toBeNull()
    cleanup()
    set('glider', 'night')
    expect(render(<MapView canSelect={false} />).queryByTestId('map-thermals')).toBeNull()
  })
})
