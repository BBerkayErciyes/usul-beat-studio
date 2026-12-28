# Architecture

This describes the target design. What exists today: the rule based generator with a sampler
([design](design/phase-1-generator.md)), the job API, messaging and storage around it
([design](design/phase-3-jobs.md)), the web studio ([design](design/phase-4a-web.md)), editing
([design](design/phase-4b-editing.md)) and a static demo ([design](design/showcase-demo.md)). A trained model can write the drum kit of a 4/4 beat. There is no trained groove
model for the darbuka yet. The [roadmap](roadmap.md) says when the rest is built.

## Components

| Component | Responsibility |
| --- | --- |
| `web` | Starts jobs, shows progress, plays the result and shows its strokes. Edits a beat and mixes its preview. The container serves the page and passes `/api` to the backend on the same origin |
| `backend` | Job API, job state, outbox, SSE. The only component that writes to PostgreSQL |
| `worker` | Turns a job into MIDI and WAV: it generates a pattern, or takes the events of an edited beat. Has no database access |
| `ml` | Offline: dataset preparation, training, evaluation. Produces model weights for the worker |
| PostgreSQL | Jobs, outbox, inbox, dead letters. Source of truth for job state |
| RabbitMQ | Transport between backend and worker |
| SeaweedFS | Artifacts and the sounds of the kits, through its S3 API only |

Backend modules, checked by a test (`ModuleStructureTest`):

| Module | Responsibility | May use |
| --- | --- | --- |
| `job` | Lifecycle, state transitions, job API | `catalog`, `storage`, `messaging` |
| `catalog` | Usul templates a job can use | none |
| `storage` | Artifact access | none |
| `messaging` | Outbox, inbox, publishing, consuming worker events and dead letters | none |

`messaging` hands worker events to `job` through application events, so the dependency goes one way.

## Generation

```mermaid
flowchart LR
  T[usul template] --> P[pattern generator] --> G["groove model<br/>microtiming, velocity"] --> M[MIDI] --> S[sampler] --> W[WAV]
```

The template is rule based and fixes the meter. The groove model moves notes in time and changes their
velocity. It does not add, remove or reorder notes, so it cannot break the meter. Reasons:
[ADR 0003](adr/0003-two-stage-generation.md).

A 4/4 beat can take its drum kit from a learned model instead of the trap rules
([design](design/phase-2-learned-drums.md), [ADR 0013](adr/0013-learned-drum-layer.md)). The darbuka is taken from the
finished beat with trap drums, so it is the same either way. The model has its own id, computes with integers and is
read from `models/`.

The step from pattern to audio sits behind an interface. The sampler is the first implementation. An audio
model such as ACE-Step could be another one, but nothing may require it.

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
  A->>Q: outbox publisher sends beat.job.requested.v3
  Q->>W: deliver
  W->>Q: progressed (GENERATING)
  W->>Q: progressed (RENDERING)
  W->>S: put beat.mid, beat.wav, then beat.json
  W->>Q: completed
  W->>Q: ack the request
  Q->>A: events
  A->>D: update job
  A-->>B: SSE state change
```

After `completed` the browser reads both files through the backend: it plays the WAV file and draws the strokes of
the MIDI file.

An edited beat takes the same way with another message, `beat.render.requested.v2`. It has the events, the sound
controls, the kit and the mix preset, so the worker skips the generation and the state `GENERATING`. The result is a new job with a `parentId`,
and the parent never changes. The queue, the retries and the answers are the same.

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Backend
  participant W as Worker
  B->>A: GET beat.json of the parent: events, kit checksum, preset
  B->>A: GET kit.wav and kit.json, once
  Note over B: edit, and mix the preview
  B->>A: POST /jobs/{parent}/edits
  A->>W: beat.render.requested.v2, through outbox and queue
  W->>A: progressed (RENDERING), completed
```

The preview uses the sounds that the worker stored, and the rules of its sampler. A test compares both sample by
sample. `GET /api/v1/kits` lists the kits with their checksums, so another kit can be heard before anything is saved. See
[ADR 0010](adr/0010-preview-in-the-browser.md).

Message formats: [contracts](../contracts/README.md). The web client is generated from the
[OpenAPI document](../contracts/openapi/backend.v1.json).

## Job states

```mermaid
stateDiagram-v2
  [*] --> QUEUED
  QUEUED --> GENERATING
  QUEUED --> RENDERING: edited beat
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

Each job stores the usul id, tempo, bar count, seed, model version, kit and mix preset. The model version names a
complete generator release: rules, weights and usul templates. A beat with learned drums also stores the style and the
id of the drum model, and an id never changes its output. If any of these changes, the model version changes. The
kit and the preset name the sound. An id never changes its sound, see [ADR 0011](adr/0011-kits-and-mix-presets.md). For an
edited beat the input is its list of events, its sound controls, its kit and its preset. The same input must give the same MIDI bytes. For WAV this holds only with the same renderer
version and platform, because of floating point differences.

## Idempotency and retries

- Object keys depend only on the job id: `jobs/<jobId>/beat.mid`, `beat.wav` and `beat.json`.
- `beat.json` is written last and marks the job as complete. On delivery the worker first looks for it. If it
  exists, the worker skips generation and sends `completed` again. See
  [ADR 0009](adr/0009-artifacts-and-completion-marker.md).
- Event ids follow from the job id and the meaning of the event. The backend stores them in an inbox table and
  drops a repeated event.
- Two workers handling the same job write the same content to the same keys.
- The worker acks the request after the final event is confirmed by the broker, not before.
- Retryable errors are retried up to a limit, with a rising delay. Then the worker sends `failed`. Errors that a
  retry cannot fix, such as an unknown usul, skip the retries. Only messages that the worker could not handle go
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
| The sounds for the preview cannot be loaded | Editing and saving still work. The page says that the old sound is heard |
| A save is sent twice | The idempotency key returns the first job |
| Message does not match its schema | Not retried. It goes to the dead letter queue, and a known job becomes `FAILED` |

## Static demo

The studio also runs from static files, without any of the services above. It gets its data through the interface `BeatApi`,
which has two implementations: `httpApi` talks to the backend, `demoApi` runs the Python generator in a web worker and
renders the audio in the page. The generator is the same code: `usul_worker.beat`, `midi` and `description` import only the
standard library and mido, and a test compares the bytes of both. There are no jobs in a queue, no retries and no shared
storage in the demo. See [ADR 0012](adr/0012-static-demo-in-the-browser.md).

## Local environment

`docker-compose.yml` runs PostgreSQL, RabbitMQ and SeaweedFS. The profile `app` adds backend, worker and web. All
ports are published on 127.0.0.1 only, because the API has no authentication yet. Ports and credentials have
defaults for local use, and `.env` can change them. Backend, worker and web read the same file when they run
outside Docker, and environment variables take precedence.
