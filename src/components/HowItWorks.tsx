import { GAME_MODES } from '../game/modes'
import { useGameStore } from '../state/gameStore'
import { AFTERBURNER_NOTE, FLIGHT_BINDINGS, VIEW_BINDINGS, type Binding } from './controlsData'

function BindingTable({ caption, rows }: { caption: string; rows: readonly Binding[] }) {
  return (
    <table className="controls-table">
      <caption>{caption}</caption>
      <tbody>
        {rows.map((b) => (
          <tr key={b.action}>
            <th scope="row">{b.action}</th>
            <td>
              <kbd>{b.keys}</kbd>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** The manual's sections: flying, the controls, the screen, and the aircraft. */
export function ManualBody() {
  return (
    <>
        <section className="guide-section">
          <h3>Flight School</h3>
          <p>
            New pilots: start in <strong>Flight School</strong> on the main menu. Pick your aircraft and take a
            guided Take-off or Landing Lesson. A coach panel tells you what to do next, which keys to press and
            shows a gauge with the target band for speed, pitch or height. Assists and voice callouts are on by
            default; you can switch them off in Settings.
          </p>
        </section>

        <section className="guide-section">
          <h3>Your first flight</h3>
          <ol className="guide-steps">
            <li>
              <strong>Power up.</strong> Hold <kbd>R</kbd> to push the throttle to 100%. The engine takes a second or
              two to spool up, and you will hear it rise.
            </li>
            <li>
              <strong>Roll straight.</strong> Steer on the runway with the rudder, <kbd>Q</kbd> / <kbd>E</kbd>, to stay on
              the centreline.
            </li>
            <li>
              <strong>Rotate.</strong> At about 55 kt, hold <kbd>S</kbd> gently to lift the nose about 8 degrees. The
              aircraft will fly itself off the ground.
            </li>
            <li>
              <strong>Climb.</strong> Keep the nose 5 to 10 degrees up at around 70 kt. Use trim (<kbd>.</kbd> /{' '}
              <kbd>,</kbd>) so you do not have to hold the stick.
            </li>
            <li>
              <strong>Turn.</strong> Bank with <kbd>A</kbd> / <kbd>D</kbd>, then add a little back pressure (<kbd>S</kbd>)
              to keep the nose from dropping. Level the wings to stop turning.
            </li>
          </ol>
        </section>

        <section className="guide-section">
          <h3>Aircraft carrier: catapult launch and arrested landing</h3>
          <p>
            Only the <strong>FS-1 trainer</strong>, <strong>F-22</strong>, <strong>F/A-18C</strong>, <strong>F-35</strong> and <strong>Rafale</strong> can use a carrier; airliners, the C-17, the floatplane and the gliders cannot. Choose one under{' '}
            <strong>Fly</strong>: select a carrier on the map or in the list (Colossus, Leviathan, Titan, Goliath, Behemoth and Juggernaut, each with its escort of destroyers), then press <strong>Start</strong> on Free Flight for a launch.
          </p>
          <ol className="guide-steps">
            <li>
              <strong>On the catapult.</strong> You start held at the catapult, near the bow end of the deck. The engines run and the
              shuttle holds you in place, even at full power.
            </li>
            <li>
              <strong>Full power.</strong> Hold <kbd>R</kbd> until the throttle is at 100% (the F-22 lights its
              afterburner above 95%). The shot is refused below 90%.
            </li>
            <li>
              <strong>Launch.</strong> Press <kbd>L</kbd>. The shuttle throws you down the track and you leave the bow
              at flying speed in about three seconds. The aircraft is set up for launch, so the nose comes up by itself as you leave the
              deck; push the stick forward to take over, then climb away and raise the gear (<kbd>G</kbd>).
            </li>
          </ol>
          <p>
            <strong>Landing.</strong> Land on the deck heading the way the ship points (the runway number on its marker). Arresting wires lie across the first
            part of the deck, and a touchdown on them is caught and stopped automatically ("Wire caught"). Land past them
            and it is a <em>bolter</em>: push the throttle up and go around. Land with the landing assist (<kbd>0</kbd>)
            for a stable approach, then flare as usual. Do not land on the left or right edge: there is sea beyond it.
          </p>
        </section>

        <section className="guide-section">
          <h3>Choosing where to fly</h3>
          <ul>
            <li>
              <strong>Fly</strong> opens a hub with <strong>Commercial Flight</strong> (airliners, business jet, trainer, floatplane and gliders, with the military aircraft listed separately) and{' '}
              <strong>Warzone</strong> (military aircraft only, on the war map).
            </li>
            <li>
              <strong>The map:</strong> click an airport, then a runway end. Scroll the mouse wheel or use the <kbd>+</kbd> / <kbd>&minus;</kbd> buttons to zoom (up to 16x), drag to pan, <kbd>&#x2922;</kbd> to reset the view and <kbd>&#9678;</kbd> to centre on your aircraft. The same controls work on the in-game map (<kbd>M</kbd>).
            </li>
            <li>
              <strong>Airports:</strong> short fields, regional airfields, international airports, military airbases (with helicopters, tanks, hangars and a perimeter wall), seaports for the floatplane and aircraft carriers. Each aircraft only lists the airports it can use.
            </li>
            <li>
              <strong>Military aircraft</strong> use <em>Dock Departure</em> instead of a gate departure and have no gate arrival.
            </li>
          </ul>
        </section>

        <section className="guide-section">
          <h3>Jobs in Free Flight</h3>
          <p>
            Jobs are part of <strong>Free Flight</strong>. Land and stop at an airport and a task list drops down: passengers, cargo or an urgent medical flight to another airport, with a time limit.
            Accept one (only one at a time), take off and land at the destination before the time runs out.
          </p>
        </section>

        <section className="guide-section">
          <h3>What keeps you in the air</h3>
          <ul>
            <li>
              <strong>Speed makes lift.</strong> Below about 52 kt with flaps up, the wing stalls. A horn sounds and{' '}
              <em>STALL</em> flashes before that happens. To recover, lower the nose and add power.
            </li>
            <li>
              <strong>Pitch sets speed, power sets climb.</strong> Nose down to gain speed, nose up to slow down. More
              throttle at the same speed means a climb, less means a descent.
            </li>
            <li>
              <strong>Flaps</strong> (<kbd>X</kbd> extend, <kbd>Z</kbd> retract) add lift and drag. They let you fly
              slower for take-off and landing.
            </li>
            <li>
              <strong>Controls get softer at low speed</strong>, because there is less air flowing over them.
            </li>
          </ul>
        </section>

        <section className="guide-section">
          <h3>Landing</h3>
          <ul>
            <li>Line up with the runway early, set flaps, and slow to about 65 kt.</li>
            <li>Aim for a steady descent of about 500 ft/min towards the white touchdown markers.</li>
            <li>Just above the runway, cut the power (<kbd>F</kbd>) and gently raise the nose to flare.</li>
            <li>
              Touch down softly. A hard landing costs points and a very hard one breaks the gear. Then hold <kbd>B</kbd> to brake to a stop.
            </li>
            <li>A wingtip, the tail or the propeller touching the ground ends the flight.</li>
          </ul>
        </section>

        <section className="guide-section">
          <h3>The autopilot</h3>
          <p>
            The <strong>Autopilot</strong> box under the airspeed readout (and its keys) flies for you. Touching the stick or the throttle hands the
            aircraft back at once.
          </p>
          <ul>
            <li>
              <strong>Take off</strong> (<kbd>8</kbd>): stand on a runway pointing down it, with the engine running. It applies full power, keeps
              the centreline, rotates at the right speed, raises the gear and at about 500 ft hands over to the autopilot, which climbs to 1,500 m
              above the field (or the altitude you have dialled).
            </li>
            <li>
              <strong>Fly to</strong> (<kbd>7</kbd>): choose an airport in the box, then Go. It heads for a point on the runway's centreline, 16 km
              out, descends in time, slows down and starts the landing assist (or the autoland) there. It does not look at terrain: keep to a
              safe altitude over the mountains.
            </li>
            <li>
              <strong>Autoland</strong> (<kbd>9</kbd>): the landing assist, but it carries on: it flares, lands, then steers on the centreline with the
              brakes, speed brake and reverse thrust (where the aircraft has it) and stops on the runway, with the parking brake set.
            </li>
            <li>
              <strong>Landing assist</strong> (<kbd>0</kbd>): flies the approach to 100 ft and hands over: you flare and land.
            </li>
          </ul>
        </section>

        <section className="guide-section">
          <h3>Reading the screen</h3>
          <ul>
            <li>
              <strong>Left box:</strong> airspeed, ground speed, angle of attack and G load.
            </li>
            <li>
              <strong>Right box:</strong> altitude, height above ground near the surface, vertical speed, pitch and
              bank.
            </li>
            <li>
              <strong>Engine box:</strong> throttle, rpm (N1 % on jets), Mach, gear, flaps, brakes, trim, the SPOILERS row on airliners (how far out, in notches with V and Shift+V), and SPD BRK, REV and AB flags.
            </li>
            <li>
              <strong>Top:</strong> heading tape and your current objective with its progress.
            </li>
            <li>
              <strong>Top right:</strong> a minimap of nearby airports and the nearest airport's distance and
              bearing. Press <kbd>M</kbd> for the full island map.
            </li>
            <li>
              <strong>Approach guidance:</strong> when you line up with a runway, two scales show how far you are
              from the centreline (horizontal) and the 3 degree glide path (vertical). Keep both diamonds centred.
            </li>
            <li>
              <strong>Bottom left:</strong> the key commands.
            </li>
            <li>
              <strong>Instrument panel:</strong> airspeed, attitude, altimeter, rpm, heading and vertical speed, like
              a real cockpit.
            </li>
          </ul>
        </section>

        <section className="guide-section">
          <h3>Controls</h3>
          <BindingTable caption="Flying" rows={FLIGHT_BINDINGS} />
          <BindingTable caption="View and game" rows={VIEW_BINDINGS} />
          <p className="note">{AFTERBURNER_NOTE}</p>
          <p className="note">In free camera mode, drag with the mouse to look around and scroll to zoom.</p>
        </section>

        <section className="guide-section">
          <h3>Aircraft</h3>
          <ul>
            <li>
              <strong>FS-1 Trainer:</strong> light, forgiving and fixed gear. The best place to learn the basics.
            </li>
            <li>
              <strong>F-22 Raptor:</strong> very agile, with huge thrust. It reaches supersonic speed, and the
              afterburner lights at full throttle. Lower the gear (<kbd>G</kbd>) before landing.
            </li>
            <li>
              <strong>A220-300 and A350-900:</strong> fly-by-wire airliners that hold their attitude when you let go
              of the stick. Make small, early inputs. The A350 is heavy and needs a long runway.
            </li>
            <li>
              <strong>Global 8000:</strong> a fast business jet. It is quick to build speed and needs a medium-length
              runway.
            </li>
            <li>
              <strong>F/A-18C, F-35, Rafale and MiG-23:</strong> warplanes for the Warzone. The F-18, F-35 and Rafale can also land on a carrier. Raise the gear (<kbd>G</kbd>) after take-off; fighters light the afterburner at full throttle, and the F-22 and fast jets make a shock wave and vapour cone near the speed of sound.
            </li>
            <li>
              <strong>C-17 Globemaster III:</strong> a heavy military transport. It needs a long runway and flies like the big airliners.
            </li>
            <li>
              <strong>Cessna 172 Floatplane:</strong> takes off from and lands on water, so it uses the <strong>seaports</strong> only (a pier, a pontoon and a quay at each). In this game it is much faster than the real one: about 300 kt flat out and 200 to 250 kt in cruise. Hold <kbd>R</kbd> for full power and keep the nose just above the horizon as you plane over the swell; the water spray shows the floats on the surface. Slow right down early to land: pull the throttle back (<kbd>F</kbd>), flare just above the water and use <kbd>B</kbd> as water rudders. The waves you see are the waves that move the floats.
            </li>
            <li>
              <strong>Ballerina and Perlan 2 gliders:</strong> no engine. You start high over the field and glide down; see the next section.
            </li>
            <li>
              <strong>Heavy jets</strong> need long runways and slow, early inputs. Use <kbd>V</kbd> for the speed
              brake and hold <kbd>Y</kbd> for reverse thrust after touchdown. Runways marked with a warning in the
              airport list are shorter than the aircraft needs.
            </li>
          </ul>
        </section>

        <section className="guide-section">
          <h3>Gliders: finding lift</h3>
          <ul>
            <li>
              <strong>Trade height for distance.</strong> The Ballerina cruises at about 85 kt and sinks about 2 m/s in calm air; slow to about 55 kt to land. Lower the nose to go faster, raise it to slow down.
            </li>
            <li>
              <strong>Lift indicator</strong> (right of the screen): a bar and a number show how fast the air around you is rising (green) or sinking (red), and a rising beep sounds in a thermal. Circle in lift to climb.
            </li>
            <li>
              <strong>Thermals</strong> rise from warm land: strong at noon in clear weather, weak in the morning and evening, absent at night and weaker under cloud. <strong>Ridge lift</strong> rises on slopes facing the wind.
            </li>
            <li>
              <strong>Landing:</strong> glide to a runway, hold about 55 kt on final and flare gently. The glider lands on one wheel, so keep the wings level and use <kbd>B</kbd> to stop. The Perlan 2 starts at 18,000 ft and has a much flatter glide.
            </li>
            <li>
              <strong>Camera:</strong> the chase and free cameras keep further back for a glider so both wingtips stay in view.
            </li>
          </ul>
        </section>

        <section className="guide-section">
          <h3>Game modes</h3>
          <ul>
            {GAME_MODES.filter((m) => m.kind === 'challenge').map((m) => (
              <li key={m.id}>
                <strong>{m.name}:</strong> {m.tagline}.
              </li>
            ))}
          </ul>
        </section>

        <section className="guide-section">
          <h3>Sound</h3>
          <p>
            You will hear the engine follow the throttle and rpm, wind rise with speed and tyres rumble on the
            runway. There are also flap motors, a thump and squeal at touchdown, the stall horn, chimes for each
            ring and the crash. Set the volume in Settings.
          </p>
        </section>
    </>
  )
}

/** The manual as a dialog (from the pause menu during a flight). */
export function HowItWorks() {
  const closeOverlay = useGameStore((s) => s.closeOverlay)
  return (
    <div className="screen screen-center scrim overlay" role="dialog" aria-modal="true" aria-label="Operating manual">
      <div className="panel dialog-panel guide-panel">
        {/* Focus the heading, not the bottom button, so the manual opens at the top. */}
        <h2 tabIndex={-1} autoFocus>
          Operating manual
        </h2>

        <ManualBody />

        <div className="menu-buttons row">
          <button type="button" className="btn primary" onClick={closeOverlay}>
            Got it
          </button>
        </div>
      </div>
    </div>
  )
}
