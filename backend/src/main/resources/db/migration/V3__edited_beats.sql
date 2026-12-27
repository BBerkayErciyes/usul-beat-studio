-- The beat that was edited. Null for a generated beat.
ALTER TABLE job ADD COLUMN parent_id uuid REFERENCES job (id);

-- What a person saved: events and mix, as in beat.render.requested.v1. In its own table, because a list of
-- jobs does not need it.
CREATE TABLE job_edit (
    job_id  uuid PRIMARY KEY REFERENCES job (id),
    content jsonb NOT NULL
);
