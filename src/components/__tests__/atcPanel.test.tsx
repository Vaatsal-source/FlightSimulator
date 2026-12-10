// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { getAirport } from '../../config/airports'
import { headingVector, runwayEnds } from '../../game/airportGeometry'
import type { AtcInput } from '../../game/atc'
import { initialAtc } from '../../game/atc'
import { atcAvailable, useAtcStore } from '../../state/atcStore'
import { useGameStore } from '../../state/gameStore'
import { useMultiplayerStore } from '../../state/multiplayerStore'
import { AtcPanel } from '../AtcPanel'

const apt = getAirport('central')
const end = runwayEnds(apt)[0]
const d = headingVector(end.headingDeg)
const onRunway: AtcInput = {
  simTime: 10,
  x: end.threshold.x + d.x * 300,
  z: end.threshold.z + d.z * 300,
  headingDeg: end.headingDeg,
  altitudeM: apt.elevation,
  aglM: 0,
  groundSpeedMs: 0,
  verticalSpeedMs: 0,
  onGround: true,
  gearDown: true,
  engineRunning: true,
  wind: { fromDeg: end.headingDeg, speed: 4 },
  aircraft: 'a320',
  weather: 'clear',
  timeOfDay: 'noon',
  groundOps: false,
}

beforeEach(() => {
  useGameStore.setState(useGameStore.getInitialState(), true)
  useGameStore.setState({ screen: 'flight', mode: 'freeFlight' })
  useMultiplayerStore.setState({ mode: 'free', status: 'idle' })
  useAtcStore.setState({ atc: initialAtc(), input: onRunway, open: false, voice: false })
})
afterEach(cleanup)

describe('the ATC panel', () => {
  it('offers the requests that fit the situation, and answers when one is made', () => {
    render(<AtcPanel />)
    expect(screen.getByRole('button', { name: 'Request taxi' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Request taxi' }))
    expect(screen.getByTestId('atc-status').textContent).toMatch(/Taxi cleared · RWY \d\d/)
    expect(screen.getByRole('status').textContent).toMatch(/taxi to the holding point/)
    fireEvent.click(screen.getByRole('button', { name: 'Ready for take-off' }))
    expect(screen.getByTestId('atc-status').textContent).toMatch(/Cleared for take-off/)
  })
  it('opens to the whole radio log and every request', () => {
    render(<AtcPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Request taxi' }))
    expect(screen.queryByRole('list', { name: 'Radio log' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Show all ATC options/ }))
    expect(screen.getByRole('list', { name: 'Radio log' }).textContent).toMatch(/You: .*request taxi/)
    act(() => useAtcStore.setState({ voice: false }))
  })
  it('lets a pilot in the air ask for a landing and declare a MAYDAY', () => {
    act(() => useAtcStore.setState({ input: { ...onRunway, onGround: false, aglM: 900, altitudeM: apt.elevation + 900, x: end.threshold.x - d.x * 15000, z: end.threshold.z - d.z * 15000, groundSpeedMs: 80 } }))
    render(<AtcPanel />)
    expect(screen.getByRole('button', { name: 'Request landing' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'MAYDAY' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Request landing' }))
    expect(screen.getByTestId('atc-status').textContent).toMatch(/On approach · RWY \d\d/)
  })
})

describe('the ATC panel: violations', () => {
  it('says so when an instruction has been broken', () => {
    act(() => useAtcStore.setState({ atc: { ...initialAtc(), violations: 2 } }))
    render(<AtcPanel />)
    expect(screen.getByTestId('atc-violation').textContent).toMatch(/violations: 2.*reduced XP/)
  })
  it('judges a touchdown once: a violation is counted for the career and a second look finds nothing new', () => {
    const s = initialAtc()
    act(() => useAtcStore.setState({ atc: { ...s, assigned: { airportId: apt.id, runway: end.designator, kind: 'arrive' }, clearance: 'approach' } }))
    const mid = { x: end.threshold.x + d.x * 400, z: end.threshold.z + d.z * 400 }
    expect(useAtcStore.getState().judgeLanding(mid.x, mid.z, end.headingDeg)).toBe('violation')
    expect(useAtcStore.getState().violations()).toBe(1)
    expect(useAtcStore.getState().judgeLanding(mid.x, mid.z, end.headingDeg)).toBe('none')
    expect(useAtcStore.getState().violations()).toBe(1)
  })
})

describe('the ATC setting', () => {
  it('is on by default and switches the whole thing off, panel and judging included', () => {
    expect(useGameStore.getState().settings.atc).toBe(true)
    expect(atcAvailable()).toBe(true)
    useGameStore.getState().updateSettings({ atc: false })
    expect(atcAvailable()).toBe(false)
    const { container } = render(<AtcPanel />)
    expect(container.textContent).toBe('')
    useGameStore.getState().updateSettings({ atc: true })
    expect(atcAvailable()).toBe(true)
  })
})

describe('where air traffic control is available', () => {
  it('in every mode except the dogfight, the rally races and the ring course', () => {
    for (const mode of ['freeFlight', 'gate', 'arrival', 'takeoff', 'landing', 'job', 'lessonTakeoff', 'lessonLanding', 'lessonCircuit'] as const) {
      useGameStore.setState({ mode, job: null })
      expect(atcAvailable(), mode).toBe(true)
    }
    useGameStore.setState({ mode: 'rings' })
    expect(atcAvailable()).toBe(false)
    useGameStore.setState({ mode: 'job', job: { race: { kind: 'rally' } } as never })
    expect(atcAvailable()).toBe(false)
    useGameStore.setState({ mode: 'job', job: { race: { kind: 'reno' } } as never })
    expect(atcAvailable()).toBe(true)
    useGameStore.setState({ mode: 'freeFlight', job: null })
    useMultiplayerStore.setState({ mode: 'dogfight', status: 'inSky' })
    expect(atcAvailable()).toBe(false)
  })
  it('the panel is not drawn where there is none', () => {
    useGameStore.setState({ mode: 'rings' })
    const { container } = render(<AtcPanel />)
    expect(container.textContent).toBe('')
  })
})
