// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// (aircraft catalogue imports are no longer needed here)
import type { FlightResult } from '../../game/types'
import { useAutopilotStore } from '../../state/autopilotStore'
import { DEFAULT_SETTINGS, useGameStore } from '../../state/gameStore'
import { INITIAL_TELEMETRY, publishTelemetry, resetTelemetry } from '../../state/telemetry'
import { GameUI } from '../GameUI'

const result: FlightResult = {
  mode: 'landing',
  outcome: 'success',
  headline: 'Smooth landing!',
  reason: 'Touched down gently',
  score: 870,
  timeSec: 125,
  stats: [
    { label: 'Touchdown speed', value: 30, kind: 'speed' },
    { label: 'Sink rate', value: -1.5, kind: 'verticalSpeed' },
  ],
}

function reset(patch: Partial<ReturnType<typeof useGameStore.getState>> = {}) {
  useGameStore.setState({
    screen: 'mainMenu',
    overlay: 'none',
    mode: 'freeFlight',
    paused: false,
    cameraMode: 'chase',
    flightId: 0,
    result: null,
    newBest: false,
    bestScores: {},
    settings: { ...DEFAULT_SETTINGS },
    ...patch,
  })
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const state = () => useGameStore.getState()

beforeEach(() => {
  reset()
  resetTelemetry()
})
afterEach(cleanup)

describe('main menu', () => {
  it('shows the title and buttons that trigger store actions', () => {
    render(<GameUI />)
    expect(screen.getByText('Skybound')).toBeTruthy()
    click('Settings')
    // Settings is a page of its own (/settings), not a pop-up.
    expect(state().screen).toBe('settings')
    expect(state().overlay).toBe('none')
    cleanup()
    reset()
    render(<GameUI />)
    click('Controls')
    // The main menu opens the Controls page (every key, and a way to change any of them), not a pop-up.
    expect(state().screen).toBe('keybindings')
    expect(state().overlay).toBe('none')
  })

  it('Fly opens the page with Commercial Flight and Career, which leads to the aircraft page', () => {
    render(<GameUI />)
    click('Fly')
    expect(state().screen).toBe('flyHub')
    expect(screen.getByRole('button', { name: 'Commercial Flight' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Career' })).toBeTruthy()
    click('Commercial Flight')
    expect(state().screen).toBe('modeSelect')
    // The hangar is grouped by type.
    expect(screen.getByRole('group', { name: 'Fighter aircraft' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Jets' })).toBeTruthy()
  })

  it('time-of-day chips update the setting', () => {
    render(<GameUI />)
    const group = screen.getByRole('radiogroup', { name: 'Time of day' })
    fireEvent.click(within(group).getByRole('radio', { name: 'Evening' }))
    expect(state().settings.timeOfDay).toBe('evening')
    expect(within(group).getByRole('radio', { name: 'Evening' }).getAttribute('aria-checked')).toBe('true')
  })

  it('the main menu has no Quick Flight, no plane picker and no pilot log', () => {
    render(<GameUI />)
    expect(screen.queryByRole('button', { name: 'Quick Flight' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Next aircraft' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Pilot log' })).toBeNull()
  })
})

describe('mode select', () => {
  it('starts the chosen mode and shows best score', () => {
    reset({ screen: 'modeSelect', bestScores: { gate: 640 } })
    render(<GameUI />)
    expect(screen.getByText('Gate Departure')).toBeTruthy()
    // No Gate Arrival and no Ring Course on the Commercial Flight page.
    expect(screen.queryByText('Gate Arrival')).toBeNull()
    expect(screen.queryByText(/Ring/)).toBeNull()
    // Take-off and landing challenges are no longer offered.
    expect(screen.queryByText('Landing Challenge')).toBeNull()
    expect(screen.queryByText('Take-off Challenge')).toBeNull()
    expect(screen.getByText('Best 640')).toBeTruthy()
    expect(screen.getAllByText(/^Best /)).toHaveLength(1)
    fireEvent.click(within(screen.getByRole('article', { name: 'Gate Departure' })).getByRole('button', { name: /Start/ }))
    expect(state().screen).toBe('flight')
    expect(state().mode).toBe('gate')
  })

  it('fighters, heavy military aircraft, gliders and seaplanes get no Dock Departure or gate mode; the jets and airliners keep Gate Departure', () => {
    for (const aircraftId of ['f18', 'c17', 'glider', 'seaplane'] as const) {
      cleanup()
      reset({ screen: 'modeSelect', aircraftId })
      render(<GameUI />)
      expect(screen.queryByText('Dock Departure'), aircraftId).toBeNull()
      expect(screen.queryByText('Gate Departure'), aircraftId).toBeNull()
      expect(screen.queryByText('Gate Arrival'), aircraftId).toBeNull()
      expect(screen.getByText('Free Flight'), aircraftId).toBeTruthy()
    }
    for (const aircraftId of ['a320', 'global8000'] as const) {
      cleanup()
      reset({ screen: 'modeSelect', aircraftId })
      render(<GameUI />)
      expect(screen.getByText('Gate Departure'), aircraftId).toBeTruthy()
    }
  })

  it('Back returns to the Fly page', () => {
    reset({ screen: 'modeSelect' })
    render(<GameUI />)
    click('Back')
    expect(state().screen).toBe('flyHub')
  })
})

describe('flight screen', () => {
  it('HUD shows formatted airspeed and altitude', () => {
    reset({ screen: 'flight' })
    render(<GameUI />)
    act(() => {
      publishTelemetry({ ...INITIAL_TELEMETRY, airspeed: 50, altitude: 1000, onGround: false, heightAboveGround: 100 })
    })
    expect(screen.getByTestId('hud-airspeed').textContent).toBe('97 kt')
    expect(screen.getByTestId('hud-altitude').textContent).toBe('3,281 ft')
    expect(screen.getByTestId('hud-agl').textContent).toBe('328 ft')
  })

  it('shows the landing coach on approach and the touchdown verdict after landing', () => {
    reset({ screen: 'flight' })
    render(<GameUI />)
    expect(screen.queryByTestId('landing-coach')).toBeNull()
    act(() => {
      publishTelemetry({
        ...INITIAL_TELEMETRY,
        onGround: false,
        heightAboveGround: 120,
        airspeed: 60,
        verticalSpeed: -2,
        gearPosition: 1,
        nav: { nearest: null, approach: { code: 'FSCF', runway: '36', distance: 2000, lateral: 0, vertical: 0 } },
      })
    })
    expect(screen.getByTestId('landing-coach').textContent).toMatch(/too fast/i)
    // Quiet while the landing assist flies the approach.
    act(() => useAutopilotStore.setState({ assist: { runway: 'FSCF 36', lateral: 0, vertical: 0, goingAround: false, phase: 'approach', autoland: false } }))
    expect(screen.queryByTestId('landing-coach')).toBeNull()
    act(() => useAutopilotStore.setState({ assist: null }))
    act(() => {
      publishTelemetry({ ...INITIAL_TELEMETRY, onGround: true, simTime: 10, touchdown: { sink: 0.4, simTime: 9 } })
    })
    expect(screen.getByTestId('landing-verdict').textContent).toContain('Smooth landing!')
  })

  it('uses metric units', () => {
    reset({ screen: 'flight', settings: { ...DEFAULT_SETTINGS, units: 'metric' } })
    render(<GameUI />)
    act(() => {
      publishTelemetry({ ...INITIAL_TELEMETRY, airspeed: 50, altitude: 1000 })
    })
    expect(screen.getByTestId('hud-airspeed').textContent).toBe('180 km/h')
    expect(screen.getByTestId('hud-altitude').textContent).toBe('1,000 m')
  })

  it('shows warnings and challenge progress', () => {
    reset({ screen: 'flight' })
    render(<GameUI />)
    act(() => {
      publishTelemetry({
        ...INITIAL_TELEMETRY,
        stalled: true,
        crashed: true,
        crashReason: 'Wingtip strike',
        challenge: {
          mode: 'rings',
          objective: 'Fly through ring',
          detail: 'Ring 3 of 9',
          fraction: 0.33,
          elapsed: 65,
          timeLimit: 360,
          status: 'active',
        },
      })
    })
    expect(screen.getByText('Wingtip strike')).toBeTruthy()
    expect(screen.getByText('Fly through ring')).toBeTruthy()
    expect(screen.getByText('Ring 3 of 9')).toBeTruthy()
    expect(screen.getByText('1:05 / 6:00')).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('33')
  })

  it('camera buttons set the camera mode', () => {
    reset({ screen: 'flight' })
    render(<GameUI />)
    click('Cockpit camera')
    expect(state().cameraMode).toBe('cockpit')
    click('Free camera')
    expect(state().cameraMode).toBe('free')
  })

  it('hides HUD and instruments per settings', () => {
    reset({ screen: 'flight', settings: { ...DEFAULT_SETTINGS, showHud: false, showInstruments: false } })
    render(<GameUI />)
    expect(screen.queryByTestId('hud')).toBeNull()
    expect(screen.queryByTestId('instrument-panel')).toBeNull()
  })

  it('renders six instruments reading telemetry', () => {
    reset({ screen: 'flight' })
    render(<GameUI />)
    act(() => {
      publishTelemetry({ ...INITIAL_TELEMETRY, airspeed: 50, bankDeg: 20, pitchDeg: 5, rpm: 2300 })
    })
    expect(screen.getByRole('img', { name: 'Airspeed 97 kt' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Tachometer 2300 rpm' })).toBeTruthy()
    expect(screen.getAllByRole('img').length).toBe(6)
  })
})

describe('pause menu', () => {
  beforeEach(() => reset({ screen: 'flight', paused: true, flightId: 3 }))

  it('Resume', () => {
    render(<GameUI />)
    click('Resume')
    expect(state().paused).toBe(false)
  })
  it('Restart', () => {
    render(<GameUI />)
    click('Restart')
    expect(state().flightId).toBe(4)
    expect(state().paused).toBe(false)
  })
  it('Settings and Controls overlays sit above the pause menu', () => {
    render(<GameUI />)
    click('Settings')
    expect(state().overlay).toBe('settings')
    expect(screen.getByRole('dialog', { name: 'Paused' })).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy()
  })
  it('Main Menu', () => {
    render(<GameUI />)
    click('Main Menu')
    expect(state().screen).toBe('mainMenu')
  })
})

describe('results screen', () => {
  it('shows result details and new best badge', () => {
    reset({ screen: 'results', result, newBest: true, bestScores: { landing: 870 } })
    render(<GameUI />)
    expect(screen.getByText('Smooth landing!')).toBeTruthy()
    expect(screen.getByText('Touched down gently')).toBeTruthy()
    expect(screen.getByTestId('result-score').textContent).toBe('870')
    expect(screen.getByText('New best!')).toBeTruthy()
    expect(screen.getByTestId('result-best').textContent).toBe('870')
    expect(screen.getByText('2:05')).toBeTruthy()
    expect(screen.getByText('58 kt')).toBeTruthy()
    expect(screen.getByText('-300 ft/min')).toBeTruthy()
  })

  it('no badge when not a new best', () => {
    reset({ screen: 'results', result, newBest: false })
    render(<GameUI />)
    expect(screen.queryByText('New best!')).toBeNull()
  })

  it('Retry, Choose Mode, Main Menu', () => {
    reset({ screen: 'results', result, flightId: 1 })
    render(<GameUI />)
    click('Retry')
    expect(state().screen).toBe('flight')
    expect(state().flightId).toBe(2)
    reset({ screen: 'results', result })
    cleanup()
    render(<GameUI />)
    click('Choose Mode')
    expect(state().screen).toBe('modeSelect')
    reset({ screen: 'results', result })
    cleanup()
    render(<GameUI />)
    click('Main Menu')
    expect(state().screen).toBe('mainMenu')
  })
})

describe('settings overlay', () => {
  beforeEach(() => reset({ overlay: 'settings' }))

  it('updates quality, units and camera', () => {
    render(<GameUI />)
    fireEvent.click(screen.getByRole('radio', { name: 'High' }))
    expect(state().settings.quality).toBe('high')
    fireEvent.click(screen.getByRole('radio', { name: 'Metric' }))
    expect(state().settings.units).toBe('metric')
    fireEvent.click(screen.getByRole('radio', { name: 'Cockpit' }))
    expect(state().settings.defaultCamera).toBe('cockpit')
  })

  it('updates toggles and sensitivity', () => {
    render(<GameUI />)
    fireEvent.click(screen.getByLabelText('Invert pitch'))
    expect(state().settings.invertPitch).toBe(true)
    fireEvent.click(screen.getByLabelText('Show HUD'))
    expect(state().settings.showHud).toBe(false)
    fireEvent.click(screen.getByLabelText('Show instruments'))
    expect(state().settings.showInstruments).toBe(false)
    fireEvent.change(screen.getByLabelText(/Mouse sensitivity/), { target: { value: '2.5' } })
    expect(state().settings.mouseSensitivity).toBe(2.5)
  })

  it('reset to defaults', () => {
    render(<GameUI />)
    fireEvent.click(screen.getByRole('radio', { name: 'Low' }))
    click('Reset to defaults')
    expect(state().settings).toEqual(DEFAULT_SETTINGS)
  })

  it('clear best scores needs confirmation', () => {
    reset({ overlay: 'settings', bestScores: { rings: 500 } })
    render(<GameUI />)
    click('Clear best scores')
    expect(state().bestScores).toEqual({ rings: 500 })
    click('Cancel')
    expect(state().bestScores).toEqual({ rings: 500 })
    click('Clear best scores')
    click('Yes, clear')
    expect(state().bestScores).toEqual({})
  })

  it('Close', () => {
    render(<GameUI />)
    click('Close')
    expect(state().overlay).toBe('none')
  })
})

describe('controls overlay', () => {
  it('lists key bindings and closes', () => {
    reset({ overlay: 'controls' })
    render(<GameUI />)
    expect(screen.getByText('Esc or P')).toBeTruthy()
    expect(screen.getByText('B or Space')).toBeTruthy()
    click('Close')
    expect(state().overlay).toBe('none')
  })
})
