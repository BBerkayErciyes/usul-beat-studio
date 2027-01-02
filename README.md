# usul-beat-studio

A web app that makes rap beats. Pick a style, a tempo, a key, a seed and a length, press one button, and get a full song
with its 8 bar loop, a MIDI file and, on request, stems.

![A song is made, played and jumped through, without sound](docs/screenshots/studio.gif)

**Live demo:** not published yet.

> **A work in progress.** The sounds and patterns are drafts made in code. Not published: there is no live demo yet.
> The project began as a studio for Turkish rhythms. That one is tagged `usul-studio-v1`.

<details>
<summary>Pictures: a finished song, the list of rhythms, a phone</summary>

![The studio with a finished song: its parts as blocks, play, and the downloads](docs/screenshots/studio.png)

![The editor: the drums of two bars, with the song in the player below](docs/screenshots/editor.png)

![Lyrics and vocals: a line for each bar, and the button that records from the chosen part](docs/screenshots/lyrics.png)

![The settings as rows, with the rhythms open beside them](docs/screenshots/rhythm.png)

<img src="docs/screenshots/phone.png" width="390" alt="The same song on a phone, 390 pixels wide">

</details>

## What it does

| | Studio | Demo in the browser |
| --- | --- | --- |
| Songs in 7 styles, with a rhythm by name or by seed, and every layer on auto, off or with another sound | yes | yes |
| Finished mix: a wider, more even master. On for new songs, can be turned off | yes | yes |
| Length | loop, 2, 3 or 4 minutes | loop or 2 minutes |
| WAV, loop and MIDI | yes | yes |
| Stems | yes | no |
| Editor for drums, 808, melodies, chords and pads, with preview. An edit makes a new song | yes | yes |
| Vocals: record or open a voice, set volume and start, download the mix | yes | yes |
| Lyrics: one line for each bar, with syllables and rhymes counted for Turkish. No text is generated | yes | yes |
| Saved songs with their lyrics, and a history of settings | in `saved/` | in the browser |
| Ratings with the recipe of the song, and an export | yes | yes |

The voice stays in the browser in both. Lyrics are kept only when they are saved, with the song. Nothing sends them to the internet. The page is in English and Turkish.

## Styles

| Style | Tempo | Character |
| --- | --- | --- |
| Atmospheric Dark Trap | 136 to 152 BPM | bell melody in short phrases, harmonic minor |
| Atmospheric Dark Trap, rich | 136 to 152 BPM | the same rhythm with more layers |
| Hard Experimental Trap | 164 to 176 BPM | brass, strings or piano by seed, phrygian |
| Drill | 138 to 146 BPM | broken kick, late second backbeat, sliding 808 |
| Boom Bap | 84 to 96 BPM | swing, recorded snares, a bass line instead of an 808, seventh chords |
| Melodic Trap | 124 to 146 BPM | half time, long 808, guitar, harp, kalimba and soft leads |
| Memphis Phonk | 116 to 132 BPM | claps on 2 and 4, short distorted 808, cowbell |

In the last four the seed also writes the chords, the scale and the melodies, and picks the instruments.

A song is about 2, 3 or 4 minutes. Longer ones use the same material with more verses and hooks, and change layers,
drum details and transitions between the repeats. Tempo and key can be left to the seed. The same settings and seed give
the same files.

## Run it

The full system needs only Docker:

```
docker compose --profile app up -d --build --wait
```

The studio is then at http://127.0.0.1:15173. On a laptop the loop of a song can be played after 5 to 10
seconds, a song of 2 minutes takes about 40 seconds and one of 4 minutes about 2 minutes. Changing one layer is faster.

## How it is made

Everything in a song comes from written rules and a style file: nothing is learned. A style file (`styles/*.yaml`) holds
the grooves, the notes, the sections and the arrangements. The seed deals one of the grooves and fills in the details.
The worker synthesizes the 808 and the instruments, plays CC0 drum one-shots, adds effects and masters the mix, with
numpy only.

```mermaid
flowchart LR
  web["web<br/>React, Vite"] -->|"POST job"| backend["backend<br/>Spring Boot"]
  backend -->|SSE| web
  backend <-->|"jobs + outbox"| db[(PostgreSQL)]
  backend -->|beat.job.requested| mq{{RabbitMQ}}
  mq --> worker["worker<br/>Python"]
  worker -->|"progressed, completed, failed"| mq
  mq --> backend
  worker -->|"MIDI, WAV, loop, stems on request"| s3[(SeaweedFS, S3 API)]
  backend -->|read| s3
  backend -->|save| saved[/"saved/ on this computer"/]
  web <-->|"voice"| own[/"storage of the browser"/]
  web -->|"edited bars"| preview["preview for the editor<br/>the worker's Python in Pyodide"]
```

Details: [architecture](docs/architecture.md), [design](docs/design/rap-beat-maker.md), [decisions](docs/adr).

How a seed becomes a song. All of it runs in the worker, and in the demo in the browser:

```mermaid
flowchart LR
  seed(["style, seed, choices"]) --> rhythm["rhythm<br/>groove, 808, fills"]
  rhythm --> writing["writing<br/>scale, chords, melody"]
  writing --> arrangement["arrangement<br/>sections, transitions"]
  arrangement --> midi[/"MIDI"/]
  arrangement --> engine["instruments<br/>synthesis, CC0 one-shots"]
  engine --> mix["mix and master<br/>-10 LUFS"]
  mix --> wav[/"WAV, loop, stems"/]
```

