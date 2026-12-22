# Engine sounds

Built by `scripts/prepare-audio.mjs` from three Freesound recordings (kept in `assets-src/audio`, not deployed):

| File | Used for | Source | Licence |
| --- | --- | --- | --- |
| `jet-power.wav` | the engine running (loop), pitched and levelled from idle to full power | same | CC0 |
| `engine-spooldown.wav` | engine winding down: once per throttle cut (the slice that matches the cut), and on shutdown | same | CC0 |
| `jet-roar.wav` | cabin roar at take-off power and in afterburner (loop) | "plane-takeoff.wav" by xserra, https://freesound.org/people/xserra/sounds/54955/ | CC BY 4.0 (credit required) |
| `touchdown-roar.wav` | touchdown thump and roll-out roar | "Landing_ATR_72_1.WAV" by pmedig, https://freesound.org/people/pmedig/sounds/166417/ | CC BY 4.0 (credit required) |

All are shortened, mixed to mono and resampled to 32 kHz. If a file is missing the game falls back to its synthesised sound.

## Recorded sounds added for the airliners and fighters

Supplied with the project (their sources and licences were not recorded with the files: check them before publishing). `src/audio/FlightAudio.ts` holds the part of each that is played.

| File | Used for |
| --- | --- |
| `freesound_community-jet-engine-6753.mp3` | the jet in the air (loop, pitched and levelled by fan speed); replaces `jet-power.wav`, which stays as the fallback |
| `freesound_community-plane-taxing-59330.mp3` | the engine on the ground: standing, taxiing and waiting to take off (looped from 0:02 to 1:28, before the break at 1:29) |
| `derrickmckinnon-jet-engine-starting-303626.mp3` | the engine start of every airliner (first 44 s; the spin-down at the end is cut) |
| `freesound_community-f16-fighter-jet-start-upaif-14690.mp3` | the engine start of every fighter (first 40 s; the winding down at the end is cut) |
| `freesound_community-jet-engine-powering-down-101014.mp3` | the engine shutting down |
| `arunangshubanerjee-cockpit-sound-of-landing-gear-deployment-aviation-audio-328162.mp3` | the landing gear moving, up or down |
| `freesound_community-plane-landing-23118.mp3` | the roll-out after touchdown |
