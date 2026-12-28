import { DefaultLoadingManager } from 'three'
import { create } from 'zustand'

/**
 * What the game is still loading, for the loading screen: every model and texture three.js is fetching (the default loading manager),
 * plus whatever the world's builders report through probes (terrain chunks, city tiles).
 */
export const useLoading = create<{ loading: boolean }>(() => ({ loading: false }))

let assets = 0
const manager = DefaultLoadingManager
const start = manager.itemStart.bind(manager)
const end = manager.itemEnd.bind(manager)
manager.itemStart = (url: string) => {
  assets++
  start(url)
}
// (itemError is followed by itemEnd in three's loaders, so only the end counts down.)
manager.itemEnd = (url: string) => {
  assets = Math.max(0, assets - 1)
  end(url)
}

const probes = new Map<string, () => number>()

/** Register a builder's count of the things it still has to do; returns the unregister. */
export function setLoadProbe(name: string, probe: () => number): () => void {
  probes.set(name, probe)
  return () => {
    if (probes.get(name) === probe) probes.delete(name)
  }
}

export const hasLoadProbe = (name: string): boolean => probes.has(name)

export function outstandingLoads(): number {
  let n = assets
  for (const p of probes.values()) n += p()
  return n
}
