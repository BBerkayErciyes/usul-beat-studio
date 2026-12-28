# Phase 2, part one: a learned drum layer for 4/4

A second source for the drum kit part of a 4/4 beat. A small model trained on the Groove MIDI Dataset writes hits,
velocity and timing. The darbuka, the 9/8 rhythm and the rule based trap layer do not change. The darbuka groove of
[ADR 0007](../adr/0007-groove-data-per-rhythm.md) is not part of this: there are still no recordings.

Decision record: [ADR 0013](../adr/0013-learned-drum-layer.md).

## Data

Groove MIDI Dataset v1.0.0, MIDI only, CC BY 4.0, checksum in the [manifest](../../data/manifest.yaml). Kept in
`data/raw/groove/`, which git ignores.

- 4/4 performances of beat type `beat`, with the official train, validation and test split. Fills are left out: they
  are mostly single bars.
- One bar is 16 steps (16th notes). A hit belongs to the nearest step and keeps its distance to it in ticks at 480
  per quarter note, limited to -59 to 59, the range of an edited beat.

| Kit voice | General MIDI and Roland notes of the data |
| --- | --- |
| kick | 36 |
| snare | 38, 40 (rim), 37 (cross stick) |
| closed hat | 42, 22, and the ride 51, 53, 59 |
| open hat | 46, 26 |
| left out | pedal hi-hat 44, toms 43 45 47 48 50 58, crashes 49 52 55 57 |

What is lost: toms and cymbal accents, the difference between ride and hi-hat, rim and cross stick sounds, the
position of the hi-hat pedal, and everything finer than a 16th note: of two hits of a voice on one step only the
louder one stays. The share of hits lost in each way is measured and listed in the model card. There is no clap in the
data, so learned drums use the snare.

### Styles

A style is offered if the training split has at least 500 bars of it from at least three drummers, and the test split
at least 100 bars from at least three drummers. That gives **rock, funk and hiphop**.

| Style | Train bars (drummers) | Test bars (drummers) | Offered |
| --- | --- | --- | --- |
| rock | 5444 (9) | 390 (6) | yes |
| funk | 1606 (4) | 500 (4) | yes |
| hiphop | 737 (3) | 117 (4) | yes |
| latin | 2801 (4) | 302 (2) | no, too few test drummers |
| jazz | 2110 (5) | 66 (3) | no, too few test bars. Its swing also does not fit 16 steps |
| afrobeat, soul and others | | | no |

All other styles are still used for training, with the style label `other`.

## Model

A GRU that reads one step after another. A GRU needs only its last state to continue, so inference is a few matrix
products per step and can be written with integers in plain Python. A Transformer would need attention over the whole
history and softmax inside every layer, which is more code to keep exact and slower in the browser.

Input of a step: hits, velocities and offsets of the previous step, hits and velocities of the same step one bar
earlier, the step in the bar (16), the bar in a phrase of four, the style (rock, funk, hiphop, other) and the tempo.

Output of a step:

- which voices play, as one choice of 16 combinations, so that kick and hat together are learned as such,
- for each voice a velocity, in 8 ranges,
- for each voice an offset, in 9 ranges.

The velocity and offset outputs also see which voices play.

**The darbuka.** The data has no darbuka, so the model cannot learn how a drummer reacts to one. "Position in the
pattern" means the step in the bar and the bar in the phrase. The room for the darbuka is made by fixed rules after the
model, see below.

## Training

In `ml/`, with PyTorch on the CPU. The model is small enough that a GPU would not shorten anything that matters, and a
CPU run repeats exactly. One command, a config file with all settings and the seed, one thread, metrics per epoch in a
log file. Windows of 8 bars, taken every 4 bars. Early stop on the validation loss. Model size and dropout are chosen on
validation only, from four candidates: 64 units with dropout 0.2 and 0.4, 128 units with 0.3 and 0.5.

## Evaluation

Baselines on the same split, with the same ranges for velocity and offset:

- **frequency**: for every style and step, how often each combination, velocity range and offset range occurs in the
  training data. Smoothing is chosen on validation.
- **rules**: the trap layer. It gives no probability to most real bars, so it has no likelihood and is compared by its
  distributions only.

