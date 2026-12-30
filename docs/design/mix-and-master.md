# Mix and master: the finished mix

The default for new songs since 2026-12-30, when Berkay had heard it. Without it a song is what it was, sample for sample.

## 1. What was measured

Loops of two seeds in each style, energy of each octave against the whole:

| | Today | Released music |
| --- | --- | --- |
| 0.4 to 1.6 kHz | -9 to -24 dB | falls by about 2 dB in each octave: about -12 and -14 dB |
| 1.6 to 6 kHz | -15 to -29 dB, differs by up to 14 dB between seeds | about -16 to -19 dB |
| 25 to 50 Hz | up to -3 dB with a low 808, more than the octave above | below the octave above |
| Difference of the sides, 0.8 to 4 kHz | -8 to -15 dB: narrow | |
| Loudness, true peak | -10 LUFS, -1 dB: as loud as released rap | |

So the level is right, and the tone is dark, narrow and uneven between seeds. The right column is a rule of thumb for music in
general, not a measurement of rap.

## 2. What the option does

1. **Room for the low end.** The music loses what is below 110 Hz, which belongs to kick and 808, and 1.5 dB around 300 Hz.
2. **Width.** The sides of music (above 250 Hz), hats and percussion grow by 3 dB. The middle stays as it is, so nothing changes in
   mono. Below 120 Hz everything stays in the middle, as before.
3. **Tone.** The hook is measured in nine octaves and moved 60% of the way to the target, by 3 dB down and 4 dB up at most. A dull seed
   gets more, a bright one less. The lowest octave is only ever turned down.
4. **Glue.** Loud moments are held back by a few dB, on average half a dB. The bass hardly counts, so an 808 does not pump the mix.
5. **Level.** The same -10 LUFS and -1 dB true peak as before. -9 was tried: the limiter could not reach it in two styles without
   flattening the drums, and players turn songs down to about -14 anyway.

Everything is decided by the hook and then stays the same in the whole song, so the loop and the song match.

## 3. Where it is

- `engine/finish.py`. The steps 1 and 2 are also in the stems. The steps 3 and 4 belong to the whole mix and are not.
- The choice is called `finish`: `auto` is the plain mix, `polished` the finished one. It travels with the layers, like the rhythm, so nothing
  new is stored in the database. It cannot be `off`.
- New versions of the messages: `beat.job.requested.v8`, `beat.stems.requested.v3`, `beat.file.v8`. The model version stays `song-v3`,
  because no song without the option changes.
- The form has a checkbox, which is on for a new song. The default is in the form only: a request, a saved song or a recipe that does
  not name `finish` means the plain mix, as before, and "Use these settings" keeps it. A finished song can be made again with it: the seed and all other choices stay.

## 4. Checks

`tests/test_approved.py` is unchanged and must pass. New tests: the target is approached in every style and nothing moves by more than
the limits, the level and the peak hold, the bass stays in the middle, mono loses nothing, stems carry the width.
Listening: `output/mix-test/index.html`, each beat with and without, at the same loudness.
