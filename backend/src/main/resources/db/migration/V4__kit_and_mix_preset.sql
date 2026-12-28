-- Ids from sound/catalog.yaml. Every beat before this change was made with synth-basic and without a preset.
ALTER TABLE job ADD COLUMN kit text NOT NULL DEFAULT 'synth-basic';
ALTER TABLE job ALTER COLUMN kit DROP DEFAULT;
ALTER TABLE job ADD COLUMN mix_preset text;
