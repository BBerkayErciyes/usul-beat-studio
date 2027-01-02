# Architecture

The rap studio as built in [phase 5](design/phase-5-studio.md). The job pipeline is the one of the earlier usul studio
([design](design/phase-3-jobs.md)), which is tagged `usul-studio-v1`. The [rap design](design/rap-beat-maker.md) says
what comes next.

## Components

| Component | Responsibility |
| --- | --- |
| `web` | Starts jobs, shows progress, plays a song or its loop and offers the files. The container serves the page and passes `/api` to the backend on the same origin |
| `backend` | Job API, job state, outbox, SSE. The only component that writes to PostgreSQL |
| `worker` | Turns a job into MIDI, the song, its loop and stems. Has no database access |
| `ml` | Offline work for the drum model of the earlier studio. Nothing in the rap studio is learned |
| PostgreSQL | Jobs, outbox, inbox, dead letters. Source of truth for job state |
| RabbitMQ | Transport between backend and worker |
| SeaweedFS | Artifacts, through its S3 API only |

Backend modules, checked by a test (`ModuleStructureTest`):

| Module | Responsibility | May use |
| --- | --- | --- |
| `job` | Lifecycle, state transitions, job API | `catalog`, `storage`, `messaging`, `library` |
| `catalog` | The styles a job can use | none |
| `storage` | Artifact access | none |
| `library` | The folder of saved songs, with their lyrics | none |
| `messaging` | Outbox, inbox, publishing, consuming worker events and dead letters | none |

`messaging` hands worker events to `job` through application events, so the dependency goes one way.

## Generation

The worker renders in pieces: one instrument in one part of the song. A piece is stored under a hash of everything that
decides its samples, so the song, its loop, its stems and the next version of it share pieces, and several processes
render at once. See [the design](design/phase-5b-speed-save-choice.md).

```mermaid
flowchart LR
  S[style file] --> R["rhythm<br/>groove by seed"] --> A["arrangement<br/>sections, transitions"] --> M[MIDI]
  A --> E["engine<br/>808, instruments, samples, effects"] --> W["master: song, loop, stems"]
```

A style file (`styles/*.yaml`, checked against its schema) holds grooves, patterns, sections and one arrangement per
length. The seed deals the groove and fills in the details, with its own random stream for each part, so a longer song
repeats the material of the shorter one. Tempo and key come from the seed or from the request.
`usul_worker.beat` writes notes and uses the standard library only. `usul_worker.engine` turns them into audio with numpy.

## Job flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Backend
  participant D as PostgreSQL
  participant Q as RabbitMQ
  participant W as Worker
  participant S as S3
  B->>A: POST job
  A->>D: insert job (QUEUED) and outbox row, one transaction
  A-->>B: 202 and job id
  B->>A: open SSE stream
  A->>Q: outbox publisher sends beat.job.requested.v8
  Q->>W: deliver
  W->>Q: progressed (GENERATING)
  W->>Q: progressed (RENDERING)
  W->>S: put loop.wav
  W->>Q: previewed (tempo, key and the loop), the browser can play it
  W->>S: put beat.mid, beat.wav, then beat.json
  W->>Q: completed (tempo, key and files)
  W->>Q: ack the request
  Q->>A: events
  A->>D: update job
  A-->>B: SSE state change
```

After `completed` the browser reads `beat.json` for the sections of the song and plays the WAV files through the backend.

An edited song is a job of its own with a parent: `POST /jobs/{id}/edits` sends `beat.render.requested.v4` with every note
([ADR 0019](adr/0019-edited-songs-hold-their-notes.md)). The preview of the editor is made in the browser.

Stems are made when somebody asks: `POST /jobs/{id}/stems` sends `beat.stems.requested.v3`, and
`beat.stems.finished.v1` answers with the file or an error code. The job stays `COMPLETED` meanwhile.

The files of a song are deleted when the next song is completed, unless it was saved: `POST /jobs/{id}/save` copies it
into a folder on the computer. See [ADR 0018](adr/0018-saved-songs-as-folders.md).

Beats of the earlier usul studio stay in the table and can still be played and downloaded.

Message formats: [contracts](../contracts/README.md). The web client is generated from the
[OpenAPI document](../contracts/openapi/backend.v1.json).

## Job states

```mermaid
stateDiagram-v2
  [*] --> QUEUED
  QUEUED --> GENERATING
  GENERATING --> RENDERING
  RENDERING --> GENERATING: retry
  RENDERING --> COMPLETED
  QUEUED --> FAILED
  GENERATING --> FAILED
  RENDERING --> FAILED
  COMPLETED --> [*]
  FAILED --> [*]
