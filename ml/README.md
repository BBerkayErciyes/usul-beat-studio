# ML

Dataset preparation, training and evaluation. Separate from the worker, so training dependencies never reach the
worker runtime. Design: [phase 2](../docs/design/phase-2-learned-drums.md).

```
uv sync --group train
uv run usul-ml-check-manifest
uv run pytest
uv run ruff check .
uv run ruff format --check .
```

`--group train` adds PyTorch for the CPU. The manifest check and the data code work without it.

## The drum model

Download `groove-v1.0.0-midionly.zip` from the [official page](https://magenta.tensorflow.org/datasets/groove), check
its SHA-256 against [data/manifest.yaml](../data/manifest.yaml) and unpack it so that `data/raw/groove/info.csv`
exists. The data stays out of git.

```
uv run usul-ml-train configs/gmd-gru-v1.yaml        # runs/gmd-gru-v1: weights, metrics per epoch, config
uv run usul-ml-export gmd-gru-v1                    # models/gmd-gru-v1.json, integers only
uv run usul-ml-evaluate ../models/gmd-gru-v1.json --split validation --out results/gmd-gru-v1-validation.json
uv run usul-ml-listening-set                        # output/learned-drums, for a blind comparison
```

Training uses one thread, so a run with the same config and data repeats its losses and weights. It takes about 15
minutes on a laptop CPU. `--split test` is for the one reading after all choices are made. A model that has been
offered keeps its file: new weights are a new id.

## The ranking model

Orders seeds by what one listener liked. The pipeline exists, a model does not: it needs at least 40 liked and 40 disliked songs of
60 seeds, and says so. Design: [ranking](../docs/design/ranking.md).

```
uv run usul-ml-rank check ratings.json                          # is there enough data, and is it better than guessing
uv run usul-ml-rank train ratings.json --out runs/ranking.json  # writes a model only if it is
uv run usul-ml-rank order runs/ranking.json --style drill-draft --seeds 1-50
```
