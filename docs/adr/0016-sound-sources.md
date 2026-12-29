# 0016: CC0 samples and own synthesis

Status: accepted, 2026-12-28. Extends [0006](0006-data-licensing-policy.md).

## Context

Rap beats need drum sounds that are hard to synthesize, and bass, pads and effects that must follow key and tempo.
Whatever is in a beat ends up in songs that others release.

## Decision

- Drum sounds and single instrument notes come from CC0 files. 808, pads, leads, textures and transitions are
  synthesized by this project.
- No sound in an exported beat asks the user for attribution. No royalty-free pack that forbids redistribution is
  committed.
- Each file has a manifest entry with source commit and checksum. For Freesound files the page of the file is read too.
- Exception, accepted on 2026-12-29: the Versilian Community Sample Library has no page per file. The library is
  published as a whole under CC0, and that statement is enough for its files. No other source has this exception.
- The limit of audio in git grows from 2 MB to 8 MB. The other conditions of the exception in 0006 stay.
- Changed on 2026-12-29 with [phase 6](../design/phase-6-variety-and-styles.md): the limit is 18 MB, for recorded
  instruments of the same library, one note every few half steps, in mono.
- No vocal chops.
- No paid sounds for now. The question is asked again after phase 1.

## Trade-offs

- A small choice of drum sounds, and quality below what producers buy.
- "CC0" is the word of an uploader. It does not prove that a sound was theirs to give away.
- Changing this later (bought or commissioned sounds) may keep them out of the public repository and the demo.
