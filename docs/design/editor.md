# Editor

Built on 2026-12-30, not heard yet. What was decided and what differs from this design is in section 8. It replaces the part "Editor" of [rap-beat-maker.md](rap-beat-maker.md) for drums and 808, written after the
song model, the rhythms and the studio exist. Chords and melodies came on 2027-01-02, see section 9. The editor of the usul studio (tag `usul-studio-v1`,
[design](phase-4b-editing.md)) is the source for undo, leaving with changes, and keyboard handling.

How it could become an editor for all layers, with a timeline and a mixer: [pro-editor.md](pro-editor.md), a design.

## 1. What it has to fit

Measured on seed 3 of three styles, songs of 2 minutes, one process:

| | Dark | Drill | Boom bap |
| --- | --- | --- | --- |
| Notes, of them drums and 808 | 1700, 1423 | 1536, 776 | 989, 559 |
| All notes as compact JSON | 63 KB | 52 KB | 32 KB |
| Places inside a 16th, in ticks of 480 | 0, 30, 40, 60, 80, 90 | 0, 40, 60, 80 | 0 and 31 (swing) |
| Rendering one track of an 8 bar loop | 0.2 to 1.2 s | 0.2 to 1.7 s | 0.2 to 0.8 s |

Four facts of today's code decide most of the design:

1. **A song is a list of parts** (`arrange.Part`), each with its own notes. `hook`, `hook_lift` and `hook_last` are three parts with
   similar, not equal, notes. There is no shared clip that an edit could change once.
2. **Levels follow the notes.** The renderer measures each track in the hook and brings it to a fixed loudness. Take half of the hats
   away, and the rest gets louder. For a generated song that is right, for an edited one it is wrong.
3. **The kick is inside other tracks.** 808, pad, atmosphere, keys and some melodies make room for it, and that is part of their
   rendered piece. One kick more means five tracks again: about 4 s for drill, not 0.2.
4. **The recipe is not enough any more.** Style, seed and version give the song only as long as nobody edits it.

## 2. What the user does

A finished song gets "Edit". It opens one part of the song, the hook first, with the arrangement above it as today. The loop of this part
plays all the time, and every change is heard in the next round. "Save as new song" makes a job; the original never changes.

### Grid

- One row for each lane: kick, snare, clap, closed hat, open hat, percussion. 16 columns for each bar, 2 bars at a time on a laptop, 1 on
  a phone, with a strip of all 8 bars to move in.
- A click sets or removes a hit. Dragging up and down on a hit changes its velocity, which its height shows.
- A hit between the 16ths is drawn where it is. The cell can be split for one beat: triplets (40 or 80 ticks) or 32nds (60). The 64ths of
  rolls (30) can be seen and removed, not set one by one.
- **Rolls** are what makes hats of this kind, and nobody wants to click 12 hits. A selected cell offers the rolls of the style.
- New hits take the swing and the lateness of the groove for that step, so an added hit does not stand beside the feel.

### 808

One row of steps with pitch, a small piano roll of two octaves. Notes outside the scale are marked, not forbidden. It is monophonic:
a new note ends the one before. Dragging the end changes the length. "Slide" ties a note to the end of the one before, because the
renderer needs that; without a note before it, it is not offered.

### Which part changes

"This part" or "every hook" (verse, and so on). For the second, only bars that were equal before get the change. The page names the parts
that stay different. That keeps the last hook special, which was asked for in phase 7.

## 3. Keyboard

`KeyboardEvent.code` names the place of a key and not its letter, so Turkish Q, Turkish F and English keyboards work alike. The page
shows the letters of the real keyboard where the browser tells them.

| Mode | Keys |
| --- | --- |
| Grid, focus in a cell | arrows move, Enter sets or removes, Shift with up or down changes velocity, Delete removes |
| Play drums | `A` kick, `S` snare, `D` clap, `F` closed hat, `G` open hat, `H` percussion |
| Play 808 | `Z` to `M` white keys, `S D G H J` black keys, `,` and `.` octave |
| Everywhere | space plays and stops, Ctrl+Z and Ctrl+Y |

