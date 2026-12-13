// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useGameStore } from '../gameStore'
import { remotePoses, sendLocalPose, sendRespawn, setFiring, soloSnapshot, useMultiplayerStore } from '../multiplayerStore'
import { act, cleanup, render, screen } from '@testing-library/react'
import { dropFlares, fireMissile, holdEject } from '../multiplayerStore'
import { onCombat, type CombatEvent } from '../combatFx'
import { MultiplayerHud } from '../../components/MultiplayerHud'
import { DogfightRadar } from '../../components/DogfightRadar'

beforeEach(() => {
  vi.useFakeTimers()
  useGameStore.setState(useGameStore.getInitialState(), true)
  useMultiplayerStore.getState().leaveSky()
  useMultiplayerStore.getState().setMode('dogfight', true)
})
afterEach(() => {
  useMultiplayerStore.getState().leaveSky()
  vi.useRealTimers()
})

const pose = { position: { x: 0, y: 3000, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 }, velocity: { x: 0, y: 0, z: -250 }, onGround: false, crashed: false }

describe('single-player dogfight in the store', () => {
  it('awards one kill for repeated terrain crash frames', () => {
    useMultiplayerStore.getState().startSoloDogfight('f22')
    sendLocalPose(pose)
    for (let i = 0; i < 5; i++) sendLocalPose({ ...pose, crashed: true, onGround: true })
    const combat = useMultiplayerStore.getState().combat
    expect(combat?.winner).toBe('ai')
    expect(combat?.entries[0].deaths).toBe(1)
    expect(combat?.entries[1].kills).toBe(1)
  })

  it('starts a match with the AI as the other pilot and flies the player from the runway', () => {
    useMultiplayerStore.getState().startSoloDogfight('f22')
    const s = useMultiplayerStore.getState()
    expect(s.status).toBe('inSky')
    expect(s.solo).toBe(true)
    expect(s.roster.map((p) => p.name)).toEqual(['You', 'AI Bandit'])
    expect(s.roster[1].aircraftId).not.toBe('f22')
    expect(s.combat?.entries).toHaveLength(2)
    expect(useGameStore.getState().screen).toBe('flight')
  })

  it('makes the AI fly: its pose reaches the renderer, and it follows the player', () => {
    useMultiplayerStore.getState().startSoloDogfight('f22')
    sendLocalPose(pose)
    vi.advanceTimersByTime(500)
    expect(remotePoses.has('ai')).toBe(true)
  })

  it('shooting with nothing in front does nothing; respawning restores health; leaving ends the match', () => {
    useMultiplayerStore.getState().startSoloDogfight('f18')
    sendLocalPose(pose)
    vi.advanceTimersByTime(200)
    setFiring(true)
    vi.advanceTimersByTime(300)
    setFiring(false)
    expect(useMultiplayerStore.getState().combat?.entries.find((e) => e.id === 'ai')?.health).toBe(100)
    sendRespawn()
    expect(useMultiplayerStore.getState().combat?.entries.find((e) => e.id === 'me')?.health).toBe(100)
    useMultiplayerStore.getState().leaveSky()
    expect(useMultiplayerStore.getState().status).toBe('idle')
    expect(useMultiplayerStore.getState().solo).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })
})


