# Phase 4b: editing, playing and mixing a beat

Scope: change the strokes of a finished beat, play strokes from the computer keyboard, set volume and tuning for
each instrument, and save the result as a new beat. Out of scope: effects, melody, another number
of bars, another tempo for an existing beat. The choice of a kit was added later, see
[recorded-kits.md](recorded-kits.md).

## User flow

1. A finished beat has an "Edit" button. The listening view does not change otherwise.
2. The edit view replaces the drum and the settings. It has a bar with play, record, undo, redo, original and save,
   a large grid, and a side panel with sound controls, keys and latency.
3. Every change is heard in the loop within a moment. Nothing is sent to the server.
4. "Save as new beat" makes a job. The page opens it like any other beat, with its own MIDI and WAV. The new beat
   names its parent, and the parent never changes.
5. Leaving with unsaved changes asks first: the close button, the back button of the browser, and closing the tab.
   The edit view has its own address, `?beat=<id>&view=edit`, so the back button leads out of it.

A beat made before this phase has no event list. It opens and plays as before, and the page says why it cannot be
edited.

## Data model

An event is what the generator already uses:

| Field | Meaning |
| --- | --- |
| `grid_tick` | Place on the grid, 0 to the end of the beat. A multiple of 20: 16th notes are 120 ticks, the rolls of the trap layer 60 and 80 |
| `offset` | Timing away from the grid, -59 to 59 ticks. Less than half of a 16th note, so a stroke always belongs to one step |
| `stroke` | One of the eight strokes. The track follows from it |
| `role` | `anchor`, `optional`, `fill`, or `user` for a stroke that a person added |
| `velocity` | 1 to 127 |

A stroke sounds at `(grid_tick + offset) mod length`. So a hit just before the loop ends can belong to the first
step. Generated beats never use this, their downbeats have offset 0.

Rules for a list of events, checked in the backend and again in the worker:

- 1 to 1024 events. That is every step of every instrument in 4/4
- only instruments of the rhythm. Trap drums exist in 4/4 only
- a stroke exists once per grid place, and two hits of the same stroke are at least 2 ticks apart, because a MIDI
  note needs an end before the next one starts
- at least one event can be heard, so not everything is muted

`mix` has the sound controls:

| Field | Range |
| --- | --- |
| `darbukaSemitones` | -6 to 6 in half steps. The whole drum, added to the tuning of dum, tek and ka |
| `strokes[].gainDb` | -24 to 6 in half steps |
| `strokes[].semitones` | -6 to 6 in half steps |
| `strokes[].muted` | left out of MIDI and WAV, but kept in the event list, so it can come back in a later edit |

Strokes that are not in the list are neutral. Solo is not part of it: it is only for listening.

### beat.json, format 2

`contracts/schemas/beat.file.v2.schema.json` describes it. New are `format_version`, `events`, `mix` and `edit`
(the parent, or null). Everything else is as before. Files without `format_version` are format 1.

### Database

`job` gets `parent_id`. The new table `job_edit` has the events and the mix as JSON, so a failed save can be tried
again after a reload. It is a table of its own, because a list of jobs does not need this data. The musical settings and the seed are copied from the parent. They say where the beat comes
from, not how to make it again.

## API

| Request | Answer |
| --- | --- |
| `POST /jobs/{id}/edits` with `events`, `mix` and optionally `kit` | 202 and the new job, as for `POST /jobs`, also with `Idempotency-Key`. 400 `INVALID_REQUEST` for a value out of its range, 400 `INVALID_EDIT` for a rule between values, 409 `BEAT_NOT_READY` if the parent is not completed, 409 `MODEL_VERSION_CHANGED` if it was made by another version |
| `GET /jobs/{id}/edit` | What was sent. 404 `EDIT_NOT_FOUND` for a generated beat |
| `GET /kits` | The kits with their checksums, the default kit and the default mix preset |
| `GET /kits/{sha256}/kit.json`, `kit.wav` | The sounds of the worker. 404 `KIT_NOT_FOUND` |

A job has two new fields: `parentId`, and `editable`, which is false when another model version made the beat.
Its rules are not known any longer. The sound is not a reason: kit and preset are stored with every beat, see
[ADR 0011](../adr/0011-kits-and-mix-presets.md).

## Messages

`beat.render.requested.v1`, since the choice of a kit `v2` with `kit` and `mixPreset`: render these events. It has the parent id, the musical settings, the events and the mix.
Its own type, because the worker does something else with it, and because a published schema does not change. Volume
and tuning are in the first version, so part 5 needs no second one.

It uses the same queue as the generation requests, with one more binding. So prefetch, retries, the delivery limit
and the dead letters are the same, and one worker does one job at a time. The queue arguments do not change
(ADR 0008). The answers are the three known events. `completed` needs a seed and a model version, which are those of
the request.

The worker does not send `GENERATING`. `QUEUED` to `RENDERING` was always allowed.

An old worker does not know the type. It rejects the message, and the job fails with `MESSAGE_REJECTED`. So the
worker is updated before or together with the backend.

## Preview

The browser renders the loop in the same way as the worker, see [ADR 0010](../adr/0010-preview-in-the-browser.md).

**Kit.** The worker owns the kit. Before it writes the marker of a job, it stores `kits/<sha256>/kit.wav` (all takes
after another, at the level the sampler uses) and `kits/<sha256>/kit.json` (gain, pan, layers, position of every
take). `beat.json` names the checksum. So whoever can read a beat can read exactly the sounds that made it. The
address contains the checksum, therefore the browser may keep the files for ever.

