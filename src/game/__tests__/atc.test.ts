import { describe, expect, it } from 'vitest'
import { getAirport } from '../../config/airports'
import { availableRequests, callsign, initialAtc, landedOnAssigned, landingVerdict, request, tick, type AtcInput, type AtcRequest, type AtcState } from '../atc'
import { headingVector, runwayEnds } from '../airportGeometry'

const apt = getAirport('central')
/** Only this airfield exists for the controller, so the tests do not depend on what else is nearby. */
const only = [apt]
const rq = (s: AtcState, r: AtcRequest, i: AtcInput) => request(s, r, i, only)
const tk = (s: AtcState, i: AtcInput) => tick(s, i, only)
const end = runwayEnds(apt)[0]
const dir = headingVector(end.headingDeg)
/** A point on the extended centreline `out` metres before the threshold, `side` metres to the right of it. */
const onFinal = (out: number, side = 0) => ({ x: end.threshold.x - dir.x * out + -dir.z * side, z: end.threshold.z - dir.z * out + dir.x * side })

const base: AtcInput = {
  simTime: 100,
  x: end.threshold.x + dir.x * 300,
  z: end.threshold.z + dir.z * 300,
  headingDeg: end.headingDeg,
  altitudeM: apt.elevation + 2,
  aglM: 0,
  groundSpeedMs: 0,
  verticalSpeedMs: 0,
  onGround: true,
  gearDown: true,
  engineRunning: true,
  wind: { fromDeg: end.headingDeg, speed: 5 },
  aircraft: 'a320',
  weather: 'clear',
  timeOfDay: 'noon',
  groundOps: false,
}
const air = (over: Partial<AtcInput> = {}): AtcInput => ({ ...base, onGround: false, aglM: 900, altitudeM: apt.elevation + 900, groundSpeedMs: 80, gearDown: false, ...over })
const atcText = (s: AtcState) => s.log.filter((m) => m.from === 'atc').map((m) => m.text)

describe('air traffic control: on the ground', () => {
  it('gives a taxi clearance with a runway, and keeps what it assigned', () => {
    const s = rq(initialAtc(), 'taxi', base)
    expect(s.clearance).toBe('taxi')
    expect(s.assigned?.kind).toBe('depart')
    expect(s.assigned?.airportId).toBe(apt.id)
    expect(s.log.map((m) => m.from)).toEqual(['pilot', 'atc'])
    expect(atcText(s)[0]).toContain(`runway ${s.assigned!.runway}`)
    expect(atcText(s)[0]).toContain(callsign('a320'))
  })
  it('clears the take-off only on the runway, and says to taxi there first from elsewhere', () => {
    const on = rq(initialAtc(), 'takeoff', base)
    expect(on.clearance).toBe('takeoff')
    const away = rq(initialAtc(), 'takeoff', { ...base, x: end.threshold.x + 3000, z: end.threshold.z + 3000 })
    expect(away.clearance).not.toBe('takeoff')
    expect(atcText(away)[0]).toMatch(/hold position/)
  })
  it('lists the ground requests, and stays out of the gate-departure panel\'s ground phase', () => {
    expect(availableRequests(initialAtc(), base)).toEqual(['taxi', 'takeoff', 'weather'])
    expect(availableRequests(initialAtc(), { ...base, groundOps: true })).toEqual(['weather'])
  })
  it('calls a take-off roll made without a clearance, once', () => {
    const rolling = { ...base, groundSpeedMs: 30, simTime: 200 }
    let s = tk(initialAtc(), rolling)
    expect(atcText(s).join(' ')).toMatch(/without a clearance/)
    const n = s.log.length
    s = tk(s, { ...rolling, simTime: 201 })
    expect(s.log.length).toBe(n)
  })
})

