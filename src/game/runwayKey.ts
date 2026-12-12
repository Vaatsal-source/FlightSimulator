import { getRunwayEnd } from './airportGeometry'

/** One key for a physical runway, whichever end is used; null for an airport or runway end that does not exist. */
export function runwayKey(airportId: string, runwayEnd: string): string | null {
  try {
    const rect = getRunwayEnd(airportId, runwayEnd).runway.rect
    return `${airportId}:${Math.round(rect.cx)},${Math.round(rect.cz)}`
  } catch {
    return null
  }
}
