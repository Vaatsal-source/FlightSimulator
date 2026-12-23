// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { act, render } from '@testing-library/react'
import { useCareerStore } from '../../career/careerStore'
import { emptyProgress } from '../../career/types'
import { useGameStore } from '../../state/gameStore'
import { useMultiplayerStore } from '../../state/multiplayerStore'
import { OutcomeToast } from '../OutcomeToast'

it('says nothing of plain XP, and hides a promotion during radar flight without discarding it', () => {
  const plain = {
    title: 'Flight', xpGained: 25, progress: emptyProgress(), rankUp: null,
    achievements: [], certifications: [], afGained: 0, afRankUp: null,
  }
  useCareerStore.setState({ lastOutcome: plain })
  const none = render(<OutcomeToast />)
  expect(none.container.textContent).toBe('')
  none.unmount()
  const outcome = { ...plain, rankUp: { name: 'Captain' } as never }
  useCareerStore.setState({ lastOutcome: outcome })
  useGameStore.setState({ screen: 'flight' })
  useMultiplayerStore.setState({ mode: 'dogfight', status: 'inSky' })
  const ui = render(<OutcomeToast />)
  expect(ui.container.textContent).toBe('')
  expect(useCareerStore.getState().lastOutcome).toBe(outcome)
  act(() => useMultiplayerStore.setState({ status: 'idle' }))
  expect(ui.container.textContent).toContain('+25 XP')
  ui.unmount()
})
