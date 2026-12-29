# Rap beat maker

Design for a new main goal: the user picks a style, gets a full beat with all its layers, edits it, and downloads
WAV, stems and MIDI. Darbuka becomes an optional layer. Nothing of this is built. All numbers for sound and
arrangement are start values that only listening can confirm.

Accepted on 2026-12-28, with the [answers](#answers-to-the-open-questions) at the end. Decisions: [ADR 0014](../adr/0014-rap-beat-maker.md) direction,
[ADR 0015](../adr/0015-one-renderer.md) one renderer, [ADR 0016](../adr/0016-sound-sources.md) sound sources,
[ADR 0017](../adr/0017-styles-as-data.md) styles as data.

## Summary

- Keep the platform (jobs, queue, storage, contracts discipline, player, demo). Replace the music: a new song model,
  a new generator and a new sound engine next to the old code, then remove the old product path.
- Sound is the risk, not the software. Phase 1 builds only enough to hear one loop per style, and can end the plan.
- Drums from CC0 one-shots; 808, pads, leads, textures and transitions synthesized by us.
- One renderer in Python with numpy, in the worker and in the browser. No second implementation in TypeScript.
- Not realistic: the sound of a commercial producer with commercial instruments and samples, melodies that are
  reliably catchy, and human vocal chops under a licence that asks nothing of the user.

## Styles

Descriptions, not imitations of anyone. No melody is copied, no sample of a real song is used, and no artist or song is
named in the repository. Tempo is in quarter notes; the half-time feel puts the snare on beat 3.

| | Atmospheric Dark Trap | Hard Experimental Trap |
| --- | --- | --- |
| Tempo | 144 (136 to 152), felt as 72 | 170 (164 to 176), felt as 85 |
| Mood | dark, cool, melancholic | dark, cool, energetic |
| Keys | minor, harmonic minor | minor, phrygian |
| 808 | long, soft saturation, few slides | long, hard saturation, octave and semitone slides |
| Hi-hats | 8th notes, rolls change often | 8th and 16th notes, denser rolls, gaps |
| Structure | intro, hooks, verses, outro | the same with a beat switch |

## 1. What is kept, changed and removed

| Module | Fate |
| --- | --- |
| Outbox, queue, retries, job states, SSE, S3 storage, idempotency (ADR 0008, 0009) | keep unchanged |
| `backend/job` | change: style, key and darbuka fields; new edit rules |
| `backend/catalog` | change: a style catalog next to the usul catalog |
| `backend/messaging`, `storage` | new message versions; storage unchanged |
| `worker` `service`, `job`, `storage`, `config`, `metrics` | keep; `job` and `export` learn the new request |
| `worker/beat` `chance`, `model` basics | keep. New modules `song`, `style`, `drums`, `bass`, `harmony`, `melody`, `arrange` |
| `worker/beat` `pattern`, `timing`, maqsum template | keep, for the darbuka layer |
| `worker/beat` `trap` | replace. It writes around the darbuka, and the new order is the reverse |
| `worker` `sampler`, `takes`, `filters`, `pitch` | replace by `engine/` (numpy). Takes and kit loading move over |
| `worker` `midi` | change: pitched tracks, pitch bend, one track per layer |
| `worker` `kit`, `kit_bundle`, `loudness`, `wav`, `catalog` | keep and extend |
| `worker` `listening_set`, `player_files`, `kit_comparison`, `comparison` | remove with the usul mode |
| `web` `loopPlayer`, `latency`, `wav`, `click`, history, API layer | keep |
| `web/src/audio` `preview`, `pitch`, `filters`, `takes`, `kit` | remove (ADR 0015) |
| `web` create form, `DrumHead`, grouping and rhythm glyphs | replace |
| `web` editor | change, see section 5 |
| `web/src/demo`, Pyodide build | keep; add numpy and the sounds |
| `ml/`, `models/gmd-gru-v1` | keep in the repository, not used by the product |
| `contracts/` | new versions; released schemas stay |
| Compose, database, e2e runner | keep; one migration, new cases |

### Usul mode, 9/8 and learned drums

Decided: tag the repository (`usul-studio-v1`), leave the current studio working while phases 1 to 4 are built,
and remove the usul product path when the new studio replaces it (phase 5).

- **9/8 roman:** not offered any more. The darbuka layer is 4/4 only. The template file stays; it is still unverified.
- **4/4 maqsum:** stays, as the source of the darbuka layer.
- **Learned drums:** retired. The model learned rock, funk and hip-hop drumming on a 16th note grid. It has no rolls
  and no 808, and is of no use for these styles. `ml/` stays as a record of how it was made.
- **Stored beats:** MIDI and WAV stay downloadable and playable. They can no longer be edited. Nothing is public, so
  only local data is affected.
- **Open work of the old product** (9/8 blind comparison, listening tests, groove recordings of ADR 0007) is closed
  without a result.

The alternative, two products in one studio, keeps every old feature alive twice: two editors, two sound paths and the
TypeScript copy of the sampler. Rejected.

## 2. A style is a data file

`styles/<id>.yaml`, validated against `styles/schema/style.v1.schema.json`, read by the backend, the worker and the demo
build, like the usul templates.

```yaml
format_version: 1
id: dark-atmos-1            # never changes its output once released
name: Atmospheric Dark Trap
tempo: { min: 136, max: 152, default: 144 }
feel: half-time
keys: { modes: [minor, harmonic_minor] }
progressions:               # scale degrees, weights
  - { degrees: [1, 6, 3, 7], bars_per_chord: 2, weight: 3 }
drums:
  kick: { cells: [...], sounds: [kick-a, kick-b] }
  hats: { base: [eighth], rolls: [...], rolls_per_4_bars: [1, 3] }
bass: { follow: kick, range: [E1, D#2], slide_chance: 0.15, patches: [sub-soft, sub-warm] }
layers:
  pad:    { generator: chords, patches: [pad-dark, pad-glass], fx: { lowpass_hz: 2500, reverb: 0.5 } }
  melody: { generator: motif, range: [C4, C6], patches: [bell-fm, keys-muted] }
sections:
  hook:  { bars: 8, layers: [drums, bass, pad, melody, texture], energy: 1.0 }
  verse: { bars: 16, layers: [drums, bass, pad, texture], voice_room: true }
arrangements:
  - [intro, hook, verse, hook, verse, hook, outro]
mix: { ... levels, pan, sidechain ... }
```

"A new style needs no new code" holds only inside the vocabulary of format 1: the generators (chords, motif, cells,
rolls, 808 follow, drone, texture, transition), the instrument types and the effects. A style that needs a new kind of
synthesis or a new rule needs code and possibly format 2. Patches (synth settings) and sounds (samples) are data files
of their own, referenced by id, under the same rule as kits: a change is a new id.

## 3. Music

All generators are pure functions of style, parameters and seed, standard library only, as `usul_worker.beat` is today.
Each layer has its own random stream, derived from the seed and the layer name. So muting, switching the darbuka on, or
asking for a new take of one layer does not change the others.

### Song model

```
Song: tempo, key, mode, sections, arrangement
Section: id, bars, progression, one clip per track
Clip: notes (tick, length, pitch or lane, velocity, offset, slide)
Arrangement: ordered section ids, per entry the muted tracks and the transition into the next
```

A section is written once and used wherever the arrangement names it, so editing the hook changes every hook. PPQ stays
480. The edit grid becomes 10 ticks (today 20), which admits 64th notes (30) and the 16th and 32nd triplets (80, 40).

### Drums and rolls

- Lanes: kick, snare, clap, closed hat, open hat, percussion, crash.
- Kick: weighted two-bar cells from the style, one primary cell per section, small changes in bars 4 and 8.
- Snare or clap: beat 3, with rare pickups.
- Hi-hats: a base pulse plus **rolls**. A roll is data: a subdivision (16th, 32nd, triplets, 64th), a length, a
  velocity curve (flat, rising, falling), a pitch curve in semitones, and where it may start. The generator places
  them, never the same roll twice in a row, and limits how many overlap the snare. "Fast changing" is the number of
  different rolls per 8 bars, a style value.

### 808

- Monophonic. A note starts on a kick of the cell (not necessarily on every kick), sometimes between kicks, and lasts
  until the next one or a written rest.
- Pitch: the root of the current chord, sometimes its fifth, seventh or octave, inside a range of about 41 to 78 Hz.
  The key is chosen from the seed, or by the user.
- Slide: a note marked `slide` overlaps the one before and the pitch glides over a set time, typically to the octave, the
  fifth or a semitone. It is one oscillator with continuous phase, so there are no clicks.
- MIDI: slides are pitch bend with a range of 24 semitones set by RPN. DAWs treat this differently. No DAW is chosen and
  nothing depends on one. The WAV stem is exact.

### Harmony and melody

Rule based.

- **Chords:** a progression from the pool of the style, one chord per one or two bars, voiced by smallest movement.
- **Main melody:** a motif of one or two bars (rhythm first, then pitches: chord tones on strong steps, mostly steps and
  thirds, one larger leap, rests), developed as A A' A B over 8 bars. A' changes the ending, B answers.
- **Counter melody:** plays where the main melody rests, in another register, with half as many notes or fewer, and
  may only sound consonant with the main note held at that moment.

Motifs are computed or written for this project from scale degrees. Nothing is transcribed. A generated short motif can
still resemble an existing one by chance, and nothing here can check that.

### ML later

Not recommended now. A melody or drum model needs symbolic data in these styles under a licence that allows commercial
use ([ADR 0006](../adr/0006-data-licensing-policy.md)). We know of no such data set.

- [PDMX](https://zenodo.org/records/15571083) is CC BY 4.0 (its `no_license_conflict` subset is the one the authors
  recommend). It is scores uploaded by users, not trap, and an uploader can be wrong about the rights to a song.
- Transcriptions of commercial songs are excluded whatever licence a collection states: the collection cannot grant
  rights to the songs.
- A clean way is our own data: loops written by the user or a commissioned musician with a written agreement. It takes
  hundreds of examples before a small model is worth comparing with rules.

The generator interface (a clip for a section, chords and seed) is where such a model would plug in.

## Layers

| Track | Dark | Hard | Source | In MIDI |
| --- | --- | --- | --- | --- |
| Drums (one stem per lane group: kick, snare/clap, hats, percussion) | yes | yes | CC0 one-shots | yes |
| 808 | soft | hard | synth | yes |
| Pad | wide, low-passed, slow movement | thinner, darker, gated parts | synth | yes |
| Atmosphere | drone on the root, air | space-like drones, ring modulation, sweeping noise | synth | yes (notes) |
| Main melody | FM bell or muted keys, long tail | detuned or bit-reduced lead | synth, optionally CC0 instrument notes | yes |
| Counter melody | soft reversed or breathy tone, sparse | blips and arpeggios | synth | yes |
| Texture | vinyl crackle, tape hiss | glitch percussion, radio noise | synth, CC0 samples | no |
| Transitions | riser, reverse cymbal, soft impact, filter sweep | also downlifter, tape stop, stutter, hard impact | synth, reversed CC0 samples | no |
| Vocal chops | none | none | decided | |
| Darbuka | off by default | off by default | existing CC0 kits | yes |

Every track can be muted and has its own stem.

**Vocal chops.** No human voice under CC0 was verified. [VocalSet](https://zenodo.org/records/1442513) (recordings of
professional singers, CC BY 4.0) is clear in its licence, but then every beat that uses it obliges the user to credit it.
Decided: no vocal chops. A CC0 [synthetic choir](https://freesound.org/people/Exsomniel/sounds/207809/) exists and can serve as
atmosphere; it is not a voice.

### Entry and exit

| Section (bars) | Drums | 808 | Pad | Atmos. | Melody | Counter | Texture | Transition out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| intro (8) | none, hats in the last 4 | none | filter opens | on | filtered motif | none | on | riser |
| hook (8) | full | full | full | low | full | from bar 5 | on | reverse cymbal |
| verse (16) | no percussion | full | lower | on | thin or off | off | low | sweep, one beat of silence |
| beat switch (16, hard only) | new cells and sounds | new pattern and patch | new patch | new | new motif | on | new | stop and impact |
| outro (8) | leave after 4 | leave after 4 | on | on | motif, filtering down | none | on | tail |

- A song has about 72 bars: 2:00 at 144, 1:42 at 170. Longer arrangements are data.
- **Beat switch:** a second set of clips with other kick cells, rolls, 808 rhythm and sounds, sometimes another
  progression in the same or relative key. Tempo and meter stay, so MIDI and the grid stay simple. A tempo change is
  left out.
- **Transitions** belong to the arrangement entry, not to a clip: they are placed backwards from the next section start.

### Room for the voice

- Verses have `voice_room`: no counter melody, main melody off or low-passed near 2 kHz and about 6 dB down, pad and
  atmosphere dipped by about 3 dB between 1 and 4 kHz.
- The middle of the stereo field belongs to kick, 808 and snare and, during a verse, to nothing else loud. Pads and
  textures are wide.
- A test measures this: the 1 to 4 kHz energy of everything except drums is clearly lower in a verse than in a hook.
- It does not replace the real check: record a rough vocal over a verse and listen.

### Effects

| Effect | Method, all vectorised |
| --- | --- |
| Reverb | convolution with a generated, seeded impulse response |
| Delay | tempo-synced repeats, each filtered |
| Filter, static and sweeping | in the frequency domain; sweeps block by block with overlap |
| Saturation, bit reduction | per sample functions |
| Detune, chorus, width | several oscillators, short delays between channels |
| Sidechain | a gain curve computed from the kick notes, no level detector |
| Tape stop, stutter, reverse | reading a buffer differently |
| Limiter and soft clip on the master | look-ahead maximum, smoothed |

## 4. Sound

This decides whether the beats are any good.

### Synthesis or samples

| | Own synthesis | Licensed one-shots |
| --- | --- | --- |
| Licence | none needed | per file, CC0 wanted |
| Kick, snare, clap, hat | hard to make sound right | good, if the files are good |
| 808 | exact pitch, any length, real slides | slides and long notes suffer |
| Pads, drones, sweeps, noise | works well | loops are fixed in key and tempo |
| Melodic timbres | electronic ones work, acoustic ones do not | a few notes per instrument, resampled |
| Variety | parameters | number of files |
| Size | code | megabytes in git and in the demo |

Recommendation: a mix. Samples for drums and, where it helps, single notes of real instruments for melodies; synthesis
for everything that must follow key, length and tempo.

Sounds in an exported beat are CC0 or our own. Attribution licences would pass a duty on to whoever releases a song.

### Sources

Read on 2026-12-28. Each file still needs its manifest entry with commit and checksum before use.

| Source | Licence | Use it for | Caveat |
| --- | --- | --- | --- |
| [Sonic Pi samples](https://github.com/sonic-pi-net/sonic-pi/blob/308b0d89a9dfd7d02c2af66319b744ef3b310a7b/etc/samples/README.md) | CC0, stated per source | electronic kicks, snares, hats, glitch percussion, ambient sounds, vinyl noise | files come from many uploaders; check the page of each file. A [kick named 808](https://freesound.org/people/EKVelika/sounds/208447/) says nothing about its origin |
| [VCSL](https://github.com/sgossner/VCSL) | CC0 | claps, cymbals, hi-hat, bass drums; pianos, mallets, kalimba, bells for melody colour | acoustic recordings, no trap drums |
| [VSCO 2 CE](https://github.com/sgossner/VSCO-2-CE) | CC0 | orchestral notes | much of it is also in VCSL |
| [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums) | CC0 | cymbals, percussion | a jazz kit |
| [FreePats synth pads](https://freepats.zenvoid.org/Synthesizer/synth-pad.html), [synth bass](https://freepats.zenvoid.org/Synthesizer/synth-bass.html), [electronic percussion](https://freepats.zenvoid.org/Percussion/electric-percussion.html) | CC0 per bank | comparison material, percussion | check each bank; one pad bank credits an older SoundFont |
| [Freesound](https://freesound.org/help/faq/), filtered to CC0 | per file | anything missing | the uploader may not own what they upload |

Excluded: [SampleRadar](https://www.musicradar.com/news/tech/free-music-samples-royalty-free-loops-hits-and-multis-to-download-sampleradar)
and [99Sounds](https://99sounds.org/license/). Both allow use in music and forbid redistribution, so the files cannot be
in a public repository.

**The honest part.** CC0 trap drums of the quality that producers buy are rare. No money is spent on sounds for now; the
question is asked again after phase 1, with the loops in hand. The options then: more searching and processing; sounds
recorded or designed for this project; or a bought pack that stays outside git, for local use only, if its licence allows
use inside a generator (many do not). The last one means the public demo sounds different or does not exist.

### Mix

Chain per track: source, filters and saturation, sidechain, sends to reverb and delay. Then the master: high-pass at
25 Hz, mono below 120 Hz, soft clip, limiter, peak at -1 dBFS, about -10 LUFS (a beat that leaves room for a vocal, not a
finished master).

| Conflict | Rule |
| --- | --- |
| Kick and 808 | the kick is short and has its weight near 100 Hz; the 808 ducks 6 to 12 dB for about 80 ms at each kick |
| 808 and everything else | every other track is high-passed (pads near 200 Hz); the 808 is mono, with harmonics so it is heard on small speakers |
| Snare and hats | hats high-passed, lower during the snare; roll velocities capped |
| Darbuka and kick, 808 | high-passed near 150 Hz, shorter dum tail; optional strokes that hit a kick or snare are dropped |
| Darbuka and snare | the maqsum has a dum where the half-time snare is: that stroke stays, quieter |
| Darbuka and melody | about 6 dB under the snare, slightly off centre |

**Darbuka layer.** Drums are written first. The darbuka then comes from the maqsum template with the existing pattern
code and is thinned: fillers that collide or blur a roll go, main strokes stay, so the rhythm remains recognisable. The
drum is tuned by at most 3 semitones toward the root or fifth. A style value plays the maqsum at full or half rate; at
144 and above, full rate is busy and half rate is likely better. No musician has checked any of this, and the template is
still unverified.

**Stems.** 24 bit WAV per track, after its effects and before the master, all of the full song length. They add up to
the mix before the master, so they are not sample equal to the finished WAV. A full set is about 390 MB (11 stems of 2
minutes), so stems are made on request and never stored.

## 5. Data flow, contracts, editor, demo

### Flow

```mermaid
flowchart LR
  style[style file] --> gen[song generator<br/>standard library]
  gen --> song[Song]
  song --> midi[MIDI writer]
  song --> engine[render engine<br/>numpy]
  sounds[sounds and patches] --> engine
  engine --> mix[mix.wav]
  engine -.on request.-> stems
  song --> json[beat.json 5]
```

The job path does not change: POST, job and outbox row, queue, worker, S3, event, SSE. The worker stores `beat.mid`,
`beat.wav` and then `beat.json`, as today, and the sounds under their checksum.

### Contracts

| Contract | Change |
| --- | --- |
| `beat.job.requested.v5` | `styleId`, `bpm`, `key` or null, `seed`, `density`, `variation`, `darbuka` (kit or null), `modelVersion`, `soundSet` |
| `beat.render.requested.v4` | the edited sections, arrangement and mix |
| `beat.file.v5` | the song model: sections, clips, arrangement, mix, style, sound set, checksums |
| `beat.job.completed.v1`, `progressed.v1`, `failed.v1` | unchanged: MIDI and WAV are still the two artifacts |
| `style.v1` | new schema in `styles/` |

Stems need no contract: the browser makes them with the same engine (below), and so does the command line. Old schemas
stay, as deprecated. The REST API gets `GET /styles` and new fields; the database one migration (`style_id`, `song_key`,
`darbuka`, `usul_id` optional). The model version of the new generator is `song-v1`. During phases 1 to 4 all style and
sound ids end in `-draft` and may change.

An edited song is a few hundred KB as JSON at most. A cap of 10000 notes per song replaces the 1024 of today.

### Editor

- Section tabs and a strip for the arrangement.
- Drum grid (the existing grid, with a zoom for rolls) and a piano roll for 808, chords and melodies, with a switch for
  slides.
- Per track: mute, solo, volume, "new take" (a new seed for this layer only), and sound choice.
- Undo, loop one section, play the song. Download WAV, MIDI, stems.
- Later or never: automation curves, effect settings, free arrangement, audio import, tempo change.

### The same Python code in the browser

Yes, with numpy, if rendering is done section by section. Measured on the development PC (16 threads) with a stand-in
render of 7 tracks, reverb, delay, filters and a limiter, written without care for speed:

| | 8 bars (13 s of audio) | 64 bars (107 s) |
| --- | --- | --- |
| CPython, numpy 2.5.5 | 2.5 s | 22 s |
| Pyodide 314.0.8 under Node 24, numpy 2.4.6 | 2.4 s | 20 s, 1.1 GB of memory |

- Python was ready in 2 s and numpy imported in 0.6 s.
- About 70 % of the time was the pad, which the stand-in computes again for every chord. The other tracks took 0.03 to
  0.2 s each per 8 bars.
- The first attempt failed on the 64 bars: one intermediate array did not fit in the 32-bit address space. So the engine
  works in sections, in float32, and keeps finished stems, not whole-song temporaries.
- This ran in Node, not in a browser. The real browser was measured in phase 1, see section 7. Phones are likely several times slower and are
  not measured.
- **Size:** numpy adds a 3.0 MB wheel to the 9.0 MB of today. With all sounds the demo would pass its old limit of 15 MB.
  Decided: the demo need not carry all layers, and sound quality is never lowered for its size. It may offer fewer layers
  or styles, with the same files as everywhere else. scipy would add 14 MB and is not used.

Preview in the editor, in the full studio and the demo: a web worker runs the engine, keeps one stem per track and
section, renders only what an edit touched, mixes, and hands the loop to the existing player. Target: a drum or melody
edit is heard within 0.5 s; not measured yet. Python and browser results may differ in the last bits, as today; a test
compares them with a tolerance.

## 6. Variety

Two seeds must give beats that a listener tells apart at once. The seed chooses key, tempo in the range of the style,
progression, drum cells and rolls, 808 rhythm, motif, sounds and patches, arrangement and texture. One style keeps a
family likeness: that is what a style is.

The sound matters most to the ear, so each style needs a pool: at least 4 kicks, 4 snares or claps, 3 hat sounds, 3 808
patches, 4 pad and 6 lead patches.

| Dimension | Two beats differ if |
| --- | --- |
| Key and mode | not equal |
| Tempo | 3 BPM or more apart |
| Chords | another progression |
| Rhythm (kick, 808, hats of the hook) | Jaccard distance of (step, lane) above 0.4 |
| Motif (intervals and onsets) | normalised edit distance above 0.5 |
| Sounds | at least 3 of kick, snare, 808, pad, lead differ |

- A pair is **clearly different** if at least 4 of the 6 hold. A test generates 200 seeds per style and asks for 95 % of
  all pairs, and no pair with equal motif and rhythm.
- A second test: notes stay in key, the 808 in range, no bar without a kick in a hook. Variety must not be bought with
  nonsense.
- The numbers are a proxy. The check that counts: 8 beats per style as files without names, and the user marks those that
  sound alike.

## 7. Phases

Every phase ends with audio files to listen to. The next one starts after approval.

Order changed on 2026-12-29: song structure (phase 4) is built before chords and melody (phase 3). The numbers keep
their meaning, the rows are in the order of work.

| Phase | Content | Layers that arrive | You listen to |
| --- | --- | --- | --- |
| 1. Sound test | engine core; one hand-written 8 bar loop per style; CC0 drums, synth 808 with slides, hat rolls, pad, atmosphere, main and counter melody, texture, transitions; reverb, delay, sidechain, limiter; render time in a real browser | a first version of every layer | per style: a loop with all layers, its stems and MIDI; variants that change one thing each: sampled or synthesized drums, 808 saturation, pad, melody sound |
| 2. Rhythm generator | style file v1, drum cells, rolls, 808 follow, keys, seed streams, variety test for rhythm and sound | drums and 808 final | 8 seeds per style |
| 4. Song | sections, arrangement, transitions, beat switch, textures, full song export | texture, transitions | 4 full songs per style |
| 3. Harmony | progressions, pads, motif and counter melody, voice room | pad, atmosphere, main and counter melody | 8 seeds per style, one with your rough vocal |
| 5. Studio | contracts, backend, worker, create, play, download with stems, demo; the usul path is removed | | songs made in the studio, compared with phase 4 files |
| 6. Editor | section editing, grid and piano roll, mute, solo, new take | | a beat you edited yourself |
| 7. Darbuka | toggle, thinning, tuning, mix, full and half rate | darbuka | 4 songs per style with and without |
| 8. Optional | more styles; ML | | |

**Phase 1** is the shortest way to the question that matters. No style schema, no generator, no contracts, no UI: a
command (`usul-beat sound-test`) writes files to `output/sound-test/`. If two rounds of work on the sound do not reach a
loop you would rap on, stop and decide about the sound source before anything else is built.

### Phase 1, what was built

Built on 2026-12-29. Nobody has listened to the files yet, so the gate above is open.

- `worker/src/usul_worker/engine/`: the engine, numpy only. `sound_test_loops.py`: the two loops, written by hand.
  `sound_test.py`: patches, levels and variants. All values are start values.
- 20 CC0 sounds, 6.15 MB, in `worker/sounds/draft/`, made by `tools/build_sound_set.py`.
- `usul-beat sound-test` writes per style: the loop, four variants, the background layers alone, stems, MIDI and
  `measurements.txt`. The files are not in git.
- The 808 is synthesized. Vocal chops and a half rate or full rate darbuka are not part of it.

Measured on the 12 listening files: all -10.4 LUFS, true peak at most -1.0 dBTP, no sample at full scale, no step at
the loop point, 808 within 1 cent of the written note, side signal below 120 Hz more than 40 dB under the mid signal.
In the first 80 ms of a kick the 808 is 7 to 9 dB under it below 120 Hz. These numbers find faults. They do not say
that anything sounds good.

Render time in headless Chromium 161 on the development PC, 8 bars, all layers, one thread:

| | Dark (13.3 s of audio) | Hard (11.3 s) |
| --- | --- | --- |
| Stems | 10.6 s | 7.5 s |
| Loudness search and master | 5.0 s | 4.2 s |
| One stem again, after an edit | 1.6 s | 1.1 s |
| Master alone | 0.9 s | 0.8 s |

Python was ready in 1.7 s, the memory of the Python runtime reached 406 MB. A full song is about eight times as long,
so the section cache of section 5 is needed, and the loudness search must not repeat the whole master five times.
Phones were not measured.

### Render speed

Measured on 2026-12-29 on the development PC, the round 2 takes, one thread. Before and after on the same day, with
the same code paths timed. Browser: headless Chromium 161, Pyodide 314.0.8, numpy 2.4.6.

| 8 bars, all layers | Browser before | Browser after | CPython before | CPython after |
| --- | --- | --- | --- | --- |
| Dark, 12 stems (13.3 s of audio) | 26.4 s | 8.7 s | 24 to 25 s | 8.5 s |
| Hard A, 8 stems (11.3 s of audio) | 14.5 s | 4.0 s | 14 s | 4.1 s |
| Dark: loudness search and master | 6.8 s | 1.9 s | 6.7 s | 2.1 s |
| Dark: melody stem again, after an edit | 2.1 s | 0.6 s | 1.9 s | 0.6 s |
| Memory of the Python runtime | 406 MB | 487 MB | | |

Where the time went: drum hits synthesized again for every note; filter curves, filter kernels and room spectra
computed again on every call; the loop extension built with a modulo per frame; a delay of six filter runs; a drive
search that ran the whole master five times; a floating modulo in the oscillator. The drive is now searched without
oversampling and true peak and corrected once with the whole master.

The sound is the same within rounding and the drive value: against a render of the old code, every file differs by
-49 dB or less, most by -77 dB. `test_sound_fingerprint.py` compares band energies over time with a reference
recorded from the old code.

The 2.4 s of section 5 came from a stand-in with 7 simple tracks, most of whose time was one pad. It was not a
realistic estimate for these layers. What is left is mainly Fourier transforms; the next large step would be
rendering stems in several workers at once, which belongs to the editor (phase 6) and is not built.

### Round 1, what the user said

Heard on 2026-12-28.

- Dark: the user would rap on it. The computed drums are better than the recorded ones. The harder 808, the main pad
  and the piano melody are better than their alternatives. The melody sounds lonely.
- Both: the crackle of the texture is annoying.
- Hard: not good enough, it sounds like video game background music.
- The licence of the Versilian library as a whole is accepted (ADR 0016).

### Round 2

Built on 2026-12-29. Heard the same day, see below.

- Both styles use computed drums. The texture layer is off. Stems without drums or cymbals carry no noise: the air
  noise of the atmosphere, the breath counter melody and the noise risers are gone, and a test looks for flat spectra.
- Dark: the piano plays the melody, the 808 is the harder one. Three support layers are new: an answering melody, the
  melody an octave down, a soft pluck. Variants add them one at a time, one has the bell instead of the piano.
- Why hard sounded like a game, from its instruments, not from a listening test: square waves in lead, pad and blips,
  a lead reduced to 40 amplitude steps, a melody above C5 in short notes, falling FM "zaps", a pad cut into eighth
  notes, and everything playing all the time. All of it was removed.
- Hard now has three directions, each its own loop. A: weight (sliding 808, a two note brass motif, bowed metal).
  B: machine (broken kick, clipped 808, struck metal, low strings, tape stops). C: void (one kick, long 808, low piano
  with reverse reverb, a dark choir-like pad). The choir is filtered saws, not a voice.

### Phase 2, what was built (dark only)

Built on 2026-12-29. Heard the same day, see below.

- `styles/dark-atmos-draft.yaml` with `styles/schema/style.v1.schema.json`. Format 1 holds what phase 2 uses: tempo,
  harmonic minor, the chord roots, kick cells, turns, snare pickups, hi-hat pulses and rolls, 808 rules, sound pools
  and 808 patches. Layers, sections, arrangements and mix of section 2 are not in the file yet.
- `beat/rap.py`, standard library only: a random stream per decision. `style_render.py`: the sound of round 2 with the
  drums, 808 and sounds of the seed. `usul-beat rhythm` wrote seeds 1 to 8 with and without the harmony layers.
  Both were replaced by the song structure below.
- Sound pools: 4 kicks, 4 snares, 4 hats, 4 808 patches. The first of each was chosen by ear, the other 12 are new.
  Pad, piano and support layers are the chosen ones and do not vary.
- Progression and melodies are those of the hand-written loop, moved to the key. They arrive in phase 3.

Variety over 200 seeds (19 900 pairs), tested: key differs 92 %, tempo by 3 BPM or more 73 %, rhythm (Jaccard
distance above 0.4) 99 %, at least 2 of the 4 sounds 95 %. **At least three of these four: 96.0 %**, no two seeds with
the same rhythm. This replaces "4 of 6" of section 6 until chords and motifs vary. The numbers do not say that two
beats sound different to a person, least of all while they share one melody.

### Choices made on 2026-12-29 without asking

The user was away. Each took the option that is easiest to undo.

| Open point | Taken |
| --- | --- |
| Does the dark main loop get the new support layers? | All three are in `1-main`, variants add one each, `6-alone` has none |
| "A low octave or harmony" | The low octave only, no harmony voice |
| Noise in the dark transitions | The noise riser was removed, the cymbal and the reversed cymbal stay |
| Sound of the 8 seeds | The round 2 main, with all three support layers |
| Melody of the 8 seeds, before phase 3 | The hand-written one in every seed, plus a version with drums and 808 only |
| Variety criterion without chords and motifs | At least 3 of key, tempo, rhythm, sounds |
| Variety of pads and leads | None: only the chosen pad and piano are used |

### Round 2 and the dark seeds, what the user said

Heard on 2026-12-29.

- Dark rhythm alone: 7 of 8 seeds "very good", one "good". **The rhythm is approved.**
- All 8 seeds sound alike, like faster versions of each other. The variety test passes, so it measures the wrong thing.
- With all layers the seeds sound like background or game music. The support layers (answering melody, octave, pluck)
  add nothing and keep that character. The bell melody is preferred to the piano.
- Dark main loop: good, no noise anywhere.
- Hard: all three directions are very good, **A is chosen.**
- Both styles: a long version needs transitions instead of the same loop all the way.

Decided: the bell plays the dark melody, sparse, in short phrases with rests. The piano and the three support layers
leave. Hard gets a rhythm generator in direction A. Full songs come next.

### Song structure and variety, what was built

Built on 2026-12-29, both styles. **Nobody has listened to it.**

- **Grooves.** A style file holds six grooves: kick cells, backbeat, hats, rolls, percussion, 808 behaviour and two
  sounds per role. Dark: `classic` (the approved rhythm), `bounce`, `void`, `triplet`, `drill`, `drive`. Hard, all
  around direction A: `weight` (as heard), `stomp`, `lurch`, `broken`, `gallop`, `void`. Five dark and five hard
  grooves are new. The grooves are dealt like a deck, so seeds that follow each other never share one.
- **Harmony** is still written by hand, in the style file. Dark: one progression, warm or choir pad, one of five sparse
  bell motifs. The piano and the three support layers are gone. Hard: one of three brass motifs and the metal groans.
- **Form** (`beat/arrange.py`). Dark: intro 8, hook 8, verse 16, hook 8, verse 16, hook 8, outro 8. Hard: intro 8,
  hook 8, verse 16, hook 8, switch 16, verse 16, hook 8, outro 8. About two minutes. The switch has another groove,
  other sounds and another motif at the same tempo and key.
- **Transitions.** Drop-outs, fills and the thinning of intro and outro are in the notes, so the MIDI file has them.
  Tonal riser, reversed cymbal, impact, crash, filter sweeps and a tape stop are made by the renderer. No noise riser.
- **Voice room.** A verse has no motif, and pad, drone and groans are dipped around 2.2 kHz. A test asks that the 1 to
  4 kHz of everything but drums and 808 is at least 4 dB below the hook.
- **Render** (`song_render.py`): each part once, with a tail, then laid after each other. One gain per instrument,
  taken from the hook. Stems of a song are not written yet.
- `usul-beat song-test` writes three songs per style with MIDI, and the drum and 808 loops of seeds 1 to 6.
- The style format changed (grooves, music, sections, arrangement, mix). It is version 1 still: the ids end in
  `-draft` and nothing outside this repository reads it.

**The variety measure was wrong.** It counted key, tempo and any change of a hat step, and passed on seeds heard as
one beat at other speeds. It now ignores key and tempo and asks for at least three of: kick places, 808 movement, hat
line, snare and percussion places, sounds far apart (`variety.py`). The eight heard seeds are kept as test data:
none of their pairs passes. Of 200 seeds, pairs of different grooves pass in 99.6 % (dark) and 97 % (hard), **pairs
of one groove only in 19 % and 23 %**, all pairs in 87 % and 85 %. The 95 % of section 6 is not reached: with six
grooves one pair in six shares one. More grooves would raise it. The measure is set against one listening session and
says nothing about harmony or about the full mix.

The old computed hats were part of the cause: three of the four were nearly the same sound.

### Approved sound and the polish after it

Heard on 2026-12-29: all six songs of the song test 5 of 5, eleven of twelve loops 5 of 5, all usable for rap. Tag
`rap-approved-1`.

From now on an approved seed sounds the same: `tests/test_approved.py` holds the six songs and twelve loops, as notes
and as audio. New ideas are new variants. What was asked to change is listed in `tests/data/approved_changes.json`,
and the hooks of the dark songs may not be in it. **The changes below have not been heard.**

- Transitions: the snare builds up to a hook over the drop-out, the first notes of the next part swell in backwards,
  the impact is in the key, a soft boom opens a verse.
- Verses: soft percussion from bar 9, the motif answers in two bars, pads and drones open and close.
- Hard songs differ by colour, which comes with the groove: brass and metal (direction A), low strings and growl (B),
  low piano and choir (C). The rhythm of the loops is not touched by this.
- Hard outro: the drums and 808 of the hook, a crash and a soft boom in place of the loud boom.
- Hard loop 2, a glitch near second 15: no 64th rolls with the long hat, no 808 notes a step apart, no double kick.
  The cause was found in the notes, not by ear.
- Hard loop 5, sharp clicks: a lower and softer rim, a rounder kick.
- A new variant `dark-atmos-rich-draft`: low strings, a choir behind the pad, bowed metal. It extends the dark style
  and keeps its rhythm.

### After the studio and the polish were heard

Heard on 2026-12-29, tag `rap-approved-2`: transitions and verses are good. Three faults were left, songs stay the same for
too long, the rich variant cannot be told from the normal one, hard songs are only somewhat different. **What follows has
not been heard.** The generator is `song-v2`.

The faults were looked for in the audio this time: sudden rises per band in the file and in each stem, then the note there.

| Heard | Cause | Change | The same cause elsewhere |
| --- | --- | --- | --- |
| Hard song 1, a click at the outro | a pickup on the rim, alone after the last clap, a moment before the drums stop | the last bar before the drums stop has no roll and no pickup | every outro with pickups; the rule is for all songs |
| Hard loop 2, stutter near 6 s and 16 s | three kicks a step apart duck one 808 note three times (5.7 s); a ghost clap a step before a kick (4.9 s, again at 16.6 s) | in the groove `broken`, kicks are two steps apart and there are no ghosts | hard song 2 has this groove. Dark 3 and hard loop 6 have runs of kicks into the first beat, and dark 2, 3, 4 and hard loop 6 a ghost before a kick: heard as they are and rated 5 of 5, so they stay |
| Hard loop 5, clicks | the soft rim of the last round as backbeat. A short tone brought to the loudness of a snare gets a very high peak | a covered snare, 4 dB down, 11 dB less between 300 and 1500 Hz; the metal hits 6 dB down | the rim was also a snare of the hard groove `stomp`, replaced. Dark loops 4 and 6 have a rim as backbeat, rated 5 of 5, so it stays |

- **Repeats.** The first intro, hook and verse are as before. The second hook stops for almost two beats, comes back with a
  cymbal, another motif and more layers. The last hook has all layers and half a bar without the low end. The second verse
  has two bars without drums. Every song has a break of four bars; longer ones also one of eight and one of drums alone.
- **Hard colours.** Five instead of three: brass, strings with short bowed notes in a dry room, piano with choir and a low
  bell in a large hall, a chanting choir, the bell alone. A colour brings its hall and its order of parts, of which there
  are three. New instruments are computed: horns, short strings, chant, bell.
- **Rich.** Strings that move inside each chord, an open choir an octave up, low horns that swell. Before, it was one held
  string note under the pad.
- The kick and the 808 of the hard hooks and all loops but 2 and 5 are unchanged, which the tests check.

### Studio, what was built

Phase 5 was built on 2026-12-29, see [its plan and result](phase-5-studio.md). The usul studio is removed from the
product and tagged `usul-studio-v1`.

## 8. Risks and answers

### What will probably sound bad

| | Why | What helps |
| --- | --- | --- |
| Drums are flat or thin | CC0 sources, simple processing | better files, layering, saturation; see section 4 |
| Pads and leads sound like a simple synth | they are one, written in numpy | detune, movement, long reverb; CC0 instrument notes |
| Melodies are correct and forgettable | rules have no taste | short motifs, repetition, many rests; "new take"; the user edits |
| "Experimental" sounds are tame | a fixed set of methods | resampling, ring modulation, glitch edits, chosen by ear |
| Master is quieter and less dense than released music | simple limiter, no engineer | accept it, deliver stems |
| Songs feel assembled | fixed section plans | arrangement variants, transitions, small changes per repeat |
| Two styles sound related | same engine, same drum sources | separate sound pools and patches |

### Other risks

- The effort of sound design is open ended. The gate after phase 1 limits what is lost.
- The demo may be too large or too slow on phones. Then it gets fewer layers, one style, or prerendered examples.
- Full songs make jobs longer (tens of seconds). The job timeout and the queue settings must be checked in phase 5.
- [ADR 0006](../adr/0006-data-licensing-policy.md) allows 2 MB of audio in git. This needs about 8 MB (ADR 0016).
- The name usul-beat-studio stops describing the product.

### Answers to the open questions

Given on 2026-12-28.

| Question | Answer |
| --- | --- |
| May the usul mode, 9/8 and the learned drums leave the product? | Yes, in phase 5, after a repository tag |
| References and DAW | References stay outside the repository. No DAW is chosen, nothing may depend on one |
| Paid sounds or design time? | Not for now. Ask again after phase 1 |
| Vocal chops | None |
| Public browser demo with all layers? | Not needed. Sound quality is never lowered for its size |
| Darbuka in half rate | May be tried in phase 7 |
| Is the Versilian library as a whole enough as a licence statement? | Yes (2026-12-29) |
