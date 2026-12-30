# Engine sounds

Built by `scripts/prepare-audio.mjs` from three Freesound recordings (kept in `assets-src/audio`, not deployed):

| File | Used for | Source | Licence |
| --- | --- | --- | --- |
| `jet-power.wav` | the engine running (loop), pitched and levelled from idle to full power | same | CC0 |

All are shortened, mixed to mono and resampled to 32 kHz. If a file is missing the game falls back to its synthesised sound.

## Recorded sounds added for the airliners and fighters

Supplied with the project (their sources and licences were not recorded with the files: check them before publishing). `src/audio/FlightAudio.ts` holds the part of each that is played.

| File | Used for |
| --- | --- |
| `derrickmckinnon-jet-engine-starting-303626.mp3` | the engine start of every airliner (first 44 s; the spin-down at the end is cut) |
| `freesound_community-f16-fighter-jet-start-upaif-14690.mp3` | the engine start of every fighter (first 40 s; the winding down at the end is cut) |
| `freesound_community-jet-engine-powering-down-101014.mp3` | the engine shutting down |
| `arunangshubanerjee-cockpit-sound-of-landing-gear-deployment-aviation-audio-328162.mp3` | the landing gear moving, up or down |
| `freesound_community-plane-landing-23118.mp3` | the roll-out after touchdown |


A running jet engine is 0:23–0:49 of `derrickmckinnon-jet-engine-starting-303626.mp3`, looped: low on the ground, full in the air. The other recordings here (`jet-power.wav`, the jet-engine-6753 and plane-taxing files, cabin roar, touchdown roar, throttle wind-down) are no longer used. The piston aircraft have no recordings and keep their synthesised engine.

## Fighter weapon sounds

From freesound.org; the parts used are set in `src/audio/weaponSounds.ts`. The two SoundFX.studio files are non-commercial only.

| File | Used for | Author | Licence |
| --- | --- | --- | --- |
| `151858__nhmwretched__missile-firing-fl.mp3` | a missile launch | NHMWretched | CC0 |
| `873919__jonathanarcher__missile-lock.wav` | your aircraft locking on (0:00-0:02, repeated), then locked (0:04-0:07, repeated); an enemy locking on to you (0:09-0:13, repeated) | JonathanArcher | CC0 |
| `189327__alxy__missile-lock-on-sound.mp3` | the enemy has a lock on you (0:00-0:03, repeated) | Alxy | CC0 |
| `882940__qvantor__missile-lock-warning.wav` | a missile inbound (then 0:02-0:03 repeated) | Qvantor | CC0 |
| `474125__soundfxstudio__m134-minigun-firing.wav` | your guns | SoundFX.studio | CC BY-NC 4.0 |
| `739538__harrisonlace__full-auto-impacts-future-weapon.wav` | gun hits on your aircraft | harrisonlace | CC0 |
| `456272__soundfxstudio__distance-explosion-sound.wav` | a missile hit (yours or theirs), an aircraft destroyed or the fight lost (0:00-0:03) | SoundFX.studio | CC BY-NC 4.0 |
