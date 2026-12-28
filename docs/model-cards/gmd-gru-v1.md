# Model card: gmd-gru-v1

A small model that writes the drum kit part of a 4/4 beat: kick, snare, closed and open hi-hat, with the strength and
timing of each stroke. It does not write the darbuka, the 9/8 rhythm or anything else. Nobody has compared its output
with the other drum layers by ear yet, see the [release checklist](../validation/release-checklist.md).

| | |
| --- | --- |
| File | [`models/gmd-gru-v1.json`](../../models/gmd-gru-v1.json), 247 KiB, integers only |
| Architecture | One GRU layer of 128 units over 16th steps. Each step: which voices play, then velocity and timing per voice |
| Input | The step before, the step one bar ago, the place in the bar and in the phrase of 4 bars, style and tempo |
| Styles offered | rock, funk, hiphop |
| Training | PyTorch 2.16.0 on a CPU, seed 1, [config](../../ml/configs/gmd-gru-v1.yaml). Best epoch 19, about 12 minutes |
| Code | [`ml/`](../../ml) trains, [`learned.py`](../../worker/src/usul_worker/beat/learned.py) runs it |

## Data

[Groove MIDI Dataset](https://magenta.tensorflow.org/datasets/groove) 1.0.0, MIDI only, by Google LLC,
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Jon Gillick, Adam Roberts, Jesse Engel, Douglas Eck and
David Bamman, "Learning to Groove with Inverse Sequence Transformations", ICML 2019. Checksum:
[data manifest](../../data/manifest.yaml).

Used: the 4/4 beats, 490 performances, with the official split.

| Style | Train bars | Validation bars | Test bars |
| --- | --- | --- | --- |
| rock | 5441 | 659 | 390 |
| funk | 1608 | 362 | 501 |
| hiphop | 738 | 15 | 117 |
| all other styles, trained as one | 8801 | 1021 | 1116 |

Changes to the data: 16 steps per bar, velocity in 8 ranges and timing in 9, four voices. Of 421,179 hits these are
lost: toms 28,463, pedal hi-hat 49,812, crash cymbals 5,657, a second hit of one voice on a step 23,764, hits after
the last full bar 192. Ride cymbals count as closed hi-hat.

## Results on the test split

Read once, after all choices. Negative log likelihood per step, lower is better. The frequency baseline knows how often
each thing happens per style and step.

| | Model | Frequency baseline | Difference, 95% interval |
| --- | --- | --- | --- |
| all | 4.08 | 5.71 | -1.63 (-1.85 to -1.42) |
| hits only | 1.04 | 1.79 | |
| rock, 21 performances | 3.75 | 4.94 | -1.20 (-1.64 to -0.73) |
| funk, 16 performances | 3.98 | 5.54 | -1.56 (-1.82 to -1.24) |
| hiphop, 7 performances | 4.81 | 6.79 | -1.98 (-2.46 to -1.46) |

The trap rules give most real bars no probability, so they have no likelihood. Generated bars without the product
rules, against the test bars:

| Style | | Hits per bar: kick, snare, closed, open | Similarity of two bars in a row | Distance of hit positions |
| --- | --- | --- | --- | --- |
| rock | real | 3.4, 3.6, 6.2, 0.5 | 0.48 | |
| | model | 3.3, 3.6, 5.2, 0.6 | 0.50 | 0.061 |
| | frequency | 3.5, 4.0, 5.2, 0.8 | 0.21 | 0.060 |
| | rules | 1.9, 1.0, 7.5, 0.1 | 0.78 | 0.169 |
| funk | real | 4.0, 5.0, 5.9, 0.9 | 0.59 | |
| | model | 3.4, 5.4, 5.9, 0.9 | 0.46 | 0.043 |
| | frequency | 4.1, 5.8, 6.9, 0.8 | 0.30 | 0.049 |
| hiphop | real | 6.0, 2.6, 11.7, 0.3 | 0.56 | |
| | model | 4.8, 3.5, 7.8, 1.9 | 0.53 | 0.144 |
| | frequency | 4.2, 4.3, 6.2, 1.3 | 0.25 | 0.189 |

The hit positions of the frequency baseline are close to the data by construction. Numbers for velocity and timing are
in [the results file](../../ml/results/gmd-gru-v1-test.json).

**Copies.** A generated bar is a copy if a training bar has the same hits, with every velocity within 4 and every
offset within 5 ticks. Of 2334 generated bars with at least 4 hits, 0 are copies; of 2102 such test bars, 0 are. No
sequence of 4 bars has the hits of one in training. Counting bars with fewer hits too: model 0, test bars 1.

## Limits

- **Hip-hop rests on little data:** 738 training bars, one validation performance. It plays far more open hi-hat than
  the data (1.9 against 0.3 a bar) and too little closed hi-hat.
- In funk and hip-hop it plays a few ticks earlier than the drummers. In rock its open hi-hat is softer (77 against 104).
- It was trained on drum kit performances without a darbuka. Which drum hits survive next to the darbuka is decided by
  written rules, not by the model.
- The dataset has no Turkish or Anatolian music in a sense that matters here, and the model knows nothing about it.
- A likelihood is not a listening test. It says the model predicts these drummers better, not that it sounds better.
