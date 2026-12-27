# Phase 1: rule based generator

Scope: a pure Python core in `worker/` and a thin command line. No queue, storage, backend or training.

```mermaid
flowchart LR
  T[usul template] --> P[pattern generator] --> G[groove model] --> B[Beat]
  B --> M[MIDI writer] --> MID[beat.mid]
  B --> S[sampler + kit] --> W[beat.wav]
  B --> J[metadata] --> JS[beat.json]
```

## Modules

| Module | Content | I/O |
| --- | --- | --- |
| `usul_worker.beat` | Events, parameters, pattern generator, trap layer, groove models | none, standard library only |
| `usul_worker.usul_template` | Reads and validates template files, builds the domain object | reads files |
| `usul_worker.midi`, `wav` | `Beat` or samples to bytes, and back | none |
| `usul_worker.sampler` | `Beat` and `Kit` to stereo samples. One implementation of `BeatRenderer` | none |
| `usul_worker.kit`, `synth_kit` | Loads a kit directory. Builds the synthesized kit | files |
| `usul_worker.export`, `listening_set`, `cli` | Writes artifacts, command line | files |

A test checks that `usul_worker.beat` imports nothing but the standard library.

## Time

- PPQ is 480. Every event has an integer `grid_tick` and an integer `offset`. It sounds at the sum of both.
  The groove model writes only `offset` and `velocity`, so a later editor can still show the grid.
- A tempo is a number and a unit, `quarter` or `eighth`. There is no default unit. 9/8 at 120 quarters per
  minute lasts 2.25 s per bar. At 120 eighths per minute it lasts 4.5 s.
- MIDI stores whole microseconds per quarter note. The WAV length is computed from the same number, so both
  files have the same length.
- The contract field `bpm` counts quarter notes. A tempo in eighths is converted at the edge.

## Templates

The format needs fields that `usul-template.v1` does not have, and v1 rejects unknown fields. The new format
is `usul-template.v2`. v1 stays as it is, and the generator refuses v1 templates with a clear error.

New in v2: `format_version`, `version`, `tempo` with a unit, `anchors`, `optional` with a density threshold,
`fills` and a list of `sources`. Every group start must have an anchor. This keeps the grouping audible in
every bar, fills included.

### Pattern sources

Counts are eighth notes. `D` is dum, `T` is tek, lower case is a light filler, `.` is silence.

**9/8 roman.** The sources disagree.