Drums and 808 use the same keys for different things, so the selected track decides, and the page shows the map of that track.
A pressed key sounds at once. With "Record" it is also written, moved to the nearest 16th by default (or triplet, or not at all),
with a delay setting as for [the voice](https://github.com/BBerkayErciyes/usul-beat-studio/pull/18). A computer keyboard has no
velocity: hits get the velocity of the groove at that step. MIDI keyboards are left out: Web MIDI is missing in Safari.

For the sound of a key, the page needs each drum as a short sound and the 808 at each of 25 pitches. The engine renders them once when
the editor opens (0.2 to 0.5 s for a drum track today, less for one hit).

## 4. Data

The edited song is stored whole: all parts with all notes, about 60 KB. The alternatives:

| | For | Against |
| --- | --- | --- |
| **Whole song** (recommended) | independent of the generator, one format to check, simple to render | larger messages, 10 to 60 KB |
| Recipe and changed tracks | small, and new sounds for other layers still work | the generator of that version must exist for ever, or old edits are lost |
| Recipe and a list of operations | undo and "same change in another song" for free | every operation is a promise for ever, and order matters |

A note stays what `beat.song.Note` is: tick, length, pitch, velocity, lane, slide, tune. The song has two things more:

- `gains`: the level of each track, measured once in the original. This answers fact 2, and the volume faders of a later version are
  a change of the same numbers.
- `edited`: which tracks of which parts a person has touched, so the page can show it and "back to the original" works for one track.

Contracts: `beat.render.requested.v4` with the song, sounds and gains, a new `beat.file` version with the notes, and `song_edit` in the
database with the parent. Limits, checked in Java and Python with the same examples: 10,000 notes, ticks inside the part and on the
grid of 10 (or the swing of the groove), 808 monophonic, a slide touches the note before, at least one note that can be heard. The
generator gets no new path: the worker builds a `Song` from the message instead of composing one, and everything after that is the same
code.

A test must prove the central promise: **a song that is opened and saved without a change has the same bytes.** The approved songs are
the cases.

## 5. Hearing a change

| | First sound after an edit | Cost |
| --- | --- | --- |
| **The engine in the browser** (recommended, ADR 0015) | 0.2 to 0.5 s for hats or snare, seconds for a kick | the first edit loads 24 MB, once |
| The worker for every edit | the same, plus the queue, and it blocks songs | none, but no editor in the demo |
| Samples in the browser, TypeScript | at once | a second renderer, which ADR 0015 ended |

The kick (fact 3) needs an answer in either case:

- **a.** Play the new kick at once and exchange the tracks that make room for it when they are ready. For some rounds an old gap can be
  heard where no kick is any more. Nothing in the engine changes.
- **b.** Take the ducking out of the pieces and apply it while mixing. In the code of today it is the last step of every track that
  makes room for the kick (`layers.py`), so the result should be the same samples, and all kick edits get fast. Only the hats, which make
  room for the snare, are ducked before their room. The pieces are kept as 32 bit floats, so the last bit can differ.

Recommended: b, as its own change before the editor, if the approved audio tests stay green without touching them. Otherwise a.

The preview plays 8 bars without the master, with the stored gains and a fixed drive. The saved song is mastered as always. So the preview
can be a little louder or quieter than the result, and the page says so.

## 6. How it touches the other open parts

- **Rhythm choice.** A new rhythm would overwrite edited drums. After the first edit of drums or 808 the field asks first.
- **Sounds of layers** can still be changed: a sound is not a note.
- **Finished mix**: the same option for the edited song.
- **Voice**: its place is found by the settings of the song. An edit keeps tempo and length, so the voice fits, but the edited song needs
  an own key, or two versions share one voice.
- **Ratings** store the recipe. For an edited song that would be wrong data. Either the rating holds the notes too, or edited songs
  cannot be rated. The second until somebody needs more.
- **Saved songs** need the notes in their folder, otherwise "make it again" gives the original.

## 7. Order of work

Each step is useful alone.

1. Song as data: write and read it, gains included, byte test with the approved songs. No page.
2. Render an edited song: contract, table, job. Tested with files.
3. The engine in a web worker in the full studio, with a loop of one part and the ducking answer.
4. Grid for drums, undo, save.
5. 808 row with slides.
6. Playing and recording with keys.

The largest risk is step 3: Python in the browser on a phone. If it is too slow there, the editor is offered on computers only.

## 8. Decisions

The three questions of the design were answered with its own recommendation, because Berkay was away. Each can be changed.

| Question | Chosen | Why |
| --- | --- | --- |
| Is "every hook" the right default, or "this part"? | This part, decided by Berkay on 2026-12-30 after trying it | A change stays where it was made. "All parts named Hook" is one click away: there only bars that were equal get it, and the page names the parts that stay different |
| May other tracks follow a new kick seconds later? | They do not have to: option b, in the preview only | The ducking is applied while the preview is mixed. The renderer of songs is untouched, so no approved test had to change |
| Clicking or playing first? | Clicking | It works with every device and is exact. Both are built, so the question decided only the order |

Built differently from the design:

- **Ticks.** Every whole tick inside a part is allowed, not a grid of 10. Swing and late drums put hits at other places.
- **`edited` is not stored.** The page compares with the generated song, so the list can never be wrong.
- **Gains only when something changed.** A song without a change is saved without them and measured as always, so the promise
  "same bytes" does not depend on two computers that round alike.
- **Leaving.** Changes stay until another song takes the place of this one or the page is closed, and both ask before.
- **Percussion** has a row for each instrument that the song uses, not one row for all.
- **The loop next to a song** follows its first hook.
- **After an edit the rhythm field** makes a song from settings as before. The edited song is another one and stays, so nothing is
  overwritten and nothing has to be asked.
- **A song from an earlier version** cannot be edited: this version would write other notes for its seed.

Measured with a boom bap loop in Chromium on a laptop: the song is open after 6 s and heard after 20 s. A change of the kick is
heard after 0.9 s, a hat after 0.9 s, a velocity after 0.4 s. "Make a new song" takes 3 s until it is sent.

**Choosing a part** (measured on 2027-01-02, a dark song of 2 minutes, demo in Chromium on the same laptop). The part was drawn after 20 to 30
ms, in the editor and in the lyrics, and after about 0.1 s with a processor four times slower. What took long was its sound:

| | Before | Now |
| --- | --- | --- |
| Until the chosen part can be heard | 1.7 to 17.8 s, and the old part went on until then | about 0.02 s, cut out of the finished song |
| Until it is the real preview, first time | the same 1.7 to 17.8 s | 1.9 to 18.4 s, in the background |
| The same, second time | 0.9 to 9.8 s, nothing was kept | about 0.02 s |

Three reasons, three changes: the page waited for the preview (now the song is heard until it is there), a finished preview was thrown away
(now up to 300 MB are kept), and a part that nobody wanted any more was still rendered to its end (now it ends after the instrument
that is being rendered). The clip has the master of the song, the preview has not, so the level can change a little when it arrives.

## 9. Every layer

Built on 2027-01-02. Before, a part without drums and 808 looked empty although it was heard. The page now lists everything that
plays in a part, and the notes of all pitched layers are edited in one piano roll. [pro-editor.md](pro-editor.md) was checked
against the code first:

| Design of the full editor | Now |
| --- | --- |
| A new song format with patterns and a timeline | Not needed. Format 1 already holds every note of every track and the transitions. No contract, no backend rule and no line of the renderer changed |
| Piano roll with scale, frame, velocity lane, for the 808 too | Taken. The own grid of the 808 is gone, so gestures are equal everywhere |
| Single notes, added up in the browser | Not taken, it missed its limits. A change renders its track again, as for drums |
| Timeline, mixer, quantize, copy and paste, ghost notes | Not built |

- **Layers.** Drums, 808, melody, counter melody, pad and chords can be opened. What is silent in this part says so, and notes can be
  written into it. A counter melody is offered in every song, also where the generator wrote none.
- **Only on or off:** texture, atmosphere (its sound does not follow the places of its notes) and the transitions of the part. Only
  what was generated can be switched on again. Transitions are not in the preview, they are heard in the new song.
- **Key.** New and moved notes go to the closest note of the key. A switch turns that off. Notes that are there are never changed by it.
- **Overlaps.** Two notes of one pitch do not sound at once in a track: the earlier one ends. Chords stay possible. The 808 has one note.
- **Swing.** A moved note lands where the groove plays that step, as new drum hits do.

## 10. Still open

- Pads and choirs are heard seconds after a change, because their whole track is rendered again.

- Nobody but a script has used it. Does it feel right, and is 20 s until the first sound acceptable?
- Phones: the layout fits, but the memory of a real phone was not tested.
- Safari may play a key later than Chromium. The delay setting is for that.
