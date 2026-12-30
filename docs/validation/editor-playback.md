# Playback of the full editor: does the design hold?

The first phase of [pro-editor.md](../design/pro-editor.md) (called phase 0 there). Its only job is to find out whether the browser can add up notes that the
Python engine rendered, fast enough, small enough and close enough to the exported file. The studio is not changed before that is known.

## Limits

Written on 2026-12-30, **before** anything of this phase was built or measured. Known at that time, from the design: sums of notes in CPython for three
songs (-100 to -140 dB), and the times of the present editor on the laptop (first sound after 20 s, changes after 0.4 to 0.9 s).

A mistake in the code may be repaired and measured again. A limit is not changed after a measurement.

| | What is measured | Limit |
| --- | --- | --- |
| L1 | Opening: from the start of the engine until the first hook can be heard and edited, files from a local server | 30 s, and at most 1.1 times the present editor on the same machine |
| M1 | Memory that the page adds to the browser, all its processes, at the highest moment | 1,000 MB |
| M2 | Voices and buffers that the new part keeps | 200 MB |
| D1 | Edit to sound, the sounds of the notes are known (move, copy, delete, velocity of drums), also while the engine is busy | 100 ms for 95 of 100 edits |
| D2 | Edit to sound, a new sound is needed (pitch, length, any change of the 808), engine idle | 500 ms for 95 of 100 |
| D3 | Edit to sound, a track that cannot be added up (pads) | 3 s for 95 of 100 |
| C1 | One track, added up in the browser, against the engine: largest difference to largest sample | -80 dB |
| C2 | A part before the master, after edits, the same measure | -60 dB |
| C3 | A part after the master, after edits: energy of the difference to energy of the mastered part of the engine | -40 dB |
| C4 | Loudness of the part in the browser against the same bars of the exported file of the edited song | 0.5 LU |
| P1 | Time that the mixer needs for a second of sound | 0.25 s |

**Edit to sound** starts when the changed notes are handed over and ends when the mixer plays the first block with the change. The latency of the sound card is not in
it. Ends of an edit that arrive later, such as hats that make room for a moved snare, are noted as "settled" and have the limit of D3.

**C4** leaves out the first and the last two bars of a part, and parts shorter than 8 bars: there the file has the tail of the part before, risers, impacts and sweeps, which a loop of one
part leaves out on purpose, as the present editor does.

**Songs.** One approved seed of each of the seven styles, two minutes, edited in the first hook. Atmospheric Dark Trap with four minutes, edited in every part.

**Where.** On the computers of GitHub (4 processors, Linux), because a page with Python does not fit beside the 4 GB that have to stay free on the laptop. One browser at a time on each.
Chromium runs all songs, Firefox one style and the long song. All limits hold for both. WebKit runs the same as Firefox and is only reported: WebKit on Linux is
not Safari.

**If one limit fails**, the editor keeps the method of pull request 26, this page says why, and no further phase starts.

Not covered: phones, "Finished mix", effects of a mixer, playing the whole song in one go. The last one belongs to the timeline (phase 3).
