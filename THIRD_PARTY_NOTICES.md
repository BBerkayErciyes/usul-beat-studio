# Third party notices

Usul beat studio is proprietary, see [LICENSE](LICENSE). It contains or uses the following works of others, which stay
under their own licenses. The full license texts are in [web/demo/licenses](web/demo/licenses) and in the packages
themselves. The static demo serves all of them in one file, `THIRD_PARTY_NOTICES.txt`.

## Sounds

The studio uses recorded one-shots, and the 808 and the instruments are synthesized by this project. The darbuka
recordings belong to the kits of the earlier usul studio and its command line.

| Recording | Used in | License |
| --- | --- | --- |
| Darbuka from [FreePats World Percussion](https://github.com/freepats/world-percussion) by Xavimart, Gonzalo and Roberto | `darbuka-dry` | CC0 1.0 |
| Darbuka from the [Versilian Community Sample Library](https://github.com/sgossner/VCSL) by Versilian Studios LLC | `darbuka-deep` | CC0 1.0 |
| Drum and percussion one-shots from [Sonic Pi](https://github.com/sonic-pi-net/sonic-pi/tree/dev/etc/samples), originally from Freesound | the rap studio | CC0 1.0 |
| Claps and grand piano from the [Versilian Community Sample Library](https://github.com/sgossner/VCSL) | the rap studio | CC0 1.0 |

Commits, checksums and what was read: [data/manifest.yaml](data/manifest.yaml). CC0 asks for no credit, it is given
anyway.

## Drum model

`models/gmd-gru-v1.json`, the learned drum layer for 4/4, belongs to the earlier usul studio and its command line. This
project trained it on the [Groove MIDI Dataset](https://magenta.tensorflow.org/datasets/groove) 1.0.0 by Google LLC,
licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The data was changed for training: 4/4
beats only, quantized to 16 steps, reduced to kick, snare and two hi-hat voices. The file holds weights and no
recordings or MIDI files of the dataset.

Jon Gillick, Adam Roberts, Jesse Engel, Douglas Eck and David Bamman, "Learning to Groove with Inverse Sequence
Transformations", ICML 2019.

## Static demo

These files are part of the build in `web/dist-demo`. The web container of the full system has the same ones under `/engine/`,
with their license texts, for the editor.

| Work | Version | License |
| --- | --- | --- |
| [Pyodide](https://github.com/pyodide/pyodide/tree/314.0.8), unchanged files of the npm package | 314.0.8 | MPL-2.0 |
| [CPython](https://github.com/python/cpython/tree/v3.14.2) and its standard library, as built by Pyodide | 3.14.2 | PSF-2.0, with the incorporated software listed in `cpython-incorporated.txt` |
| [NumPy](https://github.com/numpy/numpy), the wheel built by Pyodide, unchanged | 2.4.6 | BSD-3-Clause, and the licenses inside the wheel |
| [mido](https://github.com/mido/mido) | 1.3.3 | MIT |
| [packaging](https://github.com/pypa/packaging) | 26.4 | Apache-2.0 or BSD-2-Clause |
| [React](https://github.com/facebook/react), React DOM and scheduler | 19.3.1 | MIT |
| [TanStack Query](https://github.com/TanStack/query) | 5.109.0 | MIT |
| [Archivo](https://github.com/Omnibus-Type/Archivo), from `@fontsource-variable/archivo` | 6.0.1 | OFL-1.1 |

Linked into the WebAssembly file of Pyodide, or into its script: hiwire (MPL-2.0), Emscripten (MIT or NCSA), musl (MIT),
LLVM libc++ and compiler-rt (Apache-2.0 with LLVM exceptions), libffi (MIT), zlib (Zlib), bzip2 (bzip2-1.0.6),
liblzma (public domain), Zstandard (BSD-3-Clause), LZ4 (BSD-2-Clause), SQLite (public domain) and error-stack-parser
(MIT).

The source code of the files under MPL-2.0 is available at <https://github.com/pyodide/pyodide/tree/314.0.8> and
<https://github.com/hoodmane/hiwire>.

## Full system

The full system installs its libraries from Maven Central, PyPI and npm. Versions are pinned in `backend/pom.xml`,
`worker/uv.lock`, `ml/uv.lock` and `web/package-lock.json`. Its web container serves React, TanStack Query, Archivo and
[openapi-fetch](https://github.com/openapi-ts/openapi-typescript) (0.17.0, MIT). PostgreSQL, RabbitMQ, SeaweedFS and nginx run
as unchanged container images.
