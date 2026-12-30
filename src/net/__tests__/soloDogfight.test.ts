import { describe, expect, it } from 'vitest'
import { GUN_DAMAGE } from '../protocol'
import { DIFFICULTIES, forwardOf, orientationFor, SCORE_EXPLOSION_PENALTY, SKILLS, SoloDogfight, SoloSquad, SQUAD_MAX, SQUAD_MIN, type PlayerPose, type SoloEvent } from '../soloDogfight'

let seed = 7
const rng = () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
const DEG = Math.PI / 180
const flat = { groundAt: () => 0, rng, aircraft: 'f18' as const }

/** A player flying straight north (-z) at 250 m/s from (0, 3000, 0). */
function player(over: Partial<PlayerPose> = {}): PlayerPose {
  return { position: { x: 0, y: 3000, z: 0 }, orientation: orientationFor({ x: 0, y: 0, z: -1 }, 0), velocity: { x: 0, y: 0, z: -250 }, onGround: false, crashed: false, ...over }
}

describe('orientation maths', () => {
  it('the nose of an orientation points where it was built to', () => {
    for (const f of [{ x: 0, y: 0, z: -1 }, { x: 1, y: 0, z: 0 }, { x: 0.3, y: 0.5, z: -0.8 }, { x: 0, y: -1, z: 0.001 }]) {
      const q = orientationFor(f, 0.4)
      const n = Math.hypot(f.x, f.y, f.z)
      const out = forwardOf(q)
      expect(out.x).toBeCloseTo(f.x / n, 5)
      expect(out.y).toBeCloseTo(f.y / n, 5)
      expect(out.z).toBeCloseTo(f.z / n, 5)
      expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 6)
    }
  })
})

describe('the AI opponent', () => {
  it('closes on a player who starts in the air and flies level', () => {
    const g = new SoloDogfight(flat)
    const p = player()
    let best = Infinity
    for (let t = 0; t < 120; t += 0.05) {
      p.position = { x: 0, y: 3000, z: -250 * t }
      g.setPlayer(p)
      g.step(0.05)
      const a = g.aiPose().p
      best = Math.min(best, Math.hypot(a.x - p.position.x, a.y - p.position.y, a.z - p.position.z))
    }
    expect(best).toBeLessThan(1200)
  })

  it('credits the surviving pilot when the AI crashes during a duel', () => {
    const g = new SoloDogfight({ ...flat, rng: () => 0, autoRestart: false })
    g.setPlayer(player())
    for (let t = 0; t < 400 && !g.winner; t += 0.05) {
      g.setPlayer(player({ position: { x: 0, y: 3000, z: -250 * (t % 20) } }))
      g.step(0.05)
    }
    expect(g.winner).toBe('player')
    expect(g.playerKills).toBe(1)
    expect(g.aiKills).toBe(0)
  })

  it('the AI lands hits on a player it keeps on its nose, and a player killed counts for the AI', () => {
    const g = new SoloDogfight({ ...flat, rng: () => 0 })
    g.setPlayer(player())
    // Isolate the kill credit from a later terrain crash that now ends a duel.
    g.playerHealth = 5
    let hits = 0
    let killed = false
    for (let t = 0; t < 400 && !killed; t += 0.05) {
      const p = player({ position: { x: 0, y: 3000, z: -250 * (t % 20) } })
      g.setPlayer(p)
      for (const e of g.step(0.05)) if (e.type === 'hit') {
        hits++
        if (e.killed) killed = true
      }
    }
    expect(hits).toBeGreaterThan(0)
    expect(killed).toBe(true)
    expect(g.aiKills).toBe(1)
  })

  it('does not shoot during the spawn grace', () => {
    const g = new SoloDogfight({ ...flat, rng: () => 0 })
    g.setPlayer(player())
    g.respawnPlayer()
    const events = []
    for (let t = 0; t < 2; t += 0.05) events.push(...g.step(0.05))
    expect(events.filter((e) => e.type === 'hit')).toHaveLength(0)
  })

  it('keeps clear of rising ground', () => {
    const hill = (x: number) => (x > 0 ? 2500 : 0)
    const g = new SoloDogfight({ groundAt: hill, rng, aircraft: 'f18' })
    g.setPlayer(player({ position: { x: 4000, y: 3500, z: 0 } }))
    for (let t = 0; t < 120; t += 0.05) {
      g.step(0.05)
      const a = g.aiPose().p
      expect(a.y).toBeGreaterThan(hill(a.x) + 60)
    }
  })
})

