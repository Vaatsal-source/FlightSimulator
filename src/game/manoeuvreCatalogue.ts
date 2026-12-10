/**
 * The fighter manoeuvre catalogue: a reference of aerobatic figures, dogfighting (basic fighter manoeuvres), defensive and offensive
 * manoeuvres, post-stall flying, intercept tactics, formations, carrier operations and stall/spin recovery. Plain data, no React.
 * It describes manoeuvres; it does not say the game recognises or scores them (each section's `inGame` says what exists today).
 */

export interface ManoeuvreRow {
  name: string
  text: string
}

export interface ManoeuvreGroup {
  title?: string
  rows: ManoeuvreRow[]
}

export interface CatalogueSection {
  id: string
  number: number
  title: string
  /** What the section is for. */
  intro: string
  /** What it means in FlySim today (honest status). */
  inGame: string
  groups: ManoeuvreGroup[]
}

const r = (name: string, text: string): ManoeuvreRow => ({ name, text })

export const CATALOGUE: CatalogueSection[] = [
  {
    id: 'basic',
    number: 1,
    title: 'Basic flight manoeuvres',
    intro: 'The foundation: practically every aircraft can fly these.',
    inGame: 'All of these can be flown by hand in any aircraft; the fighters give the most room.',
    groups: [
      {
        rows: [
          r('Coordinated Turn', 'Aircraft turns while maintaining coordinated flight.'),
          r('Level Turn', 'Turns while maintaining approximately constant altitude.'),
          r('Steep-Bank Turn', 'A sharper turn using a greater bank angle.'),
          r('Climbing Turn', 'Turns while gaining altitude.'),
          r('Descending Turn', 'Turns while losing altitude.'),
          r('Hard Turn', 'A rapid, high-G directional change.'),
          r('Break Turn', 'A sudden, aggressive turn, commonly used defensively.'),
          r('Slice Turn', 'A descending turn that changes direction.'),
          r('Climbing Reversal', 'Uses a climb to reverse direction.'),
          r('Vertical Climb', 'Aircraft points upward into a steep climb.'),
          r('Zoom Climb', 'Converts forward speed into altitude.'),
          r('Dive', 'Rapid descent to gain speed.'),
          r('High-Speed Pass', 'Fast, low-angle flyby.'),
          r('Low-Level Pass', 'Flies relatively close to the ground.'),
          r('High-G Turn', 'Aggressive turn under substantial aerodynamic loading.'),
          r('Unloading', 'Reduces aerodynamic loading to help regain speed or manoeuvring margin.'),
          r('Extension', 'Flies away from an engagement to create distance.'),
        ],
      },
    ],
  },
  {
    id: 'aerobatic',
    number: 2,
    title: 'Classic aerobatic manoeuvres',
    intro: 'The visually exciting figures, many flown without engaging another aircraft.',
    inGame:
      'The fighters fly these by wire, so the rolls, loops, Immelmann, Split-S and break turn can all be flown by hand. The game does not recognise or score them, and the more advanced figures are listed for reference.',
    groups: [
      {
        title: 'A. Rolls',
        rows: [
          r('Aileron Roll', "Complete rotation around the aircraft's longitudinal axis."),
          r('Barrel Roll', 'Aircraft follows a corkscrew-shaped flight path.'),
          r('Slow Roll', 'Controlled, relatively slow axial rotation.'),
          r('Point Roll', 'Roll with pauses at selected angular positions.'),
          r('Hesitation Roll', 'A roll interrupted by deliberate pauses.'),
          r('Snap Roll / Flick Roll', 'Rapid autorotative rolling manoeuvre.'),
          r('Four-Point Roll', 'Roll with four distinct stopping positions.'),
          r('Eight-Point Roll', 'Roll with eight distinct stopping positions.'),
          r('Half Roll', '180-degree rotation.'),
          r('Quarter Roll', '90-degree rotation.'),
          r('Three-Quarter Roll', '270-degree rotation.'),
          r('Inverted Roll', 'Rolling manoeuvre involving inverted flight.'),
        ],
      },
      {
        title: 'B. Loops and vertical figures',
        rows: [
          r('Inside Loop', 'Circular vertical flight path in the normal direction of pull.'),
          r('Outside Loop', 'Vertical loop performed with negative loading.'),
          r('Square Loop', 'Four-sided loop with angular transitions.'),
          r('Eight-Sided Loop', 'Octagonal-looking looping figure.'),
          r('Vertical Eight', 'Two connected vertical looping figures.'),
          r('Half Loop', 'Completes approximately half a vertical loop.'),
          r('Immelmann Turn', 'Half loop followed by a half roll, reversing heading while gaining altitude.'),
          r('Split-S', 'Half roll to inverted flight followed by the descending half of a loop.'),
          r('Cuban Eight', 'Two connected looping figures with inverted segments and rolls.'),
          r('Reverse Cuban Eight', 'Reverse variation of the Cuban Eight.'),
          r('Half Cuban Eight', 'One-half of a Cuban Eight sequence.'),
          r('Reverse Half Cuban Eight', 'Reverse variation of the half Cuban.'),
          r('Avalanche', 'Loop combined with a snap roll near the top.'),
          r('Humpty Bump', 'Vertical climb and descent connected through a looping transition.'),
          r('Inside-Outside Eight', 'Combined looping figures using opposite loading directions.'),
          r('Lazy Eight', 'Smooth, flowing figure combining climbing, turning and descending sections.'),
        ],
      },
      {
        title: 'C. Vertical and combination manoeuvres',
        rows: [
          r('Hammerhead / Stall Turn', 'Aircraft climbs vertically and pivots around its yaw axis near the top.'),
          r('Wingover', 'Climbing turn followed by a descending turn in the opposite direction.'),
          r('Chandelle', 'Climbing turn that combines directional change and altitude gain.'),
          r('Tailslide', 'Aircraft loses forward motion and briefly slides backwards.'),
          r('Knife-Edge Flight', 'Aircraft maintains flight with its wing approximately vertical.'),
          r('Rolling Turn', 'Combines turning flight with rolling motion.'),
          r('Humpty Bump', 'Vertical aerobatic figure involving a climb and descent.'),
          r('Cloverleaf', 'Four looping or turning segments forming a clover-like pattern.'),
          r('Double Immelmann', 'Two connected Immelmann figures.'),
          r('Reverse Immelmann', 'An inverted variation of the Immelmann figure.'),
        ],
      },
    ],
  },
  {
    id: 'bfm',
    number: 3,
    title: 'Basic Fighter Manoeuvres (BFM): dogfighting',
    intro:
      'Basic Fighter Manoeuvring: the manoeuvres and positioning techniques of close-range air combat. Probably the most important category for a combat flight simulator.',
    inGame: 'The single-player dogfight against the AI (Multiplayer, then Dogfight) is where these are used. The game does not recognise or score them.',
    groups: [
      {
        title: 'A. Pursuit manoeuvres',
        rows: [
          r('Lead Pursuit', "Aircraft points ahead of the target's current position."),
          r('Pure Pursuit', 'Aircraft points directly towards the target.'),
          r('Lag Pursuit', "Aircraft points behind the target's current position."),
          r('Lead Turn', "Turns to intercept the target's projected flight path."),
          r('High Yo-Yo', 'Uses an upward out-of-plane manoeuvre to manage excess closure and adjust position.'),
          r('Low Yo-Yo', 'Uses a downward out-of-plane manoeuvre to gain energy and adjust position.'),
          r('Lag Pursuit Roll', 'Rolling displacement used to change pursuit geometry.'),
          r('Displacement Roll', "Moves the aircraft's flight path relative to the opponent's manoeuvring plane."),
          r('Barrel Roll Attack', 'Uses a barrel-roll-like flight path during an offensive positioning manoeuvre.'),
          r('Nose-to-Nose Turn', 'Both aircraft manoeuvre around a head-on engagement.'),
          r('Nose-to-Tail Turn', 'Aircraft turn in the same general direction, creating a rear-quarter positioning contest.'),
          r('Out-of-Plane Turn', 'Uses a vertical or oblique change of manoeuvring plane.'),
        ],
      },
      {
        title: 'B. Scissors manoeuvres',
        rows: [
          r('Flat Scissors', 'Two aircraft perform repeated crossing turns in approximately the horizontal plane.'),
          r('Rolling Scissors', 'The crossing manoeuvre develops in the vertical plane.'),
          r('Vertical Scissors', 'Another name for rolling scissors.'),
          r('Oblique Scissors', 'Scissors manoeuvre performed along an angled flight plane.'),
          r('Defensive Spiral', 'Descending spiral used as a defensive positioning/disengagement manoeuvre.'),
          r('Lufbery Circle', 'Multiple aircraft maintain a circular turning engagement.'),
        ],
      },
      {
        title: 'C. Energy-management manoeuvres',
        rows: [
          r('Energy Extension', 'Uses separation and retained speed to disengage.'),
          r('Zoom Recovery', 'Exchanges speed for altitude.'),
          r('Vertical Reversal', 'Uses vertical manoeuvring to change flight direction.'),
          r('Vertical Fight', 'Engagement develops primarily in the vertical plane.'),
          r('Oblique Fight', 'Engagement develops along an angled plane.'),
          r('High-Speed Extension', 'Uses available speed to increase separation.'),
          r('Low-Speed Repositioning', 'Uses controlled manoeuvring to change relative position at low energy.'),
          r('Instantaneous Turn', 'A short-duration maximum-performance turn.'),
          r('Sustained Turn', 'A turn maintained over time without continually losing speed.'),
          r('Radius Fight', 'Manoeuvring contest emphasizing turn radius.'),
          r('Rate Fight', 'Manoeuvring contest emphasizing turn rate.'),
        ],
      },
    ],
  },
  {
    id: 'defensive',
    number: 4,
    title: 'Defensive manoeuvres',
    intro:
      'Moves that help survive when another aircraft is pursuing you. A defensive manoeuvre does not always succeed: it depends on energy, speed, turn performance, relative position and the opponent.',
    inGame: 'Break turns, rolls and reversals can be flown by hand against the AI opponent.',
    groups: [
      {
        rows: [
          r('Break Turn', 'Sharp directional change to evade a pursuer.'),
          r('High-G Break', 'Aggressive high-load turn.'),
          r('Jink', 'Sudden, unpredictable directional changes.'),
          r('Barrel Roll Defence', 'Barrel-roll-like movement used to alter relative geometry.'),
          r('Defensive Spiral', 'Descending spiral manoeuvring pattern.'),
          r('Flat Scissors Defence', 'Uses repeated crossing turns in the horizontal plane.'),
          r('Rolling Scissors Defence', 'Uses repeated crossing turns in the vertical plane.'),
          r('High-G Roll', 'A high-load rolling manoeuvre.'),
          r('Vertical Reversal', "Reverses the aircraft's manoeuvring direction through a vertical transition."),
          r('Overshoot Reversal', 'Changes direction after an opponent passes ahead.'),
          r('Defensive Yo-Yo', "Adjusts vertical positioning to respond to an opponent's pursuit."),
          r('Breakaway', 'Creates separation from another aircraft.'),
          r('Disengagement / Bugout', 'Leaves an engagement rather than continuing the fight.'),
          r('Stall Recovery', 'Returns from an aerodynamic stall to controlled flight.'),
          r('Spin Recovery', 'Recovers from an uncontrolled spinning condition.'),
          r('Unusual Attitude Recovery', 'Returns from an extreme aircraft attitude to controlled flight.'),
        ],
      },
    ],
  },
  {
    id: 'offensive',
    number: 5,
    title: 'Offensive manoeuvres',
    intro:
      'Useful when you are pursuing another aircraft. There is some overlap with the defensive set: a high Yo-Yo is used differently depending on which aircraft starts it.',
    inGame: 'The AI opponent can be pursued with any of these by hand; none is scored.',
    groups: [
      {
        rows: [
          r('Lead Pursuit Turn', "Changes heading towards the target's projected position."),
          r('Lead Turn', "Attempts to reduce the distance required to align with the opponent's path."),
          r('High Yo-Yo', 'Modifies the pursuit path through an upward manoeuvre.'),
          r('Low Yo-Yo', 'Modifies the pursuit path through a downward manoeuvre.'),
          r('Lag Pursuit', "Maintains a position behind the target's direction of travel."),
          r('Displacement Roll', 'Alters the flight path and relative positioning.'),
          r('Barrel Roll Attack', 'Uses a rolling path to change relative geometry.'),
          r('Nose-Position Reversal', "Changes the aircraft's nose orientation to establish a new pursuit line."),
          r('Vertical Pursuit', 'Follows the target through vertical manoeuvring.'),
          r('Oblique Pursuit', 'Follows a target through an angled manoeuvring plane.'),
        ],
      },
    ],
  },
  {
    id: 'postStall',
    number: 6,
    title: 'Advanced high-angle-of-attack and post-stall manoeuvres',
    intro:
      "The dramatic manoeuvres associated with aircraft such as the Su-27, Su-30, Su-35, MiG-29 OVT and experimental aircraft such as the X-31. They are aircraft-dependent: they need special aerodynamics, advanced flight controls or thrust vectoring, so not every fighter can do them. NASA's X-31 research showed controlled flight at about 70 degrees angle of attack and the experimental Herbst post-stall turn.",
    inGame:
      'Not modelled. The fighters in FlySim limit their angle of attack to keep the wing flying (the F-22 has limited thrust vectoring, 20 degrees), so none of these can be flown today. They are listed as the reference for what a future aircraft-specific ability would need.',
    groups: [
      {
        rows: [
          r("Pugachev's Cobra", 'Sudden extreme nose-up pitch while maintaining forward flight.'),
          r('Super Cobra', 'More extreme high-angle-of-attack variation.'),
          r('Kulbit', 'Extremely tight backward-somersault-like looping manoeuvre.'),
          r('Herbst Manoeuvre', 'Post-stall manoeuvre involving a rapid change in flight direction.'),
          r('J-Turn', 'A name used for a Herbst-type manoeuvre involving a large heading reversal.'),
          r('Mongoose Turn', 'Advanced high-alpha manoeuvre demonstrated by the X-31.'),
          r('Post-Stall Loop', 'Loop-like figure performed beyond conventional stall-related aerodynamic limits.'),
          r('Post-Stall Split-S', 'Post-stall variation of the Split-S family.'),
          r('High-Alpha Pass', 'Flight demonstration with the nose held at a very high angle relative to the flight path.'),
          r('Velocity-Vector Roll', "Rolls around the direction of the aircraft's actual movement."),
          r('Post-Stall Roll', 'Controlled roll while operating beyond conventional stall-related limits.'),
          r('Bell Manoeuvre', 'Steep nose-up flight that approaches a near-zero forward-speed condition.'),
          r('Controlled Flat Spin', 'Deliberately controlled spinning display, where aircraft capabilities permit.'),
          r('Thrust-Vectoring Turn', 'Uses directional engine thrust to supplement aerodynamic control.'),
        ],
      },
    ],
  },
  {
    id: 'intercept',
    number: 7,
    title: 'Long-range intercept and tactical manoeuvres',
    intro:
      'Not aerobatic stunts: tactical positioning patterns, best represented as behaviours for AI opponents, wingmen and multi-aircraft missions rather than canned animations.',
    inGame: 'Not modelled: there are no wingmen or radar yet, and the AI opponent flies a simple pursuit.',
    groups: [
      {
        rows: [
          r('Stern Conversion', 'Transitions an intercept towards a position behind the target.'),
          r('Forward-Quarter Intercept', 'Intercept geometry approaches the target from ahead and to one side.'),
          r('Single-Side Offset', "Maintains an offset position relative to the target's flight path."),
          r('Trail Intercept', 'Maintains a trailing position behind the target.'),
          r('Sweep', 'A coordinated search or interception pattern.'),
          r('Pincer', 'Two elements approach a target from different directions.'),
          r('Bracket', 'Aircraft elements create separated approach directions around a target.'),
          r('Drag', 'One aircraft or element draws a pursuer away from another aircraft.'),
          r('Lead-Around', 'Intercept geometry that brings an aircraft around towards the target.'),
          r('Hook', 'A change in direction used to modify intercept geometry.'),
          r('Break-Away', 'Aircraft separates from an intercept or formation.'),
          r('Cross-Block', 'A coordinated multi-aircraft positioning pattern.'),
          r('Crank', 'Aircraft changes its relative orientation while maintaining an intercept relationship.'),
          r('Beam / Notch', "Positions the aircraft approximately sideways relative to an emitter's line of sight."),
          r('Pump', 'Changes direction to create separation from an intercept.'),
        ],
      },
    ],
  },
  {
    id: 'formation',
    number: 8,
    title: 'Formation manoeuvres',
    intro: 'Increasingly important once wingmen and squadron missions exist.',
    inGame: 'Not modelled: there are no wingmen yet.',
    groups: [
      {
        title: 'Formation types',
        rows: [
          r('Fingertip', 'Wingmen maintain close relative positions to the leader.'),
          r('Vic', 'Three-aircraft V-shaped formation.'),
          r('Echelon Left', 'Wingmen positioned diagonally to the left.'),
          r('Echelon Right', 'Wingmen positioned diagonally to the right.'),
          r('Diamond', 'Four aircraft form a diamond arrangement.'),
          r('Arrow / Wedge', 'Aircraft form a forward-pointing formation.'),
          r('Line Abreast', 'Aircraft fly side by side.'),
          r('Trail', 'Aircraft follow one another.'),
          r('Close Trail', 'Tighter formation in a line behind the leader.'),
          r('Combat Spread', 'Aircraft maintain wider lateral separation.'),
          r('Fighting Wing', 'Flexible wingman position relative to the lead aircraft.'),
          r('Fluid Formation', 'Flexible formation allowing greater manoeuvring room.'),
          r('Defensive Battle Formation', 'Aircraft maintain a coordinated defensive arrangement.'),
          r('Route Formation', 'More widely spaced transit formation.'),
        ],
      },
      {
        title: 'Formation manoeuvres',
        rows: [
          r('Formation Turn', 'Entire formation turns together.'),
          r('Echelon Turn', 'Turns while retaining echelon geometry.'),
          r('Crossunder', 'Wingman transitions from one side of the lead to the other.'),
          r('Rejoin', 'Aircraft returns to its assigned formation position.'),
          r('Turning Rejoin', 'Rejoins while the formation is turning.'),
          r('Straight-Ahead Rejoin', 'Rejoins while the formation is flying straight.'),
          r('Pitchout', 'Aircraft separate into individual flight paths.'),
          r('Formation Break', 'Aircraft intentionally leave their formation positions.'),
          r('Breakout', 'An aircraft separates from the formation.'),
          r('Overshoot', 'Aircraft abandons an unsafe or unstable rejoin.'),
          r('Close Trail Transition', 'Transitions into a closer trailing arrangement.'),
          r('Tactical Turn', 'Formation performs a coordinated tactical change in direction.'),
        ],
      },
    ],
  },
  {
    id: 'carrier',
    number: 9,
    title: 'Take-off, landing and carrier operations',
    intro: 'Not dogfighting manoeuvres, but they make a simulator feel complete.',
    inGame:
      'Partly in the game: normal take-offs and landings, catapult launches and arrested carrier landings with bolters (the Operating Manual covers the catapult), go-arounds and touch-and-goes by hand, and the autopilot landing assists. Ski-jump and vertical take-offs and landings are not modelled.',
    groups: [
      {
        rows: [
          r('Normal Takeoff', 'Conventional runway takeoff.'),
          r('Short Takeoff', 'Takes off using a shorter runway or deck.'),
          r('Ski-Jump Takeoff', 'Uses an upward-curved ramp on a carrier or similar platform.'),
          r('Vertical Takeoff', 'Aircraft lifts vertically, where supported.'),
          r('Overhead Break', 'Aircraft enters a landing pattern with a break manoeuvre.'),
          r('Carrier Break', 'Formation or aircraft separates into a carrier landing pattern.'),
          r('Break to Land', 'Aircraft transitions from flight into the landing circuit.'),
          r('Carrier Approach', 'Aircraft establishes the landing approach to a carrier.'),
          r('Wave-Off', 'Abandons a landing approach.'),
          r('Go-Around', 'Abandons the approach and returns to flight.'),
          r('Bolter', 'Aircraft fails to achieve an arrested landing and continues flying.'),
          r('Touch-and-Go', 'Lands and immediately takes off again.'),
          r('Low Approach', 'Flies a landing approach without actually landing.'),
          r('Vertical Landing', 'Performs a vertical descent onto a landing area.'),
          r('Short-Field Landing', 'Lands within a relatively short available distance.'),
          r('Formation Landing Break', 'Formation separates into individual landing approaches.'),
        ],
      },
    ],
  },
  {
    id: 'recovery',
    number: 10,
    title: 'Stalls, spins and emergency recovery',
    intro:
      'These make flight physics convincing when a pilot pushes an aircraft beyond its normal envelope, and are the basis for damage, failure and emergency-training systems.',
    inGame: 'Stalls and stall warnings are modelled, and the fly-by-wire fighters resist stalling. Spins and engine-out emergencies are not modelled as separate exercises.',
    groups: [
      {
        rows: [
          r('Normal Stall', 'Aircraft loses sufficient lift to maintain the requested flight condition.'),
          r('Accelerated Stall', 'Stall associated with increased aerodynamic loading.'),
          r('Upright Spin', 'Aircraft enters a spinning descent from a stalled condition.'),
          r('Inverted Spin', 'Spinning condition in an inverted attitude.'),
          r('Flat Spin', 'Spin with a relatively flat aircraft attitude.'),
          r('Spin Recovery', 'Returns the aircraft from a spin to controlled flight.'),
          r('Deep-Stall Recovery', 'Recovers from a sustained high-angle-of-attack condition.'),
          r('Departure Recovery', 'Recovers from a departure from controlled flight.'),
          r('Dive Recovery', 'Transitions from a steep dive into controlled flight.'),
          r('Engine-Out Glide', 'Maintains a gliding flight condition following engine failure.'),
          r('Asymmetric-Thrust Recovery', 'Handles an engine failure or thrust imbalance on a multi-engine aircraft.'),
        ],
      },
    ],
  },
]

