// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { WORLD } from '../../config/world'
import { MapPreview } from '../WorldMap'

afterEach(cleanup)

const viewWidth = (): number => Number((screen.getByTestId('preview').getAttribute('viewBox') ?? '').split(' ')[2])

describe('map zoom', () => {
  it('starts on the whole map, zooms in and out with the buttons and the wheel, and resets', () => {
    render(<MapPreview minRunway={0} />)
    expect(viewWidth()).toBe(WORLD.terrainSize)
    expect(screen.getByRole('button', { name: 'Zoom out' }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    const zoomed = viewWidth()
    expect(zoomed).toBeLessThan(WORLD.terrainSize)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(viewWidth()).toBeLessThan(zoomed)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(viewWidth()).toBeCloseTo(zoomed, 3)
    fireEvent.wheel(screen.getByTestId('preview'), { deltaY: -100 })
    expect(viewWidth()).toBeLessThan(zoomed)
    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
    expect(viewWidth()).toBe(WORLD.terrainSize)
  })

  it('never zooms past 16 times and the view stays on the map', () => {
    render(<MapPreview minRunway={0} />)
    for (let i = 0; i < 30; i++) fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(viewWidth()).toBeCloseTo(WORLD.terrainSize / 16, 3)
    const [x, y] = (screen.getByTestId('preview').getAttribute('viewBox') ?? '').split(' ').map(Number)
    expect(Math.abs(x)).toBeLessThanOrEqual(WORLD.terrainSize / 2)
    expect(Math.abs(y)).toBeLessThanOrEqual(WORLD.terrainSize / 2)
  })
})
