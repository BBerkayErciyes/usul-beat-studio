# usul-beat-studio

A web app that generates editable percussion beats based on Turkish and Anatolian rhythms.

**Status: early development.** A command line tool generates beats with fixed rules and synthesized sounds.
No musician has checked the patterns yet. The web app does not generate beats yet. See the
[roadmap](docs/roadmap.md).

MVP scope: two rhythms (9/8 roman grouped 2+2+2+3, and 4/4 darbuka with trap drums), 8 bars, percussion
only, MIDI and WAV export. Vocals, melody, accounts and payments are out of scope.

## Architecture

```mermaid
flowchart LR
  web["web<br/>React, Vite"] -->|"POST job"| backend["backend<br/>Spring Boot"]
  backend -->|SSE| web
  backend <-->|"jobs + outbox"| db[(PostgreSQL)]
  backend -->|"beat.job.requested"| mq{{RabbitMQ}}
  mq --> worker["worker<br/>Python"]
  worker -->|"progressed, completed, failed"| mq
  mq --> backend
  worker -->|"MIDI, WAV"| s3[(SeaweedFS, S3 API)]
  backend -->|read| s3
  ml["ml<br/>training, offline"] -.->|"model weights"| worker
```

The diagram shows the target design. Details: [docs/architecture.md](docs/architecture.md), decisions:
[docs/adr](docs/adr).

| Directory | Content |
| --- | --- |
| `backend/` | Java 21, Spring Boot modular monolith |
| `worker/` | Python 3.12, generation and rendering |
| `ml/` | Python 3.12, dataset preparation, training, evaluation |
| `web/` | React, TypeScript, Vite |
| `contracts/` | JSON Schemas for the messages between backend and worker |
| `usul/` | Usul template format and templates |
| `data/` | Manifest of external sources and their licenses |

## Run it

Needed: Docker, JDK 21, Node.js 24 (24.11.1 or later), uv 0.13.13 or later. The commands are for
PowerShell. On Linux and macOS use `cp` and `./mvnw`.

```powershell
Copy-Item .env.example .env
node scripts/check-ports.mjs      # change the ports in .env if this reports a conflict
docker compose up -d --wait
```

Then, in two terminals:

```powershell
cd backend; .\mvnw.cmd spring-boot:run
cd web; npm ci; npm run dev
```

Open http://127.0.0.1:15173. The page shows the backend health. The RabbitMQ management page is at
http://127.0.0.1:25673, with the credentials from `.env`.

`docker compose down` stops the infrastructure and keeps the data. The named volumes are only removed
with `docker compose down -v`.

## Generate beats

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
```

## License

All rights reserved. See [LICENSE](LICENSE). External data keeps its own license, see
[data/manifest.yaml](data/manifest.yaml).