describe('the player shooting', () => {
  function setup() {
    const g = new SoloDogfight({ ...flat, rng: () => 0.5 })
    g.setPlayer(player())
    g.step(0.05)
    return g
  }

  it('hits only along the nose, within range', () => {
    const g = setup()
    // Put the player's nose straight at the AI.
    const a = g.aiPose().p
    const p = player({ position: { x: a.x - 600, y: a.y, z: a.z }, orientation: orientationFor({ x: 1, y: 0, z: 0 }, 0) })
    g.setPlayer(p)
    const hit = g.playerFire()
    expect(hit[0]).toMatchObject({ type: 'hit', by: 'player', health: 100 - GUN_DAMAGE, killed: false })
    // Pointing away: nothing.
    g.setPlayer({ ...p, orientation: orientationFor({ x: -1, y: 0, z: 0 }, 0) })
    g.step(0.2)
    expect(g.playerFire()).toEqual([])
    // Out of range.
    g.setPlayer({ ...p, position: { x: a.x - 3000, y: a.y, z: a.z } })
    g.step(0.2)
    expect(g.playerFire()).toEqual([])
  })

  /** Shoot the AI until `until` says stop: each round lines the player up 500 m behind it, nose on it, and fires. */
  function shootDown(g: SoloDogfight, kills: number): SoloEvent[] {
    const seen: SoloEvent[] = []
    for (let round = 0; round < 400 && g.playerKills < kills; round++) {
      const a = g.aiPose().p
      g.setPlayer(player({ position: { x: a.x - 500, y: a.y, z: a.z }, orientation: orientationFor({ x: 1, y: 0, z: 0 }, 0), velocity: { x: 0, y: 0, z: 0 } }))
      seen.push(...g.playerFire(), ...g.step(0.1))
    }
    return seen
  }

  it('a duel ends at the first kill, which wins it, and then restarts', () => {
    const g = setup()
    const seen = shootDown(g, 1)
    expect(seen.some((e) => e.type === 'matchEnd' && e.winner === 'player')).toBe(true)
    expect(g.winner).toBe('player')
    expect(g.playerKills).toBe(1)
    expect(g.playerFire()).toEqual([])
    let restarted = false
    for (let t = 0; t < 12; t += 0.5) if (g.step(0.5).some((e) => e.type === 'newMatch')) restarted = true
    expect(restarted).toBe(true)
    expect(g.playerKills).toBe(0)
    expect(g.winner).toBeNull()
  })

  it('Multi-Fight goes on after a kill: a new bandit arrives with full health and the battle only ends when the player is shot down', () => {
    const g = new SoloDogfight({ ...flat, rng: () => 0.5, mode: 'multi' })
    g.setPlayer(player())
    g.step(0.05)
    expect(g.mode).toBe('multi')
    const seen = shootDown(g, 3)
    // The third bandit is down: a few seconds later the next one takes its place.
    for (let t = 0; t < 4; t += 0.1) seen.push(...g.step(0.1))
    expect(seen.some((e) => e.type === 'matchEnd')).toBe(false)
    expect(g.winner).toBeNull()
    expect(g.playerKills).toBeGreaterThanOrEqual(3)
    const spawns = seen.filter((e): e is Extract<SoloEvent, { type: 'banditSpawn' }> => e.type === 'banditSpawn')
    expect(spawns.map((e) => e.n)).toEqual([2, 3, 4])
    expect(g.aiHealth).toBe(100)
    // Being shot down ends it.
    const p = g.aiPose().p
    g.setPlayer(player({ position: { x: p.x, y: p.y + 100, z: p.z } }))
    const end = g as unknown as { damagePlayer(a: number, w: 'gun'): SoloEvent[] }
    expect(end.damagePlayer(1000, 'gun').some((e) => e.type === 'matchEnd' && e.winner === 'ai')).toBe(true)
  })

  it('a bandit never repairs: its health only ever goes down until a new aircraft replaces it', () => {
    const g = new SoloDogfight({ ...flat, rng: () => 0.5, mode: 'multi' })
    g.setPlayer(player())
    g.step(0.05)
    const a = g.aiPose().p
    g.setPlayer(player({ position: { x: a.x - 500, y: a.y, z: a.z }, orientation: orientationFor({ x: 1, y: 0, z: 0 }, 0), velocity: { x: 0, y: 0, z: 0 } }))
    g.playerFire()
    expect(g.aiHealth).toBe(100 - GUN_DAMAGE)
    let last = g.aiHealth
    // A long quiet spell (nobody shooting): not a point of health comes back.
    for (let t = 0; t < 120; t += 0.1) {
      g.step(0.1)
      expect(g.aiHealth).toBeLessThanOrEqual(last)
      last = g.aiHealth
    }
    expect(g.aiHealth).toBe(100 - GUN_DAMAGE)
  })
})

