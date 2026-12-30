<div align="center">

# ✈️ Skybound

**A flight simulator that runs in your browser.**

Start cold and dark at the gate, push back, taxi, take off, fly and land: a light trainer, a floatplane, gliders in thermals, airliners, an F-22 and warplanes, over a 300 km island world with a second war map, plus gate-to-gate flights at New Delhi and Barcelona and the long haul between them.

[![License: non-commercial, credit required](https://img.shields.io/badge/license-non--commercial%20%2B%20credit-orange.svg)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![React 19](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)](https://react.dev)
[![Three.js](https://img.shields.io/badge/Three.js-r186-black?logo=three.js)](https://threejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)

<img src="docs/delhi-gate.png" alt="A gate departure at New Delhi: the terminal with its glass wall and the jet bridges, the aircraft at its stand, the departure checklist and the flight instruments" width="720">

<img src="docs/delhi-night.png" alt="A night approach to New Delhi: the airport and its lights, the landing guide, the HUD with N1 and N2 and the minimap" width="720">

</div>

## Features

- **Career mode:** a pilot profile with **XP, 12 ranks (Student Pilot to Aviation Legend, which takes 120,000 XP) and 400 levels** (progress is deliberately slow), with XP **paid the moment you earn it** in every mode (each minute in the air, each landing, a finished task, mission or race, every dogfight kill) and saved at once, so quitting mid-flight or mid-match loses nothing, **certifications** (private, commercial and airline licences, night, instrument, seaplane, glider and military ratings) that unlock missions and aircraft, in-game **achievements** and a logbook. Open it from **Fly → Career**. It also has a **Friends** tab, an **Airline** tab and a **Military Rank** tab (below)
- **Missions:** medevac, search and rescue (a quick low pass over the area spots the survivors, including a moving ship at sea), aerial firefighting (a floatplane scoops water; every aircraft drops it over the fire with **J** or the Drop button), remote cargo (land on the strip, or an **airdrop**: push the supplies out on parachutes over a drop zone, then land), VIP charter, airline passenger flights and the **gate-to-gate passenger flight** (the airliners: start cold and dark at the stand with gate departure, board, push back, taxi and take off, fly, land, then taxi to the gate, park and deplane with gate arrival; the mission ends when the passengers are off), each with stages, a time limit, a beacon in the world and a score for a smooth, punctual ride. Missions need **licences**, which you earn by flying (for example the Private Pilot Licence needs 3 landings and 20 minutes in the air); your rank is only a title for your XP, and a locked mission lists exactly what is still missing
- **Air races and the Challenge League:** a Reno pylon race and an island rally in two modes, three difficulties and three course lengths. **Timed** races give you a fixed clock to fly every pylon in; **Ranked** races put 2 or 3 AI rivals on the same course and you must come first to win. **Easy, Medium and Hard** change the size of the gates, the height window you must fly through (a ceiling on easy, a floor and a ceiling on medium and hard), the clock, the number of rivals and how fast they fly. **Small, Normal and Large** courses spread the pylons out (a large one covers the island, with a longer clock). Pylons are drawn in the world with their height window (the next one lit with a tall column) and on the in-game map. Weekly league events with leaderboards stored on the server are flown in any fighter, with a board for each aircraft. There is no autopilot in races or missions. Weather changes during missions and races, and ships sail out of the seaports Career races and league events have no spoken voices (no controller, crew or altitude calls): anything said is shown on screen only
- **Military rank:** a second ladder of 23 real Air Force ranks (Airman Basic to General of the Air Force), earned only in dogfights from combat points (kills, match wins and sorties; the computer pays less than other pilots). It has its own insignia, a tab in Career and a leaderboard
- **Airlines:** from Private Pilot upwards a pilot can join one of six fictional airlines (each asks for a higher career rank) for perks on civil flying only (commercial jobs and the airline, gate, charter, cargo, sea charter and medevac missions): extra XP, extra time on the clock and a bonus to mission scores
- **Friends:** add pilots by name, accept requests, see who is online and what they are doing, message them, invite them to Free Flight, a race or a dogfight, and open anyone's public profile from a leaderboard or the search
- **Fighter manoeuvres:** the fighters pitch and roll faster, and fly aerobatics by hand
- **Aerial refuelling:** the heavy transports (C-17, C-5, C-130, Il-76) can fly a tanker mission: find the two AI receivers (a marker follows each one) and fly alongside, within 600 m, for 40 seconds while each takes its fuel
- **Free Flight tasks:** land and stop at an airport and a task list drops down with the same missions as the career board (medevac, cargo, charters, gate to gate, refuelling...), without a time limit, for less XP and with a **Forfeit** button. A gate-to-gate task begun on the ground makes you taxi in to the jet bridge and board first
- **Hot air balloons:** in the online free-flight sky (not in the career missions) a few balloons float in the sky (and on the map); fly up to one for bonus XP, and a new one appears somewhere else
- **Achievements, trophies and certifications:** about 90 achievements, each a bronze, silver, gold or platinum trophy, and more ratings and endorsements
- **Weather:** clear, partly cloudy, haze, overcast, rain, fog and thunderstorm, and an optional **dynamic weather** that keeps changing as you fly
- **Customisable controls:** every key can be changed on the **Controls** page of the main menu (`/controls/keys`), the defaults one click away
- **A web address for every page:** each menu page has its own URL, so a reload (or a shared link, or the browser's Back button) returns to the same page
- **Accounts:** sign up or sign in (email and password) with [Neon Auth](https://neon.com/docs/auth/overview); a pilot's rank, progress and profile picture are stored in Neon Postgres and follow them between devices. Guests can play everything and keep progress on the device
- **Flight physics:** lift, drag, thrust, ground handling and wind (gusts, crosswind) for each aircraft, including landing on open ground
- **Two cities, New Delhi and Barcelona:** **Commercial Flight** takes off from **Indira Gandhi International (VIDP)** or **Barcelona-El Prat (LEBL)**, each a map of its own (`?world=delhi`, `?world=barcelona`) with the city round it built from OpenStreetMap. Barcelona has the sea, an aerial photographic ground at the airport and 3D terminal models. You can fly locally or **long haul** between the two (6,774 km)
  - **Finding the way:** the flight bar shows the heading to steer, and the minimap and world map draw the route
  - **Shortening it:** above about 1,500 ft the flight can run at 2x, 4x, 8x or 16x, or you can **Skip to descent** (20 km to go) or **Skip to approach** (10 km to go). At 10 km the game hands you over to the destination's map on final approach; a skip burns the fuel of the stretch and never touches the reserve
  - **Time passes:** the time of day you choose is the take-off time, then morning, noon, evening and night follow the flight clock (skipped distance counts too, as does the time-zone difference)
  - **On the ground:** **yellow** taxi lights lead the way on departure and arrival, airliners turn sharply at taxi speed, and holding `Y` with the throttle closed and the parking brake off **backs the aircraft up**
  - **At night:** lit terminals, floodlit aprons and the lights of the city around both airports
- **New Delhi, the latest additions:** a full **gate-to-gate airline flight** (30-step guided departure, crew and controller voices, pushback with a tug that touches the nose wheel, taxi along the real taxiways with a runway-crossing call, a landing guide on request with a PAPI-style panel, and a gate arrival into a stand with the jet bridge); **terminals** with an opaque white ground storey and an outward-leaning curtain-wall glass storey above it (the glass is a CC0 facade texture), a boundary wall round the airport, apron buses that drive their own lanes clear of the taxiways, ground equipment at every stand, **dense forest** (instanced low-poly trees) over the open land, one plain lawn colour everywhere, and **no houses or shops inside the airport**; **night** with lit windows, runway, taxiway and street lights (blue edge, green centre line, amber and red runway ends), round stars and a dark cockpit; aircraft **beacon, strobe, navigation, landing and taxi lights**; runways with **blast pads** and chevrons; engine **N1 and N2** gauges, a lag between the thrust lever and the engines, quieter engines from the cockpit and a rumble that comes only on the take-off run and the landing roll. Performance: the jet bridges are modelled only near the camera and plain boxes beyond; the models drawn a hundred times are reduced (`scripts/reduce-delhi-models.mjs`).
- **New Delhi (preview):** a real map, opened by **Commercial Flight** on the Fly page (`?world=delhi`). The ground is level at the airport's height, **Indira Gandhi International Airport (VIDP)** has its four real runways at their real positions and headings, and the city round it is the real one: 135,000 buildings from OpenStreetMap, each footprint extruded in 3D to its mapped height (or an estimate where the height is not mapped), with photographic textures (CC0, from ambientCG and Poly Haven: plaster and brick walls with painted windows, a glass curtain wall for towers, roof tiles, concrete and gravel roofs), hipped roofs on the houses, and, from the same OpenStreetMap data, the land cover (woods, grass, farmland, water, built-up land), the roads by class (the main ones with a dashed centre line), the railways, rivers and canals, the airport's aprons and taxiways, and trees (in woods and parks, along the streets and in the yards), all streamed in 1 km tiles round the camera; the grass, concrete and asphalt of the ground are textured the same way. The sky is a new shader with a three-band atmosphere (a pink belt opposite the setting sun, a warm glow on the sun's side) and a procedural deck of cumulus (more or less of it by weather) lit from the sun's side; the sky is also baked into an environment map, so the aircraft's metal and glass reflect it. The data is made by `scripts/delhi/fetch-osm.mjs` (the public Overpass API, no account or key) and `scripts/delhi/build-delhi.mjs` (the building tiles in `public/delhi/` and `src/config/delhiAirport.ts`) and `scripts/delhi/build-ground.mjs` (the ground tiles) and `scripts/delhi/build-aerial.mjs` (the aerial picture `public/delhi/aerial-9.webp` of the whole region, shown under the 3D city, and `aerial-lights-1.webp`, its lights for the night; run it after the other two). **The airport is the real one**: the terminals (from OpenStreetMap, extruded), the aprons and the taxiways are drawn at their real places and size, a gate departure starts at a real stand with a jet bridge (28 stands with a mapped bridge, chosen at random) and the yellow taxi lights lead along the real taxiways (found by a shortest-path search, `src/game/delhiRoutes.ts`, from the graph that `scripts/delhi/build-airport.mjs` makes) to the runway the controller gave; an arrival leaves the runway at an exit and taxis the other way into a stand. Every parking position has an aircraft (mostly narrow-bodies, some wide-bodies), every one of the 106 jet bridges is drawn (a glTF jetway model, stretched to each bridge's length), the two real control towers stand where OpenStreetMap puts them (a glTF tower), the stands have a ground power unit, a baggage tractor with its cart and a belt loader (glTF models, reduced), the walls of the terminals are the airport kit's terminal piece, repeated along each outline and stacked to the height, the trees are the game's textured ones (public/textures/tree.webp) and, over the open land, a dense forest of low-poly trees, the terminals have a glass curtain wall and a white overhanging roof slab built from their mapped outline (there is no Terminal 3 model: it is made from its outline), and tractors with baggage carts stand about the aircraft; there are no trees inside the airport's boundary. The **map** (M) and the **minimap** of the Delhi world are a picture of the city in the style of OpenStreetMap (`scripts/delhi/build-map.mjs` draws `public/delhi/map.webp`, 24 km across; run it after `build-delhi.mjs`, which clears the folder). Buildings beyond about 2.4 km are plain boxes and get their roofs and windows when you come near; the roofs of the houses carry a stair head and black water tanks, the walls are pastel plasters, the terminals are glass under green roofs. Still to do: a terrain model of the surrounding hills, the buildings OpenStreetMap does not yet have, real 3D models for the terminals and towers, and a lot of polish.
- **A landing page:** the main menu is a scrolling page in the style of a studio site: a hero over a sunset apron photograph with the **Play** button, the **time of day and weather**, and then one band for each part of the game (Fly, Career, Multiplayer, Learn, Settings), each a full-width photograph with its button over a dark strip with a heading and a paragraph; the bands fade up as they come into view, and the bar at the top jumps to them and holds the pilot's card. The photographs are in `public/hero/` (resized WebP; the originals are kept out of the repository). The old live 3D menu scene is gone.
- **Pages in the landing page's style:** every page between the landing page and a flight (Fly, the three steps of a commercial flight, Career, Multiplayer, Flight School, Operating Manual, Controls, Settings, Credits) has its own photograph behind it (`public/bg/`, chosen in `src/components/PageBackdrop.tsx`) and the landing page's warm, dark, rounded look (`theme-warm` in `src/components/Pages.css`). **Commercial Flight** is four pages: **1. Airport** (where from; the ground controller gives you a runway at random, in a dialogue box and by voice), **2. Destination** (stay local, or long haul to the other city), **3. Aircraft**, and **4. Mode**: **Gate Departure** (cold and dark at the stand) or **Quick Departure** (on the runway, ready to go). Commercial flights are flown in the New Delhi and Barcelona maps; the old island is no longer offered there.
- **Thirty-two aircraft, two worlds:** **Fly** opens a hub with **Commercial Flight** (the main island world: FS-1 Trainer, A220, A320, A321, A321neo, Boeing 737-800, CRJ-900, ATR 72, A330, A380, Boeing 747-400, A350, Global 8000, Cessna 172 Floatplane, Ballerina and Perlan 2 gliders, with the military aircraft listed separately) and **Warzone** (a second map with military aircraft only: the fighters F-22, F/A-18C, F-35, Dassault Rafale, MiG-23, Su-27, Su-30MK2, Eurofighter Typhoon, MiG-29, F-16, F-117 and Mirage 2000, and the transports C-17, C-130J, C-5 Galaxy and Il-76). Each is tuned against published figures where they exist; the floatplane and the Ballerina are deliberately faster than the real aircraft (see below). Airliners and fighters are drawn from 3D models; the A320, A220 and A350 have working, retracting landing gear, and the original fighters light their afterburners and fold their gear. The extra fleet (everything added after the first fourteen) uses rigid models: the landing gear of every model folds up (the fighters and the Global 8000 with simple or split gear parts), the propellers of the ATR 72 and C-130 turn with the engines, the control surfaces do not move, and the Flight School coach does not teach them; their flight models start from the closest original type and were checked with automatic take-off and autoland
- **Seaports and the floatplane:** six seaports (a pier, a pontoon, a quay with a tower, tanks, crates and boats, and buoy-marked water lanes) for the **Cessna 172 Floatplane**, which takes off from and lands on water, throws up spray, and rides the same swell you see (the physics and the shader share one wave definition). It is tuned fast: about 300 kt flat out and 200 to 250 kt in cruise. It holds its pitch when you let go of the stick; wheeled aircraft never use a seaport and the floatplane never uses a runway
- **Gliders and lift stations:** the **Ballerina** (about 85 kt cruise) and the **Perlan 2** have no engine and start high over the field. Thermals rise from warm land (strong at noon, weak in the morning and evening, none at night, weaker under cloud) and ridge lift rises on slopes facing the wind. A lift gauge shows the air's vertical speed with a beep in lift, and the in-game map (`M`) marks the **lift stations** (thermals) around you, about one every 3 km over land
- **Guided gate departure and arrival, on the real flight deck:** every airliner flight that starts at a gate is a 30-step departure (batteries, external power, ADIRS alignment, ATIS, flight plan, services, APU, pushback, engine start, after-start, taxi request), and every gate arrival an 18-step one (after landing, taxi in, park, shut down, deplane, power off). You press the controls of the A320 cockpit model yourself, in order: the one to press glows, hovering any control names it and shows its state, and a click works the 55 controls of the overhead panel, pedestal and glare-shield (the battery, beacon, seat belts, engines and parking brake act on the aircraft; the rest light their lamp; there are no separate battery/beacon/seat-belt buttons on the screen any more, only the controls on the flight deck). The three guarded fire controls are marked as emergency controls and are not part of any procedure. The instruction for the current step is a small dialogue box, the crew talk is a caption, and everything is spoken with the browser's voice: the ground controller, the first officer, the second officer (who also speaks for the ground crew) and the cabin crew, with you answering as captain. A mute button is on the box, and a floating **Crew voices on/off** button is on every flight, in every mode and aircraft; **Settings > Crew voices** does the same. **Settings > Cockpit labels** has three modes: *Normal* (names on hover), *Training* (tags on the controls of the procedure, the one to use now in amber) and *Advanced* (hover only, no hints). The progress is kept for the whole flight (it is not lost by leaving the route or shutting an engine down), and the guide can be switched off and on again. The old air traffic control window is gone. The jet bridge, doors, fuel, passengers, tug and engines are the existing ground systems, driven by the controls you press; the catering truck and the fuel truck drive in when the ground crew is called. The procedures are `src/game/departureProcedure.ts` and `src/game/arrivalProcedure.ts`. On every flight of an airliner or a heavy transport, whatever the mode, the first officer, the second officer and the ground controller also talk the flight itself (line-up and take-off clearance, positive rate, hand-off, cruise, descent, approach and the roll-out; the ATC's **Cleared to land** is only given after you press **Request approach** (a button that appears in the air within 25 km of an airport), which the tower answers with the approach clearance first), and the cabin crew make their announcements wherever passengers are carried (`src/game/flightCrew.ts`); each line is shown as a caption in turn and spoken, and **Settings > Crew voices** mutes them.
- **Airport search:** type a name or code in the map's search box to jump to an airport (and choose it, when the map is for choosing)
- **Operating Manual:** a page of its own in the main menu with the controls, the screen and every aircraft
- **Map zoom:** on the Fly map and the in-game map, scroll or use `+` / `-` to zoom up to 16 times, drag to pan, reset, or centre on the aircraft
- **Gate departure:** the aircraft stands nose-in at the terminal and you work through the real procedure in order (in an airliner the guided procedure above walks you through it on the cockpit controls; the panel version is still there with the guide switched off): bring the jet bridge (or the boarding stairs), open the doors, board the passengers, refuel (within weight and balance limits), close the doors, retract the bridge, switch on the battery, beacon and seat-belt sign, call the tug and be pushed back (`T`; a tug drives up, pushes you away from the building and leaves), then start the engines (`N`), taxi with ATC and a checklist, and take off. The engines refuse to start until the steps before them are done. The switches, the pushback and the engine start are buttons on the airliner glare-shield in the 3D cockpit as well as on the ground panel. Every commercial aircraft can fly gate-to-gate missions
- **Gate arrival:** at the end of a gate-to-gate flight (and in Free Flight tasks), with the 18-step guided arrival in an airliner: land, vacate the runway, taxi in nose-first to the stand and park inside the painted box, switch the beacon and seat-belt sign off, bring the bridge or the stairs, open the doors and let the passengers off. Gate Departure goes on after you line up, into the take-off and the flight, like Quick Departure. The Commercial Flight page offers Gate Departure to the airliners and jets only (no Dock Departure for fighters, heavy military aircraft, gliders and seaplanes), and has no Gate Arrival or Ring Course
- **Busy airports:** glass terminals with finger piers, gates, parked airliners, ground vehicles, towers, hangars and fuel farms; several have parallel runways; airliners taxi and take off around you
- **The world:** a 300 km map with a huge main island (about 136 km across), over a dozen smaller islands, forests, fields, villages, roads, wind farms, radio masts and city skylines, with morning, noon, evening and night and clear, overcast or fog. Edge backdrops ring the horizon, a single layer of cloud lies between 10,000 and 11,000 ft with clear sky above it, and the water, sky and horizon share one colour so no seam shows. A mountain region has real ridges, valleys and forest cover, built from a 3D terrain scene
- **Aircraft carriers and escorts:** king-sized carriers (about 830 m long) at anchor in deep water, each with a ring of destroyers and frigates: six on the main map (*Colossus* FSAC, *Leviathan* FSAD, *Titan* FSAE, *Goliath* FSAF, *Behemoth* FSAG and *Juggernaut* FSAH) and two on the war map (*Warhammer* and *Sentinel*), all listed as airports. The FS-1 Trainer, F-22, F/A-18C and F-35 can launch by **catapult** and land on the deck with arresting wires; airliners, the C-17, the floatplane and the gliders cannot. After a carrier landing a popup asks which end of the deck and which of its three catapults to be spotted on
- **How to use the catapult:** pick a carrier under Fly (a carrier-capable aircraft), start Free Flight, hold `R` until the throttle is at 100% (the shot is refused below 90%), then press `L`. The catapult is at the bow end of the deck; the shuttle holds you until the shot and you leave the deck in about three seconds. The aircraft is set up for launch and the nose comes up by itself (push the stick forward to take over), then raise the gear (`G`). To land, approach along the ship's heading (use `0` for landing assist): four orange arresting wires are painted across the lane: a touchdown (or a roll) in the wire zone is caught automatically ("Caught in Wire"), one past it is a bolter and you must go around. The whole flight deck is solid, not just the landing lane
- **Airports of every kind:** 34 airfields on the main map (12 international airports with terminals, 8 short fields and regional strips, 8 **military airbases** (helicopters, tanks, jeeps, fuel trucks, open hangars and a wall round the field) and 6 seaports). Every airport sits on a flat, levelled pad in the terrain, compact (the taxiway and apron right beside the runway), with a tall concrete wall round its outline and real concrete texture on the paving. International airports have four or five parallel runways, all on the front (left) side with the terminal side left clear (no crossing runways), and shuttle buses that really drive up and down the apron lane, stopping at every gate; nothing but the airport's own buildings stands inside its walls; Cape Haven and Bluewater have a ring of buildings (low-rise by the wall, towers further out) running right round them. Outside the airports the trees are textured low-poly trees, and none grow inside an airport
- **Crashes that look like crashes:** after impact the wreck keeps its momentum and plays out by type. A high-speed hit into the ground tumbles, bounces and breaks up in a fireball with black smoke and flying debris; a belly landing, gear collapse or wingtip strike skids to a stop in sparks and dust (a wingtip strike swings the aircraft round); a ditching sprays, ploughs and sinks. The camera shakes with the impact
- **Hypersonic effects:** every fighter (F-22, F/A-18C, F-35, Rafale, MiG-23) wears a white condensation cone and a cloud of vapour round its rear fuselage as it passes the speed of sound, with a thump, a ring of mist and a camera shake at the moment it does (and a glowing trail much faster), and gear retracts on every fighter
- **Low over the water:** fly close to the sea or a lake and the jet blast and wingtip vortices throw it up: two plumes of mist stand up behind the engines and a V of foam is left on the water, stronger the lower and faster you are and bigger for a bigger aircraft
- **A sense of speed:** the field of view widens with speed, thin air streaks rush past (more of them on higher quality levels), and the screen edges darken at high speed
- **Breaking the sound barrier (F-22):** a white vapour cloud wraps the rear fuselage and washes over the wings as it passes Mach 1, thickest at Mach 1, with a thump in the view
- **Thunderstorm weather:** a black ceiling of cloud, close haze, heavy rain that streaks past (near-horizontal at speed), lightning with a screen flash, thunder that arrives later by distance, a rain sound, and one step more wind. Pick *Storm* on the main menu or *Thunderstorm* in Settings
- **Aircraft on the carriers:** six F-22s are parked on each deck beside the landing lane (drawn only when you are near)
- **A city and town centres:** a downtown of about 50 towers, glass skyscrapers, mid-rise blocks and low-rise buildings on streets and paved plots, on the flat coast south-east of Harbor International (FSHI, about 11 km away); and the bigger villages get a few detailed townhouses beside their main street, drawn when you are within about two kilometres
- **Wind:** calm to strong, with gusts, animated windsocks and a HUD readout
- **Autopilot:** a panel and keys: **auto take-off** (`8`: lines up, takes off, retracts the gear and hands over climbing), **fly to an airport** (`7`: heads for the approach, descends and slows by itself), **autoland** (`9`: flies the approach, flares, lands, steers on the centreline, brakes and stops) and the **landing assist** (`0`: to 100 ft, then you land). It also has speed, heading, altitude and vertical-speed holds; any stick or throttle input takes control back
- **Landing coach:** tips during the approach, and every touchdown is graded
- **Five cameras:** chase (closer to the aircraft than before), cockpit, free, and two that ride on the aircraft's body: **Engine** (beside an engine, looking back at the nacelle, the wing and the fuselage) and **Wing** (just outside the cabin windows, looking out along the wing). In the cockpit, engine and wing views drag to look round and double-click to look straight again.
- **3D cockpits:** a detailed flight deck for each aircraft (round gauges, a fighter HUD with MFDs, and for every airliner the fully textured A320 deck with live primary flight, navigation and ECAM screens and thrust levers that move with the throttle), with head motion and mouse look. Drag to look around: the view stays where you turn it, and a double-click looks straight ahead again. The cockpit is drawn at one fixed, fine resolution (no adaptive resolution in the cockpit)
- **AI traffic:** airliners fly between the airports, take off and land (scenery, no collision)
- **Maps:** a minimap and a zoomable full world map
- **Runs on modest hardware:** an adaptive render resolution, three quality levels, automatic detection of software rendering (no GPU), and an `F3` readout of frame rate, draw calls, triangles, GPU time and your graphics card (see [Performance](#performance))

## Quick start

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/Vaatsal-source/FlightSimulator.git
cd FlightSimulator
npm install
npm run dev
```

Then open the local URL Vite prints (usually http://localhost:5173). Pick **Fly**, then **Commercial Flight** (the main island) or **Career**, choose your aircraft and airport, and start a mode.

Everything except accounts and multiplayer works with just that. To sign in and play online, set up the backend (next section).

### Running the backend (accounts, saved progress, multiplayer)

The backend is a small Node server ([server/](server/)) that checks sign-in tokens, stores accounts, progress and league scores in Postgres, and runs the multiplayer skies. Sign-in is [Neon Auth](https://neon.com/docs/auth/overview) and the database is [Neon](https://neon.com) Postgres.

1. Create a Neon project, enable **Neon Auth** on it, and copy `.env.example` to `.env.local`.
2. Fill in `.env.local`: `DATABASE_URL` and `NEON_AUTH_BASE_URL` (for the server) and `VITE_NEON_AUTH_URL` (for the page). For local development set `VITE_NEON_AUTH_URL=/neon-auth`: the Vite dev server forwards that path to Neon Auth (edit the target in [vite.config.ts](vite.config.ts) to your own Neon Auth host).
3. Start the server in one terminal and the game in another:

```bash
npm run server:dev
```

```bash
npm run dev
```

`localhost` is trusted by Neon Auth by default. Without `DATABASE_URL` the server keeps accounts in memory (lost on restart); without `NEON_AUTH_BASE_URL` nobody can sign in.

## Performance

Open **Settings** to tune it, and press `F3` in flight to see what is happening.

- **Quality** (Low, Medium, High): shadows, tree and cloud counts, view distance, anti-aliasing and the detail of the airliner models. **Shadows** can also be switched off on their own, which helps on laptop graphics. **G-LOC Enabled** (fighters only) adds grey-out, tunnel vision and blackout under high positive g (10–15 s out, then 10–15 s coming round with dead, then sluggish, controls) and red-out under negative g; held until the view is completely red, the screen cuts to black for 10 s, then 10 s of coming round. It is always on in Hard. In a private dogfight room the owner (the pilot who made it) switches it on or off for everyone, and can hand the room to another pilot from the pause menu. In online dogfights a pilot cannot be locked, shot or collided with for 15 seconds after first leaving the ground in each life. Medium and High use the high-detail A320 model, and the flight view is drawn at 1.5x (Medium) or 2x (High) the display's pixels on a 1x screen, which the resolution governor lowers again if the frame rate suffers; Low uses lighter models.
- **Resolution:** *Auto* (the default) aims for 55 to 60 fps: it lowers the render resolution when frames run under about 55 fps (never below 65% on a real GPU) and raises it again with real headroom (over about 70 fps); *Smooth* is the same with a lower floor (60%) and a slightly higher target; *Native* always renders at full sharpness.
- **Engine heat:** a rippling hot-air distortion and a faint warm glow behind every running jet engine, whenever the engines run: strongest at the gate and on the taxiway, and a longer, steadier streak in the air (`src/world/effects/EngineHeat.tsx`; piston aircraft have none).
- **Smooth cockpit screens:** the live cockpit displays are redrawn a couple per frame in turn and at most ten times a second, (two a frame, so six canvas draws and uploads never land in one frame) so they do not cause a periodic frame hitch; the cockpit controls keep their matrices and lamps cheap, and the engine heat copies the picture once a frame. Terrain and sky share one baked noise texture instead of computing noise per pixel, and the ocean's far waves cost nothing beyond their range.
- **Auto quality:** off by default. When on, the game also lowers the quality level by itself if it still cannot keep up at the lowest resolution.
- **The sea tells you your height:** the water has swell lines, patches, wind streaks and flecks fixed to the world, each fading in only when it is big enough on screen, so as you descend the pattern spreads out and shows how high you are. The Low quality level keeps this texture and drops only the wave train, foam and ripples.
- **No GPU:** if the browser reports software rendering (SwiftShader, llvmpipe and similar), the game starts at a low resolution on the Low quality level. Enabling hardware acceleration in the browser is the biggest single improvement.
- **F3** shows frames per second, the slowest frames, draw calls, triangles, the quality level and render scale, GPU time per frame (where the browser can measure it) and the graphics card's name.

## Controls

| Action                         | Keys                                     |
| ------------------------------ | ---------------------------------------- |
| Pitch down / up                | `W` / `S` or `↑` / `↓` (`S` pulls the nose up)  |
| Roll left / right              | `A` / `D` or `←` / `→`                   |
| Yaw (rudder)                   | `Q` / `E`                                |
| Throttle up / down             | `R` / `F`, `+` / `-`, or `PgUp` / `PgDn` |
| Flaps down / up (fighters too: they follow the gear until you take over; the gear lever hands them back) | `X` / `Z` or `]` / `[` |
| Trim up / down                 | `.` / `,`                                |
| Brakes                         | `B` or `Space`                           |
| Landing gear                   | `G`                                      |
| Speed brake / spoilers (airliners: four notches, `V` out, `Shift+V` in) | `V` / `Shift+V` |
| Reverse thrust / back up on the ground (hold) | `Y`                       |
| Landing assist                 | `0`                                      |
| Camera: chase / cockpit / free / engine / wing | `1` / `2` / `3` / `4` / `5` (`C` cycles) |
| Toggle HUD / instruments       | `H` / `I`                                |
| Engines start / stop           | `N`                                      |
| Parking brake                  | `K`                                      |
| Pushback tug (at the gate)     | `T`                                      |
| Performance stats              | `F3`                                     |
| Look around (cockpit view)     | drag the mouse (double-click: straight ahead) |
| Press a cockpit control        | click it (hover shows its name)          |
| World map                      | `M`                                      |
| Catapult launch (carrier)      | `L`                                      |
| Dogfight: guns / missile / flares / eject | `Left Shift` / `U` / `O` / `Backspace` |
| Multiplayer leaderboard        | `Tab` (hold, in a room)                  |
| Pause                          | `Esc` or `P`                             |

These are the defaults. The **Controls** page in the main menu lists every key and lets you change any of them; your choices are saved in the browser.

## Multiplayer

**Multiplayer** is in the main menu and offers five modes, all on the same server ([server/](server/), WebSockets). **Free Flight** works as a guest; the **race** and the **dogfight** need an account (the server checks your Neon Auth token and uses your account name, so nobody can pose as someone else).

- **Free Flight:** everyone online shares one world, up to 24 pilots, scored by flying time (below).
- **Rooms:** every online mode has a **public room** (everyone in the mode) and **private rooms**: choose *Create a room* and send the code to your friends, or *Or join an existing room* and type theirs. Only pilots with the same code meet. The pilot name is your account name (a guest in Free Flight gets a made-up one).
- **Air / Rally Races:** choose **Timed** (fly every pylon before the clock runs out) or **Ranked** (scored by finishing place), then in the lobby the difficulty (Easy, Medium, Hard), the **race length** (Small, Normal, Large), the map (the island) and the airport and runway everyone takes off from (the room creator's choice). Pylons are drawn in the world with their height window and on the in-game map. A round waits in a waiting room until every pilot presses **Ready**, then counts down; nobody can join once it has started, and the round ends when the top three are in (the rest are ranked by how far they got). There are no AI rivals online and no autopilot. A finish counts for your career.
- **Dogfight:** fighter jets only. Hold `Left Shift` to fire the guns at what is on your nose. Choose **Online** (the server decides what is hit; needs an account) as **Free for all** (the public sky has no kill limit and a running scoreboard; a private room's creator sets the kills that win) or **Teamed** (red against blue: teammates cannot hurt or lock each other, kills add up per team, and a coloured line above each pilot's health bar shows the team; a pilot who crashes gives the other team a kill; a pilot who dies comes back with 15 seconds of protection) or **Single player**, AI fighters that hunt you and shoot back, running in your browser with no server or account. Single player has three battles: a **Duel**, which ends at the first kill (yours or the bandit's), **Multi-Fight**, where a new bandit takes the place of each one you shoot down and the battle goes on until you are shot down (every kill pays XP as it happens), and a **Squadron**, where you choose 2 to 6 bandits that attack at once and win by shooting down all of them (with the option to repair your aircraft in full after every kill on any difficulty). The **Leaderboard** button in the dogfight menu lists every online pilot with their military rank, kills, kill/death ratio, matches won and times shot down. When a single-player battle ends, a verdict (Victory, Defeat or Battle over) appears with your kills, score and XP, an **Exit** button and a 20-second countdown after which the game returns to the dogfight menu by itself. There are no airliners in the sky or at the gates in a dogfight. The single-player dogfight also has **missiles** (`U`: a lock makes it guided, and without one it flies straight until its seeker sees a target; guns (`Left Shift`) fire whenever you hold the key), **flares** (`O`: a magazine of 15, one flare per press or a stream while the key is held, as fast as you like; if you stop with some left, the magazine is full again 2.5 seconds after the last flare, and only a magazine that runs completely dry takes the 20-second reload; each flare flies out in a fan of sparks with a glowing, smoking trail and gives an incoming missile a chance to chase it instead) and **ejection** (hold `Backspace`). Your aircraft has an **integrity percentage**: at zero it explodes, and if you are still in it the score drops by 150, while ejecting first costs nothing. A **radar** scope at the bottom right shows nearby and oncoming enemies in every view, the cockpit included. **Locking on is automatic**: keep the enemy within about 22 degrees of your nose, between 0.3 and 5.5 km, for about a second (a ring fills at the centre of the screen), then `U` fires a guided missile. A banner and a tone warn you when the enemy's radar is **locking on** to you (amber), when it has the **lock** (orange), and when a **missile is inbound** (a bigger red warning with a steady beep until it hits or loses you). Incoming missiles are drawn larger with distance, with a red glow, so they can be seen on the approach. The bandit has a **health bar** above it, and hits are marked with flashes, camera shakes, sounds and smoke or flames on a damaged aircraft. You choose **Easy, Normal or Hard** for either battle (on Easy in Multi-Fight there is an option to **repair your aircraft in full after every kill**; a duel ends at the first kill, so it has none). The enemy never repairs: a bandit only gets its health back by being replaced by a new one and a **map**. Pausing stops the whole fight, the AI included. You pick the map in the lobby (see [Maps](#maps) below). The AI flies the same flight model as you and starts from **another airfield or carrier** a few kilometres away: it takes off by itself after a few seconds and flies out to find you. There is no autopilot in a dogfight. Online dogfights have the same weapons as the single-player one, run by the server so nobody can cheat from their browser: the automatic **lock** (and the LOCK and MISSILE INBOUND warnings and tones when another pilot locks you), **missiles** (`U`, four, guided with a lock), **flares** (`O`, 15, topped up 2.5 s after the last one or reloaded in 20 s when empty, each with a chance to pull a missile away), the gun tracers, the radar, the integrity percentage and the hit effects. Ejection is single-player only. **Weapon sounds** are recordings (see Credits): the guns, a missile launch, gunfire and missile hits on you, the blast when you hit or destroy an enemy or lose, a tone while you are locking on and another once you have the lock, and warnings while an enemy has a lock on you or a missile is on its way (they are used in Domination and Search & Destroy too).

**How it plays**

- **Join:** pick an aircraft, then an airport and runway on the map. **Join the sky** puts you in the middle of that runway. Aircraft that need more than half of it for take-off (the airliners and business jet, and the F-22 on short runways) start further back, with their minimum runway still ahead. In a dogfight no two pilots start from the same runway (the airport may be the same), and after a death you can choose where to respawn. Up to 24 pilots share a sky.
- **Score:** your score is flying time × a multiplier. The multiplier starts at ×1.0, and the server grades every take-off and landing:
  - **Take-offs:** a clean take-off (wings level, no over-rotation) adds up to +0.25 once you've been airborne 10 s.
  - **Landings:** after a flight of at least 30 s, a soft landing adds up to +0.5. Under 1 m/s sink is a "Butter landing"; a hard one costs 0.25.
  - **Limits:** the multiplier stays between ×0.5 and ×5.
  - **Display:** your score, multiplier and latest grade show under the airspeed box.
- **Crashes and collisions:** any crash resets your score and multiplier to zero. If two aircraft touch, both crash and both reset. The server decides, using a sphere around each aircraft scaled to its size. You get 3 seconds of immunity after joining or respawning, and two aircraft that are both on the ground never collide. After a crash, **Respawn** puts you back mid-runway at your airport.
- **Scoreboard:** hold `Tab` to see everyone online, ranked by score, with their aircraft, multiplier and flying time.

**Domination** is the fourth mode: two teams, red and blue, spawn at their own base on a map of their own and fight for three airbases. One airbase at a time goes live (picked at random): a team that holds its huge zone alone fills it in 30 seconds and keeps it for good, scoring a point a second, and the next goes live. The team with most airbases when all three are taken wins, or the first to 400 points. Six maps, chosen in the lobby with a top view: the [dogfight maps](#maps) except Naval, each laid out with a base for each team and three airbases. Fly out of the play zone and you have ten seconds to return before the aircraft is destroyed. There is no autopilot and there are no airport tasks.

**Search & Destroy** is the fifth mode, on the same maps and with the same teams, play zone and rules (no autopilot, no airport tasks). Ten targets are marked on the ground across the map (tall orange beams in the world, crosshairs on the map and minimap). Destroy them with guns or a missile: each team has its own list, so a target the other team has destroyed is still yours to hit. The first team to destroy all ten wins; when the clock runs out, the team with the most hits wins (a tie goes to the team that got there first). The room creator picks the **match length** (5, 10 or 15 minutes) and the **target toughness** (Easy, Medium, Hard: a hit within 120, 75 or 40 m of the target counts), and the win pays 1x, 1.6x or 2.5x the usual dogfight win XP, plus XP for every target your team destroys. Targets sit on the ground heights baked by `npx tsx scripts/bakeSearchDestroyGround.ts <desert|country|battlefield|snow|red|island>` (run it again, and paste the result into `src/game/searchDestroyGround.ts`, if you change a map's terrain).

### Maps

Dogfight (online and single player) has all of these; Domination and Search & Destroy have all but Naval; the online Reno race is flown on the Island only. Picking a map does not reload the page: it is loaded when you start or join. Desert is the one selected at first.

| Map | What it is |
| --- | --- |
| **Desert** | Dunes, rocky ridges, dry riverbeds and war-torn towns |
| **Countryside** | Forested peaks, valleys and mountain roads |
| **Naval** | Open ocean with carriers |
| **Battlefield** | A burnt-out city of wrecked apartment blocks under a sky on fire |
| **Snow Mountains** | White ridges, glaciers and snowbound valleys |
| **Red Mountains** | Desert peaks and canyons of red rock |
| **Island** | The original island, where any airport can be the start |

Each map but the island is a world of its own (`?world=desert`, `country`, `naval`, `battlefield`, `snow`, `red`; `&bases=1` for its Domination layout). Leaving for the multiplayer hub or the menu goes back to the plain address. Buildings, towns and tanks are scattered at random and have no collision.

**Single player Domination and Search & Destroy** (Multiplayer → Domination or Search & Destroy → Single player) needs no server or account. The online server runs inside the page ([src/net/botMatch.ts](src/net/botMatch.ts)) and AI pilots join it, so the rules are the same. Choose a **Duel** (one bandit) or a **Squadron** (2 to 6), **Alone** or with up to 5 **AI wingmen** who report by radio (text boxes on screen), the difficulty, G-LOC, your team and the map (and for Search & Destroy the match length and target toughness). Whoever is shot down comes back at their base; the airbases or targets decide the winner. Each of the two modes opens its own page first, with **Single player** and **Online** (`/online/domination`, `/online/search-destroy`).

**Run it locally**

Start the room server in one terminal and the game in another:

```bash
npm run server
```

```bash
npm run dev
```

The room server does not reload when the code changes: restart it after an update (and redeploy it with the site), or new maps are refused with "The server rejected the request".

On `localhost` the game finds the server at `ws://localhost:8787` by itself. To try two pilots, open the game in two browser windows and join from both.

**Deploy**

See [Deploying](#deploying) below.

| Setting                    | Where       | Meaning                                                                        |
| -------------------------- | ----------- | ------------------------------------------------------------------------------ |
| `VITE_MP_SERVER_URL`       | site build  | Multiplayer server URL (`wss://...`). Default: `ws://localhost:8787` when the game runs on localhost, otherwise none (multiplayer off) |
| `PORT`                     | server      | Listen port (default `8787`)                                                   |
| `ALLOWED_ORIGINS`          | server      | Comma-separated site origins allowed to connect. `*` matches part of a host name, e.g. `https://flysim-*-yourname.vercel.app` for every preview |
| `TRUST_PROXY`              | server      | `1` behind a proxy, so per-IP rate limits use `X-Forwarded-For`               |
| `DATABASE_URL`             | server      | Neon Postgres connection string: accounts, progress, league scores. Unset = in memory |
| `NEON_AUTH_BASE_URL`       | server      | Neon Auth URL; sign-in tokens are checked against its keys. Unset = nobody can sign in |
| `VITE_NEON_AUTH_URL`       | site build  | The same Neon Auth URL for the page (`/neon-auth` in local development)       |

**Decisions you might revisit:**
- The take-off and landing grades and the multiplier limits (in [server/scoring.ts](server/scoring.ts)).
- The free-flight score lives only as long as the server process. A free-tier sleep or a redeploy clears it (accounts and career progress are in Neon and are kept).
- One sky holds 24 pilots.
- Mid-runway spawns are multiplayer only. Single-player modes still line up at the runway end.
- Heavier aircraft start back from the middle so their minimum runway is ahead. Where the whole runway is shorter than that, they line up at the end as in single player, and the lobby warns as it does there.

## Deploying

The game is a static site (Vercel). The server (accounts, saved progress, multiplayer) is an always-on Node service (Render) backed by Neon. **Single-player works with only the Vercel part**; accounts, the league and multiplayer need the Render service and Neon.

### 1. Put the code on GitHub

The repository is already at `https://github.com/Vaatsal-source/FlightSimulator`. Push your latest commits to `main`; both Vercel and Render deploy from it.

```bash
git push origin main
```

### 2. Frontend on Vercel

1. Sign in at [vercel.com](https://vercel.com) with GitHub.
2. **Add New → Project**, import `FlightSimulator`.
3. Leave the detected settings: Framework **Vite**, Build Command `npm run build`, Output Directory `dist`, Install Command `npm install`. [vercel.json](vercel.json) forwards `/neon-auth` to the auth function and sends every other page address to the app (each page has its own URL, so a reload must open it).
4. Under **Environment Variables**, add `VITE_NEON_AUTH_URL=/neon-auth` ([api/neon-auth.ts](api/neon-auth.ts) is a small Vercel function that forwards that path to Neon Auth from Vercel's servers, so the browser only talks to your own domain: no DNS or third-party-cookie trouble. It defaults to this project's Neon Auth; set `NEON_AUTH_BASE_URL` in Vercel to use your own) and, once you have the Render URL (step 3 below), `VITE_MP_SERVER_URL`. Neither is needed for single-player. In Neon, add your site's address under **Auth → Domains** (with `https://`, no trailing slash) or sign-in from the live site is refused.
5. **Deploy.** You get `https://<project>.vercel.app`. Every push to `main` redeploys; other branches get preview URLs.

Check it: open the URL, choose **Fly**, then Commercial Flight and Free Flight, and look for the cockpit and airport after the loading screen. The first load downloads the airliner models (about 1 MB) and builds the terrain, so give it a few seconds.

### 3. Server on Render

1. Sign in at [render.com](https://render.com) with GitHub.
2. **New → Blueprint**, pick `FlightSimulator` and the `main` branch. Render reads [`render.yaml`](render.yaml) and creates the `flysim-rooms` web service (Node 22, `npm ci` then `npm run server`, health check `/healthz`, free plan).
3. When Render asks for `DATABASE_URL` and `NEON_AUTH_BASE_URL`, paste them from Neon (never commit them). When it asks for `ALLOWED_ORIGINS`, enter your site's address, for example `https://<project>.vercel.app`. Use a comma between several, and `*` as a wildcard to also allow previews (`https://<project>-*-<team>.vercel.app`). Leaving it empty lets any website connect.
4. Wait for the first deploy to go **Live**, then open `https://<service>.onrender.com/healthz`. It should answer `200`.
5. Copy the service URL, change `https://` to `wss://` (for example `wss://flysim-rooms-xxxx.onrender.com`; the name may get a random suffix if `flysim-rooms` is taken), and in Vercel go to **Project → Settings → Environment Variables**, add `VITE_MP_SERVER_URL` with that value for Production (and Preview), then **Deployments → Redeploy**. Vite bakes the value in at build time, so a redeploy is required.

The free Render plan sleeps after about 15 minutes idle; the first connection afterwards takes up to a minute. Accounts, progress and league scores are in Neon, so a sleep or a redeploy loses nothing; only the live free-flight scores reset.

### Troubleshooting

- **Blank page or build fails on Vercel:** run `npm run build` locally; Vercel runs the same command. Node 22 or newer is required (set it under Project → Settings → General → Node.js Version).
- **The 3D view does not start:** the browser needs WebGL; turn on hardware acceleration.
- **Render service fails to start:** check the logs for the `Listening` line; `PORT` is supplied by Render, do not set it.
- **Sign-in says "invalid domain" or cannot reach the service:** add your site's address under Neon Auth → Domains. If sign-in fails only on one network, that network's DNS may not resolve Neon's host names (try another network or a public DNS such as 8.8.8.8).
- **Multiplayer cannot connect:** confirm `/healthz` works, that `VITE_MP_SERVER_URL` starts with `wss://`, and that `ALLOWED_ORIGINS` contains your exact Vercel origin (no trailing slash).

## Scripts

| Command             | What it does                        |
| ------------------- | ----------------------------------- |
| `npm run dev`       | Start the dev server                |
| `npm run server`    | Start the backend (reads the environment) |
| `npm run server:dev`| Start the backend with `.env.local` |
| `npm run build`     | Type-check and build for production |
| `npm run preview`   | Serve the production build          |
| `npm test`          | Run the tests (Vitest)              |
| `npm run typecheck` | Type-check without building         |
| `npm run lint`      | Lint with ESLint                    |

The New Delhi models are prepared by `node scripts/prepare-delhi-models.mjs` (the airport kit), `scripts/prepare-delhi-extras.mjs` (the wall, the lamp, the lounge window-wall and the glass textures), `scripts/prepare-delhi-trees.mjs` (the forest trees, cut from a tree scene) and `scripts/reduce-delhi-models.mjs` (fewer triangles for the models drawn many times); the originals are moved to `assets-src/` (not in the repository).

The city maps are built by the scripts in `scripts/delhi/` with `CITY=delhi` (the default) or `CITY=barcelona`; `scripts/barcelona/` makes Barcelona's coastline (`build-coast.mjs`) and converts its airport model (`convert-obj.mjs`; the 2.8 GB source is not in the repository).

The engine sounds are real recordings (see Credits), blended over the synthesised sound: the running engine (one loop: low on the ground, full in the air), the airliner and the fighter engine start (each with its own recording, the spin-down at the end cut away), the engine powering down, the landing gear and the roll-out after touchdown; a jet makes no synthesised sound of its own (see `public/audio/README.md`); rebuild them from `assets-src/audio` with `node scripts/prepare-audio.mjs`.

The prop, ship and light-aircraft models are baked by `node scripts/prepare-props.mjs`, the warplanes, floatplane and gliders by `node scripts/prepare-warplanes.mjs [id]`, and the war-map relief by `node scripts/prepare-war-tile.mjs`.

The desert, countryside, battlefield, snow and red maps are baked from downloaded models by `node --experimental-strip-types scripts/prepare-arenas.mjs [stamps|ground|props [name]]`: the relief (`src/world/terrain/stampData.ts`), the painted ground (`public/terrain/arena-*.webp`), their lobby pictures, the buildings (`public/models/arenas/`) and the battlefield sky. The raw downloads are moved to `assets-src/arenas/` (not in the repository). The other lobby pictures (`public/maps/`: island, Naval, Land, City) are baked from each world's terrain by `node --import tsx scripts/bake-map-previews.ts <main|naval|domination|domsea|domcity>`.

The in-flight missile (`public/models/weapons/missile.glb`) is baked from the "AIM-120 AMRAAM missile" model (kept in `assets-src/replacements/missile.glb`) by `node scripts/prepare-missile.mjs`, and the carrier's whole-deck collision mask (`src/config/carrierDeckMask.ts`) by `node scripts/bake-carrier-deck.mjs`.

The 3D models in `public/models` are built from the original downloads (kept in `assets-src/`, which is git-ignored and not deployed) by `node scripts/prepare-f22.mjs` (from `assets-src/replacements/f22.glb`), `node scripts/prepare-aircraft.mjs [id]` (the A220 and A350 come from `assets-src/replacements/`: their own landing gear is cut out, the A220's flight-deck interior is moved into a mesh that is hidden from the cockpit view, and the A220's dark nose glass is likewise hidden from the cockpit view), `node scripts/prepare-fleet.mjs [id]` (the extra fleet, from `assets-src/fleet`), `node scripts/prepare-carrier.mjs` and `node scripts/prepare-buildings.mjs` (from the packs in `assets-src/scenery`). The mountain scenery is baked by `node scripts/prepare-terrain-tile.mjs` into `public/terrain/` and `src/world/terrain/tileData.ts`. You only need to run them to change a model.

## Project layout

```
src/
├── simulation/   Flight physics (forces, engines, ground contact), thermals and ridge lift (lift.ts), the sea swell (waves.ts)
├── config/       Aircraft, airports and world settings
├── autopilot/    Autopilot holds and the landing assist
├── career/       XP, ranks and levels, the Military Rank ladder (airforce.ts), airlines, certifications, achievements, progress, the Neon Auth client and the career store
├── game/         Modes, lessons, challenges, missions, races, maritime traffic, scoring, the landing coach and the guided gate departure (departureProcedure.ts)
├── world/        Three.js scene: terrain, airports, aircraft, cockpits, scenery, sky, camera
├── components/   React UI: menus, HUD, instruments, maps
├── input/        Keyboard controls, hotkeys and the rebindable key table (bindings.ts)
├── audio/        Engine and weapon sounds, callouts and the crew voices
├── session/      Flight session lifecycle
├── net/          Multiplayer protocol, client and remote-pose smoothing, the single-player Domination and Search & Destroy match with its bots (botMatch.ts), and the single-player dogfight (the AI pilot, its weapons and the radar contacts)
└── state/        Zustand stores, and the page addresses (router.ts)
server/           Backend (Node + ws): HTTP API (accounts, progress, league, friends and chats, profiles, the dogfight leaderboard), Neon Auth token check, Postgres store, and the free / race / dogfight / Domination and Search & Destroy skies, private rooms
scripts/          Build-time tools: shrink the 3D models for the web, bake the map pictures and the Search & Destroy ground heights
public/models/    Web-ready 3D models and their licences, by folder (aircraft, barcelona, carrier, delhi, traffic, weapons...)
public/terrain/   Baked ground colours for the mountain scenery and the arena maps
public/maps/      Top-down map pictures for the dogfight and Domination menus (see `scripts/bake-map-previews.ts`)
docs/             Screenshots for this README
```

## Contributing

Contributions are welcome: new aircraft, airports, lessons, bug fixes or better physics.

1. Fork the repo and create a branch: `git checkout -b feature/my-idea`
2. Make your change and add tests where it makes sense
3. Run the checks: `npm run typecheck`, `npm run lint` and `npm test`
4. Open a pull request describing what you changed and why

See [CONTRIBUTING.md](CONTRIBUTING.md) for more detail. Found a bug or have an idea? [Open an issue](https://github.com/Vaatsal-source/FlightSimulator/issues).

## Tech stack

[React 19](https://react.dev) · [Three.js](https://threejs.org) · [@react-three/fiber](https://r3f.docs.pmnd.rs) · [Zustand](https://zustand.docs.pmnd.rs) · [Vite](https://vite.dev) · [Vitest](https://vitest.dev) · [Neon](https://neon.com) (Postgres and Auth) · TypeScript

## Licence and credits

The code is under the [Skybound Non-Commercial Licence with Attribution](LICENSE): free to use, modify and share for **non-commercial** purposes, **with credit to the author** ("Skybound by Vaatsalya Srivastava", linking to this repository); no one else may use it commercially, and the author reserves commercial rights. **The 3D models, sounds and images are not covered by that:** each keeps its own licence, listed below. Most shipped models are CC BY 4.0 or CC0 (commercial use allowed with credit); the exceptions are marked in the list below (the pushback tug and the heavy transport cockpit are non-commercial, and some models have no recorded licence); two of them (the F-117 and the Mirage 2000-5F) are described by their uploader as taken from War Thunder, so their authors' right to license them cannot be verified, and the A220 and A350 carry airline liveries (see the credits). `assets-src/` (the original downloads) is not committed.

- Fighter cockpit (every fighter's flight deck): "SAAB Jas 39A Gripen (Detailed Cockpit)" by ngkoret (https://sketchfab.com/3d-models/saab-jas-39a-gripen-detailed-cockpit-f4646ccf489341c28c4118de38feface), CC BY 4.0, cut to the flight deck by `scripts/prepare-gripen-cockpit.mjs`; the HUD and the three multi-function displays are drawn live over it.
- Fighter pilot: "Tantalus Pilot (rigged)" by tegnemaskin (https://sketchfab.com/3d-models/tantalus-pilot-rigged-7c02e58adc654904a686095dee29c362), CC BY 4.0, head removed and suit dyed by `scripts/prepare-pilot.mjs`; posed in the seat with the right hand following the stick.
- Gate vehicles of the guided departure (the tug, and the two trucks that drive in for the servicing): pushback tug by Pilot_WL (CC BY-NC 4.0, non-commercial), catering truck by spot1studios, fuel truck by Belmihoub (both CC BY 4.0), all from Sketchfab, prepared by `scripts/prepare-ground-vehicles.mjs`.
- Airliner cockpit (every airliner and the business jet): "A320 Cockpit 2" by davidmarton1987 (https://sketchfab.com/3d-models/a320-cockpit-2-5fb0c671a91042c1a9d8f2cf3e2df021), CC BY 4.0, only the flight deck is used, prepared by `scripts/prepare-a320-cockpit.mjs`; the six main screens (two primary flight displays, two navigation displays, the upper ECAM and the engine page) are drawn live over its black screens.
- Heavy transport cockpit (C-17, C-130, C-5, Il-76): "C-17A Globemaster III Cockpit" by VTX (https://sketchfab.com/3d-models/c-17a-globemaster-iii-cockpit-b89765a71c334eaab52c52b708d0c295), **CC BY-NC-SA 4.0 (non-commercial, share-alike)**, cut to the flight deck by `scripts/prepare-heavy-cockpit.mjs`; the primary flight display and the standby attitude indicator are drawn live over it.
- F-22 exterior: "Lockheed Martin F-22 Raptor" by andertan (https://sketchfab.com/3d-models/lockheed-martin-f-22-raptor-7e7b3c372e374dda98e70208d09cfdcf), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the textures were resized for the web (`scripts/prepare-f22.mjs`). See [public/models/f22/LICENSE.txt](public/models/f22/LICENSE.txt).
- Airliner and business-jet exteriors, prepared for the web by `scripts/prepare-aircraft.mjs` (their own landing gear is cut out, the game animates its own): Delta Air Lines - Airbus A220-371 by car66254 (CC BY 4.0), Airbus A320-200 by Dlourine (CC BY 4.0), Delta Airlines Airbus A350-900 by Dave Love (CC BY 4.0). The Global 8000 uses a Bombardier Global 7500 model by Ahmed Mahdi (CC BY 4.0, see below). Licence texts are in `public/models/aircraft/`. Both the A220 and the A350 carry Delta's livery: replace them (or repaint their textures) before a commercial release if you do not hold the airline's permission to show its trademarks.
- In-flight missile (`public/models/weapons/missile.glb`): "AIM-120 AMRAAM missile" by RickSlash (https://sketchfab.com/3d-models/aim-120-amraam-missile-e52d37a110004e1480465bc6b0943ebc), CC BY 4.0, baked by `scripts/prepare-missile.mjs`.
- New Delhi map data (`public/delhi/`, `src/config/delhiAirport.ts`): (c) OpenStreetMap contributors, ODbL 1.0 ([copyright](https://www.openstreetmap.org/copyright)); a database made from it has to carry the same attribution and licence.
- Barcelona map data (`public/barcelona/`, `src/config/barcelona*.ts`): (c) OpenStreetMap contributors, ODbL 1.0, as for New Delhi.
- Barcelona airport and terminal models (`public/models/barcelona/`, the airport, station and building `.glb` files in `public/models/`): supplied with the project; their authors and licences are not recorded, so check them before a public release.
- Loading screen photographs (`public/loading/`): from Pexels (Pexels licence).
- New Delhi forest trees (`public/models/delhi/forest-*.glb`): cut from the "low poly tree scene free" model supplied with the project (author and licence not recorded: check before a public release), baked by `scripts/prepare-delhi-trees.mjs`.
- Landing page and menu photographs (`public/hero/`, `public/bg/`): by Devin Macdonald, Fabio Sasso, Mike Petrucci and Sam (Unsplash licence) and, from Pexels (Pexels licence), tbd tuyen, Thales13, Wolfgang Weiser, biravencrow, Daniel Kist, freestockpro, michaelsolcapture, Miguel Cuenca, Pham Huynh Tuan Vy, Planespotter Geneva, Sami Aksu and Thanh Nhut Ngo (and more from Unsplash: Amsterdam City Archives, Emma Lau, Jonathan Greenaway, Laura Chouette and Tobias), resized; the "Stormy Sunset Airport Silhouettes" and "aircraft dusk" pictures were supplied with the project and their authors are not recorded, so replace it before publishing the game publicly. All are listed on the Credits page.
- AI traffic airliners (A320, A350, A380, B737, B787): [amvlab aircraft-models](https://github.com/amvlab/aircraft-models), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [public/models/traffic/CREDITS.md](public/models/traffic/CREDITS.md).
- Aircraft carrier: This work is based on "Gerald R Ford aircraft Carrier" (https://sketchfab.com/3d-models/gerald-r-ford-aircraft-carrier-562bf516e1494df38d8f222504dc798b) by waelXcm (https://sketchfab.com/waelXcm), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/). Scaled up 1.8 times and reduced from 116k triangles and 60 MB to 70k triangles and 8 MB by `scripts/prepare-carrier.mjs`. See [public/models/carrier/LICENSE.txt](public/models/carrier/LICENSE.txt).
- City and town buildings (`public/models/scenery`, baked by `scripts/prepare-buildings.mjs`): the City Kit by Kenney (https://poly.pizza/bundle/City-Kit-0CkvGrBJ0u, CC0) and the Buildings Pack by Quaternius (https://quaternius.com/packs/buildings.html, CC0). No credit is required, and it is given here anyway.
- Engine sounds (`public/audio`, cut and cross-faded by `scripts/prepare-audio.mjs`): "two_jet_engines.wav" by minian89 (https://freesound.org/people/minian89/sounds/152540/, CC0). Shortened, mixed to mono and resampled. The other recordings in `public/audio` were supplied with the project (see `public/audio/README.md`).
- Fighter weapon sounds (`public/audio`, from freesound.org): "Missile firing fl" by NHMWretched (https://freesound.org/s/151858/), "missile lock on sound" by Alxy (https://freesound.org/s/189327/), "Missile Lock Warning" by Qvantor (https://freesound.org/s/882940/), "full auto impacts future weapon" by harrisonlace (https://freesound.org/s/739538/) and "Missile Lock" by JonathanArcher (https://freesound.org/s/873919/), all CC0; "M134 Minigun Firing" (https://freesound.org/s/474125/) and "Distance Explosion Sound" (https://freesound.org/s/456272/) by SoundFX.studio, **CC BY-NC 4.0** (non-commercial use only).
- Mountain, forest and valley scenery: This work is based on "terrain with mountains, rivers and forest" (https://sketchfab.com/3d-models/terrain-with-mountains-rivers-and-forest-de69f9aa593447d9909c9f46b0f6d1f0) by n-malmberg (https://sketchfab.com/n-malmberg), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/). Baked into a height map, forest mask and colour map by `scripts/prepare-terrain-tile.mjs`. See [public/terrain/LICENSE-tile.txt](public/terrain/LICENSE-tile.txt).
- River valley: This work is based on "river_valley" (https://sketchfab.com/3d-models/river-valley-4655057a26b84da6ac0c76a2239cdbd0) by Kubocarte (https://sketchfab.com/Kubocarte), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/). Baked into a height map, woodland mask and colour map (with the river channels tinted) by `scripts/prepare-valley-tile.mjs`. See [public/terrain/LICENSE-valley.txt](public/terrain/LICENSE-valley.txt).
- Concrete paving, airport walls and trees (CC BY 4.0, baked by `scripts/prepare-nature.mjs`): "Rough Concrete Material" by RBG_illustrations, "Long dirty reinforced concrete fence" by orphanrtg and "Tree low poly lowpoly" by 00amza. Links in [public/textures/CREDITS.md](public/textures/CREDITS.md).
- Warzone aircraft (F/A-18C Hornet by Rhine_Lab_Muelsyse, F-35 by Chenzoss, Dassault Rafale by andertan, MiG-23MLD by Tim Samedov, C-17 Globemaster III by KOG_THORNS), all [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) Sketchfab models, simplified and rescaled by `scripts/prepare-warplanes.mjs`. Full credits in [public/models/aircraft/LICENSE-warplanes.md](public/models/aircraft/LICENSE-warplanes.md).
- Extra fleet (Su-27 by andertan, Su-30MK2 with Kh-59M by Jeyhun1985, Eurofighter Typhoon by andertan, MiG-29 by Carlos.Maciel, F-16 by Pan_Ar4ik, F-117 and Mirage 2000-5F by Jeyhun1985, C-130 by mgg8 (CC0), C-5 Galaxy by AC1MX, Il-76 by helijah, Airbus A321 by 1883, A321neo by piggyrockstarYT, Boeing 737-800 by andriiharbut, CRJ-900 by CityJet Training, ATR 72-500 by SAIMON584Models, A330 by 1883, A380 by Brout, Boeing 747-400 by zairiq zairiq, Bombardier Global 7500 (the Global 8000's model) by Ahmed Mahdi), Sketchfab CC BY 4.0 (CC0 for the C-130), baked by `scripts/prepare-fleet.mjs`. Full list with links in [public/models/aircraft/LICENSE-fleet.md](public/models/aircraft/LICENSE-fleet.md).
- Props, ships and light aircraft (Sketchfab, all CC BY 4.0, baked by `scripts/prepare-props.mjs` and `scripts/prepare-warplanes.mjs`): Samidare destroyer, Type 054A and Petya frigates, Maloyaroslavets warship, Lynx and Merlin helicopters, Tiger tank, Willy jeep, fuel truck, hangar, transit bus, Cessna 172 floatplane, Ballerina glider, Perlan 2 glider, and an above-the-clouds panorama (Hdri Perfect Ski Panorama E by Dakta.Grower.Nzl; the file is still shipped but no longer shown). Authors and links are in [public/models/props/CREDITS.md](public/models/props/CREDITS.md).
- Warzone island terrain: relief baked by `scripts/prepare-war-tile.mjs` from the AWS Terrain Tiles (https://registry.opendata.aws/terrain-tiles/), which combine NASA SRTM, USGS 3DEP and other public elevation data; no imagery is used. Airport buildings and hangars: Grab3D (https://grab3d.com), CC0 (`public/models/extras`).
- Arena map models and scenery (desert, countryside, battlefield, snow and red maps), authors and licences listed in [public/models/arenas/CREDITS.md](public/models/arenas/CREDITS.md) and on the in-game Credits page: mostly CC BY 4.0; "Postapocalyptic Building" and "abandoned city street for games" are under the [Sketchfab Standard licence](https://sketchfab.com/licenses) (usable in the game, the source files may not be passed on)
