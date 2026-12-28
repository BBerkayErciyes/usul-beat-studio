# Phase 4a: web studio

Scope: one page to make a beat, follow it, hear it, see it and download it. Out of scope: editing strokes
(phase 4b), accounts, public deployment, any change to how beats are generated.

## Idea

The rhythm is drawn on the drum. The cycle view is the head of a darbuka seen from above: a dum is struck near
the middle, a tek or ka at the rim, so a stroke's place on the picture is its place on the skin. The hoop is cut
into the beat groups. In 9/8 one of its four pieces is longer, in 4/4 both are equal. The grid below is the same
hoop, unrolled eight times.

Everything else stays plain, because this is the only thing worth looking at.

## Layout

The page has two columns from 960 px on. Below that it is one column in the same order as the DOM: stage, grid,
settings, recent beats. Keyboard order is therefore reading order at every width.

```
1440 and 1024                                         390
+--------------------------------------+-----------+  +-----------+
| usul beat studio                     | EN  TR    |  | name  E T |
|   .--------.    Roman 9/8            | Rhythm    |  |  .-----.  |
|  /  drum    \   2+2+2+3              |  (o) 9/8  |  | ( drum  ) |
| |   head     |  [ Play ]  volume     |  ( ) 4/4  |  |  '-----'  |
|  \          /   tempo, seed          | Tempo     |  | [Play]    |
|   '--------'    take, files, note    | Density   |  +-----------+
+--------------------------------------+ Variation |  | grid 1-2  |
|      1        2        3     4 fill  | Groove    |  | grid 3-4  |
| ka   .  .     .  .     . .   ......  | Seed      |  | ...       |
| tek   | ||     | ||     | |  | ||||   | [Make]    |  +-----------+
| dum  O O      O O      O O   O O     |-----------|  | settings  |
|      5        6        7     8 fill  | Recent    |  +-----------+
| ...                                  |  ...      |  | recent    |
+--------------------------------------+-----------+  +-----------+
```

The grid has four bars per line, two on a narrow screen. So bars 4 and 8 always end a line, and the two fills
are below each other.

Before the first beat, the stage shows the empty drum of the selected rhythm. Its hoop already shows the grouping.

## Tokens

| Token | Value | Use |
| --- | --- | --- |
| `brass` | `#E3A72F` | Stage. The group that sounds now |
| `brass-pale` | `#F9E6B8` | Fill bars, the sounding group on white |
| `skin` | `#FFFFFF` | Drum head, grid |
| `petrol` | `#0D2F36` | Text, hoop, high strokes: tek, ka, snare, clap, hats |
| `oxblood` | `#96182B` | Low strokes: dum, kick |
| `paper` | `#EFF2F1` | Settings |
| `muted` | `#4C6468` | Secondary text |
| `petrol-light` | `#1F4D57` | Pointer on a dark button |

Every text pair has a contrast of at least 5:1, every mark at least 3.9:1. Colour only repeats what shape and
position already say.

