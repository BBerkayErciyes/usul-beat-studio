# 0009: Artifact download and completion marker

Status: accepted, 2026-12-27

## Context

The browser needs the files of a job, and the worker needs to know after a redelivery whether a job is complete.
The worker has no database access.

## Decision

- The backend streams the files. Presigned S3 links are not used.
- The worker stores `beat.mid`, then `beat.wav`, then `beat.json`. The JSON file has all parameters and the
  checksums of the other two. If it exists, the job is complete, and the worker only sends its result again.
- The key of the JSON file follows from the job id. The `completed` event does not name it, so its contract
  stays at v1.

## Trade-offs

- The storage stays private, its address never reaches a client, and access rules can be added in one place.
- All downloads pass through the backend. A beat is a few megabytes, so this is acceptable for now. Presigned
  links behind the same URL remain possible.
- A crash between two uploads leaves files without a marker. The next attempt overwrites them with equal content.
- If only the MIDI or WAV file is missing, the worker ignores the marker and makes all files again. It does not
  compare the content with the checksums.
