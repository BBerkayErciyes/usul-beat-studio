# 0015: One renderer, in Python with numpy

Status: accepted, 2026-12-28. Replaces [0010](0010-preview-in-the-browser.md), which describes the usul studio until it is removed.

## Context

The sampler exists twice, in Python and in TypeScript. That is manageable for placing samples. Synthesis, filters,
effects and a limiter written twice would drift.

## Decision

- The render engine is Python with numpy, without other audio libraries and without loops over samples.
- The worker, the command line and the browser (Pyodide) run the same code. The browser does not mix on its own.
- It renders section by section, in float32, and caches one stem per track and section.
- The browser demo may carry fewer layers or styles. It never gets sounds of lower quality to make it smaller.
- The saved WAV and MIDI still come from the worker. Stems are made where they are asked for.

## Trade-offs

- Every effect must be expressible on arrays. Recursive filters and reverbs are replaced by frequency domain and
  convolution methods.
- The browser loads numpy (3 MB) and, in the full studio too, Python before the first edit.
- An edit costs more than in TypeScript: see the measurements in the
  [design](../design/rap-beat-maker.md#the-same-python-code-in-the-browser). Phones are not measured.
- numpy differs between the server and the browser build, so equality is checked with a tolerance.

Rejected: a TypeScript copy (two implementations of all sound), rendering previews on the server (every click waits),
a Rust or C++ core compiled to WebAssembly (a new toolchain; reconsider if numpy is too slow).
