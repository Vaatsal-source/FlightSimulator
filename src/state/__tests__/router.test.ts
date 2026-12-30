// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { addressFor, pageFromPath, parentPage, screenFromPath } from '../router'
import { useMultiplayerStore } from '../multiplayerStore'

describe('page addresses', () => {
  it('gives every menu page its own address and reads it back', () => {
    for (const [path, screen] of [['/', 'mainMenu'], ['/fly', 'flyHub'], ['/fly/airport', 'commercialAirport'], ['/fly/aircraft', 'commercialAircraft'], ['/fly/mode', 'modeSelect'], ['/commercial', 'commercial'], ['/flight-school', 'flightSchool'], ['/multiplayer', 'multiplayer'], ['/online', 'multiplayerHub'], ['/career', 'career'], ['/manual', 'manual'], ['/settings', 'settings'], ['/controls/keys', 'keybindings']] as const) {
      expect(screenFromPath(path)).toBe(screen)
      expect(screenFromPath(`${path}/`)).toBe(path === '/' ? 'mainMenu' : screen)
      expect(addressFor(screen, '')).toBe(path)
    }
  })

  it('opens the hub for a flight address (a flight cannot be resumed) and nothing for an unknown one', () => {
    expect(screenFromPath('/flight')).toBe('flyHub')
    expect(screenFromPath('/results')).toBe('flyHub')
    expect(screenFromPath('/nope')).toBeNull()
  })

  it('keeps the world in every address and puts the multiplayer mode in the multiplayer one', () => {
    expect(addressFor('career', '?world=naval&tab=logbook')).toBe('/career?world=naval&tab=logbook')
    expect(addressFor('flyHub', '?world=war&tab=logbook')).toBe('/fly?world=war')
    useMultiplayerStore.getState().setMode('dogfight')
    useMultiplayerStore.getState().setTeams(true)
    expect(addressFor('multiplayer', '')).toBe('/multiplayer?mode=dogfight&teams=1')
    expect(parentPage({ screen: 'multiplayer' })).toEqual({ screen: 'multiplayerHub', hub: 'onlineMode' })
    useMultiplayerStore.getState().setTeams(false)
    useMultiplayerStore.getState().setMode('dogfight', true)
    expect(addressFor('multiplayer', '?world=desert')).toBe('/multiplayer?world=desert&mode=dogfight&solo=1')
    useMultiplayerStore.getState().setMode('free')
    expect(addressFor('multiplayer', '')).toBe('/multiplayer')
  })

  it('gives the pages of the Multiplayer menu their own addresses, and Back climbs out of them one by one', () => {
    expect(pageFromPath('/online')).toEqual({ screen: 'multiplayerHub', hub: 'modes' })
    expect(pageFromPath('/online/dogfight')).toEqual({ screen: 'multiplayerHub', hub: 'dogfight' })
    expect(pageFromPath('/online/dogfight/leaderboard')).toEqual({ screen: 'multiplayerHub', hub: 'board' })
    expect(addressFor('multiplayerHub', '', 'board')).toBe('/online/dogfight/leaderboard')
    expect(parentPage({ screen: 'multiplayerHub', hub: 'board' })).toEqual({ screen: 'multiplayerHub', hub: 'dogfight' })
    expect(parentPage({ screen: 'multiplayerHub', hub: 'dogfight' })).toEqual({ screen: 'multiplayerHub', hub: 'modes' })
    expect(parentPage({ screen: 'multiplayerHub', hub: 'onlineMode' })).toEqual({ screen: 'multiplayerHub', hub: 'dogfight' })
    expect(pageFromPath('/online/dogfight/online')).toEqual({ screen: 'multiplayerHub', hub: 'onlineMode' })
    expect(parentPage({ screen: 'multiplayerHub', hub: 'modes' })).toEqual({ screen: 'mainMenu' })
    expect(parentPage({ screen: 'mainMenu' })).toBeNull()
    useMultiplayerStore.getState().setMode('dogfight', true)
    expect(parentPage({ screen: 'multiplayer' })).toEqual({ screen: 'multiplayerHub', hub: 'dogfight' })
    useMultiplayerStore.getState().setMode('free')
    expect(parentPage({ screen: 'multiplayer' })).toEqual({ screen: 'multiplayerHub', hub: 'modes' })
  })
})
