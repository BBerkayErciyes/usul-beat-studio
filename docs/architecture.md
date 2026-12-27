# Architecture

This describes the target design. What exists today: skeletons, contracts, local infrastructure, and the
rule based generator with a sampler as a command line tool ([design](design/phase-1-generator.md)). The
[roadmap](roadmap.md) says when the rest is built.

## Components

| Component | Responsibility |
| --- | --- |
| `web` | Starts jobs, shows progress, plays and edits the result |
| `backend` | Job API, job state, outbox, SSE. The only component that writes to PostgreSQL |
| `worker` | Turns a job into MIDI and WAV. Has no database access |
| `ml` | Offline: dataset preparation, training, evaluation. Produces model weights for the worker |
| PostgreSQL | Jobs and outbox. Source of truth for job state |
| RabbitMQ | Transport between backend and worker |
| SeaweedFS | Artifacts, through its S3 API only |

Backend modules, checked by a test (`ModuleStructureTest`):

| Module | Responsibility | May use |
| --- | --- | --- |
| `job` | Lifecycle, state transitions, job API | `catalog`, `storage`, `messaging` |
| `catalog` | Usul templates a job can use | none |
| `storage` | Artifact access | none |
| `messaging` | Outbox, publishing, consuming worker events | none |

`messaging` hands worker events to `job` through application events, so the dependency goes one way.

## Generation

```mermaid
flowchart LR
  T[usul template] --> P[pattern generator] --> G["groove model<br/>microtiming, velocity"] --> M[MIDI] --> S[sampler] --> W[WAV]
```

The template is rule based and fixes the meter. The groove model moves notes in time and changes their
velocity. It does not add, remove or reorder notes, so it cannot break the meter. Reasons:
[ADR 0003](adr/0003-two-stage-generation.md).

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
  A->>Q: outbox publisher sends beat.job.requested.v1
  Q->>W: deliver
  W->>Q: progressed (GENERATING)
  W->>Q: progressed (RENDERING)
  W->>S: put beat.mid and beat.wav
  W->>Q: completed
  W->>Q: ack the request
  Q->>A: events
  A->>D: update job
  A-->>B: SSE state change
```

Message formats: [contracts](../contracts/README.md).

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

Each job stores the usul id, tempo, bar count, seed and model version. The model version names a complete
generator release: rules, weights, usul templates and samples. If any of these changes, the model version
changes. The same input must give the same MIDI bytes. For WAV this holds only with the same renderer
version and platform, because of floating point differences.

## Idempotency and retries

- Object keys depend only on the job id: `jobs/<jobId>/beat.mid` and `jobs/<jobId>/beat.wav`.
- On delivery the worker first checks whether both objects exist. If so, it skips generation and sends
  `completed` again.
- Two workers handling the same job write the same content to the same keys.
- The worker acks the request after the final event is confirmed by the broker, not before.
- Retryable errors are retried up to a limit, with a delay. Then the worker sends `failed` and the message
  goes to the dead letter queue. Errors that a retry cannot fix, such as an unknown usul, skip the retries.

## Failure scenarios

| Failure | Result |
| --- | --- |
| Backend stops after the commit, before publishing | The outbox row stays unsent. The publisher sends it after restart |
| Backend publishes, stops before marking the row as sent | The message is sent twice. The worker is idempotent |
| RabbitMQ is down | Jobs are accepted and stay `QUEUED`. The outbox drains when the broker is back |
| Worker stops during a job | No ack, so RabbitMQ redelivers. The attempt number rises |
| A message crashes the worker every time | The queue's delivery limit moves it to the dead letter queue. The worker cannot send `failed`, so the backend also consumes the dead letter queue and fails the job |
| Worker stops after the upload, before `completed` | Redelivery finds both objects and sends `completed` |
| S3 is down | Retry with delay, then `FAILED` with `STORAGE_FAILED` |
| An event reaches the backend twice | The state machine ignores it |
| PostgreSQL is down | The API returns an error. Events are not acked and stay in the queue |
| Job stays in a non-final state too long | A scheduled check in the backend marks it `FAILED` |
| Browser loses the SSE connection | It reconnects, and the first event of a stream is always the current state |
| Message does not match its schema | Not retried. It goes to the dead letter queue and is logged |

## Local environment

`docker-compose.yml` runs PostgreSQL, RabbitMQ and SeaweedFS on 127.0.0.1. Ports and credentials come from
`.env`. Backend, worker and web read the same file, and environment variables take precedence.
