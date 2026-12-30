# Phase 7: rhythms that differ

Planned on 2026-12-29 before building, built the same day. Heard on 2026-12-30, see section 8. Written after the four styles of [phase 6](phase-6-variety-and-styles.md) had been heard
(4 and 5 of 5) with one complaint: the rhythm sounds mostly the same in everything. What was heard has the tag
`rap-approved-4`.

## 1. Why rhythms sound the same

Measured on 60 seeds of each of the 7 styles, before any change:

| Cause | Measured |
| --- | --- |
| **The snare hardly moves.** | 5 placements in all styles together. 53% of the songs have the same one (beat 3 of every bar), three placements make 95%. No style has more than 2 |
| **The kick is one figure.** | Every seed has a kick on the first beat, 45 to 95% also on steps 10 and 14. A figure of two bars is played four times: the eight bars are 91 to 94% identical |
| **A song stays in one rhythm.** | A seed uses 1 of the 5 or 6 families for the whole song. From hook to verse only 9 to 16% of the kicks change, later hooks are the same. Every verse has the same percussion figure |
| **The 808 follows the kick.** | In the trap styles 82 to 93% of its notes start on a kick, so it is not heard as a rhythm of its own |
| **One feel.** | Swing in 7 of 27 different grooves (all of boom bap), no groove in double time, no stops, no drum fills except a roll at the end of a section |
| **The differences are the quietest part.** | Families differ most in hats and percussion, which are 10 to 16 dB below the kick |

So the families exist on paper, but what is loud (kick, snare, 808) is close to the same everywhere.

## 2. What a groove can do now

New fields of a groove in the style file. A groove without them plays exactly as before.

| Field | Effect |
| --- | --- |
| `form` | How the two bar figures follow each other over eight bars, as `aaba` or `abac`. Kick, 808, hats and snare change with the letter |
| `backbeat.answer` | The snare of the `b` bars |
| `backbeat.quiet` | Quiet snare hits between the loud ones: ghost notes, the counter snare of drill |
| `fills` | Drum figures that replace the end of bar 8, sometimes of bar 4 |
| `drops` | Moments in which some drums or the 808 stop |
| `verse` | The groove that the verses play, with the same sounds: a hook in double time over verses in half time |
| `late` | Ticks by which a track lies behind the beat |

The 808 has its own cells in the new grooves: held, in the gaps of the kick, off the beat, in triplets, in short hits. New
grooves raise the hats and the percussion by some dB.

Feels, as far as they suit the style: double time, half time, slow motion (one backbeat in two bars), swing, triplets, dembow,
club, off the beat, stop and go. Each style has 6 to 8 new grooves, 41 in all.

## 3. Rhythm as a choice

- `rhythm` is a new entry of the layer choices: Auto, or a groove of the style by name. It cannot be off. In the page it has a
  field of its own under the length.
- A chosen rhythm changes the notes of drums and 808 only. With a swung one the music swings along. The drum sounds, the music, the tempo and the key stay those of the
  seed, so grooves can be compared over one song.
- **Auto** draws from the list `auto` of the style file. In the three approved styles that list is the old one, so every seed stays
  as it is. The new grooves can be chosen there by hand.
- In the four written styles Auto uses the new grooves and those old ones that are not close to another one: 10 or 11 per style. The
  others can be chosen. The seeds that were heard (drill 1 to 3, boom bap 1 and 2, melodic
  trap 1 to 4, phonk 1 to 3) keep the old deck: `heard` in the style file, held by `tests/test_approved.py`.
- Messages: the released schemas list the layers, so there are new versions: `beat.job.requested.v7`, `beat.stems.requested.v2`,
  `beat.file.v7`. The API and the database do not change, layers are a map there.
- `song-v3`: seeds of the written styles that were not heard give other songs now.

## 4. No crackle

Crackle was on by default in boom bap and phonk. It is replaced by `haze`, a soft chord tone without noise that follows the harmony.
A test holds that no style plays crackle unless it is chosen.

## 5. Drill and phonk

Checked against several production guides, which agree on the main points.

| Drill | Before | Now |
| --- | --- | --- |
| Snare on beat 3, then on beat 4 of the next bar | 4 of 5 grooves | every groove of Auto, answered in other bars |
| Counter snare, quiet, late in the bar | none | in the new grooves |
| Hats in 3+3+2 with bursts of triplets and gaps | 1 groove of 5 with triplets in its line | bursts in every new groove |
| 808 slides, mostly upwards, into notes that matter | there, but short notes never reached their slide, so it was not played | long slides, runs and short ones by groove, and the note before is held until its slide |

| Phonk | Before | Now |
| --- | --- | --- |
| Tuned cowbell as the lead | 3 of 10 palettes | 9 of 16, in three voices: clean, low, driven |
| Hard, distorted 808 | medium drive | two harder patches, 1 dB louder in the new grooves |
| Drums | straight | half time with fast hats, triplet flow, double claps, club, stops |

## 6. Checks

- Every pair of grooves of a style differs in where the snare is, or clearly in the feel and in the low end (kick and 808).
- Over 60 seeds of a written style: at least 5 snare placements, and at most 40% of the seeds share one. Drill keeps its two first bars
  and differs in the answers.
- Approved and heard seeds are identical, choosing the groove that Auto would take gives the same song.
- `output/rhythm-test/index.html`: several grooves of each style over the same melody, under 8 minutes.

## 7. Result

Measured in the same way as section 1, Auto, 60 seeds. The approved styles are left out: their Auto did not change.

| Style | Snare placements | Largest share of one | Kick, two bars repeated | 808 on a kick |
| --- | --- | --- | --- | --- |
| Drill | 2, now 3 | 0.80, now 0.90 | 0.91, now 0.68 | 0.63, now 0.39 |
| Boom bap | 2, now 7 | 0.80, now 0.37 | 0.94, now 0.68 | 0.38, now 0.40 |
| Melodic trap | 1, now 7 | 1.00, now 0.33 | 0.93, now 0.73 | 0.82, now 0.56 |
| Memphis phonk | 2, now 7 | 0.80, now 0.33 | 0.94, now 0.73 | 0.68, now 0.58 |

Later hooks of a new groove keep the kick and change the 808, the fills and the stops. Rendering takes as long as before: 7 to 8
seconds for a loop and 44 to 49 for a song of two minutes on the same machine, with four processes.

These numbers say that rhythms differ, not that they are good.

## 8. Heard

On 2026-12-30 everything was accepted except four grooves, which are gone: Shuffle (dark), Triplets (boom bap), Two step (melodic trap)
and Swagger (phonk). The numbers above are from before that.

The snare of Shuffle sounded off. Its snare lies on the grid. A swung kick lies beside it, less than a step away. Two
step and Swagger had the same fault. Measured over 24 songs of each swung groove:

| Groove | A kick within 95 ms of a loud snare, for each bar | Closest |
| --- | --- | --- |
| Shuffle | 0.40 | 37 ms |
| Swagger | 0.22 | 52 ms |
| Two step | 0.16 | 53 ms |
| Lazy (boom bap) | 0.02 | 82 ms |
| Roll out (phonk) | 0.01 | 52 ms |
| The twelve other swung grooves | 0 | |

A test keeps it so. Triplets of boom bap has no swing and does not have this fault. In Auto another groove of the same
style took the place of each removed one, so only the seeds that had a removed groove give another song. `song-v3` was not released before, so it stays.
