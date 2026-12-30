# AirDrums AI — web version

Play a neon drum kit in the air. The page opens your webcam, tracks both hands
with MediaPipe in the browser, and turns a downward strike over a pad into a
drum sound. Nothing is uploaded: the camera frames stay on the device and the
hand model runs locally in the page.

This is the browser port of the AirDrums AI Python app: same seven pads, same
hit detection, same synthesized sounds, same look, but nothing to install.

## Play

Open the published page, allow the camera, and strike a pad downward with
either hand.

- 7 pads: kick, snare, hi-hat, crash, ride, high tom, floor tom.
- Strike speed sets the volume; a resting hand never retriggers a pad.
- Volume and sensitivity sliders, landmark toggle, mirror toggle, fullscreen.
- Calibrate maps how high and low your hands reach onto the pads.
- Practice mode plays one of five patterns and scores your timing.
- No camera? The pads still play by click, tap or keys 1-7.

## Run it locally

Any static server works, because the camera needs `https` or `localhost`:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## What is in here

```
index.html              the page and its controls
styles.css              layout and chrome
src/app.js              camera, tracking loop, input, modes
src/hands.js            landmarks to smoothed hands with velocity
src/hits.js             hit detection: pad, downward speed, cooldown, re-arm
src/geometry.js         pad layout and the calibration mapping
src/practice.js         exercises and timing scoring
src/sounds.js           drum synthesis (oscillators, noise, filters)
src/audio.js            Web Audio playback
src/render.js           canvas: mirrored camera, neon pads, effects, HUD
src/calibration.js      two step reach calibration
src/simulate.js         scripted hands for the demo path and tests
vendor/tasks-vision/    MediaPipe Tasks Vision (Apache 2.0), pinned
models/                 hand_landmarker.task (Apache 2.0)
```

Every drum sound is generated in the page from oscillators and noise, so no
sampled or copyrighted audio ships here.

## Credits

Hand tracking uses [MediaPipe](https://developers.google.com/mediapipe) and its
`hand_landmarker` model, Apache 2.0.
