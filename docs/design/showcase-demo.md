# Static demo

The studio as static files that generate beats without a server. Decision: [ADR 0012](../adr/0012-static-demo-in-the-browser.md).

## Spike

Question: can the Python generator run unchanged in a browser, fast enough, and with the same result? Measured on
2026-12-28 with Pyodide 314.0.8 (Python 3.14.2) in Chromium, in a web worker, with the security policy of the
demo and gzip. The worker has Python 3.12.9. Desktop with Windows 11, files served from the same computer, so the times are
those of the browser and not of a network.

| | Limit | Result |
| --- | --- | --- |
| Identical MIDI files, 30 parameter sets for each rhythm | all | 60 of 60 |
| Compressed download before the first beat, without page and sounds | 15 MB | 6.6 MB |
| Python is ready, nothing cached | | 5.4 s |
| First MIDI file, nothing cached | 10 s | 6.4 s |
| First MIDI file, files in the cache | 10 s | 5.8 s |
| Later MIDI files | 2 s | 10 ms (median), 48 ms (slowest) |
| Memory of Python | | 30 MB |

**Result: option A, Pyodide.** The library of prerendered beats (option B) is not needed.

The sets include the seeds 0, 1, 7 and 4294967295, all amounts at 0 and at 1, and tempos in quarter and eighth notes.

## The finished demo

Measured by `web/e2e/demo.spec.ts`, which also checks the limits, with everything a visitor waits for: page, font, sounds,
rendering of the audio.

| | Limit | Result |
| --- | --- | --- |
| Identical MIDI and beat.json, both rhythms, all kits, edited beats included | all | 72 of 72 |
| Download until the first beat can be played | 15 MB | 9.0 MB |
| Studio visible | | 0.2 s |
| First beat can be played | 10 s | 3.3 to 4.0 s |
| Later beats | 2 s | 0.3 to 1.3 s |
| Samples of the WAV file against `usul-beat generate` | 1e-5 | less |

The download needs a network of its own: 9 MB take 3 s at 25 Mbit/s and 15 s at 5 Mbit/s. A host that does not compress
`application/wasm` would send 15 MB, so [the deployment note](../deployment.md) names this as a point to check.

## How it works

```mermaid
flowchart LR
  studio["studio<br/>same components"] -->|BeatApi| demo[demoApi]
  demo -->|"request, as in contracts/"| worker["web worker<br/>Pyodide, usul_worker.browser"]
  worker -->|"MIDI, beat.json"| demo
  demo -->|beat.json| mixer["preview mixer<br/>Web Audio"]
  mixer -->|WAV| demo
  demo <--> db[(IndexedDB)]
```

- A job has the same states as in the full system: `QUEUED` until Python is loaded, `GENERATING`, `RENDERING`, `COMPLETED`.
  A stored beat that is opened again starts at `RENDERING`, because its audio is really rendered again.
- Pyodide reports no progress and waits forever if one of its files cannot be loaded. The web worker therefore passes
  every `fetch` through a counter, which also reports a failure at once. The page then offers another try, and the
  examples still work.
- `scripts/demo-assets.mjs` builds the files. `worker/tools/build_demo_assets.py` writes the generator as a zip file without
  timestamps, the validated templates, the kits and the examples. Names of files that are cached for long contain a hash
  or a version.
- All addresses are relative, so the demo works under any path. The tests use `/some/path/`.
- Where IndexedDB is not allowed, beats last until the page is closed.
- No cookies, no tracking, no request to another host. A test checks this.

## Run it

```
cd web
npm ci
npm run build:demo     # needs uv, writes dist-demo
npm run serve:demo     # http://127.0.0.1:15175
npm run test:demo      # Playwright on the static files, needs uv for the comparison and all three browsers
```

`DEMO_SETS=30 npm run test:demo` compares 72 beats instead of 24.

## Browsers

CI runs on Linux, one job for each browser. The versions are those of the pinned Playwright.

| Job | Tests |
| --- | --- |
| Chromium | All of `demo.spec.ts`, `playing.spec.ts`, `sound.spec.ts`, `layout.spec.ts`, and `phone.spec.ts` as a Pixel 7 |
| Firefox | The core set, tagged `@core` in `demo.spec.ts` |
| WebKit | The core set, and `phone.spec.ts` as an iPhone 13 |

The core set: Python gets ready, the same MIDI bytes as the worker, a 9/8 beat, a 4/4 beat and one with learned drums
made, played, edited, saved, reloaded and downloaded, a failed load, and no overlapping texts at three widths.
`phone.spec.ts` does the same way with taps only.

"Played" means that the line on the grid moves and that the browser's audio engine sends a signal to its output. The test
measures the signal and then mutes it.

A headless browser cannot show:

- that a person hears anything: device, volume, the silent switch of an iPhone, Bluetooth
- that audio is allowed to start. The autoplay rules of a test browser are not those of a visitor's
- whether the sound stutters, or the line matches it by ear
- memory and speed of a real phone, a locked screen, another app taking the audio
- how a finger hits a cell. The cells of a phone are about 24 px, the smallest size WCAG 2.2 allows
- Safari. WebKit on Linux has another audio backend, another download and another storage than Safari

Notes on the test browsers:

- Playwright WebKit for Windows has no Web Audio, so the WebKit projects run on Linux and macOS only.
- Firefox starts no audio clock without a sound device. CI gives it a PulseAudio output that drops the sound.
- The keyboard tests of `playing.spec.ts` press keys in real time and are not in the core set. Run by hand in Firefox on
  Windows, one of them sometimes misses its moment and times out.

Found by these tests: Firefox takes the output latency off both values of `getOutputTimestamp`, so a recorded hit was
placed late by that latency, about 30 ms on the test machine and more with Bluetooth. `LoopPlayer.heardAt` now limits the
answer by the audio clock.

## Limits

- Real phones, Safari and listening are open, see [the checklist](../validation/release-checklist.md).
- Nobody has listened to the demo yet. That its samples match the worker's says nothing about how a beat sounds.
- After an update of a kit's files, an old beat of the same browser cannot find its sounds.
