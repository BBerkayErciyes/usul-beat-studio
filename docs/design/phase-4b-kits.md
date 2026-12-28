# Phase 4b: two more synthesized darbuka kits

The default kit `synth-basic` (K1) was written without acoustic sources. K2 and K3 are alternatives to compare
by ear. Berkay listened on 2026-12-28: none is good enough as the main sound, and K3 fits trap only. Recordings
replaced them, see [recorded-kits.md](recorded-kits.md). K3 stays as the choice "Electronic", K1 for earlier beats.

`usul-beat kit-comparison` writes one 9/8 beat and one 4/4 beat (seed 7, the same strokes) with all three kits to
`output/kit-comparison`, all at the same loudness (ITU-R BS.1770, about -22 LUFS). The trap drums are the same in
all kits.

## What the sources say

| Fact | Value | Source |
| --- | --- | --- |
| Head modes (0,1), (1,1), (0,2), (1,2), (3,1), (2,2) of a doumbek | 313, 440, 565, 787, 845, 962 Hz | [1] |
| The same as ratios | 1, 1.41, 1.81, 2.51, 2.70, 3.07 | [1] |
| The same modes of an ideal membrane | 1, 1.59, 2.29, 2.90, 2.63, 3.49 | [1] |
| The bass of a goblet shaped drum is the air resonance of its body, not a mode of the head | djembe: 65 to 80 Hz | [2], [3] |
| A stroke at the rim holds back the air resonance, (0,1) and (1,1) and excites the higher modes | djembe slap | [3] |

1. K. P. Sørensen, *Drum Head Modal Vibrations*, student report, Physics 498 POM, University of Illinois, 2009,
   https://courses.physics.illinois.edu/phys406/sp2017/Student_Projects/Spring09/Knud_Sorensen/K_Sorensen_Phys498POM_Spring09_Final_Report.pdf
2. T. D. Rossing, *Acoustics of percussion instruments: Recent progress*, Acoustical Science and Technology.
   Only its statement about the djembe was used, seen in a search result, the article was not read in full
3. A. Prak, *Physics of Djembe Sounds*, 1997, as cited by https://en.wikipedia.org/wiki/Djembe

The first source is a student report, but it is the only one found with measured modes of this instrument. No
source with decay times of a darbuka was found.

## The model

`goblet_drum.py` adds up decaying sines: the air resonance and 24 head modes. The place of the stroke decides how
strong each mode is (Bessel functions), the contact time of the finger how much of the high modes is left, and
short noise is the touch itself. Six modes use the measured ratios, the others the ideal ones lowered by 12
percent, which is about the average difference in the report. No recording and no sample is used.

| | K1 `synth-basic` | K2 `synth-clay` | K3 `synth-metal` |
| --- | --- | --- | --- |
| Idea | the present kit | thick skin on clay | thin tight head on metal |
| Lowest part of the dum | 95 Hz | 82 Hz | 128 Hz |
| Dum, time to -20 dB | 290 ms | 250 ms | 480 ms |
| Lowest head mode | not modelled | 265 Hz | 455 Hz |
| Tek, center of the spectrum | 1360 Hz | 920 Hz | 1990 Hz |
| Tek, time to -20 dB | 160 ms | 70 ms | 170 ms |

Values are measured on the middle velocity layer.

Assumptions, without a source: the air resonances of 82 and 128 Hz (the simple Helmholtz formula with rough darbuka
sizes gives about 130 Hz), all decay times, how material changes the sound, and the ringing body of K3.

`tests/test_kits.py` checks that the trap drums are equal, that dum, tek and ka are balanced within 0.5 dB between
the kits, and that the dum pitch and the brightness of tek and ka differ. The checksum of K1 was compared before
and after the change by hand and is the same.

## If another kit is chosen

A job names its kit since [ADR 0011](../adr/0011-kits-and-mix-presets.md), so a new default needs no new model version.