```

- `COMPLETED` and `FAILED` are final. Events that arrive later are ignored.
- Events can be duplicated, late or missing. The backend accepts `completed` and `failed` from any
  non-final state, even if a progress event was lost.
- Going back to `GENERATING` is only valid for an event with a higher `attempt`. An event with a lower
  `attempt` than the stored one is ignored.

## Reproducibility

Each job stores the style id, tempo, key, length, seed, the chosen layers and the model version (`song-v3`, which covers rules, style files and
sounds). The same input gives the same MIDI bytes. For WAV this holds only with the same renderer version and platform,
because of floating point differences. Approved songs are held by `worker/tests/test_approved.py`.

## Idempotency and retries

- Object keys depend only on the job id: `jobs/<jobId>/beat.mid`, `beat.wav`, `loop.wav`, `stems.zip` and `beat.json`.
- `beat.json` is written last and marks the job as complete. On delivery the worker first looks for it. If it
  exists, the worker skips generation and sends `completed` again. See
  [ADR 0009](adr/0009-artifacts-and-completion-marker.md).
- Event ids follow from the job id and the meaning of the event. The backend stores them in an inbox table and
  drops a repeated event.
- Two workers handling the same job write the same content to the same keys.
- The worker acks the request after the final event is confirmed by the broker, not before.
- Retryable errors are retried up to a limit, with a rising delay. Then the worker sends `failed`. Errors that a
  retry cannot fix, such as an unknown style, skip the retries. Only messages that the worker could not handle go
  to the dead letter queue. See [ADR 0008](adr/0008-broker-native-retries.md).

## Failure scenarios

| Failure | Result |
| --- | --- |
| Backend stops after the commit, before publishing | The outbox row stays unsent. The publisher sends it after restart |
| Backend publishes, stops before marking the row as sent | The message is sent twice. The worker is idempotent |
| RabbitMQ is down | Jobs are accepted and stay `QUEUED`. The outbox drains when the broker is back |
| Worker stops during a job | No ack, so RabbitMQ redelivers. The attempt number rises |
| A message crashes the worker every time | The queue's delivery limit moves it to the dead letter queue. The worker cannot send `failed`, so the backend also consumes the dead letter queue and fails the job |
| Worker stops after the upload, before `completed` | Redelivery finds `beat.json` and sends `completed` |
| S3 is down | Retry with delay, then `FAILED` with `STORAGE_FAILED` |
| An event reaches the backend twice | The inbox drops it, and the state machine would ignore it |
| PostgreSQL is down | The API returns an error. Events are not acked and stay in the queue |
| Job stays in a non-final state too long | A scheduled check in the backend marks it `FAILED` |
| Backend is down while the page is open | The page says so, keeps the settings and asks again every 3 seconds |
| Browser loses the SSE connection | It reconnects, and the first event of a stream is always the current state |
| Message does not match its schema | Not retried. It goes to the dead letter queue, and a known job becomes `FAILED` |

## Static demo

The studio also runs from static files, without any of the services above. It gets its data through the interface
`BeatApi`, which has two implementations: `httpApi` talks to the backend, `demoApi` runs the worker's Python code in a
web worker with Pyodide and numpy, both the notes and the audio. It offers loops and 2 minute songs, without stems, and
keeps only the settings of a song in the browser. See [ADR 0012](adr/0012-static-demo-in-the-browser.md).

## Local environment

`docker-compose.yml` runs PostgreSQL, RabbitMQ and SeaweedFS. The profile `app` adds backend, worker and web. All
ports are published on 127.0.0.1 only, because the API has no authentication yet. Ports and credentials have
defaults for local use, and `.env` can change them. Backend, worker and web read the same file when they run
outside Docker, and environment variables take precedence.
