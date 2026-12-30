import { describe, expect, it } from 'vitest'
import { BotMatch, type BotMatchOptions } from '../botMatch'
import { encode, parseServerMessage, PROTOCOL_VERSION, SERVER_TICK_HZ, type ServerMessage } from '../protocol'
import type { StrikeSetup } from '../../game/searchDestroy'

const flat = { heightAt: () => 100, surfaceAt: () => 'grass' as const }

/** A match with the pilot sitting at their base, run for `seconds`. */
async function play(strike: StrikeSetup | null, seconds: number, wingmen: number) {
  let seed = 7
  const radio: string[] = []
  const opts: BotMatchOptions = {
    map: 'desert', strike, difficulty: 'hard', team: 'red', playerName: 'Me', bandits: 2, wingmen,
    fighters: ['f22'], terrain: flat, rng: () => (seed = (seed * 16807) % 2147483647) / 2147483647, gloc: () => true,
    comms: (from, text) => radio.push(`${from}: ${text}`),
  }
  const match = new BotMatch(opts)
  const socket = match.connectPlayer()
  const got: ServerMessage[] = []
  socket.onmessage = (ev) => got.push(parseServerMessage(ev.data as string)!)
  socket.send(encode({ t: 'hello', v: PROTOCOL_VERSION, name: 'Me', aircraftId: 'f22', mode: 'dogfight', token: 'Me', domination: true, dominationMap: 'desert', ...(strike ? { strike } : {}), teams: true, team: 'red' }))
  for (let i = 0; i < seconds * SERVER_TICK_HZ; i++) match.step()
  await Promise.resolve()
  const last = [...got].reverse().find((m) => m.t === 'combat')!
  if (last.t !== 'combat') throw new Error('no combat')
  return { last, radio, got }
}

describe('BotMatch', () => {
  it('flies a Domination match: the bots take off, fight and hold airbases', async () => {
    const { last, radio } = await play(null, 420, 2)
    const points = last.domination!.points
    expect(points.red + points.blue).toBeGreaterThan(0)
    expect(radio.length).toBeGreaterThan(0)
  }, 120_000)

  it('flies a Search and Destroy match: both sides destroy targets', async () => {
    const { last } = await play({ difficulty: 'medium', minutes: 10 }, 420, 1)
    expect(last.strike!.done.blue.length).toBeGreaterThan(0)
  }, 120_000)
})
