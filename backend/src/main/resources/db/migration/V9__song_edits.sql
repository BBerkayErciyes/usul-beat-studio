-- The notes of a song that a person has edited, as in beat.render.requested.v4. job.parent_id names the song that
-- was opened. Text and not jsonb, which sorts the names of the tracks: their order is the order in which they are
-- added up, and so decides the last bit of the sound.
CREATE TABLE song_edit (
    job_id uuid PRIMARY KEY REFERENCES job (id),
    song   text NOT NULL
);
