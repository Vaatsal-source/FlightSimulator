import { beforeEach, describe, expect, it } from 'vitest'
import { getAircraft } from '../../config/aircraftCatalog'
import { AIRPORTS } from '../../config/airports'
import { CARRIER_DECK, CARRIER_ID, CARRIER_SHIPS, CATAPULT, carrierAt, onCarrierDeck } from '../../config/carrier'
import { getRunwayEnd, guidanceTo, headingVector, runwayEnds } from '../../game/airportGeometry'
import { chooseSpot, useCarrierStore } from '../../state/carrierStore'
import { resetAutopilot, useAutopilotStore } from '../../state/autopilotStore'
import { getTerrainSampler } from '../../world/terrain/terrainSampler'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60
const DEG = Math.PI / 180
const place = { airportId: CARRIER_ID, runwayEnd: '12' }

describe('aircraft carrier', () => {
  beforeEach(() => resetAutopilot())

  it('is solid, paved ground over its deck and open sea beyond it', () => {
    const t = getTerrainSampler()
    const end = getRunwayEnd(CARRIER_ID, '12')
    const mid = end.runway.rect
    expect(onCarrierDeck(mid.cx, mid.cz)).toBe(true)
    expect(t.heightAt(mid.cx, mid.cz)).toBe(CARRIER_DECK.height)
    expect(t.surfaceAt(mid.cx, mid.cz)).toBe('paved')
    expect(t.heightAt(mid.cx + 400, mid.cz + 400)).toBe(0)
    expect(t.surfaceAt(mid.cx + 400, mid.cz + 400)).toBe('water')
  })

  it('takes only carrier-capable aircraft', () => {
    expect(getAircraft('f22').minDeck).toBeLessThanOrEqual(CARRIER_DECK.length)
    expect(getAircraft('a350').minDeck).toBeUndefined()
  })

  it('an F-22 is held on the catapult, refused a shot without full power, and shot off the bow without sinking into the deck', () => {
    const session = new FlightSession({ mode: 'takeoff', aircraft: 'f22', place, onFinish: () => {} })
    session.reset('takeoff', place)
    const s = () => session.physics.state
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += FRAME) {
        session.frame(FRAME, false)
        lowest = Math.min(lowest, s().position.y)
      }
    }
    let lowest = Infinity
    // Engines running at the cat: with the brake held by the shuttle, even full power does not move it.
    session.keyboard.keyDown('KeyR')
    run(1)
    session.keyboard.keyDown('KeyL') // too early: not at full power yet
    run(0.5)
    expect(useAutopilotStore.getState().message).toMatch(/full throttle first/)
    run(5)
    expect(s().groundSpeed).toBeLessThan(2)
    session.keyboard.keyUp('KeyL')
    session.keyboard.keyDown('KeyL') // now at full power
    run(6)
    expect(s().crashed).toBe(false)
    expect(s().groundSpeed).toBeGreaterThan(getAircraft('f22').speeds.rotate)
    // The CG rides on the gear above the deck: never below the deck surface.
    expect(lowest).toBeGreaterThan(CARRIER_DECK.height)
  })

  it('catches an F-22 landing in the wire zone and stops it on the deck', () => {
    const session = new FlightSession({ mode: 'freeFlight', aircraft: 'f22', place, onFinish: () => {} })
    session.reset('freeFlight', place)
    const end = getRunwayEnd(CARRIER_ID, '12')
    const d = headingVector(end.headingDeg)
    const back = 6000
    session.physics.reset({
      position: { x: end.threshold.x - d.x * back, y: end.airport.elevation + (back + 300) * Math.tan(3 * DEG) + 20, z: end.threshold.z - d.z * back },
      headingDeg: end.headingDeg,
      pitchDeg: 0,
      airspeed: getAircraft('f22').speeds.approach * 1.2,
      throttle: 0.5,
      flaps: 0,
      onGround: false,
      gearUp: true,
    })
    session.keyboard.reset({ throttle: 0.5, flaps: 0, trim: 0, gear: 0 })
    useAutopilotStore.getState().requestAssist()
    const s = () => session.physics.state
    const key = (c: string, on: boolean) => (on ? session.keyboard.keyDown(c) : session.keyboard.keyUp(c))
    let phase: 'assist' | 'flare' | 'roll' = 'assist'
    for (let t = 0; t < 400 && !s().crashed; t += FRAME) {
      if (phase === 'assist' && useAutopilotStore.getState().assist === null && t > 1) phase = 'flare'
      if (phase === 'flare') {
        const st = s()
        if (st.onGround) phase = 'roll'
        else {
          const target = st.heightAboveGround < 12 ? -0.8 : -2.2
          key('KeyS', st.verticalSpeed < target - 0.2)
          key('KeyW', st.verticalSpeed > target + 0.4 && st.heightAboveGround > 12)
          key('KeyF', st.heightAboveGround < 12)
        }
      }
      if (phase === 'roll') {
        for (const c of ['KeyS', 'KeyW', 'KeyR']) key(c, false)
        key('KeyF', true)
        key('KeyB', true)
        if (s().airspeed < 1) break
      }
      session.frame(FRAME, false)
    }
    const st = s()
    expect(phase).toBe('roll')
    expect(st.crashed).toBe(false)
    expect(st.airspeed).toBeLessThan(1)
    expect(onCarrierDeck(st.position.x, st.position.z)).toBe(true)
    const g = guidanceTo(end, st.position.x, st.position.y, st.position.z)
    expect(-g.distance).toBeLessThan(CARRIER_DECK.length)
  })
  it('a fresh spawn on the deck, and a catapult launch, do not trigger the wire banner', () => {
    useCarrierStore.setState({ event: null })
    const session = new FlightSession({ mode: 'freeFlight', aircraft: 'f22', place, onFinish: () => {} })
    session.reset('freeFlight', place)
    for (let t = 0; t < 8; t += FRAME) session.frame(FRAME, false)
    session.keyboard.keyDown('KeyR')
    for (let t = 0; t < 2; t += FRAME) session.frame(FRAME, false)
    session.keyboard.keyDown('KeyL')
    for (let t = 0; t < 8; t += FRAME) session.frame(FRAME, false)
    expect(useCarrierStore.getState().event).toBeNull()
  })

  it('can be spotted for a launch toward the stern, from the other end of the deck', () => {
    const ship = CARRIER_SHIPS[1]
    const home = { airportId: 'central', runwayEnd: '12' }
    const session = new FlightSession({ mode: 'freeFlight', aircraft: 'f22', place: home, onFinish: () => {} })
    session.reset('freeFlight', home)
    const rad = ship.headingDeg * DEG
    const d = { x: Math.sin(rad), z: -Math.cos(rad) }
    const back = 6250
    session.physics.reset({
      position: { x: ship.deckCenter.x - d.x * back, y: CARRIER_DECK.height + (back + 50) * Math.tan(3 * DEG) + 20, z: ship.deckCenter.z - d.z * back },
      headingDeg: ship.headingDeg,
      pitchDeg: 0,
      airspeed: getAircraft('f22').speeds.approach * 1.2,
      throttle: 0.5,
      flaps: 0,
      onGround: false,
      gearUp: true,
    })
    session.keyboard.reset({ throttle: 0.5, flaps: 0, trim: 0, gear: 0 })
    useAutopilotStore.getState().requestAssist()
    useCarrierStore.setState({ askSpot: false, spotPick: null })
    for (let t = 0; t < 200 && !useCarrierStore.getState().askSpot; t += FRAME) session.frame(FRAME, false)
    expect(useCarrierStore.getState().askSpot).toBe(true)
    const ends = useCarrierStore.getState().spotEnds
    expect(ends).toHaveLength(2)
    chooseSpot({ end: ends[1], lane: 'centre' })
    for (let t = 0; t < 1; t += FRAME) session.frame(FRAME, false)
    const p = session.physics.state.position
    const along = (p.x - ship.deckCenter.x) * d.x + (p.z - ship.deckCenter.z) * d.z
    expect(along).toBeLessThan(-100) // the track from the bow end, facing the stern, starts about 130 m aft of the middle
    session.keyboard.keyDown('KeyR')
    for (let t = 0; t < 2; t += FRAME) session.frame(FRAME, false)
    session.keyboard.keyDown('KeyL')
    for (let t = 0; t < 6; t += FRAME) session.frame(FRAME, false)
    expect(session.physics.state.crashed).toBe(false)
    expect(session.physics.state.groundSpeed).toBeGreaterThan(getAircraft('f22').speeds.rotate)
    expect(Math.abs(((session.physics.state.headingDeg - ship.headingDeg + 540) % 360) - 180)).toBeGreaterThan(170)
  })

  it('catches a wire on a carrier other than the one the flight started on, and announces it', () => {
    const ship = CARRIER_SHIPS[1]
    const home = { airportId: 'central', runwayEnd: '12' }
    const session = new FlightSession({ mode: 'freeFlight', aircraft: 'f22', place: home, onFinish: () => {} })
    session.reset('freeFlight', home)
    const rad = ship.headingDeg * DEG
    const d = { x: Math.sin(rad), z: -Math.cos(rad) }
    const back = 6250
    session.physics.reset({
      position: { x: ship.deckCenter.x - d.x * back, y: CARRIER_DECK.height + (back + 50) * Math.tan(3 * DEG) + 20, z: ship.deckCenter.z - d.z * back },
      headingDeg: ship.headingDeg,
      pitchDeg: 0,
      airspeed: getAircraft('f22').speeds.approach * 1.2,
      throttle: 0.5,
      flaps: 0,
      onGround: false,
      gearUp: true,
    })
    session.keyboard.reset({ throttle: 0.5, flaps: 0, trim: 0, gear: 0 })
    useAutopilotStore.getState().requestAssist()
    useCarrierStore.setState({ event: null })
    let td = 0
    for (let t = 0; t < 200 && !session.physics.state.crashed; t += FRAME) {
      session.frame(FRAME, false)
      if (session.physics.state.onGround && !td) td = session.physics.state.groundSpeed
      if (td && session.physics.state.groundSpeed < 1) break
    }
    expect(td).toBeGreaterThan(40)
    expect(useCarrierStore.getState().event?.kind).toBe('trap')
    expect(session.physics.state.groundSpeed).toBeLessThan(1)
    // A few seconds later the deck crew has spotted it on the catapult, and the next take-off is a catapult launch.
    for (let t = 0; t < 6; t += FRAME) session.frame(FRAME, false)
    expect(useCarrierStore.getState().askSpot).toBe(true)
    const before = { ...session.physics.state.position }
    chooseSpot({ end: useCarrierStore.getState().spotEnds[0], lane: 'port' })
    for (let t = 0; t < 1; t += FRAME) session.frame(FRAME, false)
    expect(useCarrierStore.getState().askSpot).toBe(false)
    expect(useAutopilotStore.getState().message).toMatch(/Spotted on the catapult/)
    expect(Math.hypot(session.physics.state.position.x - before.x, session.physics.state.position.z - before.z)).toBeGreaterThan(50)
    session.keyboard.keyDown('KeyR')
    for (let t = 0; t < 2; t += FRAME) session.frame(FRAME, false)
    session.keyboard.keyDown('KeyL')
    for (let t = 0; t < 6; t += FRAME) session.frame(FRAME, false)
    expect(session.physics.state.crashed).toBe(false)
    expect(session.physics.state.groundSpeed).toBeGreaterThan(getAircraft('f22').speeds.rotate)
  })

  it('the whole flight deck is solid, not only the landing lane, and the sea beyond it is not', () => {
    const t = getTerrainSampler()
    for (const ship of CARRIER_SHIPS) {
      const at = (port: number, bow: number) => ({ x: ship.origin.x + ship.left.x * port + ship.fwd.x * bow, z: ship.origin.z + ship.left.z * port + ship.fwd.z * bow })
      // Starboard of the lane, in the middle of the ship, and the stern and bow ends of the deck.
      for (const [port, bow] of [[-150, 0], [-100, 200], [-60, -380], [-60, 380], [-120, -200]]) {
        const p = at(port, bow)
        expect(carrierAt(p.x, p.z), `${ship.id} ${port},${bow}`).toBe(ship)
        expect(t.heightAt(p.x, p.z)).toBe(CARRIER_DECK.height)
      }
      for (const [port, bow] of [[-60, 470], [-60, -470], [-400, 0], [300, 0]]) {
        const p = at(port, bow)
        expect(carrierAt(p.x, p.z), `${ship.id} off ${port},${bow}`).toBeNull()
      }
    }
  })

  describe('the fleet', () => {
    it('has six carriers in the airport list, each in deep open water', () => {
      expect(CARRIER_SHIPS.length).toBe(6)
      for (const c of CARRIER_SHIPS) {
        expect(AIRPORTS.some((a) => a.id === c.id && a.class === 'carrier')).toBe(true)
        const t = getTerrainSampler()
        // Water all round the ship (the sea floor is far below the waterline).
        for (const [dx, dz] of [[700, 0], [-700, 0], [0, 700], [0, -700], [900, 900], [-900, -900]]) {
          expect(t.heightAt(c.deckCenter.x + dx, c.deckCenter.z + dz)).toBe(0)
          expect(t.surfaceAt(c.deckCenter.x + dx, c.deckCenter.z + dz)).toBe('water')
        }
        expect(t.heightAt(c.deckCenter.x, c.deckCenter.z)).toBe(CARRIER_DECK.height)
        expect(carrierAt(c.deckCenter.x, c.deckCenter.z)).toBe(c)
      }
    })

    it('keeps them far apart (so the flight from one to the next is a real trip) and away from every airport', () => {
      for (const a of CARRIER_SHIPS) {
        for (const b of CARRIER_SHIPS) if (a !== b) expect(Math.hypot(a.deckCenter.x - b.deckCenter.x, a.deckCenter.z - b.deckCenter.z)).toBeGreaterThan(20000)
        for (const ap of AIRPORTS) if (ap.class !== 'carrier') expect(Math.hypot(a.deckCenter.x - ap.center.x, a.deckCenter.z - ap.center.z)).toBeGreaterThan(8000)
      }
    })

    it('has the catapult at the bow end: the shot ends just short of the deck edge', () => {
      const left = CARRIER_DECK.length - (CATAPULT.start + CATAPULT.length)
      expect(left).toBeGreaterThan(15)
      expect(left).toBeLessThan(60)
    })

    for (const c of CARRIER_SHIPS) {
      it(`${c.name}: an F-22 is shot off the bow and flies away`, () => {
        const end = runwayEnds(AIRPORTS.find((a) => a.id === c.id)!)[0]
        const p = { airportId: c.id, runwayEnd: end.designator }
        const session = new FlightSession({ mode: 'takeoff', aircraft: 'f22', place: p, onFinish: () => {} })
        session.reset('takeoff', p)
        const st = () => session.physics.state
        // Held near the bow end of the deck, with only the shot's track and a little more ahead.
        const e = getRunwayEnd(c.id, end.designator)
        const d = headingVector(e.headingDeg)
        const alongStart = (st().position.x - e.threshold.x) * d.x + (st().position.z - e.threshold.z) * d.z
        expect(alongStart).toBeGreaterThan(CARRIER_DECK.length - 250)
        session.keyboard.keyDown('KeyR')
        for (let t = 0; t < 7; t += FRAME) session.frame(FRAME, false)
        session.keyboard.keyDown('KeyL')
        for (let t = 0; t < 8; t += FRAME) session.frame(FRAME, false)
        expect(st().crashed).toBe(false)
        expect(st().groundSpeed).toBeGreaterThan(getAircraft('f22').speeds.rotate)
        expect(st().position.y).toBeGreaterThan(CARRIER_DECK.height)
      })
    }
  })
})