/** The keys used to fly manoeuvres (the full list is on the Controls screen). */
export const FLYING_KEYS: ManoeuvreRow[] = [
  r('S', 'Pull back: nose up. Hold it for the pull in a loop or a hard turn.'),
  r('W', 'Push forward: nose down.'),
  r('A / D', 'Roll left / right.'),
  r('Q / E', 'Rudder left / right (small corrections only).'),
  r('R / F', 'Throttle up / down. Full throttle lights the afterburner on the fighters.'),
  r('V', 'Speed brake: bleeds speed in a dive.'),
  r('G', 'Landing gear: keep it up for every figure here.'),
]

/** How the keyboard and the fly-by-wire fighters behave, which every recipe depends on. */
export const FLYING_NOTES: string[] = [
  'A held key moves the stick to full in about a third of a second and back to centre when you let go. Short taps give small inputs.',
  'The fighters fly by wire: S and W ask for more or less g, A and D ask for a roll rate. Let go and the jet holds its path and bank, so you never need to hold the stick to keep a figure going.',
  'The flight computer limits you to about 7.5 to 9 g (depending on the aircraft) and keeps the wing from stalling, so a full pull will not tear the aircraft apart, but it will bleed speed fast. Watch the speed and the G readout and ease off S when the speed gets low.',
  'Speed is everything: build it first (full throttle, a short dive), and start every figure at the height given. Do not try these near the ground.',
  'The MiG-23 needs about 30% more speed than the numbers below.',
]

