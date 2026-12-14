// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { MainMenu } from '../MainMenu'

afterEach(cleanup)
beforeEach(() => sessionStorage.clear())

describe('the main menu opening animation', () => {
  it('plays when the game is opened, and not when the menu comes back from another page', () => {
    const first = render(<MainMenu />)
    expect(first.container.querySelector('.main-menu')!.className).not.toMatch(/no-intro/)
    first.unmount()
    const again = render(<MainMenu />)
    expect(again.container.querySelector('.main-menu')!.className).toMatch(/no-intro/)
  })

  it('does not play again after the page reloads in the same tab (a map switch)', async () => {
    vi.resetModules()
    const { MainMenu: Fresh } = await import('../MainMenu')
    const first = render(<Fresh />)
    expect(first.container.querySelector('.main-menu')!.className).not.toMatch(/no-intro/)
    first.unmount()
    // A reload starts the module again, but the tab remembers the animation was shown.
    vi.resetModules()
    const { MainMenu: Reloaded } = await import('../MainMenu')
    const after = render(<Reloaded />)
    expect(after.container.querySelector('.main-menu')!.className).toMatch(/no-intro/)
  })
})
