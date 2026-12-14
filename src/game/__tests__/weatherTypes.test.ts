import { describe, expect, it } from 'vitest'
import { nextWeather } from '../dynamicWeather'
import { environmentFor } from '../../world/environment/constants'
import { WEATHERS, WEATHER_LABEL } from '../../world/types'

describe('weather', () => {
  it('has a look and a name for every type, and each look differs from clear', () => {
    expect(WEATHERS).toContain('partlyCloudy')
    expect(WEATHERS).toContain('haze')
    expect(WEATHERS).toContain('rain')
    for (const w of WEATHERS) {
      expect(WEATHER_LABEL[w].length).toBeGreaterThan(2)
      if (w !== 'clear') expect(environmentFor('noon', w)).not.toBe(environmentFor('noon', 'clear'))
    }
    // Rain is darker and closer than plain overcast, which is darker than a partly cloudy sky.
    expect(environmentFor('noon', 'rain').sunIntensity).toBeLessThan(environmentFor('noon', 'overcast').sunIntensity)
    expect(environmentFor('noon', 'overcast').sunIntensity).toBeLessThan(environmentFor('noon', 'partlyCloudy').sunIntensity)
  })

  it('dynamic weather moves from every type to a type, and over many rolls visits several', () => {
    for (const w of WEATHERS) {
      const seen = new Set<string>()
      for (let i = 0; i < 100; i++) seen.add(nextWeather(w, i / 100))
      expect(seen.size).toBeGreaterThan(1)
      for (const n of seen) expect(WEATHERS).toContain(n)
    }
  })
})
