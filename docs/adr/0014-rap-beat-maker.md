# 0014: The product becomes a rap beat maker

Status: accepted, 2026-12-28

## Context

The studio generates 8 bars of percussion, with darbuka rhythms at the centre. The new goal is full rap beats with
drums, 808, chords, melodies and arrangement, in chosen styles.

## Decision

- The main product is a rap beat maker. Darbuka is an optional 4/4 layer, off by default.
- The platform stays. Music model, generator and sound engine are new.
- The current studio stays working until the new one replaces it, and is tagged before its path is removed. 9/8 and the
  learned drums are not carried over. Details: [design](../design/rap-beat-maker.md#1-what-is-kept-changed-and-removed).
- If the sound test of phase 1 fails, nothing of the current product has been removed.

## Trade-offs

- A much larger product: pitch, harmony, arrangement and mixing, where quality is judged against commercial music.
- The distinctive part of the old product, odd meters with checked sources, is given up.
- Stored beats of the old product stay playable but lose editing.
- [0007](0007-groove-data-per-rhythm.md) and [0013](0013-learned-drum-layer.md) no longer describe the product once
  its usul path is gone.
