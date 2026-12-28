# 0012: The static demo runs the Python generator in the browser

Status: accepted, 2026-12-28

## Context

People should be able to try the studio without a server that has to be paid for and protected. The API has no
authentication, so the full system cannot be public. A page of prerendered beats would not show that beats are really
generated, and a second generator in TypeScript would drift away from the first one.

## Decision

- The demo is the same studio with a second implementation of `BeatApi`, `web/src/demo/demoApi.ts`. The entry file
  chooses it. No component asks whether it runs in a demo. Texts that speak of a server are replaced by other texts.
- The generator is the worker's own code, run by Pyodide in a web worker. `usul_worker.browser` is its entry. It reads
  the same requests as the worker and returns the same MIDI and beat.json.
- What the browser needs may import only the standard library and mido. Requests, templates, tick positions and
  beat.json were moved out of modules that need numpy, YAML or JSON Schema. The output of the worker did not change by one byte.
- Templates and presets are validated when the demo is built, and shipped as JSON.
- The audio comes from the renderer of the edit view (ADR 0010), written as a 24 bit WAV file.
- Beats are kept in IndexedDB, without the WAV file, which is rendered again when a beat is opened.
- All files come from the same host. The only additional permission in the security policy is `wasm-unsafe-eval`.
- Three examples are made by the same code when the demo is built. The page says that they are not live.

## Trade-offs

- The browser has Python 3.14, the worker has 3.12. A test compares the bytes in CI, and an update of either Python can
  break it. Then the demo build fails, not the worker.
- The first beat costs a download of 9 MB.
- A WAV file of the demo differs from the worker's in the last bits (less than 1e-5), so its checksum in beat.json is that of
  the browser's own file.
- The demo shows neither queue nor retries. It says so.
