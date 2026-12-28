# 0013: A learned drum layer for 4/4

Status: accepted, 2026-12-28. Extends [0003](0003-two-stage-generation.md) and [0007](0007-groove-data-per-rhythm.md).

## Context

ADR 0007 allows the Groove MIDI Dataset for the trap drums of the 4/4 rhythm. ADR 0003 lets a model change timing and
velocity only, so that it cannot break the meter. Phase 2 cannot reach the darbuka without recordings, but the data
can teach a drum kit part: rock, funk and hip-hop drumming, which is not the trap pattern of the rules.

## Decision

- A 4/4 beat can take its drum kit part from a model trained on this dataset, as a second choice next to the trap
  rules. This is wider than ADR 0007: the model writes the notes of the drum kit, in the styles of the data.
- The model writes on a fixed grid of 16 steps per bar, so it cannot change the meter. It never touches the darbuka.
  ADR 0003 still holds for groove models, which move and weigh notes and nothing else.
- Everything else of ADR 0007 stays: nothing learned from this data is applied to the darbuka or to 9/8.
- The model is integrated only if it passes the criterion of the
  [design note](../design/phase-2-learned-drums.md#evaluation), and it is marked experimental until people have
  compared it by ear.
- The weights are in git, in `models/`, below 5 MB, with a model card. Attribution under CC BY 4.0 is shown where the
  choice is made and in the notices.

## Trade-offs

- Drums with variety that no rule describes, at the cost of a result that only the seed explains.
- The data is drum kit playing by ten drummers, recorded for one project. Its styles are what they call them.
- A second inference path to keep identical in two Python versions.
