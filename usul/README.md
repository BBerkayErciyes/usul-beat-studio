# Usul templates

A template describes one bar: meter, beat grouping, grid and strokes. It guarantees the meter. The pattern
generator works on top of it.

- `schema/usul-template.v1.schema.json` defines the format
- `templates/<id>.yaml` holds the templates. The file name is the `usulId` used in messages

The only file so far, `example-9-8-2223.yaml`, shows the format. It is not a playable or traditional pattern.

Checks that JSON Schema cannot express, enforced by `worker/src/usul_worker/usul_template.py`:

- the sum of `grouping` equals the meter numerator
- `steps` is a multiple of the meter numerator
- every stroke step is lower than `steps`, and no two entries have the same step and stroke

## Adding a real template

1. State a real `source`: a publication, or a musician who agreed to be named.
2. Keep `verified_by_musician: false` until a musician who plays the style has checked it.
3. Do not call a template with `verified_by_musician: false` authentic or traditional, in the UI or in docs.

## Changing a template

A job stores its seed and model version, not the template text. A template that a release has used is
therefore not edited in place: add a new file with a new id, or raise the model version.
