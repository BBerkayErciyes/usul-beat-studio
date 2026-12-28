# Data

Only `manifest.yaml` and this file are tracked. Everything else in this directory is git ignored.

Sounds that the application needs are in `worker/recorded/`, made from the sources in the manifest, see
[ADR 0006](../docs/adr/0006-data-licensing-policy.md).

Every external source needs a manifest entry before it is used, sample packs for the sampler included.

| Field | Rule |
| --- | --- |
| `name` | Unique |
| `url` | Official page, https |
| `license` | SPDX id where one exists. NonCommercial licenses are rejected |
| `commercial_use` | Must be `true` |
| `attribution` | Text to show in the product or credits |
| `checksum` | `sha256:<64 hex digits>` of the downloaded file, or of the list in `files` |
| `files` | Optional, for a source of many files: path and checksum of each file that is used, the license file too. `checksum` is then the SHA-256 of this list in the format of `sha256sum`, sorted by path |
| `notes` | When and where the license was checked, known limits |

Check it from `ml/`:

```
uv run usul-ml-check-manifest
```
