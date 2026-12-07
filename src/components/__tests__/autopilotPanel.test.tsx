// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { handleHotkey } from '../../input/hotkeys'
import { resetAutopilot, useAutopilotStore } from '../../state/autopilotStore'
import { useGameStore } from '../../state/gameStore'
import { getTelemetry, publishTelemetry } from '../../state/telemetry'
import { AutopilotPanel } from '../AutopilotPanel'

afterEach(cleanup)
beforeEach(() => {
  resetAutopilot()
  useAutopilotStore.setState({ takeoffRequests: 0, autolandRequests: 0, navRequests: 0, assistRequests: 0, navTarget: null })
  publishTelemetry({ ...getTelemetry(), aircraftId: 'a320', onGround: true, crashed: false, position: { x: 0, y: 40, z: 0 } })
})

describe('the autopilot panel and its keys', () => {
  it('shows the state and its buttons ask for each function', () => {
    render(<AutopilotPanel />)
    expect(screen.getByTestId('ap-status').textContent).toBe('Off')
    fireEvent.click(screen.getByRole('button', { name: /Take off/ }))
    expect(useAutopilotStore.getState().takeoffRequests).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: /Autoland/ }))
    expect(useAutopilotStore.getState().autolandRequests).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: /Land assist/ }))
    expect(useAutopilotStore.getState().assistRequests).toBe(1)
    // Fly to is for the air.
    expect(screen.getByRole('button', { name: /Fly there/ }).hasAttribute('disabled')).toBe(true)
  })

  it('lists the airports this aircraft can land at and remembers the choice', () => {
    publishTelemetry({ ...getTelemetry(), aircraftId: 'a320', onGround: false })
    render(<AutopilotPanel />)
    const select = screen.getByLabelText('Fly to airport') as HTMLSelectElement
    expect(select.options.length).toBeGreaterThan(5)
    // The short field is too short for an A320; Harbor is not.
    const labels = Array.from(select.options).map((o) => o.textContent ?? '')
    expect(labels.some((l) => l.includes('Harbor'))).toBe(true)
    expect(labels.some((l) => l.includes('Central Field'))).toBe(false)
    fireEvent.change(select, { target: { value: 'harbor' } })
    expect(useAutopilotStore.getState().navTarget).toBe('harbor')
    fireEvent.click(screen.getByRole('button', { name: /Fly there/ }))
    expect(useAutopilotStore.getState().navRequests).toBe(1)
  })

  it('keys 7, 8 and 9 do the same, in flight', () => {
    useGameStore.setState({ screen: 'flight', overlay: 'none' })
    handleHotkey('Digit8')
    handleHotkey('Digit7')
    handleHotkey('Digit9')
    const s = useAutopilotStore.getState()
    expect([s.takeoffRequests, s.navRequests, s.autolandRequests]).toEqual([1, 1, 1])
  })
})
