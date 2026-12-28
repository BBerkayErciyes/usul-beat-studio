# 0017: A style is a versioned data file

Status: accepted, 2026-12-28

## Context

There are two styles at the start and there should be more without new code.

## Decision

- A style is `styles/<id>.yaml` with a JSON Schema: tempo, keys, progressions, drum cells, rolls, 808 rules, layers,
  patches, sections, arrangements and mix.
- The backend, the worker and the demo build read the same files.
- A released id never changes its output, as for kits ([0011](0011-kits-and-mix-presets.md)). Until the sound is
  approved, ids end in `-draft` and may change.
- Patches and sounds are referenced by id and follow the same rule.

## Trade-offs

- A new style needs no code only within the generators, instruments and effects that exist.
- Much musical judgement lives in numbers in a file. A schema can check the form, not whether it sounds good.
- Old style files stay as long as stored beats name them.
