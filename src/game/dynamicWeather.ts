import type { Weather } from '../world/types'

/** Weather that changes during a career flight: each step moves to a neighbouring state (a storm builds from overcast, fog lifts to clear). Pure. */
const NEXT: Record<Weather, [Weather, number][]> = {
  clear: [['clear', 0.55], ['overcast', 0.4], ['fog', 0.05]],
  overcast: [['clear', 0.3], ['overcast', 0.25], ['fog', 0.15], ['thunderstorm', 0.3]],
  fog: [['clear', 0.5], ['overcast', 0.3], ['fog', 0.2]],
  thunderstorm: [['overcast', 0.6], ['thunderstorm', 0.3], ['clear', 0.1]],
}

export function nextWeather(now: Weather, roll: number): Weather {
  let acc = 0
  for (const [w, p] of NEXT[now]) {
    acc += p
    if (roll < acc) return w
  }
  return now
}

/** Seconds between weather changes. */
export const WEATHER_PERIOD = 240