describe('air traffic control: landing', () => {
  const far = onFinal(20000, 4000)
  it('sequences an arrival: assigns a runway into the wind and vectors it to the final course', () => {
    const s = rq(initialAtc(), 'inbound', air({ ...far, headingDeg: end.headingDeg }))
    expect(s.inbound).toBe(true)
    expect(s.clearance).toBe('approach')
    expect(s.assigned).toMatchObject({ airportId: apt.id, kind: 'arrive' })
    expect(atcText(s)[0]).toMatch(/Fly heading \d{3}/)
    expect(atcText(s)[0]).toMatch(/Runway \d\d/)
  })
  it('clears the landing once the aircraft is lined up on the course within 9 km, and not before', () => {
    let s = rq(initialAtc(), 'inbound', air({ ...far }))
    const e = runwayEnds(apt).find((x) => x.designator === s.assigned!.runway)!
    const d = headingVector(e.headingDeg)
    const at = (out: number, side = 0) => ({ x: e.threshold.x - d.x * out - d.z * side, z: e.threshold.z - d.z * out + d.x * side })
    s = tk(s, air({ ...at(14000), headingDeg: e.headingDeg, simTime: 130 }))
    expect(s.clearance).toBe('approach')
    s = tk(s, air({ ...at(8000), headingDeg: e.headingDeg, simTime: 160, aglM: 450 }))
    expect(s.clearance).toBe('land')
    expect(atcText(s).at(-1)).toMatch(/cleared to land/)
  })
  it('sends an aircraft that is badly off the line, cleared and close in, around', () => {
    let s = rq(initialAtc(), 'inbound', air({ ...far }))
    const e = runwayEnds(apt).find((x) => x.designator === s.assigned!.runway)!
    const d = headingVector(e.headingDeg)
    const at = (out: number, side = 0) => ({ x: e.threshold.x - d.x * out - d.z * side, z: e.threshold.z - d.z * out + d.x * side })
    s = tk(s, air({ ...at(8000), headingDeg: e.headingDeg, simTime: 160, aglM: 450 }))
    s = tk(s, air({ ...at(3000, 1500), headingDeg: e.headingDeg, simTime: 200, aglM: 250 }))
    expect(atcText(s).at(-1)).toMatch(/go around/i)
    expect(s.clearance).toBe('approach')
  })
  it('reminds a pilot with the gear up on short final', () => {
    let s = rq(initialAtc(), 'inbound', air({ ...far }))
    const e = runwayEnds(apt).find((x) => x.designator === s.assigned!.runway)!
    const d = headingVector(e.headingDeg)
    const at = (out: number) => ({ x: e.threshold.x - d.x * out, z: e.threshold.z - d.z * out })
    s = tk(s, air({ ...at(8000), headingDeg: e.headingDeg, simTime: 160, aglM: 450 }))
    s = tk(s, air({ ...at(5000), headingDeg: e.headingDeg, simTime: 175, aglM: 300, gearDown: false }))
    expect(atcText(s).at(-1)).toMatch(/landing gear/)
  })
  it('a runway change is refused close in and given further out', () => {
    const s = rq(initialAtc(), 'inbound', air({ ...far }))
    const farther = rq(s, 'runway', air({ ...onFinal(20000), simTime: 120 }))
    expect(atcText(farther).at(-1)).toMatch(/roger, runway|unable/)
    const close = rq(s, 'runway', air({ ...onFinal(3000), simTime: 120 }))
    expect(atcText(close).at(-1)).toMatch(/too close/)
  })
  it('MAYDAY gets the nearest runway and a landing clearance at once', () => {
    const s = rq(initialAtc(), 'mayday', air({ ...onFinal(15000) }))
    expect(s.emergency).toBe(true)
    expect(s.clearance).toBe('land')
    expect(atcText(s)[0]).toMatch(/cleared to land/)
  })
  it('lists landing requests in the air', () => {
    expect(availableRequests(initialAtc(), air({ ...far }))).toEqual(['inbound', 'weather', 'mayday'])
    const s = rq(initialAtc(), 'inbound', air({ ...far }))
    expect(availableRequests(s, air({ ...far }))).toEqual(['vectors', 'goAround', 'runway', 'weather', 'mayday', 'cancel'])
  })
})

