# Contracts

`openapi/backend.v1.json` describes the HTTP API. The backend writes it, a backend test fails when the file differs,
and the web client is generated from it.

The rest of this file is about the messages: JSON Schemas (draft 2020-12) for the messages between backend and worker. These files are the single
source of truth. Neither side keeps its own copy.

| Message | Direction | Meaning |
| --- | --- | --- |
| `beat.job.requested.v4` | backend to worker | Generate one beat with a kit, a mix preset and, for 4/4, trap or learned drums |
| `beat.job.requested.v3` | backend to worker | **Deprecated.** Has no drums, which means the trap rules. No longer sent. The worker accepts it for messages that are still in the queue |
| `beat.job.requested.v2` | backend to worker | **Deprecated.** Also has no kit. The worker uses `synth-basic` without a preset |
| `beat.job.requested.v1` | none | **Deprecated.** Has no density, variation or groove. Never sent. The worker does not accept it |
| `beat.render.requested.v3` | backend to worker | Render the events of an edited beat with a kit and a mix preset, generate nothing |
| `beat.render.requested.v2` | backend to worker | **Deprecated**, like `beat.job.requested.v3` |
| `beat.render.requested.v1` | backend to worker | **Deprecated**, like `beat.job.requested.v2` |
| `beat.job.progressed.v1` | worker to backend | Job entered `GENERATING` or `RENDERING` |
| `beat.job.completed.v1` | worker to backend | Artifacts are stored, terminal |
| `beat.job.failed.v1` | worker to backend | No more attempts, terminal |

`beat.file.v4` is not a message. It describes `beat.json`, which the worker writes and the web page reads. Earlier beats
have format 3 (`beat.file.v3`), without the drum source, or format 2 (`beat.file.v2`), also without a preset. Files without `format_version` are format 1 and have no events.

## Layout

- `schemas/<message>.schema.json`
- `examples/<message>/valid/*.json` must validate
- `examples/<message>/invalid/*.json` must be rejected. Each file breaks one rule, named by the file

Both `backend` and `worker` run every example in their test suites.

## Rules

- A schema does not change once a release uses it. Any change, including a new optional field, is a new
  version (`.v2`), because unknown properties are rejected. During a migration the consumer accepts both
  versions, then the producer switches.
- Validators must enable `format` assertions. Draft 2020-12 treats `format` as an annotation by default.
- The producer names the version in the routing key, which equals `type`.
- Some rules cannot be expressed in the schema and belong in code: the job id inside an artifact key must
  equal `jobId`, `usulId` must name an existing template, `kit`, `mixPreset` and the drum model must be in `sound/catalog.yaml`, drums only fit 4/4, and an edited beat has more rules, see
  [the design note](../docs/design/phase-4b-editing.md#data-model).
