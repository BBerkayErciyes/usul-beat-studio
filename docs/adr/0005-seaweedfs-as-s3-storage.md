# 0005: SeaweedFS as S3 storage

Status: accepted, 2026-12-27

## Context

The worker writes MIDI and WAV files, the backend serves them. Files do not belong in PostgreSQL, and a shared
disk ties both components to one machine. Local development must work offline.

## Decision

Artifacts go to S3-compatible storage. SeaweedFS provides it locally. The code uses the S3 API only, no
SeaweedFS specific API. Endpoint and credentials are configuration.

Locally, SeaweedFS runs as one container with all roles. S3 credentials come from the environment, and
requests without a signature are rejected.

## Trade-offs

- SeaweedFS has the Apache 2.0 license and runs as a single container.
- A hosted S3 service can replace it by configuration.
- SeaweedFS does not implement all of S3. Only basic object operations and presigned URLs should be used, and
  each new S3 feature needs a test against it.
- One container has no replication. That is fine for development, not for production.
