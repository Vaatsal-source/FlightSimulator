import { describe, expect, it } from 'vitest'
import { DogfightWeapons, type Combatant } from '../dogfightWeapons'

const fighter = (id: string, z: number, over: Partial<Combatant> = {}): Combatant => ({
  id,
  pos: { x: 0, y: 3000, z },
  vel: { x: 0, y: 0, z: -200 },
  q: { x: 0, y: 0, z: 0, w: 1 },
  targetable: true,
  armed: true,
  ...over,
})

describe('dogfight weapons (server)', () => {
  it('tops a part-used flare magazine up 2.5 s after the last flare, and only an empty one takes the long reload', () => {
    const w = new DogfightWeapons(() => 0.5)
    const a = fighter('a', 0)
    for (let i = 0; i < 7; i++) {
      w.dropFlare(a)
      w.step(0.1, [a])
    }
    expect(w.armsView('a').flares).toBe(8)
    for (let i = 0; i < 20; i++) w.step(0.1, [a])
    expect(w.armsView('a').flares).toBe(8)
    for (let i = 0; i < 10; i++) w.step(0.1, [a])
    expect(w.armsView('a').flares).toBe(15)
    // Run it dry: the long reload applies.
    for (let i = 0; i < 15; i++) {
      w.dropFlare(a)
      w.step(0.1, [a])
    }
    expect(w.armsView('a').flares).toBe(0)
    for (let i = 0; i < 100; i++) w.step(0.1, [a])
    expect(w.armsView('a').flares).toBe(0)
    for (let i = 0; i < 120; i++) w.step(0.1, [a])
    expect(w.armsView('a').flares).toBe(15)
  })

  it('clears both lock displays on respawn and holds them at zero during grace', () => {
    const w = new DogfightWeapons(() => 0.5)
    const a = fighter('a', 0)
    const b = fighter('b', -2500, { q: { x: 0, y: 1, z: 0, w: 0 } })
    for (let i = 0; i < 40; i++) w.step(0.05, [a, b])
    expect(w.armsView('a').lock).toBe(1)
    expect(w.armsView('b').lock).toBe(1)
    w.reset('b')
    for (let i = 0; i < 60; i++) w.step(0.05, [a, { ...b, lockPaused: true, targetable: false }])
    expect(w.armsView('a').lock).toBe(0)
    expect(w.armsView('b').lock).toBe(0)
    w.step(0.05, [a, b])
    expect(w.armsView('a').lock).toBeGreaterThan(0)
    expect(w.armsView('b').lock).toBeGreaterThan(0)
  })

  it('a flare can pull a guided missile off its target (one chance per flare)', () => {
    const w = new DogfightWeapons(() => 0) // every chance taken
    const a = fighter('a', 0)
    const b = fighter('b', -2500)
    for (let i = 0; i < 25; i++) w.step(0.05, [a, b])
    expect(w.fireMissile(a)).toEqual({ type: 'launch', by: 'a', target: 'b' })
    for (let i = 0; i < 10; i++) w.step(0.05, [a, b])
    expect(w.armsView('b').inbound).toBe(true)
    w.dropFlare(b)
    expect(w.armsView('b').inbound).toBe(false)
    let hit = false
    for (let i = 0; i < 300; i++) if (w.step(0.05, [a, b]).some((e) => e.type === 'missileHit')) hit = true
    expect(hit).toBe(false)
  })

  it('a missile fired without a lock flies straight until its seeker sees someone, then homes', () => {
    const w = new DogfightWeapons(() => 0.99)
    const a = fighter('a', 0)
    const b = fighter('b', -2500)
    expect(w.fireMissile(a)).toEqual({ type: 'launch', by: 'a', target: null })
    let hit = false
    for (let i = 0; i < 300 && !hit; i++) hit = w.step(0.05, [a, b]).some((e) => e.type === 'missileHit' && e.target === 'b')
    expect(hit).toBe(true)
  })

  it('does not lock an aircraft behind you, too close, or still on the ground', () => {
    const w = new DogfightWeapons(() => 0.5)
    const a = fighter('a', 0)
    for (const other of [fighter('b', 2500), fighter('b', -100), fighter('b', -2500, { targetable: false })]) {
      for (let i = 0; i < 40; i++) w.step(0.05, [a, other])
      expect(w.armsView('a').lock).toBe(0)
    }
  })

  it('a respawn reloads and drops what was chasing the pilot', () => {
    const w = new DogfightWeapons(() => 0.99)
    const a = fighter('a', 0)
    const b = fighter('b', -2500)
    for (let i = 0; i < 25; i++) w.step(0.05, [a, b])
    w.fireMissile(a)
    w.reset('b')
    expect(w.armsView('b').inbound).toBe(false)
    expect(w.armsView('a').missiles).toBe(3)
  })
})
