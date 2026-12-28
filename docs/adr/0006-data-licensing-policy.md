# 0006: Data licensing policy

Status: accepted, 2026-12-27. Extended by [0016](0016-sound-sources.md)

## Context

The project starts as a portfolio project but must stay ready for commercial use. Training data with a wrong
or unknown license cannot be removed from a trained model later. The only fix is to train again.

## Decision

Every external source has an entry in `data/manifest.yaml` before it is used. This covers training data,
sample packs for the sampler, and pretrained weights.

Not allowed:

- scraped music, or recordings without a license
- data under a NonCommercial license, or any license that forbids commercial use
- output of other AI music services as training data. Listening tests may use it, for listening only

`usul-ml-check-manifest` fails if a source has no license, is NonCommercial, or does not have
`commercial_use: true`. CI runs it on every push.

Raw data, model weights and audio files are git ignored, with one exception.

### Exception: recordings that the application needs (2026-12-28)

`worker/recorded/<kit>/` is in git. The worker needs these files to run, and a build must not depend on a download.
The exception holds only if all of this is true:

- the source is CC0 and has a manifest entry with the commit and the checksum of every file used
- the files are processed and only the ones a kit uses, together below 2 MB
- the license text of the source is next to them
- a script makes them again from the sources: `worker/tools/build_recorded_kits.py`

The originals stay in `data/raw/`, which is git ignored. A test checks the size and the license text.

## Trade-offs

- Every model can be traced to sources that allow commercial use.
- Much research data is excluded. For Turkish percussion this may mean making our own recordings, with written
  agreements with the musicians.
- CC BY needs attribution. The product has to show the `attribution` texts from the manifest.
- The check reads the manifest, not the data. It cannot notice a source that was never listed, or a wrong
  license entry. The license must be read on the official page, and `notes` must say when.
- This is a project rule, not legal advice. A lawyer should review it before phase 6 ends in a commercial
  decision.
