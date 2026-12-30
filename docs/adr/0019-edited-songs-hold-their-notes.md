# 0019: An edited song holds its notes, and the browser previews it with the worker's engine

Status: proposed, 2026-12-30

## Context

A song was style, seed and choices, and the same recipe gave the same bytes. An edited song has notes that no seed gives.
And an editor needs to be heard within a second, while a song takes a minute in the worker. See
[docs/design/editor.md](../design/editor.md).

## Decision

- An edit is a new job with a parent. It stores the whole song: all parts, all notes, about 60 KB, and the gain of every
  track, measured in the original. `beat.render.requested.v4` and `beat.stems.requested.v4` carry it, `beat.file.v9` returns
  it, and the recipe of a saved song keeps it.
- The generator gets no new path. The worker reads the message into the same `Song` that the generator writes.
- The rules (notes inside their part, one 808 at a time, slides that touch) are checked in Java before anything is stored,
  and again in Python. The examples in `contracts/` hold both to the same answers.
- The preview is the worker's Python in a web worker, as in the static demo. The studio serves Pyodide and the engine under
  `/engine/` and loads them only when the editor opens.
- In the preview the ducking under the kick is applied last, so a new kick renders one track and not six. The renderer of
  songs is not changed for it: an unedited song keeps its bytes.

## Trade-offs

- The content security policy of the studio allows WebAssembly now (`wasm-unsafe-eval`), as the demo does.
- 24 MB are loaded once, and a second Python runs in the demo while its editor is open.
- The preview is not mastered and differs from the pieces of a song by rounding, 1e-6 at most.
- The levels of an edited song were measured in the browser. Their last digits can differ from those of the worker, which is
  below anything that can be heard.
- An edited song cannot be rated: a rating stores a recipe, and the notes are not those of the recipe.

Rejected: recipe and changed tracks (the generator of every version would have to exist for ever), a list of operations (every
one is a promise for ever), the worker for every preview (it blocks songs, and the demo has none), samples in TypeScript (a second
renderer, which ADR 0015 ended).
