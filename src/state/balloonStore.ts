import { create } from 'zustand'
import type { Balloon } from '../game/balloons'

/** The hot air balloons in the sky now (set by the flight session when one appears or is collected), for the scene and the map. */
export const useBalloonStore = create<{ list: Balloon[] }>()(() => ({ list: [] }))
