# Phase 3: jobs, messaging and storage

Scope: job API, outbox, RabbitMQ, worker service, artifacts, SSE, and a container for each application. Out of
scope: web UI, accounts, payments, training, and any change to how beats are generated.

## Flow

```mermaid
sequenceDiagram
  participant C as Client
  participant A as Backend
  participant D as PostgreSQL
  participant Q as RabbitMQ
  participant W as Worker
  participant S as S3
  C->>A: POST /api/v1/jobs
  A->>D: job (QUEUED) + outbox row, one transaction
  A-->>C: 202, Location
  C->>A: GET /jobs/{id}/events
  A-->>C: current state
  loop every 500 ms
    A->>D: lock unsent rows, SKIP LOCKED
    A->>Q: beat.job.requested.v3
    Q-->>A: confirm
    A->>D: mark as sent
  end
  Q->>W: deliver, prefetch 1
  W->>S: is beat.json there?
  W->>Q: progressed GENERATING
  W->>Q: progressed RENDERING
  W->>S: beat.mid, beat.wav, then beat.json
  W->>Q: completed
  Q-->>W: confirm
  W->>Q: ack the request
  Q->>A: events
  A->>D: inbox row + state change, one transaction
  A->>Q: ack the event
  A-->>C: SSE state, then the stream closes
  C->>A: GET /jobs/{id}/artifacts/midi
  A->>S: get, with the requested range
  A-->>C: file
```

## State machine

```mermaid
stateDiagram-v2
  [*] --> QUEUED
  QUEUED --> GENERATING: progressed
  GENERATING --> RENDERING: progressed
  RENDERING --> GENERATING: progressed, higher attempt
  QUEUED --> COMPLETED: completed
  GENERATING --> COMPLETED: completed
  RENDERING --> COMPLETED: completed
  QUEUED --> FAILED
  GENERATING --> FAILED
  RENDERING --> FAILED
  COMPLETED --> [*]
  FAILED --> [*]
```

`JobTransitions` is a pure function of the job and the event. The job row is locked while it runs.

- `COMPLETED` and `FAILED` never change again.
- A `progressed` event counts only if its pair (attempt, state) is higher than the stored one. So a late event
  cannot move a job back, and a retry can.
- `completed` and `failed` are accepted from every other state, because a progress event can be lost or late.
- `FAILED` comes from a `failed` event, from the dead letter queue, or from the watchdog.

| Reason code | Set by | Meaning |
| --- | --- | --- |
| `INVALID_REQUEST`, `UNKNOWN_USUL`, `GENERATION_FAILED`, `RENDERING_FAILED`, `STORAGE_FAILED`, `INTERNAL_ERROR` | worker | See `beat.job.failed.v1` |
| `WORKER_CRASHED` | dead letter consumer | The delivery limit was reached |
| `MESSAGE_REJECTED` | dead letter consumer | The worker could not read the request |
| `TIMED_OUT` | watchdog | No progress within the timeout |

The client gets the code and a fixed text for it. The worker's own text is stored and logged, not returned.

## API

Base path `/api/v1`. Errors are RFC 9457 problem details with a `code`. OpenAPI: `/v3/api-docs`, `/swagger-ui.html`.

| Request | Answer |
| --- | --- |
| `GET /usuls` | Playable templates with meter, grouping, tempo range and `verifiedByMusician` |
| `POST /jobs` | 202 and `Location`. 400 for invalid input, 422 for a reused key, 429 above the limit |
| `GET /jobs/{id}` | The job. 404 if unknown |
| `GET /jobs?page=0&size=20&state=FAILED` | Newest first, `size` up to 100 |
| `GET /jobs/{id}/events` | SSE. Every event is the full job, its id is the job's version |
| `GET /jobs/{id}/artifacts/{midi,wav,metadata}` | 200 or 206. 409 before `COMPLETED`, 416 for a bad range, 503 if storage is down |

- `density`, `variation` and `groove` have the defaults of the command line: 0.5, 0.4 and 0.5. `tempo` always
  needs a unit. Unknown fields are an error, so a typing mistake does not become a default.
- **Idempotency-Key.** The key is stored with a hash of the request, defaults filled in, before a seed is made.
  The same key and request return the first job, with its seed. A different request gets 422. A repeat is
  answered even above the job limit. Keys do not expire, because jobs are not deleted.
- **Limit.** Creating a job takes a PostgreSQL advisory lock, so two requests cannot both take the last place.
- **Range.** One range per request. A request for several gets the whole file, which RFC 9110 allows.

