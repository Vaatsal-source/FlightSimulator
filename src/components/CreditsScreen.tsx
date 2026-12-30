import { useGameStore } from '../state/gameStore'

interface Credit {
  /** What it is. */
  what: string
  /** Who made it. */
  by: string
  licence: string
  /** Where the licence text or the original can be read. */
  link?: string
  note?: string
}

interface Section {
  title: string
  intro?: string
  credits: Credit[]
}

const CC_BY = 'CC BY 4.0'
const CC_BY_URL = 'https://creativecommons.org/licenses/by/4.0/'

/** Every third-party asset and library the game ships with, with its author and licence. The licence texts are also in the repository (public/ folders). */
const SECTIONS: Section[] = [
  {
    title: 'Aircraft models',
    credits: [
      { what: 'Lockheed Martin F-22 Raptor', by: 'andertan', licence: CC_BY, link: 'https://sketchfab.com/3d-models/lockheed-martin-f-22-raptor-7e7b3c372e374dda98e70208d09cfdcf', note: 'Textures resized for the web.' },
      { what: 'Delta Air Lines - Airbus A220-371', by: 'car66254', licence: CC_BY, link: 'https://sketchfab.com/3d-models/delta-air-lines-airbus-a220-371-3040cf6a253e44ee9caab6648fb5b71d', note: 'Landing gear removed, simplified for the web.' },
      { what: 'Airbus A320-200', by: 'Dlourine', licence: CC_BY, link: CC_BY_URL },
      { what: 'Delta Airlines Airbus A350-900', by: 'Dave Love', licence: CC_BY, link: 'https://sketchfab.com/3d-models/delta-airlines-airbus-a350-900-b108d460122f4113960e000fc6f2ad44', note: 'Landing gear removed for the web.' },
      { what: 'Bombardier Global 7500 (the Global 8000)', by: 'Ahmed Mahdi', licence: CC_BY, link: CC_BY_URL },
      { what: 'F/A-18C Hornet', by: 'Rhine_Lab_Muelsyse', licence: CC_BY, link: CC_BY_URL },
      { what: 'F-35', by: 'Chenzoss', licence: CC_BY, link: CC_BY_URL },
      { what: 'Dassault Rafale', by: 'andertan', licence: CC_BY, link: CC_BY_URL },
      { what: 'MiG-23MLD', by: 'Tim Samedov', licence: CC_BY, link: CC_BY_URL },
      { what: 'C-17 Globemaster III', by: 'KOG_THORNS', licence: CC_BY, link: CC_BY_URL },
      { what: 'Su-27 and Eurofighter Typhoon', by: 'andertan', licence: CC_BY, link: CC_BY_URL },
      { what: 'Su-30MK2 with Kh-59M', by: 'Jeyhun1985', licence: CC_BY, link: 'https://sketchfab.com/3d-models/su-30mk2-with-kh-59m-d7dd73091bd3499ca0f6a1d079074bf2', note: 'Simplified and rescaled for the web.' },
      { what: 'MiG-29', by: 'Carlos.Maciel', licence: CC_BY, link: CC_BY_URL },
      { what: 'F-16', by: 'Pan_Ar4ik', licence: CC_BY, link: CC_BY_URL },
      { what: 'F-117 and Mirage 2000-5F', by: 'Jeyhun1985', licence: CC_BY, link: CC_BY_URL },
      { what: 'Pushback tug (gate departure)', by: 'Pilot_WL', licence: 'CC BY-NC 4.0', link: 'https://sketchfab.com/3d-models/airport-pushback-tug-d165180208494a90a604d3811c94a1a6', note: 'Meshes joined. Non-commercial.' },
      { what: 'Catering truck (gate departure)', by: 'spot1studios', licence: CC_BY, link: CC_BY_URL, note: 'Textures resized.' },
      { what: 'Fuel truck (gate departure)', by: 'Belmihoub', licence: CC_BY, link: CC_BY_URL, note: 'Thinned; textures resized.' },
      { what: 'A320 Cockpit 2 (the flight deck of every airliner)', by: 'davidmarton1987', licence: CC_BY, link: 'https://sketchfab.com/3d-models/a320-cockpit-2-5fb0c671a91042c1a9d8f2cf3e2df021', note: 'Only the flight deck is used; textures resized.' },
      { what: 'JAS 39A Gripen cockpit (the flight deck of every fighter)', by: 'ngkoret', licence: CC_BY, link: 'https://sketchfab.com/3d-models/saab-jas-39a-gripen-detailed-cockpit-f4646ccf489341c28c4118de38feface', note: 'Only the flight deck is used; textures resized for the web.' },
      { what: 'Fighter pilot in the cockpit ("Tantalus Pilot")', by: 'tegnemaskin', licence: CC_BY, link: 'https://sketchfab.com/3d-models/tantalus-pilot-rigged-7c02e58adc654904a686095dee29c362', note: 'Head removed, suit dyed green, textures resized for the web.' },
      { what: 'C-17A Globemaster III cockpit (the flight deck of the C-17, C-130, C-5 and Il-76)', by: 'VTX', licence: 'CC BY-NC-SA 4.0', link: 'https://sketchfab.com/3d-models/c-17a-globemaster-iii-cockpit-b89765a71c334eaab52c52b708d0c295', note: 'Only the flight deck is used; textures resized for the web. Non-commercial, share-alike.' },
      { what: 'C-130', by: 'mgg8', licence: 'CC0' },
      { what: 'C-5 Galaxy', by: 'AC1MX', licence: CC_BY, link: CC_BY_URL },
      { what: 'Il-76', by: 'helijah', licence: CC_BY, link: CC_BY_URL },
      { what: 'Airbus A321 and A330', by: '1883', licence: CC_BY, link: CC_BY_URL },
      { what: 'Airbus A321neo', by: 'piggyrockstarYT', licence: CC_BY, link: CC_BY_URL },
      { what: 'Boeing 737-800', by: 'andriiharbut', licence: CC_BY, link: CC_BY_URL },
      { what: 'CRJ-900', by: 'CityJet Training', licence: CC_BY, link: CC_BY_URL },
      { what: 'ATR 72-500', by: 'SAIMON584Models', licence: CC_BY, link: CC_BY_URL },
      { what: 'Airbus A380', by: 'Brout', licence: CC_BY, link: CC_BY_URL },
      { what: 'Boeing 747-400', by: 'zairiq zairiq', licence: CC_BY, link: CC_BY_URL },
      { what: 'Cessna 172 floatplane, Ballerina glider and Perlan 2 glider', by: 'Sketchfab authors', licence: CC_BY, link: CC_BY_URL },
      { what: 'AI traffic airliners (A320, A350, A380, B737, B787)', by: 'amvlab aircraft-models', licence: CC_BY, link: 'https://github.com/amvlab/aircraft-models' },
      { what: 'AIM-120 AMRAAM missile (the in-flight model)', by: 'RickSlash', licence: CC_BY, link: 'https://sketchfab.com/3d-models/aim-120-amraam-missile-e52d37a110004e1480465bc6b0943ebc', note: 'Baked into one coloured mesh.' },
    ],
  },
  {
    title: 'Ships, vehicles and buildings',
    credits: [
      { what: 'Gerald R Ford aircraft carrier', by: 'waelXcm', licence: CC_BY, link: 'https://sketchfab.com/3d-models/gerald-r-ford-aircraft-carrier-562bf516e1494df38d8f222504dc798b', note: 'Scaled up and reduced from 116k triangles to 70k.' },
      { what: 'Samidare destroyer, Type 054A and Petya frigates, Maloyaroslavets warship', by: 'Sketchfab authors', licence: CC_BY, link: CC_BY_URL },
      { what: 'Lynx and Merlin helicopters, Tiger tank, Willy jeep, fuel truck, hangar, transit bus', by: 'Sketchfab authors', licence: CC_BY, link: CC_BY_URL },
      { what: 'City Kit (city and town buildings)', by: 'Kenney', licence: 'CC0', link: 'https://poly.pizza/bundle/City-Kit-0CkvGrBJ0u' },
      { what: 'Buildings Pack (city and town buildings)', by: 'Quaternius', licence: 'CC0', link: 'https://quaternius.com/packs/buildings.html' },
      { what: 'Airport buildings and hangars', by: 'Grab3D', licence: 'CC0', link: 'https://grab3d.com' },
    ],
  },
  {
    title: 'Terrain, textures and sky',
    credits: [
      { what: 'Mountain, forest and valley scenery ("terrain with mountains, rivers and forest")', by: 'n-malmberg', licence: CC_BY, link: 'https://sketchfab.com/3d-models/terrain-with-mountains-rivers-and-forest-de69f9aa593447d9909c9f46b0f6d1f0', note: 'Baked into a height map, forest mask and colour map.' },
      { what: 'River valley ("river_valley")', by: 'Kubocarte', licence: CC_BY, link: 'https://sketchfab.com/3d-models/river-valley-4655057a26b84da6ac0c76a2239cdbd0', note: 'Baked into a height map, woodland mask and colour map.' },
      { what: 'Warzone island relief', by: 'AWS Terrain Tiles (NASA SRTM, USGS 3DEP and other public elevation data)', licence: 'Open data', link: 'https://registry.opendata.aws/terrain-tiles/', note: 'Heights only; no imagery is used.' },
      { what: 'Rough Concrete Material', by: 'RBG_illustrations', licence: CC_BY, link: CC_BY_URL },
      { what: 'Long dirty reinforced concrete fence', by: 'orphanrtg', licence: CC_BY, link: CC_BY_URL },
      { what: 'Tree low poly lowpoly', by: '00amza', licence: CC_BY, link: CC_BY_URL },
      { what: 'Above-the-clouds panorama ("Hdri Perfect Ski Panorama E")', by: 'Dakta.Grower.Nzl', licence: CC_BY, link: CC_BY_URL },
    ],
  },
  {
    title: 'Fighter weapon sounds (freesound.org)',
    credits: [
      { what: '"Missile firing fl" (missile launch)', by: 'NHMWretched', licence: 'CC0', link: 'https://freesound.org/s/151858/' },
      { what: '"Missile Lock" (your lock)', by: 'JonathanArcher', licence: 'CC0', link: 'https://freesound.org/s/873919/' },
      { what: '"missile lock on sound" (enemy lock)', by: 'Alxy', licence: 'CC0', link: 'https://freesound.org/s/189327/' },
      { what: '"Missile Lock Warning" (missile inbound)', by: 'Qvantor', licence: 'CC0', link: 'https://freesound.org/s/882940/' },
      { what: '"full auto impacts future weapon" (gun hits on you)', by: 'harrisonlace', licence: 'CC0', link: 'https://freesound.org/s/739538/' },
      { what: '"M134 Minigun Firing" (your guns)', by: 'SoundFX.studio', licence: 'CC BY-NC 4.0', link: 'https://freesound.org/s/474125/' },
      { what: '"Distance Explosion Sound" (missile hits and destroyed aircraft)', by: 'SoundFX.studio', licence: 'CC BY-NC 4.0', link: 'https://freesound.org/s/456272/' },
    ],
  },
  {
    title: 'Dogfight arena models and scenery',
    credits: [
      { what: '"Destroyed Building 5"', by: 'Brian Trepanier', licence: CC_BY, link: CC_BY_URL },
      { what: '"City Ruins Environment"', by: 'falk lochmann', licence: CC_BY, link: CC_BY_URL },
      { what: '"World\'s End Inn"', by: 'artfletch', licence: CC_BY, link: CC_BY_URL },
      { what: '"abandoned city street for games"', by: 'dasy444', licence: 'Sketchfab Standard', link: 'https://sketchfab.com/licenses' },
      { what: '"Battlefield 1 - Desert Map"', by: 'vrchris', licence: CC_BY, link: CC_BY_URL },
      { what: '"Aleppo, Syria - city block" and "Damascus, Syria"', by: 'rmass', licence: CC_BY, link: CC_BY_URL },
      { what: '"ukrainewar destroyed building block"', by: 'ScanForgeFAB', licence: CC_BY, link: CC_BY_URL },
      { what: '"3D Destroyed Buildings."', by: 'Rayzn', licence: CC_BY, link: CC_BY_URL },
      { what: '"Tower 1 D"', by: 'Desant_Art', licence: CC_BY, link: CC_BY_URL },
      { what: '"Postapocalyptic Building"', by: 'DaVidos', licence: 'Sketchfab Standard', link: 'https://sketchfab.com/licenses' },
      { what: '"Destroyed Russian tank T-72b"', by: '3dtomchuk', licence: CC_BY, link: CC_BY_URL },
      { what: '"Destroyed City Skybox (8k)"', by: 'Jungle Jim', licence: CC_BY, link: CC_BY_URL },
      { what: '"Mountain road", "Peak, cliff, mountain, rock", "Peak, mountain, hiking trail" and "Snow mountain road"', by: 'Metazeon', licence: CC_BY, link: CC_BY_URL },
      { what: '"Snowy Mountain - Terrain"', by: 'artfromheath', licence: CC_BY, link: CC_BY_URL },
      { what: '"Snowy mountains realistic photoscan"', by: 'RobenSikk', licence: CC_BY, link: CC_BY_URL },
      { what: '"Red Desert Mountains"', by: 'Angry_Filin', licence: CC_BY, link: CC_BY_URL },
      { what: '"Red sand desert Canyon"', by: 'loutremal', licence: CC_BY, link: CC_BY_URL },
      { what: '"Sunset Point - Bryce Canyon National Park, Utah"', by: 'Nate Loper', licence: CC_BY, link: CC_BY_URL },
    ],
  },
  {
    title: 'Maps and data',
    credits: [
      { what: 'New Delhi: buildings and the runways of Indira Gandhi International Airport', by: 'OpenStreetMap contributors', licence: 'ODbL 1.0', link: 'https://www.openstreetmap.org/copyright', note: 'Extracted with the Overpass API and converted to the game\'s tiles (scripts/delhi). Many heights are estimates.' },
    ],
  },
  {
    title: 'Models (the New Delhi map)',
    credits: [
      { what: 'Airport kit, free sample: small terminal (Terminal_10)', by: 'Jawaadalah (CGTrader)', licence: 'free sample, for evaluation', link: 'https://www.cgtrader.com/designers/jawaadalah', note: 'The sample is provided for evaluation: buy the full pack, or get the author\'s permission, before a public release.' },
      { what: 'Baggage tractor and cart (reduced), ground power unit, belt loader', by: 'supplied with the project (authors and licences not recorded)', licence: 'unknown', note: 'Reduced and resized (scripts/prepare-delhi-models.mjs).' },
      { what: 'Facade001 (the glass curtain wall of the terminals: colour, normal and roughness maps)', by: 'ambientCG', licence: 'CC0 1.0', link: 'https://ambientcg.com/', note: 'Resized to 1024 px and converted to WebP.' },
      { what: 'Terminal front (a glass frontage with a lounge behind it); boundary wall; light pole; antique glass pane (its surface baked into a normal map)', by: 'supplied with the project (authors and licences not recorded)', licence: 'unknown', note: 'Reduced and resized (scripts/prepare-delhi-extras.mjs). Check the licences before a public release.' },
      { what: 'Forest trees (cut from "low poly tree scene free", reduced to a few hundred triangles each)', by: 'supplied with the project (author and licence not recorded)', licence: 'unknown', note: 'Reduced and resized (scripts/prepare-delhi-trees.mjs). Check the licence before a public release.' },
      { what: 'Air traffic control tower; passenger boarding bridge (jetway)', by: 'supplied with the project (authors and licences not recorded)', licence: 'unknown', note: 'Textures resized to 1024 px (scripts/prepare-delhi-models.mjs). Check the licences before a public release.' },
    ],
  },
  {
    title: 'Textures (the New Delhi map)',
    credits: [
      { what: 'Grass007, Road013A, RoofingTiles015A, Concrete032 (colour and normal maps)', by: 'ambientCG', licence: 'CC0 1.0', link: 'https://ambientcg.com/', note: 'Resized to 1024 px and converted to WebP.' },
      { what: 'brick_wall_003, concrete_tile_facade, bitumen (colour maps)', by: 'Poly Haven', licence: 'CC0 1.0', link: 'https://polyhaven.com/', note: 'Resized to 1024 px and converted to WebP.' },
    ],
  },
  {
    title: 'Photographs (landing page and menu pages)',
    credits: [
      { what: 'Airport at sunset', by: 'Devin Macdonald', licence: 'Unsplash licence', link: 'https://unsplash.com/license', note: 'Resized and converted to WebP.' },
      { what: 'Runway at night', by: 'Fabio Sasso', licence: 'Unsplash licence', link: 'https://unsplash.com/license', note: 'Resized and converted to WebP.' },
      { what: 'Wing above the clouds at dusk', by: 'Mike Petrucci', licence: 'Unsplash licence', link: 'https://unsplash.com/license', note: 'Resized and converted to WebP.' },
      { what: 'Aircraft behind the terminal window', by: 'Sam', licence: 'Unsplash licence', link: 'https://unsplash.com/license', note: 'Resized and converted to WebP.' },
      { what: 'Aircraft at the gate at night', by: 'tbd tuyen', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Regional jet taxiing', by: 'Thales13', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Airbus A320neo taxiing', by: 'Wolfgang Weiser', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Approach lights at night', by: 'Amsterdam City Archives', licence: 'Unsplash licence', link: 'https://unsplash.com/license', note: 'Resized and converted to WebP.' },
      { what: 'Widebody on the apron', by: 'Emma Lau', licence: 'Unsplash licence', link: 'https://unsplash.com/license', note: 'Resized and converted to WebP.' },
      { what: 'Runway and taxiways', by: 'Jonathan Greenaway', licence: 'Unsplash licence', link: 'https://unsplash.com/license', note: 'Resized and converted to WebP.' },
      { what: 'Runway in the fog', by: 'Laura Chouette', licence: 'Unsplash licence', link: 'https://unsplash.com/license', note: 'Resized and converted to WebP.' },
      { what: 'Terminal in the rain', by: 'Tobias', licence: 'Unsplash licence', link: 'https://unsplash.com/license', note: 'Resized and converted to WebP.' },
      { what: 'Jets on the apron', by: 'biravencrow', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Aircraft at the jet bridge at dusk', by: 'Daniel Kist', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Wing at the terminal', by: 'freestockpro', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Wing and engine', by: 'michaelsolcapture', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Fighter in a shelter', by: 'Miguel Cuenca', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Aircraft taxiing at sunset (two pictures)', by: 'Pham Huynh Tuan Vy', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Landing gear', by: 'Planespotter Geneva', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Aircraft at the gate', by: 'Sami Aksu', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Aircraft at night', by: 'Thales13', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Sky at sunset', by: 'Thanh Nhut Ngo', licence: 'Pexels licence', link: 'https://www.pexels.com/license/', note: 'Resized and converted to WebP.' },
      { what: 'Aircraft taking off at sunset ("windows-12-wallpaper-aircraft-dusk")', by: 'supplied with the project (author not recorded)', licence: 'unknown', note: 'Replace it with a picture you have the rights to before a public release.' },
      { what: 'Stormy sunset airport silhouettes', by: 'supplied with the project (author not recorded)', licence: 'unknown', note: 'Replace it with a picture you have the rights to before a public release.' },
    ],
  },
  {
    title: 'Sound',
    credits: [
      { what: '"two_jet_engines.wav"', by: 'minian89', licence: 'CC0', link: 'https://freesound.org/people/minian89/sounds/152540/' },
    ],
  },
  {
    title: 'Fonts and software',
    credits: [
      { what: 'Inter, Rajdhani and JetBrains Mono (fonts)', by: 'Rasmus Andersson; Indian Type Foundry; JetBrains', licence: 'SIL Open Font Licence 1.1', link: 'https://openfontlicense.org' },
      { what: 'three.js and React Three Fiber', by: 'The three.js authors; Poimandres', licence: 'MIT', link: 'https://threejs.org' },
      { what: 'React and zustand', by: 'Meta; Poimandres', licence: 'MIT', link: 'https://react.dev' },
      { what: 'Sign-in', by: 'Neon Auth (Managed Better Auth)', licence: 'Service terms apply', link: 'https://neon.com' },
    ],
  },
]

/** The credits and licences of everything the game uses, as a page of its own (from the main menu). */
export function CreditsScreen() {
  const goToMainMenu = useGameStore((s) => s.goToMainMenu)
  return (
    <div className="screen screen-scroll theme-warm credits-page">
      <div className="fly-top">
        <div>
          <h2 className="fly-title">Credits</h2>
          <p className="fly-sub">The people and projects behind Skybound, and the licence of everything it uses</p>
        </div>
        <button type="button" className="btn fly-back" onClick={goToMainMenu}>
          Back to menu
        </button>
      </div>
      {SECTIONS.map((section) => (
        <section key={section.title} className="panel credits-section" aria-label={section.title}>
          <h3>{section.title}</h3>
          {section.intro && <p className="note">{section.intro}</p>}
          <ul className="credits-list">
            {section.credits.map((c) => (
              <li key={`${c.what}-${c.by}`}>
                <strong>{c.what}</strong>
                <span>
                  by {c.by} ·{' '}
                  {c.link ? (
                    <a href={c.link} target="_blank" rel="noreferrer noopener">
                      {c.licence}
                    </a>
                  ) : (
                    c.licence
                  )}
                </span>
                {c.note && <em className="note">{c.note}</em>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
