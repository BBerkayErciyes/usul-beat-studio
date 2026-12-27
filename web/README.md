# Web

The studio: React, TypeScript and Vite. Design: [docs/design/phase-4a-web.md](../docs/design/phase-4a-web.md).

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
| `src/beat` | Meter, bars and strokes, and the MIDI reader. No React |
| `src/audio` | The loop player |
| `src/settings` | The form. The start values are in `defaults.ts` |
| `src/studio` | The page |
| `src/i18n` | English and Turkish texts |
| `e2e` | Browser tests and screenshots |

After a change of the API, copy `backend/target/openapi/backend.v1.json` to `contracts/openapi` and run
`npm run api`.

The browser tests need the real containers and a test worker that fails on request, so they run from the
repository root:

```
npx playwright install chromium      # once, in web/
python e2e/run.py studio
python e2e/run.py screenshots        # writes docs/screenshots
```
