# Contracts

`openapi/backend.v1.json` describes the HTTP API. The backend writes it, a backend test fails when the file differs,
and the web client is generated from it.

The rest of this file is about the messages: JSON Schemas (draft 2020-12) for the messages between backend and worker. These files are the single
source of truth. Neither side keeps its own copy.

| Message | Direction | Meaning |
| --- | --- | --- |
| `beat.job.requested.v8` | backend to worker | Make one song or loop from a style, a seed, the choice of a rhythm, a mix and for every layer and, if chosen, tempo and key |
| `beat.job.progressed.v1` | worker to backend | Job entered `GENERATING` or `RENDERING` |
| `beat.job.previewed.v1` | worker to backend | The loop of a song is stored, the song is still being rendered |
| `beat.job.completed.v3` | worker to backend | MIDI, WAV and loop are stored, terminal |
| `beat.job.failed.v1` | worker to backend | No more attempts, terminal |
| `beat.stems.requested.v3` | backend to worker | Make the stems of a completed song |
| `beat.render.requested.v4` | backend to worker | Make the files of an edited song from its notes |
| `beat.stems.requested.v4` | backend to worker | Make the stems of an edited song |
| `beat.stems.finished.v1` | worker to backend | The stems are stored, or could not be made |

`beat.file.v8` is not a message. It describes `beat.json`, which the worker writes and the web page reads. That of an edited song is `beat.file.v9`: it has the notes too.

The usul studio (tag `usul-studio-v1`) used `beat.job.requested.v1` to `v4`, `beat.render.requested.v1` to `v3`,
`beat.job.completed.v1` and `beat.file.v2` to `v4`. They stay here, unchanged and deprecated. Nothing sends them, and the
worker rejects them.

`beat.job.requested.v5` to `v7`, `beat.stems.requested.v1` and `v2`, `beat.job.completed.v2`, `beat.file.v5` to `v7` are earlier
ones of the rap studio, and are deprecated too. v6 had no rhythm, v7 no choice of the mix.

## Layout

- `schemas/<message>.schema.json`
- `examples/<message>/valid/*.json` must validate
- `examples/<message>/invalid/*.json` must be rejected. Each file breaks one rule, named by the file
- `examples/beat.render.requested.v4/against-rules/*.json` fit the schema and break a rule that it cannot express. The code
  of both sides must refuse them

Both `backend` and `worker` run every example in their test suites.

## Rules

- A schema does not change once a release uses it. Any change, including a new optional field, is a new
  version (`.v2`), because unknown properties are rejected. During a migration the consumer accepts both
  versions, then the producer switches.
- Validators must enable `format` assertions. Draft 2020-12 treats `format` as an annotation by default.
- The producer names the version in the routing key, which equals `type`.
- Some rules cannot be expressed in the schema and belong in code: the job id inside an artifact key must
  equal `jobId`, `styleId` must name a style in `styles/` and `bpm` must be in its range.