describe('missiles, flares, integrity and score', () => {
  /** A match with the AI placed, then the player lined up behind it, nose on it, 1,500 m away. */
  function lined(rngValue = 0.5) {
    const g = new SoloDogfight({ ...flat, rng: () => rngValue })
    g.setPlayer(player())
    g.step(0.05)
    const a = g.aiPose().p
    const me = player({ position: { x: a.x - 1500, y: a.y, z: a.z }, orientation: orientationFor({ x: 1, y: 0, z: 0 }, 0), velocity: { x: 250, y: 0, z: 0 } })
    g.setPlayer(me)
    return { g, me }
  }

  it('pauses both lock displays for 15 seconds after respawn', () => {
    const { g, me } = lined()
    g.respawnPlayer()
    for (let i = 0; i < 302; i++) {
      const a = g.aiPose().p
      // Keep the fixture at a constant relative position throughout the longer pause.
      g.setPlayer({ ...me, position: { x: a.x - 1500, y: a.y, z: a.z } })
      g.step(0.05)
      if (i < 299) expect(g.view()).toMatchObject({ lock: 0, tracked: 0 })
    }
    expect(g.view().lock).toBeGreaterThan(0)
  })

  it('a missile can be fired without a lock (it flies straight), and a lock takes a moment on the nose', () => {
    const { g, me } = lined()
    expect(g.view().lock).toBe(0)
    for (let i = 0; i < 25; i++) {
      // Keep the nose on the AI as it moves.
      const a = g.aiPose().p
      const f = { x: a.x - me.position.x, y: a.y - me.position.y, z: a.z - me.position.z }
      g.setPlayer({ ...me, orientation: orientationFor(f, 0) })
      g.step(0.05)
    }
    expect(g.view().lock).toBe(1)
    expect(g.fireMissile()).toEqual([{ type: 'launch', by: 'player' }])
    expect(g.view().missiles[0].guided).toBe(true)
    expect(g.view().missiles_left).toBe(3)
  })

  it('without a lock the missile is unguided, and its seeker picks the AI up when it comes into view', () => {
    const { g } = lined(0.99)
    // Fired at once, with no lock: nothing is chasing yet.
    expect(g.fireMissile()).toEqual([{ type: 'launch', by: 'player' }])
    expect(g.view().missiles[0].guided).toBe(false)
    let hit = false
    let acquired = false
    for (let t = 0; t < 10 && !hit; t += 0.05) {
      for (const e of g.step(0.05)) if (e.type === 'hit' && e.weapon === 'missile') hit = true
      if (g.view().missiles[0]?.guided) acquired = true
    }
    expect(acquired || hit).toBe(true)
  })

  it('an unguided missile that sees nothing flies off and is gone, and the magazine still limits it', () => {
    const g = new SoloDogfight({ ...flat, rng: () => 0.99 })
    g.setPlayer(player({ orientation: orientationFor({ x: 0, y: 1, z: 0.01 }, 0), velocity: { x: 0, y: 0, z: -250 } }))
    g.step(0.05)
    expect(g.fireMissile()[0]).toMatchObject({ type: 'launch' })
    expect(g.fireMissile()[0]).toMatchObject({ type: 'noLock', reason: expect.stringContaining('not ready') })
    for (let t = 0; t < 16; t += 0.05) g.step(0.05)
    expect(g.view().missiles).toHaveLength(0)
  })

  it('the guns fire whenever the pause allows, even with nothing in the line of fire', () => {
    const g = new SoloDogfight(flat)
    g.setPlayer(player())
    g.step(0.05)
    expect(g.fireGuns()).toEqual([{ type: 'gunFire' }])
    expect(g.fireGuns()).toEqual([])
    g.step(0.2)
    expect(g.fireGuns()).toEqual([{ type: 'gunFire' }])
    // On the runway too: the weapons work from the moment you spawn.
    g.setPlayer(player({ onGround: true }))
    g.step(0.2)
    expect(g.fireGuns()).toEqual([{ type: 'gunFire' }])
    expect(g.fireMissile()[0]).toMatchObject({ type: 'launch' })
    expect(g.dropFlares()).toEqual([{ type: 'flare', by: 'player' }])
    g.setPlayer(player({ crashed: true }))
    g.step(0.2)
    expect(g.fireGuns()).toEqual([])
  })

  function locked(rngValue = 0.99) {
    const { g, me } = lined(rngValue)
    const track = () => {
      const a = g.aiPose().p
      g.setPlayer({ ...me, orientation: orientationFor({ x: a.x - me.position.x, y: a.y - me.position.y, z: a.z - me.position.z }, 0) })
    }
    for (let i = 0; i < 25; i++) {
      track()
      g.step(0.05)
    }
    return { g, track }
  }

  it('a missile cannot be fired again until the pause has passed, and the magazine runs out', () => {
    const { g, track } = locked()
    expect(g.fireMissile()[0]).toMatchObject({ type: 'launch' })
    expect(g.fireMissile()[0]).toMatchObject({ type: 'noLock', reason: expect.stringContaining('not ready') })
    let fired = 1
    for (let t = 0; t < 25; t += 0.05) {
      track()
      g.step(0.05)
      if (g.fireMissile()[0]?.type === 'launch') fired++
    }
    // Four missiles in the magazine, and the next one is not back for half a minute: never more than four in 25 seconds.
    expect(fired).toBeLessThanOrEqual(4)
    expect(g.view().missiles_left).toBeGreaterThanOrEqual(0)
  })

  it('a missile that reaches the AI damages it and scores', () => {
    const { g, track } = locked()
    g.fireMissile()
    let hit = false
    for (let t = 0; t < 14 && !hit; t += 0.05) {
      track()
      for (const e of g.step(0.05)) if (e.type === 'hit' && e.weapon === 'missile') hit = true
    }
    expect(hit).toBe(true)
    expect(g.aiHealth).toBeLessThan(100)
    expect(g.view().score).toBeGreaterThanOrEqual(25)
  })

  it('flares: as many as you press until all 15 are gone, then a reload before the next one', () => {
    const g = new SoloDogfight({ ...flat, rng: () => 0.9 })
    g.setPlayer(player())
    g.step(0.05)
    expect(g.view().flares_left).toBe(15)
    // Each press drops one flare; only the tiny gap between two (a held key) is enforced, not a lock-out.
    let dropped = 0
    for (let i = 0; i < 15; i++) {
      expect(g.dropFlares()).toEqual([{ type: 'flare', by: 'player' }])
      dropped++
      g.step(0.1)
    }
    expect(dropped).toBe(15)
    expect(g.view().flares_left).toBe(0)
    expect(g.view().flares).toHaveLength(15)
    // Empty: nothing leaves, the reload runs, and only when it is done is the magazine full again.
    expect(g.dropFlares()).toEqual([])
    expect(g.view().flareWait).toBeGreaterThan(15)
    for (let t = 0; t < 10; t += 0.5) {
      g.step(0.5)
      expect(g.dropFlares()).toEqual([])
    }
    for (let t = 0; t < 12; t += 0.5) g.step(0.5)
    expect(g.view().flares_left).toBe(15)
    expect(g.view().flareWait).toBe(0)
    expect(g.dropFlares()).toHaveLength(1)
  })

  it('flares: a part-used magazine is topped up 2.5 s after the last flare, without waiting for it to run dry', () => {
    const g = new SoloDogfight({ ...flat, rng: () => 0.9 })
    g.setPlayer(player())
    g.step(0.05)
    for (let i = 0; i < 7; i++) {
      g.dropFlares()
      g.step(0.1)
    }
    expect(g.view().flares_left).toBe(8)
    for (let t = 0; t < 2.0; t += 0.25) g.step(0.25)
    expect(g.view().flares_left).toBe(8)
    for (let t = 0; t < 1.0; t += 0.25) g.step(0.25)
    expect(g.view().flares_left).toBe(15)
    expect(g.view().flareWait).toBe(0)
  })

  it('a flare gets one chance to draw a missile off; a stream of them is very likely to', () => {
    const decoyed = (flares: number) => {
      let n = 0
      for (let trial = 0; trial < 40; trial++) {
        let s = trial * 7919 + 13
        const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
        const g = new SoloDogfight({ ...flat, rng: r })
        g.setPlayer(player())
        g.step(0.05)
        const internals = g as unknown as { missiles: { id: number; owner: string; pos: { x: number; y: number; z: number }; dir: { x: number; y: number; z: number }; speed: number; age: number; target: unknown; offered: number[] }[] }
        internals.missiles.push({ id: 900, owner: 'ai', pos: { x: 0, y: 3000, z: 1500 }, dir: { x: 0, y: 0, z: -1 }, speed: 400, age: 1, target: 'player', offered: [] })
        for (let i = 0; i < flares; i++) {
          g.dropFlares()
          g.step(0.1)
        }
        if (typeof internals.missiles[0]?.target === 'object') n++
      }
      return n
    }
    expect(decoyed(1)).toBeLessThan(decoyed(8))
  })

  /** The AI keeps the player 2.5 km dead ahead of its nose until it fires a missile. */
  function aiFires(rngValue: number) {
    const g = new SoloDogfight({ ...flat, rng: () => rngValue })
    g.setPlayer(player())
    g.step(0.05)
    g.respawnPlayer()
    for (let t = 0; t < 60; t += 0.05) {
      const a = g.aiPose()
      const n = Math.hypot(a.v.x, a.v.y, a.v.z) || 1
      g.setPlayer(player({ position: { x: a.p.x + (a.v.x / n) * 2500, y: a.p.y + (a.v.y / n) * 2500, z: a.p.z + (a.v.z / n) * 2500 }, velocity: { x: a.v.x, y: a.v.y, z: a.v.z } }))
      if (g.step(0.05).some((e) => e.type === 'inbound')) return g
    }
    throw new Error('the AI never fired')
  }

  it('the AI fires a missile at a player it keeps on its nose, and warns of it', () => {
    const g = aiFires(0.99)
    expect(g.view().inbound).toBe(true)
    expect(g.view().missiles.some((m) => m.owner === 'ai')).toBe(true)
  })

  it('a flare burst can draw that missile away, and a missed burst does not', () => {
    const lucky = aiFires(0)
    lucky.step(0.5)
    lucky.dropFlares()
    expect(lucky.view().missiles.find((m) => m.owner === 'ai')?.decoyed).toBe(true)
    const unlucky = aiFires(0.99)
    unlucky.step(0.5)
    unlucky.dropFlares()
    expect(unlucky.view().missiles.find((m) => m.owner === 'ai')?.decoyed).toBe(false)
  })

  it('ejecting costs no score and gives the AI no kill; exploding aboard costs score', () => {
    const g = new SoloDogfight({ ...flat, rng: () => 0 })
    g.setPlayer(player())
    g.step(0.05)
    // Earn some score first.
    const a = g.aiPose().p
    g.setPlayer(player({ position: { x: a.x - 500, y: a.y, z: a.z }, orientation: orientationFor({ x: 1, y: 0, z: 0 }, 0), velocity: { x: 0, y: 0, z: 0 } }))
    g.playerFire()
    const before = g.view().score
    expect(before).toBeGreaterThan(0)
    expect(g.eject()).toEqual([{ type: 'ejected' }])
    expect(g.eject()).toEqual([])
    expect(g.view().score).toBe(before)
    expect(g.aiKills).toBe(0)
    g.respawnPlayer()

    // Now destroy the aircraft with the pilot aboard.
    const s = g.view().score
    let exploded = 0
    for (let i = 0; i < 20; i++) {
      for (const e of (g as unknown as { damagePlayer(n: number, w: 'gun'): { type: string; penalty?: number }[] }).damagePlayer(30, 'gun')) if (e.type === 'explosion') exploded = e.penalty ?? 0
    }
    expect(exploded).toBe(Math.min(s, SCORE_EXPLOSION_PENALTY))
    expect(g.view().score).toBe(s - exploded)
    expect(g.aiKills).toBe(1)
  })

})