export interface KeyRecipe {
  name: string
  /** Speed, height and throttle to start from. */
  start: string
  steps: string[]
  tip?: string
  /** True for the figures flown in the flight model while writing this page (completed without a crash). */
  checked: boolean
}

/** Keyboard recipes for the manoeuvres the game can fly by hand. */
export const KEY_RECIPES: KeyRecipe[] = [
  {
    name: 'Hard turn / break turn',
    start: 'At least 290 kt, 2,600 ft or more, throttle full.',
    steps: [
      'Hold D (or A) to roll to about 80 degrees of bank, then let go of the roll key.',
      'Hold S to pull: 8 to 9 g. The nose swings round the horizon.',
      'When the heading has changed about 160 degrees, roll back level with the opposite key (A or D) and ease off S.',
    ],
    tip: 'A hard turn costs speed fast. Add power and do not start it below 290 kt.',
    checked: true,
  },
  {
    name: 'Zoom climb',
    start: 'Dive or fly level to at least 400 kt, throttle full.',
    steps: ['Hold S to pull the nose up to about 60 degrees, then let go.', 'The jet climbs on its speed: hold full throttle and let the nose settle as the speed drops.', 'Push W gently to level off before the speed falls under 200 kt.'],
    checked: false,
  },
  {
    name: 'Dive and recovery',
    start: 'At least 5,000 ft.',
    steps: ['Push W to point the nose down, and pull the throttle back with F.', 'Use V (speed brake) if the speed builds too fast.', 'Start the pull-out early: hold S until the nose is back on the horizon.'],
    checked: false,
  },
  {
    name: 'Wingover',
    start: 'About 300 kt, level, 2,600 ft or more.',
    steps: ['Roll into a bank of about 45 degrees (D) and pull gently with S to start a climbing turn.', 'As the nose rises, keep rolling towards about 90 degrees of bank at the top.', 'Let the nose fall through the horizon the other side, rolling the wings back level (A) as you descend, and ease the pull.'],
    tip: 'You finish heading the other way, at roughly the speed and height you started.',
    checked: false,
  },
  {
    name: 'Aileron roll',
    start: 'At least 215 kt, 1,300 ft or more.',
    steps: ['Tap S once to put the nose a little above the horizon.', 'Hold D (right) or A (left) for the whole roll, about two seconds.', 'Let go when the wings come level; the jet holds that bank.'],
    checked: true,
  },
  {
    name: 'Barrel roll',
    start: 'At least 290 kt, 2,600 ft or more, throttle full.',
    steps: ['Hold D (or A) the whole way round.', 'At the same time give S short, regular taps (about half the time held) so the path climbs and curves instead of staying flat.', 'Let go of both keys when you are upright again.'],
    tip: 'It climbs and slows: do not start it slow.',
    checked: true,
  },
  {
    name: 'Loop (inside loop)',
    start: 'At least 370 kt, 5,000 ft or more, throttle full.',
    steps: [
      'Hold S to pull up. Keep the wings level with small A or D taps: the nose will go straight up and the horizon disappears.',
      'Over the top you are inverted. Keep S held, but if the speed drops under about 150 kt, ease off S for a moment so the speed and the g stay in range.',
      'Keep pulling down the back side and let go of S as the horizon returns. You finish level near your starting height.',
    ],
    tip: 'A full pull peaks at about 8 g and the speed over the top can fall well under 150 kt. Start fast and ease the pull if it gets slow.',
    checked: true,
  },
  {
    name: 'Immelmann',
    start: 'At least 370 kt, 5,000 ft or more, throttle full.',
    steps: ['Pull up as in the loop, holding S and keeping the wings level.', 'When you are upside down with the nose on the horizon (the top of the loop), let go of S.', 'Roll upright with A or D. You finish level, heading the opposite way and higher.'],
    checked: true,
  },
  {
    name: 'Split-S',
    start: 'At least 290 kt and 7,200 ft or more: it costs about 5,000 ft.',
    steps: ['Pull the throttle back to about half with F.', 'Roll upside down with A or D and let go of the roll key.', 'Hold S to pull through the bottom of a half loop. Ease off when the nose is back on the horizon.'],
    tip: 'The speed builds quickly on the way down: use V (speed brake) if it gets too high.',
    checked: true,
  },
  {
    name: 'High Yo-Yo',
    start: 'Closing fast on a target ahead and below your turn.',
    steps: ['Pull S to lift the nose above the target and roll slightly away from it (A or D).', 'Let the target pass below the nose, trading speed for height.', 'Roll back towards the target and push W to point at it again from above.'],
    tip: 'Used to stop an overshoot when you are going too fast. Practise against the AI dogfight opponent.',
    checked: false,
  },
  {
    name: 'Low Yo-Yo',
    start: 'Behind a target that is turning, and you need more speed to keep up.',
    steps: ['Push W and roll (A or D) so the nose drops below the target and your speed rises.', 'Pull S to bring the nose back up behind the target, using the speed gained.'],
    checked: false,
  },
  {
    name: 'Jink',
    start: 'Any speed, with someone behind you.',
    steps: ['Tap A then D, and S then W, in short, unpredictable bursts.', 'Never hold one input long enough for the pursuer to predict you.'],
    checked: false,
  },
  {
    name: 'Defensive spiral',
    start: 'High enough for a long descent, with a pursuer behind.',
    steps: ['Roll to a steep bank (D or A) and pull S to start a tight descending turn.', 'Keep the bank and the pull, watching the speed and height; roll out and level off before the ground.'],
    checked: false,
  },
  {
    name: 'Flat and rolling scissors',
    start: 'Two aircraft, slow, nose to tail.',
    steps: ['Turn hard (D, S) across your opponent, then reverse the turn (A, S) as they cross, so you keep crossing their path.', 'In the rolling version roll as you reverse so the crossings happen above and below each other.'],
    tip: 'Both aircraft lose speed quickly: it is a slow fight and you must keep the nose from stalling. Watch the speed.',
    checked: false,
  },
]

/** Manoeuvres in the catalogue that the game cannot fly from the keyboard. */
export const NOT_FLYABLE: string =
  'Post-stall manoeuvres (the cobra, Kulbit, Herbst, Mongoose turn and the rest of section 6), snap rolls, tailslides and knife-edge flight cannot be flown: the fly-by-wire fighters keep the wing from stalling, which these need to get past. Formation and intercept tactics need wingmen and radar, which the game does not have.'

/** Every manoeuvre in the catalogue, for counting and searching. */
export function allManoeuvres(): (ManoeuvreRow & { section: string; group?: string })[] {
  return CATALOGUE.flatMap((s) => s.groups.flatMap((g) => g.rows.map((row) => ({ ...row, section: s.id, group: g.title }))))
}
