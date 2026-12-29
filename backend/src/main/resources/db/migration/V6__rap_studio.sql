-- A job is a song of a style now. Beats of the earlier usul studio keep their row: they have a usul and no style.
ALTER TABLE job ALTER COLUMN usul_id DROP NOT NULL;
-- Without a chosen tempo, it is known when the song is completed.
ALTER TABLE job ALTER COLUMN tempo_bpm DROP NOT NULL;
ALTER TABLE job ALTER COLUMN tempo_unit DROP NOT NULL;
ALTER TABLE job ALTER COLUMN density DROP NOT NULL;
ALTER TABLE job ALTER COLUMN variation DROP NOT NULL;
ALTER TABLE job ALTER COLUMN groove DROP NOT NULL;
ALTER TABLE job ALTER COLUMN kit DROP NOT NULL;

ALTER TABLE job ADD COLUMN style_id text;
ALTER TABLE job ADD COLUMN song_key text;
ALTER TABLE job ADD COLUMN song_length text;
ALTER TABLE job ADD COLUMN loop_size bigint;
ALTER TABLE job ADD COLUMN loop_sha256 text;
ALTER TABLE job ADD COLUMN stems_size bigint;
ALTER TABLE job ADD COLUMN stems_sha256 text;

ALTER TABLE job ADD CONSTRAINT job_kind CHECK ((usul_id IS NULL) <> (style_id IS NULL));
ALTER TABLE job ADD CONSTRAINT job_song CHECK ((style_id IS NULL) = (song_length IS NULL));
ALTER TABLE job ADD CONSTRAINT job_stems
    CHECK ((state = 'COMPLETED' AND style_id IS NOT NULL) = (stems_sha256 IS NOT NULL));
