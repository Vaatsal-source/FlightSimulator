import { useEffect, useState } from 'react'
import { IS_CITY_WORLD } from '../config/cityWorld'
import { useGameStore } from '../state/gameStore'
import { hasLoadProbe, outstandingLoads, useLoading } from '../state/loadTracker'
import { preloadCockpit } from '../world/cockpit/preloadCockpit'

/** Nothing left to load for this long counts as done (one load often starts the next). */
const QUIET_MS = 3000
/** The pictures behind the loading screen (public/loading, smaller copies of the author's photographs): they take turns. */
const PICTURES = 6
const PICTURE_MS = 6000
let nextPicture = Math.floor(Math.random() * PICTURES)
const picture = (i: number): string => `url(${import.meta.env.BASE_URL}loading/${(i % PICTURES) + 1}.webp)`

/** Whatever happens, the flight starts after this. */
const GIVE_UP_MS = 180_000

/** The loading screen of a flight: it covers the game, and holds the flight still, until the airport, the models and the cockpit are in. */
export function FlightLoading() {
  const flightId = useGameStore((s) => s.flightId)
  const [shown, setShown] = useState({ flightId: -1, percent: 0 })
  const [done, setDone] = useState(-1)
  const [photo, setPhoto] = useState(() => nextPicture)

  // While it loads the pictures change; the next flight opens on the one after.
  useEffect(() => {
    if (done === flightId) return
    const turn = window.setInterval(() => setPhoto((p) => p + 1), PICTURE_MS)
    return () => window.clearInterval(turn)
  }, [done, flightId])
  useEffect(() => {
    nextPicture = photo + 1
  }, [photo])

  useEffect(() => {
    useLoading.setState({ loading: true })
    preloadCockpit(useGameStore.getState().aircraftId)
    const began = performance.now()
    let peak = 1
    let percent = 0
    let quietSince = 0
    const timer = window.setInterval(() => {
      const now = performance.now()
      const built = hasLoadProbe('terrain') && (!IS_CITY_WORLD || hasLoadProbe('city'))
      const left = outstandingLoads()
      peak = Math.max(peak, left)
      if (!built || left > 0) quietSince = 0
      else quietSince ||= now
      percent = Math.max(percent, Math.min(99, Math.floor(built ? (100 * (peak - left)) / peak : 0)))
      const finished = (quietSince > 0 && now - quietSince >= QUIET_MS) || now - began > GIVE_UP_MS
      setShown({ flightId, percent: finished ? 100 : percent })
      if (finished) {
        window.clearInterval(timer)
        useLoading.setState({ loading: false })
        setDone(flightId)
      }
    }, 200)
    return () => {
      window.clearInterval(timer)
      useLoading.setState({ loading: false })
    }
  }, [flightId])

  if (done === flightId) return null
  const percent = shown.flightId === flightId ? shown.percent : 0
  return (
    <div className="flight-loading" aria-label="Loading the flight">
      {/* The one before stays underneath while the new one fades in. */}
      <div className="flight-loading-photo" style={{ backgroundImage: picture(photo + PICTURES - 1) }} />
      <div key={photo} className="flight-loading-photo flight-loading-fade" style={{ backgroundImage: picture(photo) }} />
      <div className="flight-loading-shade" />
      <p>Loading the airport and aircraft</p>
      <div className="flight-loading-track">
        <div style={{ width: `${percent}%` }} />
      </div>
      <strong>{percent}%</strong>
    </div>
  )
}