## Contract

`beat.job.requested.v2` adds `density`, `variation` and `groove`, and fixes `bars` to 8. `bpm` still counts
quarter notes, but may end in .5: 221 eighth notes per minute are 110.5 quarter notes. The other three contracts
stay at v1. The metadata file needs no contract field, because its key follows from the job id.

`beat.job.requested.v3` adds `kit` and `mixPreset`. The worker still accepts v2 and renders it with the kit `synth-basic`
and without a preset, see [ADR 0011](../adr/0011-kits-and-mix-presets.md).

The groove model is not in the message. The model version `rule-v1` implies `rule-based`. A worker refuses a
model version that is not its own.

## Queues

| Queue | Bound to | Retry delay | Limit |
| --- | --- | --- | --- |
| `usul.worker.requests` | `beat.job.requested.v3` and `beat.render.requested.v2`, also their earlier versions `v2` and `v1` | `failed`: 5 s, 10 s, 15 s, ... up to 60 s | 5 deliveries |
| `usul.backend.events` | the three worker events | `all`: 1 s and rising | 10 counted deliveries |
| `usul.dead-letters` | dead letters of both | `all`: 1 s | none |

All are quorum queues. The first two dead letter `at-least-once`. RabbitMQ has had delayed retries for quorum
queues since 4.3, so there are no hand-made retry queues. Since 4.3 it matters how a message is returned. Measured
on 4.4.2:

| Returned by | Counts towards the limit | Delay with `failed` | Delay with `all` |
| --- | --- | --- | --- |
| `basic.reject`, requeue | yes | min × count | min × count |
| Lost connection, crash | yes | min × count | min × count |
| `basic.nack`, requeue | no | none | min |

A limit of N allows N + 1 deliveries. The attempt number is the `x-delivery-count` header plus one.

- The worker uses `reject` for a transient error and `nack` when it shuts down.
- The backend uses `nack` for an event while PostgreSQL is down, so an outage does not use up attempts. Any other
  error uses `reject`. An event that breaks its schema goes to the dead letter queue at once.

The backend declares everything. The worker waits until its queue exists. Arguments of an existing queue cannot be
changed, so a new limit or delay needs a new queue name, or the old queue deleted while it is empty.

## Worker

| Module | Content |
| --- | --- |
| `beat` | Unchanged, standard library only |
| `job` | One request: check, generate, render, store, report. Knows no broker and no S3 library |
| `messages` | Schema validation, event bodies, event ids |
| `storage` | S3 |
| `service` | RabbitMQ, retries, shutdown |

- **Heartbeats.** `pika.Connection` runs its I/O in its own thread, and the job runs in the channel's callback
  thread. Confirms also arrive on a callback thread, so publishing uses a second channel. On one channel the
  worker would wait for itself.
- **Marker.** `beat.json` is uploaded last. If it exists, the worker does not render. It reads the checksums from
  it and sends `completed` again.
- **Event ids** are UUIDv5 of the job id and the event's meaning, for example `completed` or
  `progressed:2:RENDERING`. A repeated event has the same id, and the inbox drops it.
- **Errors.** Storage, memory and operating system errors are transient. Everything else would fail again with the
  same input, so it is permanent. When the last attempt fails with a transient error, the worker sends `failed`.
- **Hanging job.** After 120 s the process ends itself. That counts as a crash.
- **Shutdown.** On SIGTERM the worker stops consuming and finishes its job within 25 s. Otherwise it returns
  the message with `nack` and exits.

## SSE

A stream is registered first and reads the job afterwards. Each event carries the whole job, and a stream sends
only a version higher than the last one it sent. An update between the two steps therefore cannot get lost,
and an older snapshot cannot follow a newer update.

- A comment every 15 s keeps the connection open and finds dead ones. A stream ends after 30 minutes at most,
  and `EventSource` reconnects.
- The stream closes after a terminal state. `EventSource` reconnects even then. If its `Last-Event-ID` shows that
  it has the terminal state, the answer is 204, which tells it to stop.
- Streams are in memory. With several backend instances, the one that handles an event may not be the one with
  the stream. Each instance would need every change, for example through PostgreSQL `LISTEN/NOTIFY` or an own
  RabbitMQ queue per instance. The version rule above keeps working. The outbox, the inbox, the watchdog and
  the job limit are already safe with several instances.

## Failures

