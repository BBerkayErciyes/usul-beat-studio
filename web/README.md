# Web

The studio: React, TypeScript and Vite. Design: [the studio](../docs/design/phase-4a-web.md),
[editing](../docs/design/phase-4b-editing.md), [the static demo](../docs/design/showcase-demo.md).

```
npm ci
npm run dev      # http://127.0.0.1:15174, passes /api to the backend
npm run lint     # also checks that the API types match contracts/openapi
npm test
npm run build
```

`WEB_DEV_PORT` and `BACKEND_PORT` come from `../.env`.

| Directory | Content |
| --- | --- |
| `src/api` | API client behind the interface `BeatApi`, events, queries. `schema.ts` and `limits.ts` are generated |
| `src/beat` | Meter, bars and strokes, the MIDI reader, and the edit with its history. No React |
| `src/audio` | The loop player, the preview mixer, clicks and latency |
| `src/settings` | The form, and the keys for playing. The start values are in `defaults.ts` |
| `src/studio` | The page. `edit` is the edit view |
| `src/demo` | The static demo: a second `BeatApi` that runs the Python generator in the browser |
| `src/i18n` | English and Turkish texts |
| `e2e` | Browser tests and screenshots |

`src/audio/preview.ts` and `src/audio/pitch.ts` repeat the arithmetic of `worker/src/usul_worker/sampler.py` and
`pitch.py`. Change them together. `e2e/edit.spec.ts` compares the results.

`npm run build:demo` builds the static demo into `dist-demo`, `npm run serve:demo` serves it at
http://127.0.0.1:15175, and `npm run test:demo` tests it. The build needs uv.

After a change of the API, copy `backend/target/openapi/backend.v1.json` to `contracts/openapi` and run
`npm run api`.

The browser tests need the real containers and a test worker that fails on request, so they run from the
repository root:

```
npx playwright install chromium      # once, in web/
python e2e/run.py studio
python e2e/run.py screenshots        # writes docs/screenshots
```

The pictures need uv, and the list of rhythms needs a screen, a virtual one is enough: `xvfb-run`.
