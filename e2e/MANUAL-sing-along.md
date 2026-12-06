# Sing Along: manual test checklist

Automated tests cover scoring, pitch detection and the UI flow with a generated tone as the mic.
Real microphones, permissions and latency need a person. Run these on the deployed site (https).

## Permissions and devices
- [ ] **First use:** the browser asks for the mic. The privacy line ("analysed only on this device…") and the headphone notice are visible before you tap.
- [ ] **Permission denied:** block the mic when asked. A red message says access is blocked and points to site settings. The rest of the player still works.
- [ ] **Blocked earlier:** block the mic in site settings, reload, turn the mic on. You get the same message, with no endless "Starting mic…".
- [ ] **No mic:** use a desktop with no microphone, or disable the input device. You see "No microphone found."
- [ ] **Mic in use:** another app holds the mic exclusively (some Windows setups). You see "No microphone found" or "could not be started", not a hang.

## Latency
- [ ] **Wired headphones:** run "Measure delay" and sing "ta" on the 4 beeps. The delay is set, typically 50–200 ms. Singing the part gives sensible judgments.
- [ ] **Bluetooth headphones:** run "Measure delay". Expect a larger delay, typically 150–350 ms. Judgments are not systematically late (no BAD on correctly sung notes at note starts).
- [ ] **Silent calibration:** run it without singing. "Could not hear you…" appears and the delay is unchanged.
- [ ] **Slider:** move the delay slider by hand. The value is kept after a reload, as a per-device setting.

## Singing
- [ ] **Your part:** sing your part. Bars turn green on correct notes, and the pitch line sits on the bars.
- [ ] **Octave down:** a man sings the soprano line an octave down. It is judged correct with "Exact octave" off, and BAD with it on.
- [ ] **Silence:** stay silent through a phrase. Those notes are BAD and the combo resets.
- [ ] **Own volume:** with the mic on, your own part plays at about 30 %. Moving its mixer slider changes it. Turning the mic off restores your saved volume.
- [ ] **Tempo:** change the tempo while singing. Scoring continues, and the score/combo are not reset.
- [ ] **Seek:** tap a measure to seek. A new run starts and the score resets.
- [ ] **Loop:** set a loop. After each pass a small result card appears and playback continues.
- [ ] **End of song:** play to the end without a loop. The result screen shows score, PERFECT…BAD counts and max combo.
- [ ] **Repeats:** on a repeated section, the second pass shows verse 2 lyrics on the bars.
- [ ] **Divisi:** set the divisi to upper or lower. Only that line is shown and judged. With "both", either line counts.

## Phones
- [ ] **iPhone Safari with headphones:** the mic starts, the music keeps playing, and judgments appear.
- [ ] **iPhone Safari without headphones:** note whether the sound moves to the earpiece or gets quieter (known iOS behaviour while recording). The headphone notice is shown.
- [ ] **iPhone Safari, mic off:** after turning the mic off, playback still sounds in silent mode.
- [ ] **Android Chrome with headphones:** the mic starts and judgments appear.

## Privacy
- [ ] **No uploads:** during a sung run, the browser Network tab shows no upload requests (only sample/score downloads).
