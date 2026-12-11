import { describe, expect, it } from 'vitest'
import { AIRCRAFT } from '../../config/aircraftCatalog'
import { generateMissionBoard, missionKindsFor } from '../missions'
import { runwayNeeded } from '../../config/aircraftCatalog'
import { AIRPORTS, HOME_AIRPORT_ID } from '../../config/airports'

describe('missions for every aircraft', () => {
  it('each aircraft has missions, and the board offers them at a base it can use', () => {
    for (const a of AIRCRAFT) {
      expect(missionKindsFor(a.id).length, a.id).toBeGreaterThan(0)
      const base = AIRPORTS.find((p) => p.class !== 'carrier' && (a.floats ? p.class === 'seaport' : p.id === HOME_AIRPORT_ID) && runwayNeeded(a, p.class) !== Infinity)!
      const board = generateMissionBoard(a.id, base.id, 1)
      expect(board.length, a.id).toBeGreaterThan(0)
    }
  })
})
