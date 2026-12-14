import type { Weather } from '../world/types'

/** Weather that changes during a career flight: each step moves to a neighbouring state (a storm builds from overcast, fog lifts to clear). Pure. */
const NEXT: Record<Weather, [Weather, number][]> = {
  clear: [['clear', 0.4], ['partlyCloudy', 0.3], ['haze', 0.2], ['overcast', 0.07], ['fog', 0.03]],
  partlyCloudy: [['clear', 0.3], ['partlyCloudy', 0.25], ['haze', 0.1], ['overcast', 0.3], ['rain', 0.05]],
  haze: [['clear', 0.4], ['partlyCloudy', 0.25], ['haze', 0.2], ['fog', 0.1], ['overcast', 0.05]],
  overcast: [['partlyCloudy', 0.2], ['overcast', 0.2], ['rain', 0.3], ['fog', 0.1], ['thunderstorm', 0.2]],
  rain: [['overcast', 0.4], ['rain', 0.25], ['thunderstorm', 0.2], ['partlyCloudy', 0.15]],
  fog: [['clear', 0.3], ['haze', 0.2], ['overcast', 0.25], ['fog', 0.25]],
  thunderstorm: [['rain', 0.45], ['overcast', 0.2], ['thunderstorm', 0.3], ['partlyCloudy', 0.05]],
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
