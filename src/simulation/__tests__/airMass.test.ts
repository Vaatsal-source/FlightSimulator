import { expect, it } from 'vitest'
import { AirMass, CLOUD_BANDS } from '../airMass'
import { createFlatTerrain } from '../flatTerrain'
import { airSpawn, DT, groundSpawn, makePhysics } from './helpers'

const terrain = createFlatTerrain(0)
const wind = { x: 9, z: 0, speed: 9, fromDeg: 270 }

it('crosses three separated layers and emerges above the rain', () => {
  expect(CLOUD_BANDS.map(band => band.height - band.depth)).toEqual([3000, 6000, 10000])
  const air = new AirMass()
  air.weather = 'thunderstorm'
  air.reset()
  const state = makePhysics(airSpawn(65)).state
  for (const band of CLOUD_BANDS) {
    state.position.y = state.heightAboveGround = band.height
    air.update(state, wind, terrain, 1, false, DT)
    expect(air.density).toBeGreaterThan(0)
    expect(air.density).toBeLessThanOrEqual(band.opacity)
    if (band === CLOUD_BANDS[0]) expect(air.rain).toBeGreaterThan(0)
    state.position.y = state.heightAboveGround = band.height + band.depth + 100
    air.update(state, wind, terrain, 1, false, DT)
    expect(air.density).toBe(0)
    expect(air.rain).toBe(0)
  }
})

it('keeps runway wind stable, accumulates drift and clears it on restart', () => {
  const air = new AirMass()
  const state = makePhysics(groundSpawn()).state
  air.update(state, wind, terrain, 1, false, DT)
  expect(air.windX).toBe(wind.x)
  expect(air.vertical).toBe(0)
  expect(air.gust).toBe(0)
  expect(air.dx).toBeCloseTo(wind.x * DT)
  air.reset()
  expect(air.dx).toBe(0)
  expect(air.density).toBe(0)
})

it('applies altitude shear and changing gusts while preserving calm flight', () => {
  const air = new AirMass()
  const state = makePhysics(airSpawn(65, { position: { x: 0, y: 10000, z: 0 } })).state
  air.update(state, wind, terrain, 1, false, DT)
  expect(air.windX).toBeGreaterThan(wind.speed)
  const initial = air.gust
  state.simTime += 2
  air.update(state, wind, terrain, 1, false, DT)
  expect(air.gust).not.toEqual(initial)
  air.update(state, { ...wind, x: 0, speed: 0 }, terrain, 1, false, DT)
  expect(air.windX).toBe(0)
  expect(air.vertical).toBe(0)
})
