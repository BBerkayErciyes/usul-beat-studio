# usul-beat-studio

A web app that generates editable percussion beats based on Turkish and Anatolian rhythms.

![The studio with a 9/8 beat: the drum shows one bar in groups of 2+2+2+3, the grid below shows all eight
bars](docs/screenshots/ready-9-8-1440.png)

The drum is a darbuka seen from above. A dum is drawn near the middle and a tek at the rim, where they are played,
and the hoop is cut into the beat groups. The grid below is the same hoop, unrolled eight times.

**Status: early development.** Beats are generated with fixed rules and synthesized sounds. They can be played, edited
and downloaded. See the [roadmap](docs/roadmap.md).

![The edit view with a 4/4 beat: play and record at the top, the strokes as a grid of cells, volume and tuning on the
right](docs/screenshots/edit-1440.png)

A finished beat can be changed stroke by stroke, with the mouse, by touch, or played from the computer keyboard over
the running loop. Volume and tuning can be set for each instrument. The browser mixes the loop with the same sounds
as the server, so a change is heard at once. An edit is saved as a new beat, and the original stays.

The patterns come from published sources, listed in [the design note](docs/design/phase-1-generator.md#pattern-sources).
No musician has reviewed them yet. The studio says so, and the API has the flag `verifiedByMusician: false`.

MVP scope: two rhythms (9/8 roman grouped 2+2+2+3, and 4/4 darbuka with trap drums), 8 bars, percussion
only, MIDI and WAV export. Vocals, melody, accounts and payments are out of scope.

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
  ml["ml<br/>training, offline"] -.->|"model weights"| worker
```

The training part is not built yet. Details: [docs/architecture.md](docs/architecture.md), decisions:
[docs/adr](docs/adr).

| Directory | Content |
| --- | --- |
| `backend/` | Java 21, Spring Boot modular monolith |
| `worker/` | Python 3.12, generation and rendering |
| `ml/` | Python 3.12, dataset preparation, training, evaluation |
| `web/` | React, TypeScript, Vite |
| `contracts/` | JSON Schemas for the messages between backend and worker, and the OpenAPI document |
| `usul/` | Usul template format and templates |
| `e2e/` | End to end test and failure cases with the real containers |
| `data/` | Manifest of external sources and their licenses |

## Run it

Needs only Docker. The commands are for PowerShell.

```powershell
docker compose --profile app up -d --build --wait
```

Then open the studio at http://127.0.0.1:15173.

The command starts PostgreSQL, RabbitMQ, SeaweedFS, backend, worker and web, and creates tables, queues and the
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

**There is no authentication.** All ports are published on 127.0.0.1 only. Do not make them reachable from other
machines. The credentials in `.env.example` are for local use.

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
python e2e/run.py                 # from the root. The real stack with own ports and data, about 10 minutes
```

The end to end tests also open the studio in a browser. Once before the first run:
`cd web; npm ci; npx playwright install chromium`.

## License

All rights reserved. See [LICENSE](LICENSE). External data keeps its own license, see
[data/manifest.yaml](data/manifest.yaml).