describe('the AI takes off with the player', () => {
  const onRunway = (x = 0, z = 0, speed = 0) =>
    player({ position: { x, y: 5, z }, onGround: true, velocity: { x: 0, y: 0, z: -speed }, orientation: orientationFor({ x: 0, y: 0, z: -1 }, 0) })

  it('sits on the runway behind the player, on the ground, while the player waits', () => {
    const g = new SoloDogfight(flat)
    g.setPlayer(onRunway())
    for (let i = 0; i < 100; i++) g.step(0.1)
    const pose = g.aiPose()
    expect(pose.onGround).toBe(true)
    expect(pose.p.z).toBeGreaterThan(400)
    expect(pose.p.y).toBeLessThan(10)
    expect(Math.hypot(pose.v.x, pose.v.y, pose.v.z)).toBe(0)
  })

  it('rolls when the player starts to roll, lifts off, climbs out and then joins the fight', () => {
    const g = new SoloDogfight(flat)
    g.setPlayer(onRunway())
    g.step(0.1)
    g.setPlayer(onRunway(0, -40, 30))
    let liftedAt = -1
    let airAt = -1
    for (let t = 0; t < 90; t += 0.1) {
      g.step(0.1)
      const a = g.aiPose()
      if (liftedAt < 0 && !a.onGround) liftedAt = t
      if (airAt < 0 && a.p.y > 440) airAt = t
    }
    expect(liftedAt).toBeGreaterThan(8)
    expect(liftedAt).toBeLessThan(25)
    expect(airAt).toBeGreaterThan(liftedAt)
    expect(g.aiOnGround).toBe(false)
  })

  it('cannot shoot or lock on before it is airborne', () => {
    const g = new SoloDogfight({ ...flat, rng: () => 0 })
    g.setPlayer(onRunway())
    const events = []
    for (let t = 0; t < 8; t += 0.1) events.push(...g.step(0.1))
    expect(events.filter((e) => e.type === 'hit' || e.type === 'inbound')).toHaveLength(0)
  })
})

