# Recorded darbuka kits

Two kits come from recordings under CC0. The decision and the ids are in
[ADR 0011](../adr/0011-kits-and-mix-presets.md), the license rules in [ADR 0006](../adr/0006-data-licensing-policy.md).

| | `darbuka-dry` | `darbuka-deep` |
| --- | --- | --- |
| Source | FreePats World Percussion, `samples/Darbuka` | Versilian Community Sample Library (VCSL), `Darbuka` |
| dum | `doom`, 12 takes, one dynamic level | `Darbuka_1`, 2 soft and 2 strong takes |
| tek | `tak`, 7 takes, one dynamic level | `Darbuka_2`, 2 soft and 2 strong takes |
| ka | not recorded | not recorded |
| Fundamental of the dum | about 133 Hz | about 144 Hz |

**No kit has a real ka.** Both use the tek, 1.7 dB quieter and darker (first order low pass at 1800 Hz, for the soft hits
of `darbuka-dry` at 1400 Hz). FreePats also has "pa", which is a slap and not a ka, so it is not used. No musician has
checked the choice of the strokes.

## From the source to the kit

`uv run --group kits python tools/build_recorded_kits.py` in `worker/` makes `worker/recorded/` again. It downloads the
pinned commits, checks every file against `data/manifest.yaml`, and does this for each take:

1. One channel. For `darbuka-deep` it is the right one: the two microphones of the tek are not correlated, so their
   sum loses 3 to 6 dB between 250 Hz and 1 kHz.
2. 44100 Hz. `darbuka-dry` is recorded at 48000 Hz and is resampled with an FFT.
3. The point where the level reaches a tenth of the peak moves to frame 66 (1.5 ms). What is before it stays, so the
   attack is not cut. The sampler starts a take 1.5 ms early.
4. The end is where the level stays 50 dB below the maximum, with a fade of 40 ms.
5. The same loudness for all takes of a stroke (BS.1770, first 400 ms).
6. Peaks more than 2 dB above full scale at the target level are turned down, with a gain that moves over 0.75 ms. Only
   `darbuka-dry` has them, for up to 1.6 ms at the start of a stroke. A finished beat is brought to a peak of -1 dBFS, so
   without this step its beats are 3 to 6.6 LU quieter than those of `darbuka-deep`. With it they are 0.5 to 1.6 LU
   quieter. This changes the attack of `darbuka-dry`.

The files are 16 bit mono. The soft and dark layers are not extra files: `kit.yaml` names a low pass for a layer, and the
worker applies it when it loads the kit. The browser gets the finished takes.

The build gave the same bytes twice on one computer. Another processor may round the last bit differently, so the files
in git are the reference, not a new build.

## Balance

The gain of dum, tek and ka brings them to the average of `synth-basic` and `synth-metal`: -12.0, -17.5 and -19.2 LUFS for one
stroke at full velocity. Soft layers have the loudness of the strong ones, so the volume follows from the velocity only.
They start below velocity 75: fillers are at 52 to 69, main strokes at 96 and above.

The trap drums are the synthesized ones of `synth-basic` in every kit.

## Which take sounds

Never the same recording twice in a row for a stroke, also from the last hit of the loop to the first. The rule is
deterministic: takes in turn, skipping the recording of the hit before. Two takes cannot alternate over an odd number of
hits. Then one hit of `darbuka-deep` uses a recording of the other dynamic level, which has the same loudness.

The rule is in `takes.py` and `web/src/audio/takes.ts`. The synthesized kits keep their earlier rule, because existing beats must
not change.

## Mix presets

For a darbuka next to trap drums. The values are in [sound/catalog.yaml](../../sound/catalog.yaml), the start values
come from a prototype that Berkay listened to. They are used as given: with our trap kit the main dum is 1.8 to 2.7 dB
below the kick without a preset, and 0.2 to 1.6 dB above it with one, so no value was changed.

Order for one stroke: tuning, high shelf, tail, gain. Tuning is the resampling of the sound controls. The shelf is a first
order filter (`filters.py`, `web/src/audio/filters.ts`) with half of its gain at the given frequency. The tail
of the kick fades by a factor of e in every 120 ms, starting 60 ms after the stroke. That makes the kick 1.5 dB less loud, in
addition to its gain of -1.4 dB.

`darbuka-deep`, 4/4, 95 quarter notes per minute, seed 7 (second value: seed 21). Mean of the main strokes in dB:

| | Without | V1 | V2 | V3 |
| --- | --- | --- | --- | --- |
| dum minus kick, loudness | -1.8 (-2.7) | +1.1 (+0.2) | +1.6 (+0.7) | +1.4 (+0.5) |
| dum minus kick, 90 to 400 Hz, 60 to 250 ms after the stroke | +9.6 (+8.7) | +17.0 (+16.2) | +18.1 (+17.3) | +17.8 (+16.9) |
| dum minus tek, loudness | +7.5 (+7.5) | +13.9 (+13.9) | +7.6 (+7.6) | +12.0 (+12.1) |

`darbuka-dry`, seed 7: dum minus kick -1.8 without a preset and +1.5 with V3, dum minus tek +7.5 and +10.9. The same
direction and size, so it uses the same presets. `synth-metal` has no preset.

`usul-beat kit-comparison` measures this again and writes the files to `output/kit-comparison-2`. Nobody has judged the presets with these files by ear yet.

## The loop point

`tests/test_loop_point.py` measures it for every kit, both rhythms, and 4/4 also with every preset, with three seeds each:

- The beat is compared with the middle of three rounds that are played on one long tape, where nothing starts again. The
  largest difference is 4e-16, so the loop point is not audible as a cut in the data.
- The step from the last frame to the first is at most 0.23 of the largest step inside the beat. That is the attack of the
  first stroke. A click would be near 1 or above.
- No take begins or ends with a cut.

The test also breaks a loop on purpose and checks that both measurements find it.