describe('air traffic control: the assigned runway', () => {
  it('is the one a touchdown has to be on, in the direction it landed', () => {
    const s = rq(initialAtc(), 'inbound', air({ ...onFinal(20000, 3000) }))
    const e = runwayEnds(apt).find((x) => x.designator === s.assigned!.runway)!
    const d = headingVector(e.headingDeg)
    const mid = { x: e.threshold.x + d.x * 400, z: e.threshold.z + d.z * 400 }
    expect(landedOnAssigned(s, mid.x, mid.z, e.headingDeg)).toBe(true)
    // The other direction on the same strip is the other end.
    expect(landedOnAssigned(s, mid.x, mid.z, (e.headingDeg + 180) % 360)).toBe(false)
    // Off the runway altogether.
    expect(landedOnAssigned(s, mid.x + 5000, mid.z, e.headingDeg)).toBe(false)
    // Nothing assigned for landing: never.
    expect(landedOnAssigned(initialAtc(), mid.x, mid.z, e.headingDeg)).toBe(false)
  })
  it('the touchdown is called, with a bonus line when it was the assigned runway', () => {
    let s = rq(initialAtc(), 'inbound', air({ ...onFinal(20000, 3000) }))
    const e = runwayEnds(apt).find((x) => x.designator === s.assigned!.runway)!
    const d = headingVector(e.headingDeg)
    const mid = { x: e.threshold.x + d.x * 400, z: e.threshold.z + d.z * 400 }
    s = tk({ ...s, clearance: 'land', wasOnGround: false }, { ...base, ...mid, headingDeg: e.headingDeg, groundSpeedMs: 70, simTime: 300 })
    expect(atcText(s).at(-1)).toMatch(/touchdown runway/)
    expect(s.log.some((m) => m.from === 'system' && /bonus XP/.test(m.text))).toBe(true)
    expect(s.inbound).toBe(false)
  })
})

describe('air traffic control: unprompted calls', () => {
  it('welcomes an aircraft within 25 km of an airfield, once', () => {
    let s = tk(initialAtc(), air({ ...onFinal(20000), simTime: 10 }))
    expect(atcText(s).join(' ')).toMatch(/radar contact/)
    const n = s.log.length
    s = tk(s, air({ ...onFinal(19000), simTime: 100 }))
    expect(s.log.length).toBe(n)
  })
  it('gives a low-altitude alert away from the airfields', () => {
    const s = tk(initialAtc(), air({ x: 90000, z: 90000, aglM: 70, verticalSpeedMs: -6, simTime: 50 }))
    expect(atcText(s).join(' ')).toMatch(/low altitude alert/)
  })
  it('gives the weather on request, and goes quiet about a runway with no airfield in reach', () => {
    const s = rq(initialAtc(), 'weather', { ...base, weather: 'fog' })
    expect(atcText(s)[0]).toMatch(/fog/)
    const none = rq(initialAtc(), 'inbound', air({ x: 1e7, z: 1e7 }))
    expect(none.inbound).toBe(false)
  })
})

