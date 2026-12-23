import { describe, expect, it } from 'vitest'
import { FlightCrew, type CrewFrame } from '../flightCrew'

const frame = (o: Partial<CrewFrame> = {}): CrewFrame => ({ simTime: 10, onGround: true, agl: 0, altitude: 0, verticalSpeed: 0, groundSpeed: 0, throttle: 0, engineRunning: true, passengers: true, gateFlight: false, onRunway: true, ...o })
const who = (lines: { who: string }[]) => lines.map((l) => l.who)

describe('the crew through a flight', () => {
  it('clears the take-off once, with the first officer and the cabin crew', () => {
    const c = new FlightCrew()
    const first = c.update(frame())
    expect(who(first)).toEqual(['atc', 'me', 'fo', 'cab'])
    expect(c.update(frame())).toEqual([])
  })

  it('has no cabin crew when no passengers are carried, and leaves the gate departure to its own procedure', () => {
    const c = new FlightCrew()
    expect(who(c.update(frame({ passengers: false })))).toEqual(['atc', 'me', 'fo'])
    expect(new FlightCrew().update(frame({ gateFlight: true }))).toEqual([])
  })

  it('follows the flight from lift-off to the roll-out', () => {
    const c = new FlightCrew()
    c.update(frame({ simTime: 8 }))
    let t = 20
    const step = (o: Partial<CrewFrame>) => c.update(frame({ simTime: (t += 15), onGround: false, ...o }))
    expect(who(step({ agl: 12, altitude: 12, verticalSpeed: 6 }))).toEqual(['fo', 'me'])
    expect(who(step({ agl: 90, altitude: 90, verticalSpeed: 8 }))).toEqual(['fo'])
    expect(who(step({ agl: 500, altitude: 500, verticalSpeed: 8 }))).toEqual(['atc', 'fo'])
    expect(who(step({ agl: 3200, altitude: 3200, verticalSpeed: 8 }))).toContain('cab')
    expect(who(step({ agl: 8000, altitude: 8000, verticalSpeed: 0 }))).toEqual(['fo', 'cab'])
    expect(who(step({ agl: 4000, altitude: 4000, verticalSpeed: -8 }))).toEqual(['fo', 'cab'])
    t += 100
    expect(who(step({ agl: 1100, altitude: 1100, verticalSpeed: -5 }))).toEqual([])
    expect(who(step({ agl: 1000, altitude: 1000, verticalSpeed: -5, approachRequested: true }))).toEqual(['atc', 'fo'])
    expect(who(step({ agl: 500, altitude: 500, verticalSpeed: -5, approachRequested: true }))).toEqual(['cab'])
    expect(who(step({ agl: 100, altitude: 100, verticalSpeed: -3, approachRequested: true }))).toEqual(['fo'])
    expect(who(c.update(frame({ simTime: (t += 15) })))).toEqual(['fo', 'atc', 'me', 'cab'])
  })

  it('clears the take-off only on a runway, not on a taxiway or an apron', () => {
    expect(new FlightCrew().update(frame({ onRunway: false }))).toEqual([])
  })

  it('can be reset for the next flight', () => {
    const c = new FlightCrew()
    c.update(frame())
    c.reset()
    expect(c.update(frame())).not.toEqual([])
  })
})

describe('the landing clearance', () => {
  const low = { simTime: 900, onGround: false, agl: 900, altitude: 900, verticalSpeed: -4, groundSpeed: 80, throttle: 0.3, engineRunning: true, passengers: false, gateFlight: false, onRunway: false }
  const said = (requested: boolean): string[] => {
    const c = new FlightCrew()
    c.update({ ...low, simTime: 1, onGround: true, agl: 0, altitude: 0, verticalSpeed: 0, groundSpeed: 0 })
    c.update({ ...low, simTime: 10, agl: 100, altitude: 100, verticalSpeed: 5 })
    return c.update({ ...low, approachRequested: requested }).map((l) => l.text)
  }
  it('is not given before the approach is asked for', () => expect(said(false)).not.toContain('Cleared to land.'))
  it('is given once it has been asked for', () => expect(said(true)).toContain('Cleared to land.'))
})