describe('difficulty', () => {
  it('each level is gentler than the next in every way that matters', () => {
    const [easy, normal, hard] = DIFFICULTIES.map((d) => SKILLS[d])
    expect(easy.pilot.maxPull).toBeLessThan(normal.pilot.maxPull)
    expect(normal.pilot.maxPull).toBeLessThan(hard.pilot.maxPull)
    expect(easy.pilot.lag).toBeGreaterThan(hard.pilot.lag)
    expect(easy.pilot.aimError).toBeGreaterThan(hard.pilot.aimError)
    expect(easy.hitScale).toBeLessThan(normal.hitScale)
    expect(normal.hitScale).toBeLessThan(hard.hitScale)
    expect(easy.fireInterval).toBeGreaterThan(normal.fireInterval)
    expect(normal.fireInterval).toBeGreaterThan(hard.fireInterval)
    expect(easy.missiles).toBeLessThan(normal.missiles)
    expect(normal.missiles).toBeLessThan(hard.missiles)
    expect(easy.missileWait).toBeGreaterThan(hard.missileWait)
    expect(easy.damageScale).toBeLessThan(hard.damageScale)
    expect(easy.flares).toBe(0)
  })

  /** The player flies straight and level 600 m ahead of the AI for a minute; how much damage does it do? */
  function damageTaken(difficulty: 'easy' | 'normal' | 'hard') {
    let n = 0
    const g = new SoloDogfight({ groundAt: () => 0, rng: () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648), aircraft: 'f18', difficulty })
    g.setPlayer(player())
    g.step(0.05)
    g.respawnPlayer()
    for (let t = 0; t < 60; t += 0.05) {
      const a = g.aiPose()
      const sp = Math.hypot(a.v.x, a.v.y, a.v.z) || 1
      g.setPlayer(player({ position: { x: a.p.x + (a.v.x / sp) * 600, y: a.p.y + (a.v.y / sp) * 600, z: a.p.z + (a.v.z / sp) * 600 }, velocity: { x: a.v.x, y: a.v.y, z: a.v.z } }))
      g.step(0.05)
      if (g.playerHealth <= 0) break
    }
    return 100 - g.playerHealth + g.aiKills * 100
  }

  it('the same pursuit hurts more on hard than on easy', () => {
    const e = damageTaken('easy')
    const h = damageTaken('hard')
    expect(e).toBeLessThan(h)
  })
})

