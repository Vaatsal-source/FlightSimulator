// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { MainMenu } from '../MainMenu'

afterEach(cleanup)

describe('the main menu opening animation', () => {
  it('plays when the game is opened, and not when the menu comes back from another page', () => {
    const first = render(<MainMenu />)
    expect(first.container.querySelector('.main-menu')!.className).not.toMatch(/no-intro/)
    first.unmount()
    const again = render(<MainMenu />)
    expect(again.container.querySelector('.main-menu')!.className).toMatch(/no-intro/)
  })
})