## The demo in the browser

The same page as static files, without a server: Python and numpy run as WebAssembly. The table above says what it has. The
first visit loads about 19 MB. On a laptop a loop then takes 5 to 11 seconds and a song of 2 minutes half a minute to a
minute, and its loop can be played long before that. Longer songs and stems need more memory than a browser tab should
take. Saved songs and ratings are gone when the data of the site is deleted.
[What was checked](docs/design/publishing-check.md).

## Engineering highlights

CI runs all of the tests.

- **No lost and no double jobs.** The job and its [outbox](backend/src/main/java/io/github/bberkayerciyes/usulbeat/messaging/OutboxPublisher.java)
  row share a transaction. Events of the worker pass an
  [inbox](backend/src/main/java/io/github/bberkayerciyes/usulbeat/messaging/WorkerEventListener.java), and the worker finds
  [finished files](worker/src/usul_worker/job.py) before it renders again.
- **Failure cases with the real containers** ([e2e/run.py](e2e/run.py)): broker down, worker killed while rendering, the
  same message twice, storage down, a message that always crashes the worker, and 100 jobs while the worker is killed. The
  100 jobs use a stand-in for the renderer.
- **Approved sound stays.** Songs and loops that were listened to and approved are
  [frozen by a test](worker/tests/test_approved.py), as notes and as audio.
- **The same song everywhere.** The demo runs the worker's own Python renderer in the browser with Pyodide. A test
  compares its files with the worker's.
- **Versioned contracts.** Messages are [JSON Schemas](contracts/README.md) that are never changed after a release. Java
  and Python test the same [examples](contracts/examples). The web client is generated from the OpenAPI document.

## Limits

- **Judged by one listener.** Approved songs and rhythms were approved by the ear of one person, and not every seed was heard.
- **The editor changes notes, not the order of the parts or the levels.** Atmosphere, texture and transitions can only be switched on
  and off. See its [design](docs/design/editor.md). A larger editor was tested and [not built](docs/validation/editor-playback.md).
- **No authentication.** All ports are published on 127.0.0.1 only. Do not make them reachable from other machines.
- **Safari is open.** The demo runs in WebKit on Linux in CI, nobody has tried a real Safari.
- **Unsaved songs are temporary.** Their files are deleted when the next song is ready, only the settings stay. Saved ones
  are in `saved/`, about 25 MB for 2 minutes.

## Repository

| Directory | Content |
| --- | --- |
| `backend/` | Java 21, Spring Boot modular monolith |
| `worker/` | Python 3.12, generation and rendering |
| `web/` | React, TypeScript, Vite. Also the static demo |
| `styles/` | The styles |
| `contracts/` | JSON Schemas for the messages, and the OpenAPI document |
| `e2e/` | End to end test and failure cases with the real containers |
| `ml/`, `models/`, `usul/`, `sound/` | The drum model, rhythm templates and kits of the earlier studio |
| `data/` | Manifest of external sources and their licenses |

## Run the parts

The commands are for PowerShell. If a port is taken, copy `.env.example` to `.env`, change the port and check with
`node scripts/check-ports.mjs`. The API is described at http://127.0.0.1:18080/swagger-ui.html. The same without the
page:

```powershell
$api = "http://127.0.0.1:18080/api/v1"
$body = @{ styleId = "dark-atmos-draft"; length = "loop"; seed = 1 } | ConvertTo-Json
$job = Invoke-RestMethod "$api/jobs" -Method Post -ContentType "application/json" -Body $body
curl.exe -N "$api/jobs/$($job.id)/events"
curl.exe -OJ "$api/jobs/$($job.id)/artifacts/wav"
```

`docker compose --profile app down` stops everything and keeps the data. With `-v` it also deletes the data.

Without containers for the applications (JDK 21, Node.js 24, uv 0.13.13 or later): `docker compose up -d --wait` for the
infrastructure, then `.\mvnw.cmd spring-boot:run` in `backend`, `uv run usul-worker` in `worker` and `npm ci; npm run dev`
in `web`. The dev server is at http://127.0.0.1:15174.

The static demo needs Node.js 24 and uv: `cd web; npm ci; npm run build:demo; npm run serve:demo`, then
http://127.0.0.1:15175.

## Tests

```powershell
cd backend; .\mvnw.cmd verify     # needs Docker
cd worker;  uv run ruff check .; uv run pytest
cd ml;      uv run ruff check .; uv run pytest; uv run usul-ml-check-manifest
cd web;     npm run lint; npm test; npm run build
cd web;     npm run build:demo; npm run test:demo
python e2e/run.py                 # from the root. The real stack with own ports and data
```

The end to end tests also open the studio in a browser. Once before the first run:
`cd web; npm ci; npx playwright install chromium firefox webkit`.

## Sounds and licenses

| Sounds | Source | License |
| --- | --- | --- |
| Drum and percussion one-shots | [Sonic Pi](https://github.com/sonic-pi-net/sonic-pi/tree/dev/etc/samples) (from Freesound), Versilian Community Sample Library | CC0 1.0 |
| Claps, grand piano, kalimba, vibraphone, harp, marimba, electric piano, lute, felt piano, snares and hi-hats | [Versilian Community Sample Library](https://github.com/sgossner/VCSL) | CC0 1.0 |
| 808, basses, bell, leads and the other instruments | Synthesized by this project | |

Checksums and what was read: [data/manifest.yaml](data/manifest.yaml). Libraries and their licenses:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The project itself: all rights reserved, see [LICENSE](LICENSE).