Type: [Archivo](https://github.com/Omnibus-Type/Archivo), one variable font with a width axis, license OFL 1.1,
served from our own origin. Headings are wide and heavy, text is regular. The numbers of a grouping use the width
axis too: a group of 3 is set wider than a group of 2. Archivo has all Turkish letters.

| Stroke | Shape | On the drum | Grid row |
| --- | --- | --- | --- |
| dum | filled disc | near the middle | lowest darbuka row |
| tek | solid bar | at the rim | above dum |
| ka | hollow bar | at the rim, shorter | above tek |
| kick | filled square | outside the hoop | lowest trap row |
| snare, clap | cross, chevron | outside the hoop | above kick |
| closed hat, open hat | small dot, small ring | outside the hoop, farther out | top trap rows |

Size shows velocity. The trap drums are outside the hoop because they are not played on the darbuka.

Motion explains the rhythm or is left out: the playhead, a light that grows through its beat group, strokes that react when they sound, and a
waiting drum that counts the meter. With `prefers-reduced-motion` the playhead moves in steps, one per beat, and
nothing else moves.

## Components

```
App                      providers: query client, API, language
└─ Studio                open beat (from the URL), settings form, player
   ├─ OpenBeat           one job: its progress, its failure, or play, seed and files
   │  ├─ Stage
   │  │  ├─ DrumHead     one bar on the drum, playhead
   │  │  ├─ Progress     state of a job
   │  │  └─ Notice       every error
   │  └─ Grid            8 bars, playhead, bar buttons
   ├─ Stage, Grid        empty, before a beat is open
   ├─ SettingsPanel      rhythm, tempo, density, variation, groove, seed
   └─ RecentBeats        open, reuse settings
```

Views get a `Pattern` and know neither MIDI nor the API:

```ts
type Note = { id: number; bar: number; tick: number; stroke: Stroke; velocity: number }
type Pattern = { timeline: Timeline; notes: readonly Note[] }
```

Phase 4b can change a `Pattern` and draw it with the same components.

## State and data flow

```mermaid
flowchart LR
  URL["URL: ?beat=id"] --> S[Studio]
  F[settings form] -->|POST| A[BeatApi]
  A -->|job| Q[(query cache)]
  E[SSE] -->|newer version only| Q
  Q --> S
  Q -->|COMPLETED| M[MIDI] --> P[Pattern] --> V[DrumHead, Grid]
  Q -->|COMPLETED| W[WAV] --> L[LoopPlayer]
  L -->|audio clock| H[playhead] --> V
```

- **Server state** is in TanStack Query. The rest is component state: form, volume, selected bar. The open beat is
  in the URL, so a reload and the back button work. There is no global store, because only `Studio` needs to know
  all of it.
- **`BeatApi`** is an interface. `httpApi` implements it. The [static demo](showcase-demo.md) is a second implementation.
- **Types** are generated from [the OpenAPI document](../../contracts/openapi/backend.v1.json). A backend test
  compares that file with the running application, and a web check compares the types with the file. To make the
  types useful, the document now says which response fields are always there, and describes errors as problem
  details.
- **Limits.** The tempo range comes from `GET /usuls`. That endpoint has no limits for density, variation, groove
  and seed, because they are the same for every rhythm. They are generated from the OpenAPI document as well.
- **Defaults** are in `web/src/settings/defaults.ts` and nowhere else.
- **Seed.** Unlocked: every new beat gets a new seed from the server. Locked: the seed in the form is used.
  "Another take" repeats the open beat with a new seed, whatever the form says.
- **Double clicks and lost answers.** Every POST has an `Idempotency-Key`. A retry after a network error sends the
  same key, so it cannot create a second job.

### Server-Sent Events

- An event counts only if its `version` is higher than the last one. The same rule protects the query cache, so a
  slow GET cannot overwrite a newer event.
- The stream is closed on a terminal state, on unmount, and when another beat is opened.
- `EventSource` reconnects after a lost connection, but gives up when a proxy answers with an error. Then the
  client asks for the job with GET, which tells a missing job from an unreachable server, and opens a new
  stream after 1, 2, 4, 8, then every 15 s.

## Grid data

`beat.json` has no events, only parameters, timing and checksums. The page therefore parses the MIDI file. A small
parser of our own is enough, because it reads only files of our own writer.

MIDI gives tick, stroke and velocity after the groove model. It does not say which grid position a stroke
belongs to, or whether it is an anchor, a filler or part of a fill. Marks are drawn where they sound, so
microtiming is visible. In the grid, strokes and playhead stand a little to the right of the time they belong to, so
that a stroke played early stays on the right side of its line. That bars 4 and 8 are fills is a rule of `rule-v1` and stands in one constant.

For phase 4b this is not enough: to edit a stroke and keep the groove, the page needs `grid_tick`, `offset` and
`role`. They should then be added to `beat.json`.

## Audio

- The WAV file is decoded into an `AudioBuffer` and played by a looping `AudioBufferSourceNode`. The context runs at
  44100 Hz, the rate of the file, so nothing is resampled and the loop has the exact length.
- The `AudioContext` is created on the first press of play. Opening a beat never starts sound.
- Position = (`currentTime` − start − output latency + offset) modulo the loop length. `outputLatency` is used where
  it exists, `baseLatency` otherwise. `requestAnimationFrame` only asks for the position, it does not count time.
- One player exists per page. Opening another beat stops it, and a decode that finishes too late is ignored.
- A fade of 3 ms at the start and 10 ms at the stop avoids clicks. Volume is a gain node with a squared curve.
- Space plays and stops. It keeps its normal meaning in a text field and on a control that was reached with the
  keyboard. After a mouse click on a button, space still plays.

## Failures

Every message says what happened and what to do next.

| Case | Shown as | Next step |
| --- | --- | --- |
| Backend unreachable, also 502 to 504 from a proxy | Notice on the stage | Try again. The form is kept. Reads repeat every 3 s by themselves |
| Validation error | At the field if it is known, otherwise in the notice | Correct the value |
| 429 | Notice | Wait for a beat to finish, try again |
| Job `FAILED` | Notice with a text for the reason code, and the code | Another take, or the same settings again |
| More than 10 s in the queue | Hint below the progress | Leave it, it stays in the list. Check the worker |
| More than 30 s without progress | Hint below the progress | The same |
| Lost event stream | Hint below the progress | None, it reconnects |
| Unknown beat in the URL | Notice | Make a new beat |
| Files cannot be read, 503 | Notice | Try again |
| Audio cannot be decoded | Notice. The views still work | Download the WAV file |
| MIDI cannot be read | Notice instead of the strokes. Sound still works | Download the files |

## Accessibility

- The cycle and the grid are pictures with a text version: every bar as a list of strokes and beats.
- Job progress is announced in a live region. The playhead is not.
- All controls are native elements with labels. Focus has a visible outline of 3 px on every background.

## Container

`nginx-unprivileged` serves the build and proxies `/api/` to the backend on the same origin, so there is no CORS.
Buffering is off for `/api/`, which keeps SSE immediate. The container follows the rules of the others: non-root,
read-only file system, no capabilities, port on 127.0.0.1 only. A strict Content-Security-Policy allows only our
own origin. If the backend is down, the page still loads and says so.

The container uses `WEB_PORT` (15173). The dev server moves to `WEB_DEV_PORT` (15174), so both can run.

## Tests

- Unit: time to position for 9/8 and 4/4, playhead, MIDI parser with real files, SSE, error texts, settings.
- Playwright against the real containers, started by `e2e/run.py studio`: make, play and download a 9/8 beat, a
  failed job, an unreachable backend, and axe in every state.
- `e2e/run.py screenshots` writes the pictures in `docs/screenshots`.
- The sound itself was not checked by ear. Measured once with two beats: between the start of a stroke in the WAV file
  and the place where it is drawn there are 0.9 ms (9/8) and 0.2 ms (4/4) in the median. For about a tenth of the
  4/4 strokes the measurement gave up to 23 ms. Probably it took a louder neighbour for a quiet stroke.

## What the visual reviews changed

First round:

- The count was red, like a dum. The sounding piece of the hoop is now white, and red means low strokes only.
- The drum was small and its strokes thin. Strokes are larger, and a ring marks the middle of the skin.
- The lit group was only a flat colour. The light now grows with the playhead, so the long group visibly takes longer.
- The trap marks floated around the drum. They now sit on a thin ring.
- The page before the first beat explained the strokes in a sentence. It now shows them.
- Five buttons looked alike. Downloads are links, and one button repeats the beat.
- On a phone the language switch was below the grid. It is at the top now.

Second round:

- At 1440 x 900 the last four bars were below the window, so the playhead left the screen. Stage and rows are lower.
- Quick strokes at the end of a fill stood on the line of the next group. The drawing offset is smaller.
- Download links had the blue of the browser, and could be torn apart by a line break.

Third round: the drum gives room to the trap ring only when there are trap drums, so the 9/8 drum is larger.

## Changes after the first use (phase 4b, part 1)

- 4/4 beats with an open hat have seven rows, and the last ones were below a 900 px window. The grid now takes
  the height of its rows and the drum fills what is left, so the drum gets smaller and not the grid
- Play, stop and volume are in a bar above the grid. The bar sticks to the top while the grid scrolls, so play is
  in reach on a 650 px window and on a phone
- The settings are headed "Settings for the next beat". When their rhythm differs from the open beat, a note
  says so next to the choice
- A saved edited beat has two more lines in the stage. They are small print now, so all rows fit there too. With a
  snare it has eight rows, more than any generated beat, and then the rows are a little lower
- `web/e2e/layout.spec.ts` measures the rows of a beat as made, edited, and with other sound settings, in both
  rhythms and languages. It also looks for texts that lie on each other, at 1440, 1024 and 390 px
