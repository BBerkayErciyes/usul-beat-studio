# Data

Only `manifest.yaml` and this file are tracked. Everything else in this directory is git ignored.

Every external source needs a manifest entry before it is used, sample packs for the sampler included.

| Field | Rule |
| --- | --- |
| `name` | Unique |
| `url` | Official page, https |
| `license` | SPDX id where one exists. NonCommercial licenses are rejected |
| `commercial_use` | Must be `true` |
| `attribution` | Text to show in the product or credits |
| `checksum` | `sha256:<64 hex digits>` of the downloaded file |
| `notes` | When and where the license was checked, known limits |

Check it from `ml/`:

```
uv run usul-ml-check-manifest
```
