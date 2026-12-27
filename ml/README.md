# ML

Dataset preparation, training and evaluation. Separate from the worker, so training dependencies never
reach the worker runtime. So far it has the data manifest check.

```
uv sync
uv run usul-ml-check-manifest
uv run pytest
uv run ruff check .
uv run ruff format --check .
```
