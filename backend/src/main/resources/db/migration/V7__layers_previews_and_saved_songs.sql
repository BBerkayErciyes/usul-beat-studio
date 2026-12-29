-- Only the layers that are not on auto, as JSON.
ALTER TABLE job ADD COLUMN layers text NOT NULL DEFAULT '{}';

-- Stems are made when somebody asks for them. NULL: nobody has.
ALTER TABLE job ADD COLUMN stems_state text CHECK (stems_state IN ('MAKING', 'READY', 'FAILED'));
UPDATE job SET stems_state = 'READY' WHERE stems_sha256 IS NOT NULL;
ALTER TABLE job DROP CONSTRAINT job_stems;
ALTER TABLE job ADD CONSTRAINT job_stems
    CHECK ((stems_state IS NOT NULL AND stems_state = 'READY') = (stems_sha256 IS NOT NULL));

-- The files of a new song are temporary: they go when the next song is ready. Songs from before there was a
-- save button keep theirs.
ALTER TABLE job ADD COLUMN files_state text NOT NULL DEFAULT 'KEPT'
    CHECK (files_state IN ('KEPT', 'TEMPORARY', 'EXPIRED', 'DELETED'));
CREATE INDEX job_files_expired ON job (id) WHERE files_state = 'EXPIRED';
CREATE INDEX job_files_temporary ON job (created_at) WHERE files_state = 'TEMPORARY';
