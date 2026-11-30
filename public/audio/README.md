# Engine sounds

Built by `scripts/prepare-audio.mjs` from three Freesound recordings (kept in `assets-src/audio`, not deployed):

| File | Used for | Source | Licence |
| --- | --- | --- | --- |
| `jet-power.wav` | the engine running (loop), pitched and levelled from idle to full power | same | CC0 |
| `engine-spooldown.wav` | engine winding down: once per throttle cut (the slice that matches the cut), and on shutdown | same | CC0 |
| `jet-roar.wav` | cabin roar at take-off power and in afterburner (loop) | "plane-takeoff.wav" by xserra, https://freesound.org/people/xserra/sounds/54955/ | CC BY 4.0 (credit required) |
| `touchdown-roar.wav` | touchdown thump and roll-out roar | "Landing_ATR_72_1.WAV" by pmedig, https://freesound.org/people/pmedig/sounds/166417/ | CC BY 4.0 (credit required) |

All are shortened, mixed to mono and resampled to 32 kHz. If a file is missing the game falls back to its synthesised sound.
