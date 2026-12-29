# Phase 5: the rap studio

Plan for phase 5 of [the rap beat maker](rap-beat-maker.md), written on 2026-12-29 before building. The usul studio it
replaces is tagged `usul-studio-v1`.

## What the user can do

Pick a style, BPM, key, seed and length, press one button, get a beat. Switch between the loop and the full song, play,
and download WAV, MIDI and stems.

| Choice | Values | Without a choice |
| --- | --- | --- |
| Style | Dark, Dark rich, Hard | required |
| BPM | the range of the style | from the seed |
| Key | 12 tonics; the mode belongs to the style | from the seed |
| Seed | 0 to 4294967295 | random |
| Length | loop, about 2, 3 or 4 minutes | about 2 minutes |

BPM and key left open give the songs as they were approved. About 2 minutes is the arrangement of phase 4. Longer songs
are new arrangements in the style files: the same seed and material, more verses and hooks, with other layers, drum
details and transitions on the repeats. Other BPM or keys keep the rhythm.

## Pipeline

As before: POST, job and outbox row in one transaction, queue, worker, S3, event, SSE. Retries, inbox, watchdog and
idempotency do not change.

| Contract | Content |
| --- | --- |
| `beat.job.requested.v5` | `styleId`, `bpm` or null, `key` or null, `length`, `seed`, `modelVersion` (`song-v1`) |
| `beat.job.completed.v2` | `bpm`, `key`, artifacts `midi`, `wav`, `loop` (null for a loop), `stems` |
| `beat.file.v5` | style, seed, bpm, key, length, sections with their start times, stem names, checksums |

Files of a job: `beat.mid`, `beat.wav` (the song, or the loop), `loop.wav` (8 bars of the hook, seamless), `stems.zip`,
`beat.json` last. One migration: style, key, length and the new files; usul columns become optional. Beats of the usul
studio stay in the list, playable and downloadable.

## Removed

The usul product path: its API (usuls, kits, edits), the editor, the drum and grid views, the preview mixer in
TypeScript, its worker job, its demo and its end to end cases.

## Demo

The same Python renderer in Pyodide, with numpy and the same sounds. It offers the loop and the 2 minute song with all
layers. No stems and no 3 or 4 minutes: memory in a browser.

## Where this differs from the design, and why

Each takes the option that loses least or is easiest to change.

| Design | Built | Why |
| --- | --- | --- |
| Request has `density`, `variation`, `darbuka`, `soundSet` | left out | nothing reads them yet; darbuka brings a new version |
| Stems are made on request and never stored | made with the job and stored as one zip | the backend cannot render, and there is no editor yet |
| `worker` listening set, comparison, sampler and trap removed | the job path is removed, the library and its command line stay | `ml/` imports them, and deleting them loses work for no gain |
| Style ids lose `-draft` | kept | the random streams and the approved tests are named after them |

## Built

Built on 2026-12-29. Measured on the development laptop with the containers, every file downloaded and its checksum
compared:

| Request | Time | Song | Stems zip |
| --- | --- | --- | --- |
| Dark, loop | 16 s | 3.4 MB (13 s) | 15.5 MB |
| Dark, 2 minutes | 169 s | 31 MB (115 s) | 132 MB |
| Hard, 4 minutes | 288 s | 67 MB (248 s) | 288 MB |

The worker reached 1.6 GB of memory. Choices made while building:

- An unknown style fails as `INVALID_REQUEST`: `beat.job.failed.v1` is frozen and has no code for it.
- The demo keeps only the settings of a song and makes it again when it is opened.
- A song plays once, a loop repeats.
- A job may take 15 minutes in the worker, and 20 before the backend gives it up.
- Nothing deletes old jobs, and stems are large.

## Not in this phase

Editor (phase 6), darbuka (phase 7), authentication, deployment.
