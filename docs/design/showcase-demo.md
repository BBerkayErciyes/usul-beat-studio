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
npm run test:demo      # Playwright on the static files, needs uv for the comparison
```

`DEMO_SETS=30 npm run test:demo` compares 72 beats instead of 24.

## Limits

- Tested in Chromium only. Firefox, Safari and phones are open, see [the checklist](../validation/release-checklist.md).
- Nobody has listened to the demo yet. That its samples match the worker's says nothing about how a beat sounds.
- After an update of a kit's files, an old beat of the same browser cannot find its sounds.