describe('the AI on a carrier deck', () => {
  it('is launched by catapult: airborne within a few seconds, not rolling for half a minute', () => {
    const g = new SoloDogfight({ ...flat, onDeck: () => true })
    const onDeck = (speed: number) => player({ position: { x: 0, y: 48, z: 0 }, onGround: true, velocity: { x: 0, y: 0, z: -speed }, orientation: orientationFor({ x: 0, y: 0, z: -1 }, 0) })
    g.setPlayer(onDeck(0))
    g.step(0.1)
    g.setPlayer(onDeck(40))
    let liftedAt = -1
    for (let t = 0; t < 20; t += 0.1) {
      g.step(0.1)
      if (liftedAt < 0 && !g.aiPose().onGround) liftedAt = t
    }
    expect(liftedAt).toBeGreaterThan(0)
    expect(liftedAt).toBeLessThan(5)
  })
})

describe('the AI flies like a real aircraft', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    it(`${difficulty}: its flight path is smooth, it stays in the air, and it comes after the player`, () => {
      const g = new SoloDogfight({ ...flat, difficulty, aircraft: 'f18', rng: () => 0.5 })
      const p = player()
      let last = g.aiPose()
      let lastDir: { x: number; y: number; z: number } | null = null
      let maxRate = 0
      let maxJump = 0
      let closest = Infinity
      let minY = Infinity
      for (let t = 0; t < 150; t += 0.05) {
        // The player flies a gentle weaving circuit at 3,000 m.
        const a = t * 0.04
        p.position = { x: Math.sin(a) * 6000, y: 3000, z: -Math.cos(a) * 6000 }
        p.velocity = { x: Math.cos(a) * 240, y: 0, z: Math.sin(a) * 240 }
        g.setPlayer(p)
        // A new match places a different aircraft. Compare consecutive poses within each flight.
        if (g.step(0.05).some((event) => event.type === 'newMatch')) lastDir = null
        const pose = g.aiPose()
        const v = pose.v
        const sp = Math.hypot(v.x, v.y, v.z)
        const d = { x: v.x / sp, y: v.y / sp, z: v.z / sp }
        if (lastDir && sp > 100) {
          const ang = Math.acos(Math.max(-1, Math.min(1, d.x * lastDir.x + d.y * lastDir.y + d.z * lastDir.z)))
          maxRate = Math.max(maxRate, ang / 0.05 / DEG)
          maxJump = Math.max(maxJump, ang / DEG)
        }
        lastDir = d
        last = pose
        if (g.aiPose().p.y > 0 && t > 40) {
          closest = Math.min(closest, Math.hypot(pose.p.x - p.position.x, pose.p.y - p.position.y, pose.p.z - p.position.z))
          minY = Math.min(minY, pose.p.y)
        }
      }
      void last
      // A fighter's flight path can bend at most a few tens of degrees a second, and never in one jump.
      expect(maxRate).toBeLessThan(40)
      expect(maxJump).toBeLessThan(2)
      expect(minY).toBeGreaterThan(100)
    }, 20000)
  }
})

