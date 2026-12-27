# 0007: Groove data per rhythm

Status: accepted, 2026-12-27

## Context

The Groove MIDI Dataset is the only groove data in the manifest. Of its 1150 performances, 1138 are in 4/4 and
none is in 9/8. All were played on an electronic drum kit, none on a darbuka. Timing learned from it says
nothing about how a darbuka player moves the last group of a 9/8 bar.

We know of no other darbuka data that the policy in [ADR 0006](0006-data-licensing-policy.md) allows.

## Decision

- The Groove MIDI Dataset is used only for the trap drums of the 4/4 rhythm.
- Groove for the darbuka, in 9/8 and in 4/4, is learned only from our own recordings, made with a written
  permission from the player. The [recording guide](../data/darbuka-recording-guide.md) describes them.
- Blind listening tests score 9/8 and 4/4 separately. A good result for one does not count for the other.
- Until the recordings exist, the darbuka uses the `rule-based` groove model.

## Trade-offs

- The model never presents drum kit timing as darbuka timing.
- Phase 2 depends on finding players. Trap groove can start earlier, darbuka groove cannot.
- A few recordings by one or two players teach their personal style, not the style of a whole tradition.
- One rhythm can pass phase 2 while the other keeps the rule based groove. The pipeline allows this, because
  the groove model is chosen per beat.
