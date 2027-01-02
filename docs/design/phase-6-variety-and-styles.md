# Phase 6: variety and four new styles

Planned on 2026-12-29 before building, after the studio had been used for a while. What is approved by then has the tag
`rap-approved-3` and does not change: same style and seed, same samples. New ideas are new styles.

## 1. The list shows songs that are gone

The recent songs were the last 8 rows of the job table. When a new song is completed, the files of the unsaved one before
are deleted, but its row stays: it is the recipe, and one press makes the song again
([phase 5b](phase-5b-speed-save-choice.md)). So the list is history that looks like a list of songs.

Checked in the database and the storage of the studio on 2026-12-29: of 34 songs, the files of the 6 unsaved ones made since the
save button were gone, only their rows were left. No real leftover.

- The side (since the [new layout](ui-tabs.md) the page Saved) shows **Current song** (the one that was made last, and those still being made) and **Saved songs**.
- Everything else is in **History**, with a line that says that only settings are kept there.
- Songs made before there was a save button still have their files. They are in the history too, and are not deleted.

## 2. Why songs sound alike

Measured on the approved styles with the melodies in their files:

| Style | Harmonies | Melodies | Lead sound |
| --- | --- | --- | --- |
| dark, dark rich | 1 (i VI iv V) | 5 | one bell for every seed |
| hard | 1 for all 5 colours | 11 | one per colour |

The repeating "din din din" is that bell. Two of its five melodies start with notes on steps 0, 3 and 6, one of them
on the same pitch twice, and its echo repeats every dotted eighth, which is also 3 steps. So the echo plays the same figure
once more on top of the melody, in every song, over the same four chords.

### Writing

A new style has no finished melodies. It has material, and `beat/writing.py` (standard library only) writes from it:

- **Harmony**: 8 or more progressions per style, each with its own scale and chord colours (triads, sevenths, ninths), in
  9 scales instead of 2. Chords last two bars or one. Voices move to the nearest note of the next chord.
- **Melody**: a rhythm, a shape (arch, fall, rise, wave, turn, leap, pendulum, broken chord ...) and a form over the eight
  bars (AABA, ABAC, call and answer with a rest ...). Notes on strong steps belong to the chord. A pitch is never played
  three times in a row.
- **Second line and comping**: guide tones of the chords; keys or guitar in a pattern of their own.
- **Instruments**: a palette deals lead, keys, pad and second line together.

Rhythm, shape, form, harmony and palette are dealt like cards, as the grooves are: seeds that follow each other never share
one. The decks have different lengths. Every decision has its own random stream.

The result is a normal style with finished music for one seed. Arrangement, layer choices, rendering and MIDI work on it as
before and do not know that it was written.

The echo of a new instrument is never 3 steps long when its melody uses that figure: it is a quarter or an eighth.

### Sounds

| Layer | Before | Now |
| --- | --- | --- |
| Melody | 6 | 30 |
| Second melody | 2 | 9 |
| Pad | 2 | 9 |
| 808 and bass | 6 to 8 per style | 8 per new style, with bass guitar, upright bass and reese |
| Kick, snare, hats | 8, 9, 7 | 16, 22, 15 |

- Computed in `engine/instruments.py`, or recorded: kalimba, vibraphone, harp, marimba, electric piano, felt piano, lute,
  snare drums, hi-hats and shaker from the Versilian Community Sample Library (CC0 1.0), which is in the manifest already.
- **Auto** uses the wide set in new styles only. In the approved styles the new sounds can be chosen by hand.
- Every sound is measured before it is used: level, peak, no offset, no click at its ends, in tune.

## 3. Styles

| | Drill | Boom bap | Melodic trap | Memphis phonk |
| --- | --- | --- | --- | --- |
| Tempo | 138 to 146 | 84 to 96 | 124 to 146 | 116 to 132 |
| Backbeat | beat 3, then late in the next bar | 2 and 4 | half time, beat 3 | 2 and 4, claps |
| Kick | broken, around the 808 | syncopated, with swing | few, with the 808 | on the beat and pushed |
| Hats | 3+3+2 and triplets | swung eighths, no rolls | sixteenths with soft rolls | straight sixteenths, open hats off the beat |
| Bass | sliding 808, octave jumps | played bass line, no 808 | long, tuned 808 | short distorted 808 |
| Instruments | low strings, choir, lute, piano | electric piano, vibraphone, guitar, organ | guitar, kalimba, harp, soft leads | cowbell melody, dark pads, organ |
| Space | medium hall | small room, vinyl | large hall | small hall, vinyl |

Swing is a property of a groove. It moves every note of a song, also the melody.

Each has 5 grooves and arrangements for 2, 3 and 4 minutes. They are drafts until they have been heard.

## 4. What stays

- No new message or API version: a style id is a string, sounds are strings. `mode` of a new style is `varied` in the list of
  styles, the real scale is in `beat.json`.
- Generation time: measured before and after with the same lengths. Writing takes milliseconds, a new instrument may not
  cost more than the slowest one that is there.
- Tests hold: approved items are identical, seeds that follow each other differ in harmony, lead, rhythm and shape, all notes are
  in range, every sound of every style can be rendered.
- `output/variety-test/index.html`: two seeds of each new style, and the same three seeds old against new.
