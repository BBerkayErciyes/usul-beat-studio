# A full editor for songs

A design of 2026-12-30. **Phase 0 was built and measured on the same day, and it misses three of its limits: memory, the delay in parts with a moving filter, and
loudness. So nothing after it is built, and the editor keeps its present method.** Numbers and reasons: [editor-playback.md](../validation/editor-playback.md).
Its piano roll was built later with that method: [editor.md](editor.md), section 9. The text below is the design as it was before. It continues [editor.md](editor.md), whose editor for drums and 808 exists in
[pull request 26](https://github.com/BBerkayErciyes/usul-beat-studio/pull/26). Numbers marked *measured* come from the engine of this
repository, section 3 says how. Sources are in section 13.

**In short.** The Python engine stays the only thing that makes sound. It renders single notes, the browser adds them up. Measured, that sum
equals the track of the export up to -100 to -140 dB, for drums, keys, melodies and, phrase by phrase, the 808. So an edit needs
no new render, only an addition, and no second synthesizer is written. Pads and some textures are the exception and follow about a
second or three later.

## 1. Goal

A person opens a generated song and changes everything in it: every note of every layer, the order of the parts, levels and effects. It has
to feel like a DAW: a change is heard at once, nothing is lost, and the keyboard does everything.

| Asked for | Section |
| --- | --- |
| Piano roll for melody, chords, 808; drum grid; velocity | 6 |
| Swing, quantize, multi select, copy and paste | 6 |
| Timeline of the parts | 7 |
| Mixer and effects for each layer | 8 |
| Instant playback, close to the export | 3, 4 |
| Autosave | 9 |
| Keyboard shortcuts | 10 |

Not in it: recording instruments as audio, third-party plugins, automation curves drawn by hand, working together at the same time, and
opening songs from other programs. MIDI and stems go out, as today. The voice stays in its own panel.

The promises that exist do not change: a song that is opened and saved without a change has the same bytes, the original stays, and approved
songs and sounds stay as they are.

## 2. How others do it

What the manuals say, and what is taken from it:

| | How it works there | Here |
| --- | --- | --- |
| **FL Studio**: patterns | A pattern is placed several times in the playlist, "Make unique" separates one place [1] | The model for hooks that repeat, section 7 |
| **FL Studio**: piano roll | Notes of other channels are shown behind the own ones (ghost notes, Alt+V). A lane below edits velocity, pan and pitch. Snap limits all edits [2] | Ghost notes and a velocity lane |
| **Ableton Live**: notes | Ctrl+drag copies, Ctrl+U quantizes with an amount in percent, `0` silences notes, `B` draws. Scale highlight and fold to scale. Several clips can be open at once [3] | Amount in percent, silenced notes, fold to scale |
| **Ableton Live**: groove | A groove has timing, random and velocity amounts and is heard before it is written into the clip with "Commit" [4] | Swing with a preview, written as one undoable step |
| **Soundtrap** (web) | Quantize for a region, or for chosen notes in the piano roll [5] | The same two ways |
| **openDAW** (web, open source) | Its audio engine is Rust, compiled to WebAssembly [6] | Option E below |
| **WAM-Studio** (web, research) | Web Audio, WebAssembly and a plugin standard [7] | Shows that the platform is enough |

Three lessons:

1. All of them play in real time from the notes, with the same engine that exports. "What you hear is the export" is no feature there, it
   comes for free. Here the engine renders pieces and is not real time, so it has to be designed.
2. Notes are cheap and sound is expensive. DAWs answer this with frozen tracks: a track becomes audio, and editing it means rendering again.
   Our pieces (`pieces.py`) are frozen tracks.
3. The gestures are the same everywhere: drag for a frame, Shift adds, Ctrl+drag copies, Ctrl+D repeats. A new gesture here would be a mistake.

Not found: how BandLab, Soundtrap or Audiotool make their export file. No public description was found, so nothing is claimed.
openDAW is under the AGPL [6]: it can be studied, its code cannot be copied into a product that is not under that license.

## 3. The key decision: who makes the sound while editing

### What the engine allows, measured

The first hook (8 bars) of three songs, seed 3, CPython with one thread on the development laptop. Each track was rendered as today, and
then as the sum of its single notes, each rendered alone in a short piece and added at its place. The difference is the largest sample of the
difference against the largest sample of the track.

| Track | Whole track, 8 bars | One note alone | Sum of notes against the track |
| --- | --- | --- | --- |
| Kick, snare, hats, percussion | 0.11 to 0.42 s | 0.06 to 0.18 s | -140 dB or less |
| Keys, lead | 0.94 to 1.14 s | 0.14 to 0.24 s | -140 dB or less, if the end is wrapped (below) |
| Melody (bells) | 0.81 s | 0.31 s | -100 dB, if the end is wrapped |
| 808, note by note | 0.53 to 0.97 s | 0.17 to 0.27 s | wrong: a note is cut where the next one starts |
| 808, phrase by phrase, each knowing the next start | | not measured | **-140 dB** (two songs) |
| Pad | 2.3 to 2.5 s | 0.5 to 0.8 s | wrong: every note takes the next random phases, and the filter moves over the whole part |
| Atmosphere, haze | 1.0 to 1.1 s | 0.4 to 1.2 s | wrong, the same kind of reason |

Why it works: filters, echoes and rooms treat a sum as the sum of what they do to each part. Only distortion does not, and in the 808, where it
is, two phrases never sound together. -140 dB is about the rounding of 32 bit numbers.
One detail matters: the engine renders a piece as a circle, so what rings past its end comes back at its start. A sum that cuts this off instead is
only -75 to -86 dB close for the melody and one of the leads. So the composer has to wrap too.

Also measured: adding up the finished tracks of a part takes 0.05 to 0.08 s. The master takes 0.75 to 1.4 s, and finding its level 2 to 4 s.
A preview that only clips softly, as the one of pull request 26, differs from the mastered loop by samples that are only 3 to 4 dB below
its peak. So the present preview has the right sounds, but its loudness and density can differ from the export. That was
measured, not heard. All tracks of all parts of a two minute
song are 320 to 390 MB, too much to keep in a page.

Not measured: these times in a browser. Earlier, Pyodide needed about as long as CPython for one test render (rap-beat-maker.md), so
the same order is expected.

### Options

| | Heard after an edit | Same as the export? | Cost |
| --- | --- | --- | --- |
| **A. Synthesizers in Web Audio** | At once | No. Every instrument, filter and room is written a second time. The built-in nodes also differ between browsers and processors [8] | 2,100 lines of engine again, for ever two of everything. This is what ADR 0015 ended |
| **B. Render on the server** | 0.2 to 2.5 s for one track, plus network and queue | Yes, the same code | Every edit of every user costs processor time. No demo, no work offline. One worker makes one song at a time |
| **C. The engine in the browser, track by track** (pull request 26) | Measured 0.4 to 0.9 s, 2 s and more for a pad | Yes, except for the master | Exists. Too slow to feel like an instrument, a whole song does not fit in memory |
| **D. The engine makes notes, the browser adds them** | Known note: well under 0.1 s expected. New pitch: 0.1 to 0.3 s. Pad: 2 to 3 s | Yes for most tracks, at -100 dB or less. Others are replaced by the exact piece | One new part that adds and multiplies. Rules for what can be added |
| **E. A new engine in Rust, for browser and server** | At once, also for knobs and pads | Yes, one code again | 2,100 lines rewritten, every approved song becomes another file and has to be heard again. A new language in the project |

### Recommendation: D, on top of C

- The engine that was approved is not touched and stays the only source of sound. Nothing has to be heard again
- C stays as the second line: whatever cannot be added is rendered as a whole, as today, and replaces the first sound when it is ready
- D is small enough to try before the rest is built (phase 0), and if it fails, C still works
- E is the right answer if one day effects and synthesizers have to move in real time for paying users. D does not block it: the parts
  above the engine stay the same

**B stays for the final file.** The export is made by the worker, as every song, in the demo by the same code in the browser.

## 4. How close is the preview, and how is that proven

Three levels, each with a number that CI checks. The limits are proposals until phase 0 has measured them.

| Level | What is compared | Limit |
| --- | --- | --- |
| Track | Sum of notes against `Piece.render()`, every instrument, drum and 808 of the catalogue | -80 dB |
| Part | Added tracks with levels, ducking and effects, before the master, against `_bus` of the engine | -60 dB |
| Loudness | The part after the preview's limiter against the same bars of the exported file | 0.5 LU |

An instrument that fails the first level is not an error: a list in the engine names it, and it takes the slow way. The list is made by the test, not
by hand.

What the page does about the rest:

- **The master.** The preview gets a limiter with the settings of the engine. Its drive is measured again by the engine when the person pauses for
  some seconds, so the level can move slightly then. "Finished mix" also has a glue stage, which the preview does not have
- **"As exported"**, a switch beside play: the engine renders the open part with everything, master included, and the person changes between both
  at the same place of the bar. This is the honest answer to "is this what I get", 5 to 10 s after pressing it
- **Slow tracks** show a small mark until the exact sound is in place. Nothing is silently different

## 5. Architecture

```
 page (React)                                         web worker: engine (Python, exists)
 ┌──────────────────────────────────────┐             ┌────────────────────────────────┐
 │ views: timeline, piano roll, grid,   │   missing   │ renders one note, one phrase,  │
 │ mixer                                │   voices    │ one piece, or "as exported"    │
 │      │ operations      ▲ state       │ ──────────► │ through pieces.py              │
 │      ▼                 │             │             └───────────────┬────────────────┘
 │ song store: patterns, parts, mixer,  │                             │ samples
 │ undo, selection                      │                             ▼
 │      │ what changed                  │             ┌────────────────────────────────┐
 │      ├──────────────────────────────────────────►  │ web worker: composer (new)     │
 │      │                               │             │ keeps voices, adds them to one │
 │      ▼                               │             │ buffer per track and part      │
 │ autosave: IndexedDB                  │             └───────────────┬────────────────┘
 └──────┬───────────────────────────────┘                             │ buffers
        │ levels, mute, solo, position                                ▼
        │                                             ┌────────────────────────────────┐
        └───────────────────────────────────────────► │ AudioWorklet: mixer (new)      │
                                                      │ level, pan, ducking, effects,  │
 "Make a new song" ─► API ─► worker ─► WAV, MIDI      │ limiter, meters                │
                                                      └────────────────────────────────┘
```

- **Voice**: the sound of one note, or of one phrase of the 808, with its room, without ducking. Its key is what decides its samples: track,
  sound, pitch, length in samples, velocity for the 808 (its distortion depends on it), tune, tempo, hall, and for the 808 the distance to the next
  phrase. For all others velocity is only a factor. The end is cut below -90 dB
- **Composer**: adds voices to a buffer for each track of each part, and wraps their ends. It is not in the audio thread, so a slow
  moment is a later change and never a crackle
- **Mixer**: plays the buffers of the current part and the next one, multiplies and adds. A new buffer comes in with a fade of 5 ms at the same
  place. Own code in an AudioWorklet and not built-in nodes, because additions and multiplications of 32 bit numbers are equal in every
  browser, the built-in compressor is not [8], and the same functions can run in a test without a browser
- **Ducking** stays outside the voices, as the preview does now: a curve from the starts of the kicks. A new kick costs one addition and
  one curve. The snare ducks the hats before their room; whether doing it after the room stays under -60 dB is a question for phase 0
- **Moving filters of a part** (an intro that opens, a verse that breathes) change with time and work on the sum. The engine applies them to the
  finished buffer, so in these parts a change is heard first without the movement
- No SharedArrayBuffer: it needs special headers on every host, and passing buffers is fast enough

### Data flow of one edit

1. A note is dragged. The store applies one operation, the view draws the new state, the undo step stays open until the mouse is released
2. The store names what changed: pattern, track, old and new notes
3. The composer has both voices: it subtracts the old one and adds the new one, or adds up the track again, and sends the buffer
4. A voice is missing: the engine renders it first, ahead of all other work. The old sound stays until then
5. The track is on the slow list: the engine renders the piece. A newer edit cancels the wish for the older one, as `engine.ts` does now
6. 500 ms after the last operation the draft is written to IndexedDB
7. Idle time: the engine renders neighbours of what is used (the half steps and lengths next to the present ones), so that most edits find their voice

**Opening** is the weak place: today 20 s until the first sound. The finished loop of the song exists as a file, so it plays at once while
the engine loads, and voices are made for the open part first. Voices can also be kept in IndexedDB between visits.

**Memory.** Voices and buffers have a limit of 200 MB together, as the preview has now, the oldest go first. Buffers exist for the current part and the
next one, not for the song.

## 6. Notes

One view for notes, two forms: a **drum grid** with a row for each drum, a **piano roll** for everything with pitch. Pads and keys play chords, so
their notes can overlap; the 808 and melodies that slide cannot, and there a new note shortens the one before.

| Function | How |
| --- | --- |
| Draw, move, stretch | Click in an empty place, drag the note, drag its end. Snap: 1/4 to 1/32, triplets, off with Alt |
| Select | Frame, Shift adds, all notes of a pitch by its key, everything with Ctrl+A |
| Copy | Ctrl+C, X, V, at the play position; Ctrl+drag; Ctrl+D behind itself. Between parts, and between tracks with pitch |
| Velocity | A lane under the notes. Dragging over many draws a line, a selection moves together and keeps its differences |
| Quantize | Grid and strength in percent, for the selection or for all. Start, or start and end |
| Swing | 50 to 75%. Moves the second 16th of each pair, from the swing the part has to the new one. Late snares keep their lateness |
| Loosen | Small random moves of place and velocity from a seed, so that undo and redo give the same |
| Scale | Rows of the scale are marked, "only scale" hides the others, a chosen note moves by scale steps. Never forbidden |
| Chords | A click sets a chord of the scale (three or four notes) or one that the song has. Inversions with the arrow keys |
| Ghost notes | Notes of one other track behind the own, by default the 808 behind chords and the kick behind the 808 |
| Rolls, slides | As built in pull request 26 |
| Silence | A silenced note stays visible and is not played |
| Play in | Computer keyboard as built. A MIDI keyboard where the browser has Web MIDI: Chrome, Edge, Firefox, not Safari [9] |

Rules that hold for all: ticks stay whole numbers, 480 for a quarter, and 10,000 notes are the limit of a song. All functions are pure, from song to
song, as `song.ts` is now, so each has a test without a page.

**Drawing.** Only visible bars are drawn, at most about 300 notes. That is fine with normal elements, which screen readers and tests can
read. A canvas is used only for the small pictures in the timeline and for meters.

## 7. Timeline

The present model is a list of parts with their own notes, and an edit offers "every hook" or "only this part". That works for one hit and
gets confusing with moved parts and copied melodies. Proposed instead, as in FL Studio:

- A **pattern** holds the notes of one track for some bars. A **part** says for each track which pattern it plays
- Opening a song folds equal patterns into one. So the first two hooks share their kick, and the last hook, which is different, does not
- A change to a pattern is heard wherever it plays. The page shows the number of places, and **"Make unique"** separates this one
- What is lost: "change every bar that was equal, also in patterns that differ elsewhere". It stays as an operation of its own, because it is built

In the timeline a part can be moved, repeated, deleted, split and given another length in whole bars, a track of a part can be switched off, and an empty part can
be added. Start and end effects (riser, impact, tape stop) are chosen from the present list. The first hook decides loudness and headroom in the
engine, so a song needs one: when it is deleted, the next one takes the place, and the page says that levels can move.

The voice and the lyrics have places in the song. Moving a part would leave them behind. First version: the page warns. Later: they move along.

## 8. Mixer and effects

A strip for each layer: level (-60 to +6 dB), pan, mute, solo, meter. Mute is saved, solo is only for listening. Level multiplies the stored
`gains`, which exist since pull request 26.

| Effect | Live in the preview | In the export |
| --- | --- | --- |
| Level, pan, width | yes | multiplication |
| Equalizer: low cut, three bands, high cut | yes, recursive filters in the mixer | the filters of `dsp.py` with the same coefficients |
| Echo, in note values | yes | `dsp.echo` |
| More or less room | yes, after the engine gives room and dry sound apart | the same two parts |
| Ducking under the kick: depth, length | yes, it is a curve | `dsp.duck` |
| Distortion, compressor | no: the engine renders the track, 0.2 to 1 s | one new function in the engine |

**This is the one place where arithmetic exists twice**, in the mixer and in Python: ADR 0015 has to be changed for it, openly. The list is short,
closed, and linear, so the test of section 4 can compare it exactly. What is not linear is never written twice.

With all strips at their start values the engine takes the present way, so nothing changes for songs that nobody mixed.

## 9. Data, saving, contracts

- **Draft** (browser): notes, parts, mixer, and the last 200 steps of undo, in IndexedDB, 500 ms after a change and when the page is hidden. About 60 KB
  for each state. Opening the song again asks nothing and shows "Unsaved changes from 14:05", with a way back. A second tab of
  the same song can only look (Web Locks)
- **Song** (server): "Make a new song" stays the only way to a file. It is a new job with a parent, as now (ADR 0019)
- **Versions**: each made song is a version. The page lists them by `parentId`
- **Later**: drafts on the server, when there are accounts. The browser may delete its storage; the page can ask it to keep it, and offers the draft as a file

| | Now | New |
| --- | --- | --- |
| Song format | 1: parts with notes, `gains` | 2: `patterns`, parts that name them, `mixer`. Format 1 is read and folded |
| Contracts | `beat.render.requested.v4`, `beat.stems.requested.v4`, `beat.file.v9` | v5, v5 and v10. The released ones stay |
| Rules | `SongRules.java`, `beat/edited.py`, `song.ts` | The same three, with shared examples: no pattern missing, lengths fit, effects inside their ranges |
| Engine | `Piece`, `Preview` | A piece for one voice, room and dry sound apart, strip effects, the list of slow tracks |

The byte promise stays the first test: format 1 in, format 2 out, unchanged, same bytes as the original.

## 10. Keyboard

Commands follow the letter on the key, playing follows its place, so both work on Turkish Q, Turkish F and English keyboards. `?` shows this list.
Every action also has a button: a shortcut is never the only way.

| Keys | Action |
| --- | --- |
| Space, Shift+Space | Play and stop, play from the start of the part |
| Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z | Undo, redo |
| Ctrl+C, X, V, D | Copy, cut, paste, repeat behind |
| Ctrl+A, Esc | Select all, nothing |
| Delete | Remove |
| Arrows | Move by one step or half step, without a selection move the cursor |
| Shift+Up, Shift+Down | An octave, in the drum grid velocity, as now |
| Alt+Left, Alt+Right | Without snap |
| Shift+Left, Shift+Right | Shorter, longer |
| Ctrl+Up, Ctrl+Down | Velocity |
| Q, Shift+Q | Quantize, its settings |
| B | Draw or select |
| 0 | Silence the chosen notes |
| M, S | Mute, solo of the layer |
| 1, 2, 3 | Notes, timeline, mixer |
| Tab, Shift+Tab | Next field, as on every page. Not changed |

Playing with the letters needs its own mode (`K`, as now a button), because the same letters are commands. In it only space, Esc and keys with Ctrl are
commands. Ctrl+W, T and N belong to the browser and are not used.

## 11. What pull request 26 gives

| Part | Use |
| --- | --- |
| `beat/edited.py`, `SongRules.java`, table `song_edit`, `POST /jobs/{id}/edits` | Kept, format 2 added |
| Engine in a web worker, loading, queue with outdated requests (`engine.ts`, `editor.worker.ts`, `python/load.ts`) | Kept, with a request for one voice |
| `Preview` in `editor.py`: ducking taken out of pieces, 200 MB limit | Kept, it is the slow way and "as exported" |
| `song.ts`: change with scope, swing, rolls, monophonic, slides | Kept, moved from parts to patterns |
| `draft.ts`: undo and redo with gestures | Kept, written to IndexedDB |
| `useInstrument.tsx`, `keys.ts`, `useSounds.ts` | Kept. The single sounds of `useSounds.ts` are the first voices |
| `Player.playLoop` | Replaced by the mixer in the editor, stays for songs |
| `CellGrid.tsx` | Kept for drums. `BassGrid` is replaced by the piano roll |
| `SongEditor.tsx` | Split: 700 lines hold too much for four views |

## 12. Phases, risks, questions

Each phase ends in something that can be used, and is approved before the next one starts.

| | Content | Usable at the end | Size |
| --- | --- | --- | --- |
| 0 | Voices, composer, mixer with limiter. Test of section 4 for every sound. Measured in Chromium, Firefox and WebKit: time, memory, opening | The present editor, with instant changes and a preview as loud as the export | medium |
| 1 | Piano roll for 808, melody and keys; select, copy, velocity lane, undo; autosave | All layers with pitch can be edited, and nothing is lost | large |
| 2 | Quantize, swing, loosen, scale, chords, ghost notes; pads by the slow way | Chords, and correcting what was played | medium |
| 3 | Format 2, patterns, timeline, playing the whole song | The order of the song | large |
| 4 | Mixer: level, pan, mute, solo, ducking, meters | An own balance | medium |
| 5 | Effects: equalizer, echo, room, then distortion and compressor | An own sound | large |
| 6 | Phones, MIDI keyboard, help, tests with users | For everybody | medium |

Phase 0 decides: if sums miss the limits or a browser is too slow, the design falls back to option C, and phases 1 to 4 still work, with changes
heard after 0.4 to 3 s.

**Risks**

| Risk | Answer |
| --- | --- |
| Too many voices: a hat roll has 57 different ones in one hook, because each velocity and tune differs | Velocity is a factor and not part of the key, tails are cut, the limit is measured in phase 0 |
| The limiter sounds different from the one of the engine | It is compared in CI, and "as exported" exists |
| Safari and phones: memory and later sound | Measured in phase 0. If needed, phones get the drum grid, the timeline and the mixer only |
| The mixer grows into a second engine | A closed list, and a rule: only what is linear |
| Much work for something that nobody uses | Phases 0 and 1 first, then a test with people |

**Questions for Berkay**

1. Is the editor of pull request 26 useful at all? It has not been tried yet, and it is the base of all this
2. Is it fine that a new pad chord follows after 2 to 3 s? The alternative gives each pad note its own fixed phases. That is a new sound for every
   pad and has to be heard again
3. Patterns with "Make unique", or the present "every hook / only this part"?
4. May ADR 0015 be opened for the short list of effects in section 8, or should all effects be rendered by the engine and heard 0.5 to 1 s later?
5. Which comes first after the piano roll: timeline or mixer? The order above puts the timeline first, because the mixer needs format 2
6. For which screen is it made: a laptop from 1366 pixels, with less on a phone? That is assumed here
7. Should drafts ever be on the server? Without accounts everybody who opens the page would share them

## 13. Sources and what was not checked

Read on 2026-12-30:

1. FL Studio manual, [Playlist](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/playlist.htm)
2. FL Studio manual, [Piano roll](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/pianoroll.htm) and
   [its menu](https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/pianoroll_menu.htm)
3. Ableton Live 12 manual, [Editing MIDI](https://www.ableton.com/en/live-manual/12/editing-midi/)
4. Ableton Live 12 manual, [Using grooves](https://www.ableton.com/en/live-manual/12/using-grooves/)
5. Soundtrap, [How do I quantize a recording](https://support.soundtrap.com/hc/en-us/articles/115001655225-How-do-I-quantize-a-recording)
6. [openDAW](https://github.com/andremichelle/openDAW), README
7. WAM-Studio, [paper](https://ieeexplore.ieee.org/document/10704163), abstract only
8. [Audio fingerprinting](https://fingerprint.com/blog/audio-fingerprinting/): why the same Web Audio graph gives other samples elsewhere
9. [Web MIDI](https://caniuse.com/midi), browser support

- Logic Pro has the same functions ([freeze tracks](https://support.apple.com/guide/logicpro/freeze-tracks-lgcpf1cbfd51/mac)), but the text of its guide could
  not be read, so it is not in the table. What frozen tracks are is general knowledge and not from a source above
- The measurement covers three songs and the instruments in them, not the whole catalogue. Phase 0 covers all of it
- Expected times in the browser, memory and the size of the phases are estimates
