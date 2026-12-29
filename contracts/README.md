# Contracts

`openapi/backend.v1.json` describes the HTTP API. The backend writes it, a backend test fails when the file differs,
and the web client is generated from it.

The rest of this file is about the messages: JSON Schemas (draft 2020-12) for the messages between backend and worker. These files are the single
source of truth. Neither side keeps its own copy.

| Message | Direction | Meaning |
| --- | --- | --- |
| `beat.job.requested.v5` | backend to worker | Make one song or loop from a style, a seed and, if chosen, tempo and key |
| `beat.job.progressed.v1` | worker to backend | Job entered `GENERATING` or `RENDERING` |
| `beat.job.completed.v2` | worker to backend | MIDI, WAV, loop and stems are stored, terminal |
| `beat.job.failed.v1` | worker to backend | No more attempts, terminal |

`beat.file.v5` is not a message. It describes `beat.json`, which the worker writes and the web page reads.

The usul studio (tag `usul-studio-v1`) used `beat.job.requested.v1` to `v4`, `beat.render.requested.v1` to `v3`,
`beat.job.completed.v1` and `beat.file.v2` to `v4`. They stay here, unchanged and deprecated. Nothing sends them, and the
worker rejects them.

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
  equal `jobId`, `styleId` must name a style in `styles/` and `bpm` must be in its range.
