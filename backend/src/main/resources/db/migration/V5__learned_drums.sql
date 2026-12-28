-- Set for a 4/4 beat whose drum kit a model wrote. Without them the kit comes from the trap rules, and a rhythm
-- without a drum kit has none.
ALTER TABLE job ADD COLUMN drum_style text;
ALTER TABLE job ADD COLUMN drum_model text;
ALTER TABLE job ADD CONSTRAINT job_drums CHECK ((drum_style IS NULL) = (drum_model IS NULL));