**Another kit.** The choice is part of the edit, so it can be undone and saved. The kits that can be chosen are loaded
after the one of the beat. In a local test the new loop was ready 0.3 s after the click, as after any other change.
The same kit keeps the preset of the beat, also if the default changes later. With another kit the beat keeps its preset if
both kits have one, gets the default preset if it had none, and loses it with a kit that has none. The rule is in
`SoundCatalog.java` and `web/src/beat/preset.ts`.

**Sampler.** The same steps as `sampler.py`: events by sounding tick, takes in turn for each stroke and layer, gain
`(velocity / 127)² · 10^(dB / 20)`, constant power pan, frame of a tick from the tempo of the MIDI file, tails that
continue at the start, and the whole loop at a peak of -1 dBFS. `OfflineAudioContext` mixes, and each source starts
exactly on a frame.

**Tuning.** Takes are read faster or slower with cubic Hermite interpolation. Both sides have the same ten lines, and
no `playbackRate`, because browsers do not say how they interpolate. A higher sound is shorter, as with a real sampler
or a tighter drum head. At 0 semitones the take is not touched.

**Swap.** The new buffer has the same length. The player starts it at the place where the old one is and fades over
10 milliseconds. The playhead does not move. A hit that was just recorded sounds twice then, once from the key and once
in the new loop, so the sound of the key is faded out with the old loop.

While a recording runs, each render waits 200 ms. That is longer than half a step at the slowest tempo, so a hit that
was early for its step is not heard again a moment later.

One preview is rendered at a time. Of the changes that come in meanwhile, only the last one is rendered next.

## Playing from the keyboard

Keys work in the edit view only, never while a text field has the focus, and never together with Ctrl, Alt or Meta.
They are `KeyboardEvent.code`, the place on the keyboard.

| Key | Instrument | | Key | Action |
| --- | --- | --- | --- | --- |
| F | dum | | Space | play and stop |
| J | tek | | R | record and stop |
| K | ka | | T | step mode |
| A | kick | | Arrows | move the cursor |
| S | clap | | Enter | add or remove at the cursor |
| D | closed hat | | 1, 2, 3 | soft, normal, strong at the cursor |
| G | open hat | | Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y | undo, redo |
| L | snare | | Escape | stop recording |

The request had no key for the snare. L is free on the home row. Keys of instruments can be changed. A key that is
already used, or that has another meaning, is refused.

- A key plays its sound at once, from a decoded buffer in the running audio context, with the volume and tuning of
  the instrument. Shift makes it strong. A held key does not repeat
- **Step mode** is a switch. When it is on, an instrument key also adds or removes its stroke at the cursor. When it
  is off, keys only sound. It is off at first, so that trying the keys does not change the beat
- **Changes with the mouse during a recording** belong to the same undo step. Undo waits for the end of the recording
- **Recording** counts one bar in, then plays the loop from the chosen bar. Hits are added to it, existing strokes
  stay. A hit on a place that already has this stroke changes nothing. Everything between start and stop is one undo
  step. With the click off, the count is only shown

**From a key press to a tick.** `getOutputTimestamp()` tells which moment of the audio is heard at the time of the
key event. Its fallback is the clock of the context minus its output latency. From this the measured offset of the
person and the keyboard is taken away. With quantize the hit goes to the nearest 16th note, and the last half step
of the loop belongs to step 1. Without it, the distance to that step is kept as `offset`, at most 59 ticks.

**Calibration.** The page plays 12 clicks, the person taps along. The first four are ignored, and the median of the
others is the offset. It needs at least 5 usable taps. The value can be typed too, -100 to 300 ms.

Keys, offset, click and quantize are remembered in `localStorage`. When the browser refuses that, the defaults are used.

## Editing with mouse, touch and keyboard

The grid has a button for each step of each row, and one for every hit between two steps. Two bars are in a line on a
wide window, one on a narrow one, so that a step is at least 24 px wide. On a phone the lines scroll sideways.

- Click or tap: add a stroke, or remove the one that is there
- "Strength" is a switch next to it: then a click changes soft, normal and strong. Shift and click adds a strong stroke
- One tab stop for the whole grid. Arrows move, also to hits between two steps
- Every button says what it is: instrument, bar, beat and strength

Removing a main stroke of the usul is allowed. A note says that the basic pattern has changed.

## Failure cases

| Failure | Result |
| --- | --- |
| The kit cannot be loaded | Editing works, the old sound stays, and a message offers to try again |
| Save fails: no connection, 429, 503 | The edit stays open, with a message. The next try uses the same key, so no beat is made twice |
| The render job fails | The page of the new beat says why. "Try again" sends the stored edit again |
| The worker stops during the render | Redelivery, as in phase 3 |
| The same save arrives twice | The first job is returned |
| `localStorage` is not available | Defaults |
| Two tabs edit the same beat | Two new beats, because the parent does not change |

Accepted limits:

- An unsaved edit is lost when the tab is closed in spite of the warning.
- Preview and WAV can differ in the last bits: the browser mixes with 32 bit numbers, the worker with 64.
- A hit between two steps is narrower than 24 px. The keyboard reaches it at any size.
- The latency of a wireless keyboard or headphones is not known to the browser. Calibration is for that.

## Tests

- Worker: the unchanged edit of a beat gives the same MIDI bytes and the same WAV bytes, for both rhythms. Mute,
  volume and tuning, kit bundle, wrong requests
- Contracts: examples for both new schemas in Java and Python
- Backend: validation, limit, idempotency, parent rules, message against its schema, retry data
- Web: history, quantize and latency arithmetic, key map, preview arithmetic
- End to end, in `e2e/run.py`: `edit` (unchanged edit, worker killed during a render) and `studio`, which edits,
  records, tunes and saves in a browser and compares the preview buffer with the WAV of the server
