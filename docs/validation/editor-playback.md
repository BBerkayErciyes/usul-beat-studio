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

## Result

Measured on 2026-12-30 on GitHub (4 processors, Linux), one browser on each machine: **the design misses three limits, so it does not go on.** The editor keeps
the method of pull request 26, which is not changed. The code was not merged. It is at commit `75485bc`
of [pull request 32](https://github.com/BBerkayErciyes/usul-beat-studio/pull/32), and so is every file that this page names.

An asterisk is a missed limit. WebKit is only reported.

| Song, browser | L1 s (limit) | M1 MB | M2 MB | D1 ms | D2 ms | D3 ms | C1 dB | C2 dB | C3 dB | C4 LU | P1 s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Limit** | | **1,000** | **200** | **100** | **500** | **3,000** | **-80** | **-60** | **-40** | **0.5** | **0.25** |
| Atmospheric Dark Trap, Chromium | 10.8 (12.5) | 764 | 73 | 22 | 209 | 1,393 | -98 | -103 | -112 | 0.90* | 0.04 |
| its richer variant, Chromium | 12.3 (14.7) | 871 | 102 | 22 | 191 | 1,165 | -100 | -104 | -115 | 0.15 | 0.03 |
| Hard, heavy 808, Chromium | 6.4 (7.2) | 708 | 65 | 21 | 225 | 414 | -100 | -107 | -117 | 0.35 | 0.03 |
| Drill, Chromium | 6.3 (6.9) | 742 | 74 | 17 | 105 | 435 | -96 | -101 | -112 | 0.77* | 0.02 |
| Boom bap, Chromium | 10.2 (11.3) | 1,027* | 133 | 18 | 155 | no pad | -100 | -104 | -113 | 0.05 | 0.03 |
| Melodic trap, Chromium | 8.1 (9.1) | 802 | 95 | 17 | 136 | 964 | -98 | -106 | -117 | 0.36 | 0.02 |
| Memphis phonk, Chromium | 13.2 (15.2) | 803 | 97 | 29 | 207 | 1,545 | -97 | -104 | -117 | 0.12 | 0.04 |
| **Four minutes**, Chromium | 8.6 (9.3) | 1,167* | 177 | 98 | 258 | 2,254 | -96 | -90 | -108 | 0.76* | 0.07 |
| Hard, heavy 808, Firefox | 7.5 (8.0) | 902 | 65 | 23 | 308 | 515 | -100 | -107 | -117 | 0.35 | 0.04 |
| **Four minutes**, Firefox | 9.0 (9.8) | 1,408* | 177 | 108* | 298 | 2,444 | -96 | -90 | -108 | 0.76* | 0.11 |
| Hard, heavy 808, WebKit | 4.9 (5.2) | 892 | 65 | 49 | 192 | 307 | -100 | -107 | -117 | 0.35 | 0.02 |
| **Four minutes**, WebKit | 11.9 (13.1) | 1,230* | 177 | 124* | 334 | 3,185* | -96 | -90 | -108 | 0.76* | 0.09 |

33 to 42 edits in each song of two minutes, 176 in the long one. What the audio thread really played was equal to the mixer outside of it (-147 dB or less).

This is the second run. The first one missed the same three limits, but its memory was wrong: the copies for the comparison were counted, and most of Firefox was not.
Only that was repaired, and the tests of the code were completed. The machines differ: the same song opened in 7.0 s in the first run and in 10.8 s in
the second, so L1 is only good against the present editor on the same machine.

### Why

- **Memory (M1).** Python alone is most of it: the present editor takes 537 to 806 MB for one part. The new method adds sounds and buffers, up to 177 MB, and the long song
  was opened in all of its 15 parts, which the present editor was not. How the rest is spread was not measured
- **Delay (D1).** Only melodies in parts with a moving filter (intro, breaks, outro) are slow: 96 to 111 ms in Chromium and Firefox, the others take about 20 ms in Chromium. The filter works on overlapping
  windows, and those that are ready are played to the end first, which is 81 ms
- **Loudness (C4).** The page plays up to 0.9 LU louder than the file. It takes the level from one part. The last step of the master looks at the whole file and turns it down
  by its highest peak: 2.24 dB instead of 1.74 in Atmospheric Dark Trap, 0.38 instead of 0 in Drill, the same in Memphis phonk, where the loudness fits. The rest comes from
  the hook in the file, which has the sounds that lead into it and so needs less gain

### What holds

- Adding up notes is as good as rendering, for the drums and basses of the measured songs and for every melody instrument (`test_playback.py`): at least 16 dB below the
  limit. The mixer, the ducking, the moving filters and the master give what the engine gives, at least 30 dB below the limits
- Tracks that cannot be added up: pad, atmosphere, haze, brass, strings, choir, horns, pulse. Vinyl, piano, chant and toll were not tried and are rendered as
  a whole too

### If it is tried again

Two of the three have a known repair: new windows right after an edit (D1), and the level of the finished file, which exists when a song is opened (C4). Neither was built or
measured. The memory has none yet: either less of it, or a decision that an editor may take about 1.5 GB for a long song. That decision is Berkay's.

To measure: start from that commit and push it to the branch `measure-playback` (`.github/workflows/playback.yml`).