describe('air traffic control: not abiding by it', () => {
  const assignedLanding = () => {
    const s = rq(initialAtc(), 'inbound', air({ ...onFinal(20000, 3000) }))
    const e = runwayEnds(apt).find((x) => x.designator === s.assigned!.runway)!
    const d = headingVector(e.headingDeg)
    const mid = { x: e.threshold.x + d.x * 400, z: e.threshold.z + d.z * 400 }
    return { s, e, mid }
  }
  it('a landing on the assigned runway with a clearance earns the bonus', () => {
    const { s, e, mid } = assignedLanding()
    expect(landingVerdict({ ...s, clearance: 'land' }, mid.x, mid.z, e.headingDeg)).toBe('bonus')
  })
  it('landing on a different runway earns no bonus but is no violation either', () => {
    const { s, e, mid } = assignedLanding()
    expect(landingVerdict({ ...s, clearance: 'land' }, mid.x, mid.z, (e.headingDeg + 180) % 360)).toBe('none')
    const out = tk({ ...s, clearance: 'land', wasOnGround: false }, { ...base, ...mid, headingDeg: (e.headingDeg + 180) % 360, groundSpeedMs: 70, simTime: 300 })
    expect(atcText(out).at(-1)).toMatch(/not runway/)
    expect(out.log.some((m) => /violation|bonus/i.test(m.text) && m.from === 'system')).toBe(false)
    expect(out.violations).toBe(0)
  })
  it('landing without having been cleared (or after a go-around call, which takes the clearance back) is a violation', () => {
    const { s, e, mid } = assignedLanding()
    expect(landingVerdict({ ...s, clearance: 'approach' }, mid.x, mid.z, e.headingDeg)).toBe('violation')
  })
  it('is not judged when ATC never gave the landing an instruction, off the runways, or in an emergency', () => {
    const { s, e, mid } = assignedLanding()
    expect(landingVerdict(initialAtc(), mid.x, mid.z, e.headingDeg)).toBe('none')
    expect(landingVerdict({ ...s, clearance: 'land' }, mid.x + 5000, mid.z, e.headingDeg)).toBe('none')
    expect(landingVerdict({ ...s, emergency: true, clearance: 'approach' }, mid.x, mid.z, (e.headingDeg + 180) % 360)).toBe('none')
    const mayday = rq(initialAtc(), 'mayday', air({ ...onFinal(15000) }))
    const me = runwayEnds(apt).find((x) => x.designator === mayday.assigned!.runway)!
    const md = headingVector(me.headingDeg)
    expect(landingVerdict(mayday, me.threshold.x + md.x * 400, me.threshold.z + md.z * 400, me.headingDeg)).toBe('bonus')
  })
  it('taking off after being told to taxi or hold counts, taking off having never called ATC does not', () => {
    const rolling = { ...base, groundSpeedMs: 30, simTime: 200 }
    const away = rq(initialAtc(), 'takeoff', { ...base, x: end.threshold.x + 3000, z: end.threshold.z + 3000 })
    expect(away.clearance).toBe('taxi')
    const told = tk({ ...away, assigned: { airportId: apt.id, runway: end.designator, kind: 'depart' }, wasOnGround: true }, rolling)
    expect(told.violations).toBe(1)
    expect(told.log.some((m) => m.from === 'system' && /reduced XP/.test(m.text))).toBe(true)
    // The same roll on a different runway than the one given is only a reminder.
    const other = runwayEnds(apt).find((e) => e.runway !== end.runway && e.designator !== end.designator)
    if (other) {
      const od = headingVector(other.headingDeg)
      const elsewhere = tk({ ...away, assigned: { airportId: apt.id, runway: end.designator, kind: 'depart' }, wasOnGround: true }, { ...rolling, x: other.threshold.x + od.x * 300, z: other.threshold.z + od.z * 300, headingDeg: other.headingDeg })
      expect(elsewhere.violations).toBe(0)
      expect(atcText(elsewhere).join(' ')).toMatch(/without a clearance/)
    }
    const never = tk(initialAtc(), rolling)
    expect(never.violations).toBe(0)
    expect(atcText(never).join(' ')).toMatch(/without a clearance/)
  })
  it('the landing is called out as a violation with the reason', () => {
    const { s, e, mid } = assignedLanding()
    const out = tk({ ...s, clearance: 'approach', wasOnGround: false }, { ...base, ...mid, headingDeg: e.headingDeg, groundSpeedMs: 70, simTime: 300 })
    expect(atcText(out).at(-1)).toMatch(/without a landing clearance/)
    expect(out.log.some((m) => m.from === 'system' && /reduced XP/.test(m.text))).toBe(true)
  })
})
