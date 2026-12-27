# 0006: Data licensing policy

Status: accepted, 2026-12-27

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

Raw data, model weights and audio files are git ignored.

## Trade-offs

- Every model can be traced to sources that allow commercial use.
- Much research data is excluded. For Turkish percussion this may mean making our own recordings, with written
  agreements with the musicians.
- CC BY needs attribution. The product has to show the `attribution` texts from the manifest.
- The check reads the manifest, not the data. It cannot notice a source that was never listed, or a wrong
  license entry. The license must be read on the official page, and `notes` must say when.
- This is a project rule, not legal advice. A lawyer should review it before phase 6 ends in a commercial
  decision.
