# Roadmap

One exit criterion per phase. A phase is done when its criterion is met, not when its code is written.

| Phase | Content | Exit criterion |
| --- | --- | --- |
| 0 Validation | Foundation, and the [listening test](validation/suno-listening-test.md) of an existing service | All 10 beats are scored and the main selling point is chosen by the decision rule |
| 1 Rule based baseline | Usul templates for both rhythms, checked by a musician. Pattern generator, sampler, MIDI and WAV from the command line | 100 of 100 seeds per rhythm give 8 bars with the correct meter and grouping in an automated check, using only templates with `verified_by_musician: true` |
| 2 Groove model | Data preparation, training, evaluation against phase 1 | The groove model beats the baseline in a blind listening test. **Otherwise stop and fix the data** |
| 3 API and queue | Job API, outbox, RabbitMQ, worker, SSE, dead letter queue | 100 jobs finish with no lost job and no duplicate artifact while the worker is killed and restarted during the run |
| 4 Web UI | Start a job, see progress, play, edit the pattern, export | 5 of 5 test users create, edit and export a beat without help |
| 5 ACE-Step experiment | ACE-Step behind the audio interface, off by default | A written keep or drop decision, based on a blind comparison with the sampler and measured render time |
| 6 Commercial decision | Interviews and hands-on tests with beat makers | Of 10 beat makers, at least 5 would use it and at least 3 would pay |

## Known risks

- **Phase 2, data.** The Groove MIDI Dataset has 1150 performances: 1138 in 4/4, none in 9/8. It was played on
  an electronic drum kit, not on a darbuka. It may help the 4/4 rhythm and may not help 9/8 at all. The blind
  test should therefore score both rhythms separately, and recordings by darbuka players should be planned
  before training starts.
- **Phase 1, templates.** Work stops without a musician who can check the patterns.
- **Phase 1, samples.** Darbuka samples need a license that allows use inside a commercial product.
- **Phase 5, licenses.** Check the ACE-Step code and weight licenses against
  [ADR 0006](adr/0006-data-licensing-policy.md) before the experiment.
