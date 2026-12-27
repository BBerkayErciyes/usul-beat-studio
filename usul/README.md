# Usul templates

A template describes one bar: meter, beat grouping, grid and strokes. It guarantees the meter. The pattern
generator works on top of it.

- `schema/usul-template.v2.schema.json` defines the format that the generator plays: anchor strokes, optional
  strokes, tempo range with its unit, fill zones and sources
- `schema/usul-template.v1.schema.json` is the older format. It only describes a bar and cannot be played
- `templates/<id>.yaml` holds the templates. The file name is the `usulId` used in messages

| Template | Content | Checked by a musician |
| --- | --- | --- |
| `roman-9-8-2223` | 9/8 roman, 2+2+2+3. The sources disagree on two strokes | no |
| `darbuka-4-4-maqsum` | 4/4 maqsum, also called düyek | no |
| `example-9-8-2223` | Example of format 1. Not a playable or traditional pattern | no |

The sources are compared in [the design note](../docs/design/phase-1-generator.md#pattern-sources).

Checks that JSON Schema cannot express, enforced by `worker/src/usul_worker/usul_template.py`:

- the sum of `grouping` equals the meter numerator
- `steps` is a multiple of the meter numerator
- every stroke step is lower than `steps`, and no two entries have the same step and stroke

For format 2 also:

- a step has one stroke at most, and every beat group starts with an anchor
- a step is an even number of ticks at 480 ticks per quarter note
- the big fill has enough free steps to be bigger than the short one

## Adding a real template

1. State real `sources`: at least two independent publications, or a musician who agreed to be named. If they
   disagree, say how in `note`. If there is no source, use accents on group starts only and call the template
   a metrical skeleton.
2. Keep `verified_by_musician: false` until a musician who plays the style has checked it.
3. Do not call a template with `verified_by_musician: false` authentic or traditional, in the UI or in docs.

## Changing a template

A job stores its seed and model version, not the template text. A template that a release has used is
therefore not edited in place: add a new file with a new id, or raise `version` and the model version.
