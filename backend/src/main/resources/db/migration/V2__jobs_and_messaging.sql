CREATE TABLE job (
    id              uuid PRIMARY KEY,
    state           text             NOT NULL
        CHECK (state IN ('QUEUED', 'GENERATING', 'RENDERING', 'COMPLETED', 'FAILED')),
    attempt         integer          NOT NULL DEFAULT 0,
    -- Raised with every change. SSE streams use it to drop old updates.
    version         bigint           NOT NULL DEFAULT 1,
    usul_id         text             NOT NULL,
    tempo_bpm       integer          NOT NULL,
    tempo_unit      text             NOT NULL CHECK (tempo_unit IN ('QUARTER', 'EIGHTH')),
    density         double precision NOT NULL,
    variation       double precision NOT NULL,
    groove          double precision NOT NULL,
    seed            bigint           NOT NULL CHECK (seed BETWEEN 0 AND 4294967295),
    model_version   text             NOT NULL,
    idempotency_key text UNIQUE,
    request_hash    text             NOT NULL,
    created_at      timestamptz      NOT NULL,
    updated_at      timestamptz      NOT NULL,
    started_at      timestamptz,
    finished_at     timestamptz,
    error_code      text,
    -- For operators only. The API does not return it.
    error_detail    text,
    midi_size       bigint,
    midi_sha256     text,
    wav_size        bigint,
    wav_sha256      text,
    CHECK ((state = 'FAILED') = (error_code IS NOT NULL)),
    CHECK ((state = 'COMPLETED') = (midi_sha256 IS NOT NULL AND wav_sha256 IS NOT NULL)),
    CHECK ((state IN ('COMPLETED', 'FAILED')) = (finished_at IS NOT NULL))
);

CREATE INDEX job_newest ON job (created_at DESC, id DESC);
CREATE INDEX job_active ON job (updated_at) WHERE state IN ('QUEUED', 'GENERATING', 'RENDERING');

CREATE TABLE outbox (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    message_id uuid        NOT NULL UNIQUE,
    job_id     uuid        NOT NULL,
    type       text        NOT NULL,
    body       text        NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    sent_at    timestamptz
);

CREATE INDEX outbox_unsent ON outbox (id) WHERE sent_at IS NULL;

-- One row per worker event that was handled. A second event with the same id is a duplicate.
CREATE TABLE inbox (
    message_id  uuid PRIMARY KEY,
    type        text        NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE dead_letter (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    received_at timestamptz NOT NULL DEFAULT now(),
    queue       text        NOT NULL,
    reason      text        NOT NULL,
    job_id      uuid,
    -- Bytes, because the message may not be valid text.
    body        bytea       NOT NULL
);
