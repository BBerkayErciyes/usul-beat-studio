# Listening test: Suno

A manual test for phase 0. It shows how well an existing AI music service plays the two MVP rhythms, and which
selling point we should choose.

**The outputs are for listening only, never for training.** Do not store them in this repository or in `data/`.
Read the current Suno terms before you start.

## Procedure

1. Use the same model version and settings for all prompts. Turn on instrumental mode. Write down the version,
   plan and date.
2. Paste each prompt unchanged and generate once. If the service returns several clips, score the first one. Do
   not generate again to get a better result.
3. Tap along and count. For 9/8, count `1-2 1-2 1-2 1-2-3` in even eighth notes. The long group must come last
   in every bar.
4. Score the clip. Start at the first full bar of the main groove and count at least 8 bars in a row.
5. If you are not sure about the meter, slow the clip down or ask a musician. Do not guess.

BPM means quarter notes. A 9/8 bar has 4.5 quarter notes, so 120 BPM gives 240 eighth notes per minute. A
service may read the number differently. Note the tempo you hear, but do not lower the score for it. The tempos
are spread to cover a range. They are not a statement about traditional tempos.

## Prompts, 9/8

| ID | BPM | Prompt |
| --- | --- | --- |
| R1 | 80 | Instrumental Turkish roman darbuka beat, 9/8 time grouped 2+2+2+3, 80 BPM, slow and heavy, solo darbuka, percussion only, no melody, no vocals |
| R2 | 95 | Instrumental Turkish roman darbuka groove, 9/8 time grouped 2+2+2+3, 95 BPM, darbuka and finger cymbals, percussion only, no melody, no vocals |
| R3 | 110 | Instrumental Turkish roman rhythm, 9/8 time with accents 2+2+2+3, 110 BPM, darbuka with ornamented fills, dry close recording, percussion only, no melody, no vocals |
| R4 | 125 | Instrumental Turkish roman dance beat, 9/8 time grouped 2+2+2+3, 125 BPM, darbuka, davul and tambourine, percussion only, no melody, no vocals |
| R5 | 140 | Instrumental fast Turkish roman darbuka beat, 9/8 time grouped 2+2+2+3, 140 BPM, energetic, darbuka and handclaps, percussion only, no melody, no vocals |

## Prompts, 4/4

| ID | BPM | Prompt |
| --- | --- | --- |
| T1 | 75 | Instrumental trap drum beat with darbuka, 4/4 time, 75 BPM, deep 808 kick, sparse snare, slow darbuka pattern, percussion only, no melody, no vocals |
| T2 | 90 | Instrumental beat, darbuka groove over trap drums, 4/4 time, 90 BPM, rolling hi-hats, snare on beat 3, percussion only, no melody, no vocals |
| T3 | 120 | Instrumental Anatolian trap beat, 4/4 time, 120 BPM, darbuka lead rhythm, 808 kick, fast hi-hat rolls, percussion only, no melody, no vocals |
| T4 | 140 | Instrumental trap drums with syncopated darbuka, 4/4 time, 140 BPM, half-time feel, hard snare on beat 3, percussion only, no melody, no vocals |
| T5 | 155 | Instrumental fast trap beat with darbuka fills, 4/4 time, 155 BPM, half-time drums, triplet hi-hats, percussion only, no melody, no vocals |

## Scoring

| Criterion | 0 | 1 | 2 |
| --- | --- | --- | --- |
| Correct meter for at least 8 bars | Wrong meter or grouping | Correct in places, but fewer than 8 bars in a row | Fully correct for at least 8 bars in a row |
| Natural groove | Mechanical or unstable | Acceptable, with odd moments | Sounds like a good player |
| Darbuka realism | Not a darbuka | Recognizable, but artificial | Could be a recording |
| Usable in a real track | No | After heavy editing | As it is, or with small edits |

## Results

Model version: ______ Plan: ______ Date: ______

| ID | Meter (0-2) | Groove (0-2) | Darbuka (0-2) | Usable (0-2) | Total (0-8) | Tempo heard | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R1 | | | | | | | |
| R2 | | | | | | | |
| R3 | | | | | | | |
| R4 | | | | | | | |
| R5 | | | | | | | |
| T1 | | | | | | | |
| T2 | | | | | | | |
| T3 | | | | | | | |
| T4 | | | | | | | |
| T5 | | | | | | | |

## Decision rule

Count the beats among R1 to R5 with a meter score of 2.

- **4 or 5:** the service handles 9/8. Our main selling point becomes **editable MIDI**.
- **0 to 3:** our main selling point is **rhythmic accuracy**.

The other scores and the 4/4 results do not change this decision. They show how high the bar for sound quality
is.

Beats with a meter score of 2: ____ of 5. Selling point: ____________________
