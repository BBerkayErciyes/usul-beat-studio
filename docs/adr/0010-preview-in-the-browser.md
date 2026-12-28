# 0010: Edited beats are previewed in the browser with the worker's kit

Status: accepted, 2026-12-28. Replaced for the rap studio by [0015](0015-one-renderer.md)

## Context

A person who edits a beat must hear a change at once. A render job takes seconds and leaves a stored beat behind.
The preview must sound like the file that is saved later.

## Decision

- The browser renders the preview. It uses the same samples and the same arithmetic as `sampler.py`.
- The worker owns the kit and stores it in S3 under its checksum, before the marker of the job that used it. The backend
  streams it. There is no second copy in the web build.
- The saved file always comes from the worker, never from the browser.
- Tuning is resampling with the same interpolation on both sides, written out, not left to `playbackRate`.

## Trade-offs

- The arithmetic exists twice, in Python and in TypeScript. A browser test compares the preview with the WAV file of the
  server, sample by sample, so a change on one side only is found.
- The first edit loads the kit of the beat and after it the other kits that can be chosen, a few MB each. After that they are
  in the cache of the browser.
- A server preview would need only one implementation, but every click would wait for the network and the queue.
- A model that cannot run in the browser, such as ACE-Step, would have no preview of this kind. The sampler remains the
  preview then.