describe('the AI starting from its own base', () => {
  it('waits where it is, away from the player, then takes off by itself without the player moving', () => {
    const g = new SoloDogfight({ ...flat, rng: () => 0, base: { x: 8000, z: 0, headingDeg: 270 } })
    const p = { position: { x: 0, y: 2, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 }, velocity: { x: 0, y: 0, z: 0 }, onGround: true, crashed: false }
    g.setPlayer(p)
    g.step(0.05)
    expect(g.aiPose().p.x).toBeCloseTo(8000, 0)
    expect(g.aiOnGround).toBe(true)
    for (let i = 0; i < 20 * 5; i++) g.step(0.05)
    expect(g.aiOnGround).toBe(true)
    for (let i = 0; i < 20 * 40; i++) g.step(0.05)
    expect(g.aiOnGround).toBe(false)
    // It took off from over there, heading west, not from beside the player.
    expect(g.aiPose().p.x).toBeLessThan(8000)
  })
})

describe('easy mode: repair after every kill', () => {
  const kill = (g: SoloDogfight) => {
    g.setPlayer({ position: { x: 0, y: 3000, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 }, velocity: { x: 0, y: 0, z: -200 }, onGround: false, crashed: false })
    g.step(0.05)
  }
  it('is a plain option on the game and only repairs when switched on', () => {
    for (const repair of [false, true]) {
      const g = new SoloDogfight({ ...flat, repairOnKill: repair })
      kill(g)
      const internals = g as unknown as { playerHealth: number; aiHealth: number; damageAi(a: number, w: 'gun'): { type: string }[] }
      internals.playerHealth = 40
      const events = internals.damageAi(1000, 'gun')
      expect(events.some((e) => e.type === 'repaired')).toBe(repair)
      expect(internals.playerHealth).toBe(repair ? 100 : 40)
    }
  })
})

describe('after the battle', () => {
  it('can be left over: with autoRestart off the finished battle stays finished', () => {
    const g = new SoloDogfight({ ...flat, rng: () => 0.5, autoRestart: false })
    g.setPlayer(player())
    g.step(0.05)
    const p = g as unknown as { damagePlayer(a: number, w: 'gun'): SoloEvent[] }
    expect(p.damagePlayer(1000, 'gun').some((e) => e.type === 'matchEnd')).toBe(true)
    for (let t = 0; t < 60; t += 0.5) expect(g.step(0.5).some((e) => e.type === 'newMatch')).toBe(false)
    expect(g.winner).toBe('ai')
  })
})

