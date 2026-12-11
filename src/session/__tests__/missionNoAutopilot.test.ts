import { beforeEach, describe, expect, it } from 'vitest'
import { generateMissionBoard } from '../../game/missions'
import { resetAutopilot, useAutopilotStore } from '../../state/autopilotStore'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60

describe('career missions are flown by hand', () => {
  beforeEach(() => resetAutopilot())

  it('refuses the autopilot, auto take-off, fly-to and autoland in a mission', () => {
    const job = generateMissionBoard('trainer', 'central', 1)[0]
    const place = { airportId: job.fromId, runwayEnd: job.fromEnd }
    const session = new FlightSession({ mode: 'job', aircraft: 'trainer', place, job, onFinish: () => {} })
    session.reset('job', place)
    expect(session.automationBlocked).toBe(true)
    const store = () => useAutopilotStore.getState()
    for (const press of [() => store().requestTakeoff(), () => store().requestNav(), () => store().requestAssist(), () => store().requestAutoland(), () => store().toggleAp()]) {
      useAutopilotStore.setState({ message: null })
      press()
      session.frame(FRAME, false)
      expect(store().message).toMatch(/off in career missions/)
      expect(store().ap).toBe(false)
      expect(store().takeoff).toBeNull()
    }
  })

  it('leaves it available in free flight', () => {
    const place = { airportId: 'central', runwayEnd: '36' }
    const session = new FlightSession({ mode: 'freeFlight', aircraft: 'trainer', place, onFinish: () => {} })
    session.reset('freeFlight', place)
    expect(session.automationBlocked).toBe(false)
  })
})
