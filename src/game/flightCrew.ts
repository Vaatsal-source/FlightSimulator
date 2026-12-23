/**
 * The talk on the flight deck through a whole flight, on any flight of an airliner or a heavy transport: the ground controller, the first officer and the
 * second officer (and, where passengers are carried, the cabin crew over the speakers). It is not the guided gate procedure's script (that one talks the
 * departure and the arrival at the gate, step by step): this one follows the flight itself, from the line-up to the roll-out, and each call is made once
 * a flight. Pure: it is handed the flight each moment and answers with the lines to speak.
 */

import type { Line } from './departureProcedure'

export interface CrewFrame {
  simTime: number
  onGround: boolean
  /** m above the ground. */
  agl: number
  /** m above sea level. */
  altitude: number
  /** m/s, + = climbing. */
  verticalSpeed: number
  groundSpeed: number
  throttle: number
  engineRunning: boolean
  /** Passengers are carried (the cabin crew speak). */
  passengers: boolean
  /** A gate flight: the guided procedure and the ground panel talk the ground part (the line-up). */
  gateFlight: boolean
  /** On a runway (the line-up and the take-off clearance belong there). */
  onRunway: boolean
  /** The pilot has asked the tower for the approach (the landing clearance is given only after it). */
  approachRequested?: boolean
}

type Call = 'lineup' | 'thrust' | 'positive' | 'gearUp' | 'handoff' | 'seatbelts' | 'cruise' | 'descent' | 'approach' | 'cabinLanding' | 'final' | 'touchdown'

export class FlightCrew {
  private said = new Set<Call>()
  private airborneSince = -1
  private maxAltitude = 0
  private everAirborne = false

  private once(call: Call, out: Line[], lines: Line[]): void {
    if (this.said.has(call)) return
    this.said.add(call)
    out.push(...lines)
  }

  update(f: CrewFrame): Line[] {
    const out: Line[] = []
    const cabin = (text: string): Line[] => (f.passengers ? [{ who: 'cab', text }] : [])
    this.maxAltitude = Math.max(this.maxAltitude, f.altitude)
    if (!f.onGround) {
      if (this.airborneSince < 0) this.airborneSince = f.simTime
      this.everAirborne = true
    }
    const airborneFor = this.airborneSince < 0 ? 0 : f.simTime - this.airborneSince

    if (f.onGround && !this.everAirborne) {
      // At the runway, engines running, stopped, nothing asked of them yet.
      if (!f.gateFlight && f.onRunway && f.engineRunning && f.groundSpeed < 2 && f.throttle < 0.2 && f.simTime > 6) {
        this.once('lineup', out, [
          { who: 'atc', text: 'Wind calm. Cleared for take-off.' },
          { who: 'me', text: 'Cleared for take-off.' },
          { who: 'fo', text: 'Take-off checks complete. Flaps set, trim set, ready.' },
          ...cabin('Cabin crew, seats for take-off.'),
        ])
      }
      if (f.groundSpeed > 15 && f.throttle > 0.8) this.once('thrust', out, [{ who: 'fo', text: 'Thrust set. Engines stable.' }])
    }
    if (!f.onGround && this.everAirborne) {
      if (f.agl > 8 && f.verticalSpeed > 1 && airborneFor < 60) this.once('positive', out, [{ who: 'fo', text: 'Positive rate.' }, { who: 'me', text: 'Gear up.' }])
      if (f.agl > 70 && this.said.has('positive')) this.once('gearUp', out, [{ who: 'fo', text: 'Gear up, three greens out. Flaps one.' }])
      if (f.agl > 450 && f.verticalSpeed > 0 && airborneFor < 180) this.once('handoff', out, [{ who: 'atc', text: 'Radar contact. Climb to cruise. Contact Centre, good day.' }, { who: 'fo', text: 'Contact Centre, good day.' }])
      if (f.altitude > 3000 && f.verticalSpeed > 0 && airborneFor < 900) {
        this.once('seatbelts', out, [
          { who: 'fo', text: 'Passing ten thousand. Landing lights off, seat belt sign off.' },
          ...cabin('Ladies and gentlemen, the seat belt sign has been switched off. You may now move about the cabin; we recommend you keep your belt fastened while seated.'),
        ])
      }
      if (f.altitude > 7000) this.once('cruise', out, [{ who: 'fo', text: 'Level at cruise altitude. Cruise checks complete.' }, ...cabin('Ladies and gentlemen, we have reached our cruising altitude. Refreshments will be served shortly.')])
      // Down from the cruise.
      if (this.maxAltitude > 5000 && f.altitude < 5000 && f.verticalSpeed < -3) {
        this.once('descent', out, [{ who: 'fo', text: 'Descent checklist complete. Approach briefing done.' }, ...cabin('Ladies and gentlemen, we have started our descent. Please return to your seats and fasten your seat belts.')])
      }
      if (f.approachRequested && airborneFor > 60 && f.agl < 1200 && f.verticalSpeed < -1.5) this.once('approach', out, [{ who: 'atc', text: 'Cleared to land.' }, { who: 'fo', text: 'Cleared to land. Approach checks complete, flaps and gear.' }])
      if (f.approachRequested && airborneFor > 60 && f.agl < 600 && f.verticalSpeed < -1.5) this.once('cabinLanding', out, cabin('Cabin crew, seats for landing.'))
      if (f.approachRequested && airborneFor > 60 && f.agl < 150 && f.verticalSpeed < -1) this.once('final', out, [{ who: 'fo', text: 'Stabilised. Landing.' }])
    }
    if (f.onGround && this.everAirborne && airborneFor > 20) {
      this.once('touchdown', out, [
        { who: 'fo', text: 'Spoilers, reversers green, decelerating.' },
        { who: 'atc', text: 'Vacate when able and contact Ground.' },
        { who: 'me', text: 'Vacating, contacting Ground.' },
        ...cabin('Ladies and gentlemen, welcome to our destination. Please remain seated until the aircraft has stopped and the seat belt sign is switched off. Thank you for flying with us.'),
      ])
    }
    return out
  }

  /** A new flight: everything may be said again. */
  reset(): void {
    this.said.clear()
    this.airborneSince = -1
    this.maxAltitude = 0
    this.everAirborne = false
  }
}