| Source | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [Darbukastan Hafla Songbook](https://darbukastan.com/wp-content/uploads/2025/03/DID-Hafla-Songbook-spring-2025-small.pdf), p. 23, "Gypsy 9" | D | . | D | tk | T | tk | T | T | tk |
| [Baba Yaga Music](https://www.babayagamusic.com/Music/oriental-dance-rhythm-diagrams-and-descriptions.htm), "Romany 9", third diagram | D | . | D | . | tk | tk | t | t | . |
| [Aydın 2016](https://www.j-humansciences.com/index.php/IJHS/article/download/3785/1788/12460), p. 2274, table 4 | D | . | T | T | D | . | T | T | . |
| [Ritmik](https://ritmik.net/tr/blog/roman-havasi-9-8) | D | T | D | T | D | . | T | T | . |

- All four have strokes on 1, 3, 5, 7 and 8, with a dum on 1 and teks on 7 and 8. These are our anchors.
- They differ on 3 and 5. We use dum on 3 and tek on 5, as in the first two, which are darbuka charts. They
  are separate publications, but both credit the same US teacher (Carmine) for some of their material, so
  they may not be fully independent.
  A Turkish [video lesson](https://www.youtube.com/watch?v=OHnPQup1WH8) seems to teach the same form ("düm
  düm, teke teke, teke tek"). We only read an automatic summary of it, so it is not counted as a source.
- Aydın matches the usul [Evfer](https://islamansiklopedisi.org.tr/evfer) and is the only peer reviewed
  source. It is the main alternative, and the first question for the musician who checks the template.
- Aydın writes that the last tek is not usually divided. The filler on 9 therefore appears only at high
  density, and fills end before beat 7.
- The common `D . T . D . T T T` chart is not used. A percussionist quoted by
  [Baba Yaga Music](https://babayagamusic.com/Encyclopedic-Dictionary-Ethnic-Arts/turkish-romany-dance.htm)
  says that roman songs almost never use it.

**4/4 darbuka.** The sources agree on `D T . T D . T .`, with light fillers in the gaps:
[Jas' Middle Eastern Rhythms FAQ](https://khafif.pages.dev/rhy) and
[Frishkopf, University of Alberta](https://sites.ualberta.ca/~michaelf/Theory/Durub%20chart%20rev%202009.pdf).
Its Arabic name is maqsum, and Frishkopf also lists it as duwayk (Turkish: düyek). It is shared by the whole
region and is not specific to Anatolia.

Density thresholds, tempo ranges and fill zones are our choices. No source gives them. Several sources say
that the last group of the 9/8 has a swing that notation cannot show. We do not imitate it, because we have no
measured data.

## Pattern generator

| Bar | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Content | main | varied | varied | main + short fill | main | varied | varied | main + big fill |

- Anchors are in every bar and are never removed or replaced.
- **Density** picks the optional strokes of the main phrase. Each has a threshold in the template, moved a
  little by the seed. At 0 there are none, at 1 there are all.
- **Variation** is the chance that a varied bar adds or drops optional strokes. At 0 it equals the main bar.
- **Fills** run in 16th notes through the zone given in the template and get louder towards the end. The short
  one may split its last stroke in two. The big one may use dums, leave gaps and end in a 32nd note roll. It
  always has more strokes than the short one.
- **Trap**, 4/4 only: kick on 1, snare or clap on 3 for a half-time feel, hi-hats in eighth notes. It leaves
  room for the darbuka: extra kicks and hi-hat rolls only use steps where the darbuka is silent, hi-hats stop
  during darbuka fills, and hi-hats are always softer than darbuka anchors.

All randomness comes from one `random.Random(seed)`, passed as an argument. Only its `random()` method is
used, because Python guarantees that sequence across versions. The noise in the synthesized kit has its own
fixed seed. It belongs to the kit, not to a beat.

## Groove model

`GrooveModel.apply(pattern, amount, rng)` returns one offset and one velocity per event. It cannot add,
remove or reorder notes, because it does not return notes. The caller checks the result of every model,
including a learned one: an invalid result raises an error.

| Rule | Limit |
| --- | --- |
| First beat of every bar | offset 0, so bar lengths are exact |
| Any other event | less than half of the distance to the next grid position that has an event |
| Velocity | 1 to 127, and group starts stay louder than fillers in their group |

`straight` changes nothing. `rule-based` moves darbuka anchors by up to 6 ticks and other darbuka strokes by
up to 18 ticks, scaled by the groove parameter. The trap layer stays on the grid, as programmed drums do. Only
its velocities change. These numbers are a guess, not a measurement of real players.

## MIDI

Type 1: a conductor track with tempo and time signature, then `Darbuka` and, for 4/4, `Trap Drums`. Both use
channel 10, the General MIDI percussion channel. GM has no darbuka, so its strokes use the conga notes:

| Stroke | GM note | Stroke | GM note |
| --- | --- | --- | --- |
| dum | 64 Low Conga | kick | 36 Bass Drum 1 |
| tek | 63 Open Hi Conga | snare | 38 Acoustic Snare |
| ka | 62 Mute Hi Conga | clap | 39 Hand Clap |
| | | closed hat, open hat | 42, 46 |

## WAV and kits

- 44100 Hz, 24 bit, stereo, peak at -1 dBFS. The sample count is the exact length of 8 bars, rounded once.
- The mix buffer is circular. What rings past the end is added to the start, so the file loops without a
  click. When it is played once, it therefore starts with the tail of the last hits.
- A kit is a directory with `kit.yaml` and WAV files. The loader normalizes every file, so recordings do not
  need matching levels. Velocity picks a layer and sets the gain. Files of a layer take turns.
- The first kit, `synth-basic`, is written by `synth_kit.py` with numpy into `worker/kits/`, which is git
  ignored. It uses the same loader as any other kit. A recorded kit is selected with `--kit`.

## Metadata

`beat.json` holds all parameters, seed, generator version `rule-v1`, groove model, template id, name, version
and verified flag, kit name, version and checksum, length, and the SHA-256 of both files. It has no
timestamp, so the same input gives the same file.

`rule-v1` covers rules, templates and the synthesized kit. After its release, a change to any of them is a
new version.

## Files for a darbuka player

`usul-beat player-files` writes a blind pattern comparison and the click tracks for the
[recording guide](../data/darbuka-recording-guide.md).

- **Candidates.** The sources disagree on counts 3 and 5, so there are three candidates: dum on 3, dum on 5,
  dum on both. The other of the two is a tek. They are made from the real template in memory and are not
  template files, so the generator never offers them.
- **What they leave out.** Everything except these two strokes is identical. The candidates are therefore not
  full copies of the sources: Aydın also has a tek on 4, and Ritmik has teks on 2 and 4.
- **Sound.** Anchors only, groove `straight`, about 20 seconds in whole bars. Each stroke uses one take of the
  kit, because rotating takes would change the sound of strokes that all candidates share.
- **Blind.** The files are named A, B and C in a shuffled order. The order is fixed, so a second run cannot
  change the letters of files that were already sent. The answer key is outside the folder to send.
- **Click tracks.** One click per beat of the meter, with three levels: first beat, group start, other. Two bars
  of count-in, then two minutes, rounded up to a full bar. Clicks are placed with exact fractions, because a
  MIDI tempo is rounded and the error adds up. A click starts on its exact sample.

## Contract fit

`beat.job.requested.v1` carries usul, bpm, bars, seed and model version. It has no density, variation or
groove, so a job could only use defaults. It also allows 1 to 32 bars, while `rule-v1` makes 8. A v2 is
needed in phase 3. It is not created here.