| Failure | Result |
| --- | --- |
| RabbitMQ is down during POST | 202. The outbox row is sent when the broker is back |
| Backend stops between confirm and "sent" | The request is sent twice, with the same message id |
| The same request arrives twice | The second delivery finds the marker and repeats `completed`. The inbox drops it |
| Two workers have the same request | Both write the same content to the same keys, with the same event ids |
| Worker is killed during a job | Redelivery after 5 s with a higher attempt |
| Worker stops after the upload, before the ack | Redelivery finds the marker |
| A message always crashes the worker | After 5 deliveries: dead letter queue, `FAILED` with `WORKER_CRASHED` |
| S3 is down | Retries for about 50 s, then `FAILED` with `STORAGE_FAILED` |
| Invalid request message | Dead letter queue at once, `FAILED` with `MESSAGE_REJECTED` if the job is known |
| PostgreSQL is down | The API answers 503. Events wait in the queue and use up no attempts |
| Nothing happens | The watchdog: 30 minutes for `QUEUED`, 10 minutes without progress after that |
| Browser loses the stream | It reconnects and gets the current state |

Accepted limits:

- The watchdog cannot recall a message. The worker may still render a job that has timed out. The result stays in
  storage and the job stays `FAILED`.
- If a worker crashes on its last attempt after it sent `completed`, the dead letter may be handled first. The job
  is then `FAILED` although the files exist.
- Old outbox and inbox rows are deleted after 7 and 30 days. Dead letters, jobs and artifacts are kept.
- There is no authentication. All ports are published on 127.0.0.1 only. This must change before the API is
  reachable from anywhere else.

## Operations

- `docker compose --profile app up -d --build --wait` starts everything. Without the profile it starts only the
  infrastructure. Both images run as a non-root user.
- The backend creates tables and queues. The worker creates the bucket when it is missing.
- Both services write the job id into every log line about a job. It is also the AMQP correlation id.

| Metric | Where | Meaning |
| --- | --- | --- |
| `usul_jobs{state}` | backend | Jobs by state |
| `usul_outbox_backlog` | backend | Requests that the broker has not confirmed |
| `usul_job_queue_wait_seconds` | backend | Creation to the first progress event |
| `usul_job_processing_seconds` | backend | First progress event to `COMPLETED`, retries included |
| `usul_worker_render_seconds` | worker | Rendering and encoding only |
| `usul_worker_jobs_total{outcome}` | worker | Finished deliveries |

The backend serves its metrics on `/actuator/prometheus`. The worker's port 9100 is only reachable inside the
Compose network, so that several workers can run.

## Results of the failure cases

Run on 2026-12-27 with `e2e/run.py` against the real images, PostgreSQL 18.7, RabbitMQ 4.4.2 and SeaweedFS 4.59 on
Docker Desktop. The retry delays were 2 to 8 s instead of 5 to 60 s, with the same 5 attempts. CI repeats all cases.
For b and e, `e2e/faulty_worker.py` makes the renderer slow or deadly for one seed. The rest of the worker is the
real one.

| Case | What was done | Observed |
| --- | --- | --- |
| a) RabbitMQ down during POST | Broker stopped, job created, broker started | 202. The job stayed `QUEUED` with one unsent outbox row. `COMPLETED` on attempt 1, 11 s after the restart began |
| b) Worker killed while rendering | SIGKILL while the job was `RENDERING` | Docker restarted the worker. `RENDERING/1`, `GENERATING/2`, `RENDERING/2`, `COMPLETED/2`, one `completed` event handled |
| c) Same request twice | The stored message was published again after the job had ended | 2 deliveries, 1 render, 1 `completed` event handled. The job and the WAV file did not change |
| d) SeaweedFS down | Storage stopped, job created, storage started after 2 failed attempts | `COMPLETED` on attempt 3 |
| e) Message that always crashes the worker | The process ended itself in every render | 5 crashes, then the dead letter queue with `delivery_limit`. Job `FAILED` with `WORKER_CRASHED`. The next job completed |

The exit criterion of the [roadmap](../roadmap.md): 100 jobs while the worker was killed 5 times. All 100 were
`COMPLETED`, 3 of them on a later attempt, with one `completed` event per job and correct checksums for all files.

In the normal case, the MIDI file from the API was byte for byte the one that the command line makes from the same
parameters and seed, for a tempo in quarter notes and for one in eighth notes.

Not covered: several backend or worker instances at once in the real stack, and a full disk.