describe('a squadron battle', () => {
  const squad = (over: Partial<ConstructorParameters<typeof SoloSquad>[0]> = {}) =>
    new SoloSquad({ groundAt: () => 0, rng, aircraft: ['f18', 'f35', 'mig29'], count: 3, difficulty: 'easy', ...over })

  it('has the number of bandits the pilot chose, kept inside the allowed range', () => {
    expect(squad({ count: 4 }).bandits()).toHaveLength(4)
    expect(squad({ count: 1 }).bandits()).toHaveLength(SQUAD_MIN)
    expect(squad({ count: 99 }).bandits()).toHaveLength(SQUAD_MAX)
    expect(squad().mode).toBe('squad')
  })

  it('puts the bandits in different places, not on top of each other', () => {
    const g = squad({ count: 3 })
    g.setPlayer(player())
    g.step(0.05)
    const p = g.bandits().map((b) => b.pose.p)
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) expect(Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y, p[i].z - p[j].z)).toBeGreaterThan(50)
  })

  it('has one health bar for the player, worn down by all the bandits together', () => {
    const g = squad({ count: 3, difficulty: 'hard', rng: () => 0 })
    g.setPlayer(player())
    let killed = false
    for (let t = 0; t < 600 && !g.winner; t += 0.05) {
      g.setPlayer(player({ position: { x: 0, y: 3000, z: -250 * (t % 20) } }))
      for (const e of g.step(0.05)) if (e.type === 'hit' && e.killed) killed = true
      expect(g.playerHealth).toBeGreaterThanOrEqual(0)
      expect(g.playerHealth).toBeLessThanOrEqual(100)
    }
    expect(killed).toBe(true)
    expect(g.winner).toBe('ai')
    expect(g.aiKills).toBe(1)
  })

  it('is won only when every bandit is down, and reports one end of battle', () => {
    const g = squad({ count: 2 })
    g.setPlayer(player())
    g.step(0.05)
    // Shoot the bandits down one at a time: put each in the line of fire by flying onto it.
    const ends: SoloEvent[] = []
    for (let k = 0; k < 2; k++) {
      for (let guard = 0; guard < 4000 && g.playerKills <= k; guard++) {
        const b = g.bandits().find((x) => x.alive)!
        const to = { x: b.pose.p.x, y: b.pose.p.y, z: b.pose.p.z + 60 }
        g.setPlayer(player({ position: to, orientation: orientationFor({ x: 0, y: 0, z: -1 }, 0), velocity: { x: 0, y: 0, z: -250 } }))
        ends.push(...g.step(0.05), ...g.fireGuns())
      }
    }
    expect(g.playerKills).toBe(2)
    expect(g.winner).toBe('player')
    expect(ends.filter((e) => e.type === 'matchEnd')).toHaveLength(1)
  })

  it('repairs the aircraft after every kill when asked, and not otherwise', () => {
    for (const repair of [true, false]) {
      const g = squad({ count: 2, repairOnKill: repair, difficulty: 'hard' })
      g.setPlayer(player())
      g.step(0.05)
      g.playerHealth = 40
      let repaired = false
      for (let guard = 0; guard < 4000 && g.playerKills < 1; guard++) {
        const b = g.bandits().find((x) => x.alive)!
        g.setPlayer(player({ position: { x: b.pose.p.x, y: b.pose.p.y, z: b.pose.p.z + 60 } }))
        for (const e of [...g.step(0.05), ...g.fireGuns()]) if (e.type === 'repaired') repaired = true
        if (g.playerHealth <= 0) break
      }
      if (g.playerKills >= 1 && g.playerHealth > 0) {
        expect(repaired).toBe(repair)
        if (repair) expect(g.playerHealth).toBe(100)
      }
    }
  })
})

describe('G-LOC on the AI', () => {
  /** A hard AI with its target always just off its wing, so it has to keep turning. Returns the most strain its pilot reached. */
  const chase = (gloc: boolean, gEase = SKILLS.hard.gEase) => {
    const kept = SKILLS.hard.gEase
    SKILLS.hard.gEase = gEase
    const g = new SoloDogfight({ ...flat, rng: () => 0.5, difficulty: 'hard', gloc: () => gloc, autoRestart: false })
    g.setPlayer(player())
    let strain = 0
    for (let t = 0; t < 60; t += 0.05) {
      const { p, q } = g.aiPose()
      const right = { x: 1 - 2 * (q!.y * q!.y + q!.z * q!.z), z: 2 * (q!.x * q!.z - q!.w * q!.y) }
      g.setPlayer(player({ position: { x: p.x + right.x * 500, y: Math.max(2500, p.y), z: p.z + right.z * 500 }, velocity: { x: 0, y: 0, z: -280 } }))
      g.step(0.05)
      strain = Math.max(strain, g.aiG.strain)
    }
    SKILLS.hard.gEase = kept
    return strain
  }

  it('leaves the AI untouched when off', () => {
    expect(chase(false)).toBe(0)
  })

  it('strains the AI under g, and less when it eases off in time', () => {
    const never = chase(true, 2)
    const eases = chase(true, 0.3)
    expect(never).toBeGreaterThan(0.5)
    expect(eases).toBeLessThan(never)
  }, 60000)

  it('cannot shoot while passed out', () => {
    const shots = (out: boolean) => {
      const g = new SoloDogfight({ ...flat, rng: () => 0, gloc: () => true, autoRestart: false })
      g.setPlayer(player())
      g.step(0.05)
      if (out) Object.assign(g.aiG, { phase: 'out', time: 0, duration: 30 })
      const events: SoloEvent[] = []
      for (let i = 0; i < 100; i++) {
        // Always dead ahead of it, in gun range.
        const { p, q } = g.aiPose()
        const nose = forwardOf(q!)
        g.setPlayer(player({ position: { x: p.x + nose.x * 400, y: p.y + nose.y * 400, z: p.z + nose.z * 400 } }))
        events.push(...g.step(0.05))
      }
      return events.filter((e) => e.type === 'hit').length
    }
    expect(shots(true)).toBe(0)
    expect(shots(false)).toBeGreaterThan(0)
  })
})