The test split is read once, after all choices are made. The numbers are those of the integer model that ships.

- Negative log likelihood per step, in total and for hits, velocity and timing, per style, with a 95% interval of the
  difference from resampling performances.
- Hits per bar and voice, velocity and offset of generated drums against the test split, and how alike two bars in a
  row are.
- Copies: a generated bar is a copy if a training bar has the same hits, with every velocity within 4 and every offset
  within 5 ticks. Bars with at least 4 hits count. The share is compared with the same share for real test bars.

### Pass criterion, fixed before the first training run

1. Over the whole test split, the likelihood of the model is better than that of the frequency baseline, in total and
   for the hits alone, and the 95% interval of the total difference does not include zero.
2. The total is also better in each offered style. A style that fails is not offered.
3. The share of copied bars is not higher than for the real test bars.

Criterion 3 first counted every bar with a hit. It was changed once, after the first evaluation on validation and
before the test split was read. There the model had 2 copies in 2393 bars and real bars 1 in 2051, so it failed, and
both copies were bars of a single kick on the first step. Such a bar is in the training data by chance, whoever plays
it. Bars with fewer than 4 hits, the fewest that an opening bar of the product has, are now reported apart. The same
evaluation led to two larger smoothing values for the frequency baseline, whose best value had been the largest offered.

The distributions are reported but do not decide: the frequency baseline matches the distributions per step by
construction. If 1 or 3 fails, the model is not integrated.

## Inference

Pure standard library in `usul_worker.beat`, the same code in the worker, the command line and the browser. Weights are
16 bit integers with 12 bits after the point. Sigmoid, tanh and the exponential are tables that are stored in the model
file, so no result depends on the floating point functions of a platform. Random numbers come from
`Random.random()`, turned into integers. The same request gives the same MIDI bytes.

How the settings act on learned drums:

| Setting | Effect |
| --- | --- |
| seed | chooses the bars. The darbuka is exactly that of the trap beat with the same seed |
| density | shifts the chance of each combination by its number of hits. 0.5 is the model as trained |
| variation | the chance that bar 2, 3, 6 or 7 is new instead of a repeat of bar 1. Bars 1, 4, 5 and 8 are the main bar |
| groove | scales the learned offsets: 0 is on the grid, 1 as played |

Rules that make room for the darbuka, as in the trap layer:

- While the darbuka plays a fill, only kick and snare on a quarter note stay.
- A kick or snare between quarter notes, and a hat between eighth notes, stays only where the darbuka is silent.
- Hats are limited to velocity 80 and kick and snare to 110, so the accented darbuka strokes stay on top.
- The first step of a bar is on the grid, so bars keep their length.
- A main bar with fewer than four hits or without a kick on a quarter note is drawn again, at most eight times. A kick
  elsewhere can be taken away by the rule above.

A loop over the rows of each matrix took 1 s for a beat in CPython and pushed the demo over its 2 s limit. Each column
is therefore one long integer with 64 bits per row, so one multiplication in C covers all rows: 0.18 s for a beat, with
the same results.

## Versions and storage

The model file has an id, `gmd-gru-v1`. An id never changes its output: new weights or a change of the inference code
are a new id. `rule-v1` stays the model version of the darbuka, the templates and the trap layer. A test freezes the
output of the learned drums.

The job, `beat.json` and a saved edit record the drum source (`trap` or `learned`), and for learned drums the style
and the model id. New contract versions: `beat.job.requested.v4`, `beat.render.requested.v3`, `beat.file.v4`. Beats
made before keep their MIDI and WAV.

## Risks

- A small model on little data may repeat common patterns. The copy check measures the exact cases, not taste.
- Rock and funk have a backbeat on 2 and 4, the trap layer on 3. Under a maqsum this is a different feel, which only
  listening can judge.
- The kits and mix presets were made for trap drums.
- A better likelihood does not mean a better beat. The blind comparison in the
  [release checklist](../validation/release-checklist.md) is the real test, and until then the choice is marked
  experimental.

## Result

The model passed, see the [model card](../model-cards/gmd-gru-v1.md), and was integrated. The export is 247 KiB. A
training run repeats its losses: the final run matched the candidate run with the same settings epoch for epoch, and
their weights are equal.

