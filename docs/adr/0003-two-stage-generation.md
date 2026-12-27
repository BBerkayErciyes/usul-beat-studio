# 0003: Two stage generation

Status: accepted, 2026-12-27

## Context

The meter must be correct in every bar. For 9/8 grouped 2+2+2+3, a model that generates everything at once
can drift to other groupings, and training data for this meter is scarce. The output must also be editable.

## Decision

1. A rule based stage takes the usul template and a seed and produces a pattern on the grid. It guarantees
   the meter.
2. A groove model adds microtiming and velocity. It does not add, remove or reorder notes.

The result is MIDI. A sampler renders it to WAV. Audio rendering sits behind an interface, so an audio model
such as ACE-Step can be tried later without becoming a dependency.

## Trade-offs

- The meter is correct by construction and can be tested without listening.
- Users get MIDI they can edit, not only audio.
- Stage 1 works without any training, so there is a baseline to compare the model with.
- Variety is limited to what templates and rules allow.
- Templates need checking by musicians. This is manual work.
- WAV quality depends on the samples, which need a license that allows this use.
- The Groove MIDI Dataset has no 9/8 performance (1138 of 1150 are 4/4) and no darbuka. Whether groove
  learned from it helps a 9/8 darbuka pattern is unknown. Roadmap phase 2 tests this.
