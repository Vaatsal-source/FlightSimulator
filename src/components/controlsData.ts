/** Key bindings shown in the HUD, the Controls panel and the Operating Manual. Mirrors src/input. */

export interface Binding {
  action: string
  keys: string
}

export const FLIGHT_BINDINGS: readonly Binding[] = [
  { action: 'Pitch (nose down / up)', keys: 'W / S or Up / Down (invertible)' },
  { action: 'Roll left / right', keys: 'A / D or Left / Right' },
  { action: 'Rudder / taxi steering', keys: 'Q / E' },
  { action: 'Fine roll and steering', keys: 'Shift (Right Shift in dogfights)' },
  { action: 'Throttle up / down', keys: 'R / F, PageUp / PageDown, = / -' },
  { action: 'Flaps extend / retract (fighters: they follow the gear until you use these)', keys: '] or X / [ or Z' },
  { action: 'Brakes (hold)', keys: 'B or Space' },
  { action: 'Landing gear up / down', keys: 'G' },
  { action: 'Speed brake (airliners: V one spoiler notch out, Shift+V one in)', keys: 'V / Shift+V' },
  { action: 'Reverse thrust (hold, on the ground)', keys: 'Y' },
  { action: 'Elevator trim nose up / down', keys: '. / ,' },
  { action: 'Engines: start (about 30 s on a jet) / shut down on the ground', keys: 'N' },
  { action: 'Parking brake set / release', keys: 'K' },
  { action: 'Catapult launch (on the carrier, at full throttle)', keys: 'L' },
  { action: 'Call the tug: pushback from the stand (T again to stop)', keys: 'T' },
  { action: 'Auto take-off: from a runway, takes off by itself and hands over to the autopilot climbing (press again to cancel)', keys: '8' },
  { action: 'Fly to airport: the autopilot flies to the airport chosen in the autopilot panel and lands there if asked (press again to cancel)', keys: '7' },
  { action: 'Dogfight: guns (hold) / missile (needs a lock) / flares (limited, with a pause) / eject (hold)', keys: 'Left Shift / U / O / Backspace' },
  { action: 'Strike run (career): release a practice munition over the range target (four carried)', keys: 'U' },
  { action: 'Autoland: flies the approach to the runway ahead, flares, lands and stops on the runway (press again to cancel)', keys: '9' },
  { action: 'Landing assist: fly the approach to the runway ahead down to 100 ft, then hand over for the flare (press again to cancel)', keys: '0' },
]

/** F-22 afterburner has no key: it lights at full throttle. */
export const AFTERBURNER_NOTE = 'The F-22 afterburner engages automatically at full throttle (above 95%).'

export const VIEW_BINDINGS: readonly Binding[] = [
  { action: 'Camera cycle / direct', keys: 'C / 1, 2, 3' },
  { action: 'Pause', keys: 'Esc or P' },
  { action: 'Toggle HUD / instruments', keys: 'H / I' },
  { action: 'World map', keys: 'M' },
  { action: 'Air traffic control: all requests and the radio log', keys: '`' },
  { action: 'Multiplayer scoreboard (hold)', keys: 'Tab' },
]

export const ALL_BINDINGS: readonly Binding[] = [...FLIGHT_BINDINGS, ...VIEW_BINDINGS]

/** Compact [keys, action] pairs for the HUD command list. */
