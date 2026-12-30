-- What a listener thinks of a song, with its recipe. A copy without a foreign key: it outlives the job.
CREATE TABLE rating (
    job_id        uuid PRIMARY KEY,
    liked         boolean     NOT NULL,
    rated_at      timestamptz NOT NULL,
    style_id      text        NOT NULL,
    tempo_bpm     integer     NOT NULL,
    song_key      text        NOT NULL,
    song_length   text        NOT NULL,
    seed          bigint      NOT NULL,
    layers        text        NOT NULL,
    model_version text        NOT NULL
);