describe('dogfight weapons through the store', () => {
  it('missiles and guns fire at will (a missile needs no lock); flares drop as often as you press; eject needs a deliberate hold', () => {
    const seen: CombatEvent[] = []
    const off = onCombat((e) => seen.push(e))
    useMultiplayerStore.getState().startSoloDogfight('f22')
    sendLocalPose(pose)
    vi.advanceTimersByTime(300)

    // No lock needed: the missile goes out unguided (once; the pause blocks the next).
    fireMissile()
    expect(seen.filter((e) => e.kind === 'launchMine')).toHaveLength(1)
    expect(useMultiplayerStore.getState().soloView?.missiles_left).toBe(3)
    fireMissile()
    expect(useMultiplayerStore.getState().notice?.text).toMatch(/not ready/)
    expect(seen.filter((e) => e.kind === 'launchMine')).toHaveLength(1)

    // The guns fire with nothing in front of them.
    setFiring(true)
    vi.advanceTimersByTime(300)
    setFiring(false)
    expect(seen.some((e) => e.kind === 'gunFire')).toBe(true)

    dropFlares()
    vi.advanceTimersByTime(100)
    dropFlares()
    vi.advanceTimersByTime(100)
    dropFlares()
    expect(seen.filter((e) => e.kind === 'flareMine')).toHaveLength(3)
    expect(useMultiplayerStore.getState().soloView?.flares_left).toBe(12)

    // Letting go early cancels the eject; holding it does it, once.
    holdEject(true)
    expect(useMultiplayerStore.getState().ejecting).toBe(true)
    vi.advanceTimersByTime(300)
    holdEject(false)
    vi.advanceTimersByTime(1000)
    expect(useMultiplayerStore.getState().pendingCrash).toBeNull()
    holdEject(true)
    vi.advanceTimersByTime(800)
    expect(useMultiplayerStore.getState().pendingCrash).toMatch(/^Ejected/)
    expect(seen.some((e) => e.kind === 'ejected')).toBe(true)
    // The score is unchanged and the AI got no kill.
    expect(useMultiplayerStore.getState().soloView?.score).toBe(0)
    expect(useMultiplayerStore.getState().combat?.entries.find((e) => e.id === 'ai')?.kills).toBe(0)
    off()
  })

  it('shows integrity as a percentage, with ammunition and score, not a health bar', () => {
    useMultiplayerStore.getState().startSoloDogfight('f22')
    sendLocalPose(pose)
    vi.advanceTimersByTime(300)
    render(<MultiplayerHud />)
    expect(screen.getByText('Aircraft integrity')).toBeTruthy()
    expect(screen.getByText('100%')).toBeTruthy()
    expect(screen.getByText(/Missiles 4\/4/)).toBeTruthy()
    expect(screen.getByText(/Flares 15\/15/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Eject/ })).toBeTruthy()
    cleanup()
  })

  it('the radar shows at the bottom right in every view, the cockpit included', () => {
    useMultiplayerStore.getState().startSoloDogfight('f22')
    useGameStore.setState({ cameraMode: 'chase' })
    const { unmount } = render(<DogfightRadar />)
    expect(screen.getByRole('img', { name: /Radar/ })).toBeTruthy()
    act(() => useGameStore.setState({ cameraMode: 'cockpit' }))
    expect(screen.getByRole('img', { name: /Radar/ })).toBeTruthy()
    act(() => useGameStore.setState({ cameraMode: 'free' }))
    expect(screen.getByRole('img', { name: /Radar/ })).toBeTruthy()
    unmount()
  })

  it('the whole fight, the AI included, stands still while the game is paused', () => {
    useMultiplayerStore.getState().startSoloDogfight('f22')
    useGameStore.setState({ screen: 'flight', paused: false })
    const ingest = vi.spyOn(remotePoses, 'ingest')
    act(() => void vi.advanceTimersByTime(2000))
    expect(ingest).toHaveBeenCalled()
    useGameStore.setState({ paused: true })
    ingest.mockClear()
    const frozen = JSON.stringify(soloSnapshot())
    act(() => void vi.advanceTimersByTime(20000))
    // No game step ran: nothing new for the renderer and the weapons and cooldowns are as they were.
    expect(ingest).not.toHaveBeenCalled()
    expect(JSON.stringify(soloSnapshot())).toBe(frozen)
    useGameStore.setState({ paused: false })
    act(() => void vi.advanceTimersByTime(500))
    expect(ingest).toHaveBeenCalled()
    ingest.mockRestore()
  })

  it('a duel is first kill wins (target 1) and Multi-Fight has no target (0); the HUD says which', () => {
    useMultiplayerStore.getState().setSoloMode('duel')
    useMultiplayerStore.getState().startSoloDogfight('f22')
    expect(useMultiplayerStore.getState().combat?.target).toBe(1)
    const duel = render(<MultiplayerHud />)
    expect(screen.getByText('first kill wins')).toBeTruthy()
    duel.unmount()
    useMultiplayerStore.getState().setSoloMode('multi')
    useMultiplayerStore.getState().startSoloDogfight('f22')
    expect(useMultiplayerStore.getState().combat?.target).toBe(0)
    render(<MultiplayerHud />)
    expect(screen.getByText('Multi-Fight')).toBeTruthy()
    useMultiplayerStore.getState().setSoloMode('duel')
  })
})
