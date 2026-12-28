# Roadmap

One exit criterion per phase. A phase is done when its criterion is met, not when its code is written.

The table is in working order. Phase 3 runs before phase 2: phase 2 waits for darbuka recordings, and the API
and queue do not depend on the final pattern. The numbers stay, because other documents use them.

The musician review is postponed, not dropped. It is required before any commercial use. Until then phase 1 stays
open, the templates keep `verified_by_musician: false`, the API shows this flag, and no pattern is presented as
authentic or verified.

| Phase | Content | Exit criterion |
| --- | --- | --- |
| 0 Validation | Foundation, and the [listening test](validation/suno-listening-test.md) of an existing service | All 10 beats are scored and the main selling point is chosen by the decision rule |
| 1 Rule based baseline | Usul templates for both rhythms, checked by a musician. Pattern generator, sampler, MIDI and WAV from the command line | 100 of 100 seeds per rhythm give 8 bars with the correct meter and grouping in an automated check, using only templates with `verified_by_musician: true` |
| 3 API and queue | Job API, outbox, RabbitMQ, worker, SSE, dead letter queue | 100 jobs finish with no lost job and no duplicate artifact while the worker is killed and restarted during the run |
| 2 Groove model | Darbuka recordings for both rhythms, data preparation, training, evaluation against phase 1. Data per rhythm: [ADR 0007](adr/0007-groove-data-per-rhythm.md) | The groove model beats the baseline in a blind listening test, scored separately for 9/8 and 4/4. **Otherwise stop and fix the data for that rhythm** |
| 4a Web studio | One page: start a job, follow it, play the loop, see the rhythm, export. [Design](design/phase-4a-web.md) | The Playwright tests pass against the real stack: a 9/8 beat is made, played and exported, and every failure has a message and a next step |
| 4b Pattern editing | Edit strokes in the grid, render the edited pattern. Playing from the keyboard, volume and tuning. [Design](design/phase-4b-editing.md) | 5 of 5 test users create, edit and export a beat without help |
| 4c Showcase | A static demo that generates beats in the browser, a README for visitors, checks before going public. [Design](design/showcase-demo.md) | The demo gives the same MIDI bytes as the worker in CI, and every point of the [release checklist](validation/release-checklist.md) has an answer |
| 5 ACE-Step experiment | ACE-Step behind the audio interface, off by default | A written keep or drop decision, based on a blind comparison with the sampler and measured render time |
| 6 Commercial decision | Interviews and hands-on tests with beat makers | Of 10 beat makers, at least 5 would use it and at least 3 would pay. A musician has approved every template in use |

Phase 4 was split on 2026-12-27. Playing and seeing a beat needs no change to the generator. Editing does: the
page must know the grid position and role of every stroke, and the worker must render a pattern it did not make.
The user test belongs to 4b, because it includes editing.

Phase 3 met its criterion on 2026-12-27, see
[the results](design/phase-3-jobs.md#results-of-the-failure-cases). Phase 4a met its criterion on 2026-12-28 with
`e2e/run.py studio`. Phase 4b is built and merged, but its criterion is the test with 5 users, which has not
happened yet. The demo of phase 4c is built. All tests that need a person are in the release checklist, and nothing is public
before they are done.

Phase 2 is open. One part of it was built on 2026-12-28: a learned drum kit for 4/4, trained on the Groove MIDI Dataset,
offered as an experimental choice ([model card](model-cards/gmd-gru-v1.md)). It passed an offline criterion against a
frequency baseline. It does not meet the exit criterion of phase 2, which is a blind listening test of a groove model
for the darbuka.

## Known risks

- **Phase 2, data.** The Groove MIDI Dataset covers only the trap drums. Darbuka groove needs our own
  recordings, so training for it cannot start before a player is found. See
  [the recording guide](data/darbuka-recording-guide.md).
- **Phase 1, templates.** The generator works, but the exit criterion needs a musician who checks the
  patterns. The sources disagree about the 9/8 roman pattern, see
  [the design note](design/phase-1-generator.md#pattern-sources). A player can compare the candidates blind,
  see [the files for a player](design/phase-1-generator.md#files-for-a-darbuka-player). If the answer changes a
  template, the generator version changes too.
- **Phase 1, samples.** The darbuka comes from [two recordings under CC0](design/recorded-kits.md). Neither has a ka, so a
  darker tek stands in for it, and no musician has checked the strokes. The trap drums are synthesized.
- **Phase 5, licenses.** Check the ACE-Step code and weight licenses against
  [ADR 0006](adr/0006-data-licensing-policy.md) before the experiment.
