# usul-beat-studio

A web app that generates editable percussion beats in Turkish and Anatolian rhythms: 9/8 roman (2+2+2+3) and 4/4 darbuka
with trap drums. It makes eight bars, shows every stroke, lets you change them, and exports MIDI and WAV.

![A 9/8 beat is made, played and edited. The drum shows one bar, the grid below all eight bars](docs/screenshots/studio.gif)

> **Live demo: TODO.** Not published yet. It will run the Python generator in the browser, without a server. Until then:
> [run it on your own computer](#static-demo).

The drum is a darbuka seen from above. A dum is drawn near the middle and a tek at the rim, where they are played, and the
hoop is cut into the beat groups. The grid is the same hoop, unrolled eight times. A finished beat can be changed with the
mouse, by touch, or by playing over the running loop on the computer keyboard.

![The edit view with a 4/4 beat: play and record at the top, the strokes as cells, volume and tuning on the
right](docs/screenshots/edit-1440.png)

Run the full system, needs only Docker:

```
docker compose --profile app up -d --build --wait
```

The studio is then at http://127.0.0.1:15173.

## What is learned and what is rule based

| Part | How it is made |
| --- | --- |
| Darbuka notes, 9/8 and 4/4 | Rules and a rhythm template |
| Darbuka timing and strength | Rules |
| Drum kit of 4/4, "Trap", the default | Rules |
| Drum kit of 4/4, "Learned (experimental)" | A model trained by this project: which of kick, snare and hi-hats play, how hard and how early or late |

The model is a GRU of 128 units, 247 KiB of integers, trained on drum kit MIDI of the
[Groove MIDI Dataset](https://magenta.tensorflow.org/datasets/groove) by Google (CC BY 4.0), in the styles rock, funk and
hip-hop. It never writes or changes the darbuka. Written rules keep the drums out of the way of the darbuka. On
drummers it was not trained on, its negative log likelihood per step is 4.08, against 5.71 for a frequency table, and it
copied no bar of the training data. That is not a listening test. Data, numbers and limits:
[model card](docs/model-cards/gmd-gru-v1.md).

## Architecture

```mermaid
flowchart LR
  web["web<br/>React, Vite"] -->|"POST job"| backend["backend<br/>Spring Boot"]
  backend -->|SSE| web
  backend <-->|"jobs + outbox"| db[(PostgreSQL)]
  backend -->|"beat.job.requested, beat.render.requested"| mq{{RabbitMQ}}
  mq --> worker["worker<br/>Python"]
  worker -->|"progressed, completed, failed"| mq
  mq --> backend
  worker -->|"MIDI, WAV, kit"| s3[(SeaweedFS, S3 API)]
  backend -->|read| s3
```

A job and its message are written in one transaction. The worker turns a rhythm template into a pattern, moves the strokes
in time and strength, writes a MIDI file and mixes the audio from recorded and synthesized sounds. The page follows the job
with Server-Sent Events. Details: [architecture](docs/architecture.md), [decisions](docs/adr),
[roadmap](docs/roadmap.md).

## Engineering highlights

Each point has a test or a measurement in this repository. CI runs all of the tests.

- **No lost and no double jobs.** The job and its [outbox](backend/src/main/java/io/github/bberkayerciyes/usulbeat/messaging/OutboxPublisher.java) row share a transaction. Events
  of the worker pass an [inbox](backend/src/main/java/io/github/bberkayerciyes/usulbeat/messaging/WorkerEventListener.java), and the worker finds
  [finished files](worker/src/usul_worker/job.py) before it renders again. Tests:
  [MessagingTest](backend/src/test/java/io/github/bberkayerciyes/usulbeat/messaging/MessagingTest.java), [test_job.py](worker/tests/test_job.py).
- **100 jobs while the worker is killed.** All 100 completed, with one `completed` event for each and correct checksums,
  while the worker was killed 5 times. [Case `hundred-jobs`](e2e/run.py#L381),
  [results](docs/design/phase-3-jobs.md#results-of-the-failure-cases).
- **Five failure scenarios with the real containers:** [broker down](e2e/run.py#L204),
  [worker killed while rendering](e2e/run.py#L228), [the same message twice](e2e/run.py#L241),
  [storage down](e2e/run.py#L349), and [a message that always crashes the worker](e2e/run.py#L365).
- **The same beat everywhere.** The same settings and seed give the same MIDI bytes from the command line, from the API
  ([case `happy`](e2e/run.py#L169), and [case `learned-drums`](e2e/run.py) for 50 beats with learned drums) and from the browser, where the unchanged Python core runs with Pyodide
  ([demo.spec.ts](web/e2e/demo.spec.ts)). 72 of 72 compared beats were identical, in two versions of Python, and CI compares 24
  in Chromium, Firefox and WebKit. The samples of the WAV file differ by less than 1e-5. [Measurements](docs/design/showcase-demo.md).
- **An editor that sounds like the server.** The browser mixes the preview itself, and
  [a test](web/e2e/edit.spec.ts) compares it with the worker's WAV file, sample by sample.
- **Versioned contracts.** Messages are [JSON Schemas](contracts/README.md) that are never changed after a release. Java and
  Python test the same [examples](contracts/examples), valid and invalid ones. The web client is generated from the OpenAPI
  document, and a [backend test](backend/src/test/java/io/github/bberkayerciyes/usulbeat/OpenApiDocumentTest.java) fails when the document is out of date.

## Limits

- **One small learned part, not yet judged by ear.** See [what is learned](#what-is-learned-and-what-is-rule-based). A
  groove model for the darbuka is [planned](docs/roadmap.md) and needs recordings first.
- **No musician has reviewed the patterns.** They come from
  [published sources](docs/design/phase-1-generator.md#pattern-sources). The page says so, and the API has the flag
  `verifiedByMusician: false`. The recordings have no ka, so a darker tek stands in for it.
- **No authentication.** All ports are published on 127.0.0.1 only. Do not make them reachable from other machines.
- **Browsers.** CI runs all tests of the static demo in Chromium and a core set in Firefox and WebKit, also on two
  emulated phone screens. The WebKit there is the Linux build, **not Safari on an iPhone or a Mac**. No test can hear: real
  audio output, real phones and Safari are open. The full system is tested in Chromium only.
- One worker and one backend. Several instances at once are not tested with the real containers.

## Repository

| Directory | Content |
| --- | --- |
| `backend/` | Java 21, Spring Boot modular monolith |
| `worker/` | Python 3.12, generation and rendering |
| `web/` | React, TypeScript, Vite. Also the static demo |
| `ml/` | Python 3.12, data checks, training and evaluation of the drum model |
| `models/` | The trained model |
| `contracts/` | JSON Schemas for the messages, and the OpenAPI document |
| `usul/`, `sound/` | Rhythm templates, kits and mix presets |
| `e2e/` | End to end test and failure cases with the real containers |
| `data/` | Manifest of external sources and their licenses |

## Run the parts

The commands are for PowerShell. `docker compose --profile app up -d --build --wait` starts PostgreSQL, RabbitMQ, SeaweedFS, backend, worker and web, and creates tables, queues and the
bucket. If a port is taken, copy `.env.example` to `.env`, change the port and check with
`node scripts/check-ports.mjs`.

The same without the page, for example a 9/8 beat:

```powershell
$api = "http://127.0.0.1:18080/api/v1"
$body = @{ usulId = "roman-9-8-2223"; tempo = @{ bpm = 110; unit = "quarter" } } | ConvertTo-Json
$job = Invoke-RestMethod "$api/jobs" -Method Post -ContentType "application/json" -Body $body
curl.exe -N "$api/jobs/$($job.id)/events"
curl.exe -OJ "$api/jobs/$($job.id)/artifacts/midi"
curl.exe -OJ "$api/jobs/$($job.id)/artifacts/wav"
```

The stream ends when the job has ended. The API is described at http://127.0.0.1:18080/swagger-ui.html, the
RabbitMQ management page is at http://127.0.0.1:25673.

The credentials in `.env.example` are for local use.

`docker compose --profile app down` stops everything and keeps the data. With `-v` it also deletes the data.

### Without containers for the applications

Needed: JDK 21, Node.js 24 (24.11.1 or later), uv 0.13.13 or later. On Linux and macOS use `cp` and `./mvnw`.

```powershell
Copy-Item .env.example .env
docker compose up -d --wait       # infrastructure only
```

Then, each in its own terminal:

```powershell
cd backend; .\mvnw.cmd spring-boot:run
cd worker; uv run usul-worker
cd web; npm ci; npm run dev
```

The dev server is at http://127.0.0.1:15174, so it can run next to the web container.

### Static demo

Needs Node.js 24 and uv, no Docker:

```powershell
cd web; npm ci; npm run build:demo; npm run serve:demo
```

The demo is then at http://127.0.0.1:15175. How it works: [design](docs/design/showcase-demo.md).

## Generate beats from the command line

Needs only uv, no Docker:

```powershell
cd worker
uv run usul-beat listening-set
uv run usul-beat generate --usul roman-9-8-2223 --tempo 110 --tempo-unit quarter --seed 1
```

Each beat is a MIDI file, a WAV loop and a JSON file with all parameters, in `output/`. More options:
[worker/README.md](worker/README.md).

## Tests

```powershell
cd backend; .\mvnw.cmd verify     # needs Docker, does not use the Compose services
cd worker;  uv run ruff check .; uv run pytest
cd ml;      uv run ruff check .; uv run pytest; uv run usul-ml-check-manifest
cd web;     npm run lint; npm test; npm run build
cd web;     npm run build:demo; npm run test:demo
python e2e/run.py                 # from the root. The real stack with own ports and data, about 10 minutes
```

The end to end tests also open the studio in a browser. Once before the first run:
`cd web; npm ci; npx playwright install chromium firefox webkit`. `npm run test:demo` leaves WebKit out on Windows,
where the WebKit of Playwright has no Web Audio.

## Sounds and licenses

| Sounds | Source | License |
| --- | --- | --- |
| Dry darbuka | [FreePats World Percussion](https://github.com/freepats/world-percussion) by Xavimart, Gonzalo and Roberto | CC0 1.0 |
| Deep darbuka | [Versilian Community Sample Library](https://github.com/sgossner/VCSL) by Versilian Studios LLC | CC0 1.0 |
| Electronic darbuka, all drum kit sounds of the studio | Synthesized by this project | |
| One-shots of the rap sound test | [Sonic Pi](https://github.com/sonic-pi-net/sonic-pi/tree/dev/etc/samples) (from Freesound), Versilian Community Sample Library | CC0 1.0 |

The learned drum model is trained on the Groove MIDI Dataset by Google LLC, CC BY 4.0.

Checksums and what was read: [data/manifest.yaml](data/manifest.yaml). Libraries and their licenses:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The project itself: all rights reserved, see [LICENSE](LICENSE).
