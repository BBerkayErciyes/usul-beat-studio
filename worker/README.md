# Worker

Generation and rendering. So far it has configuration, usul template validation and the contract tests.
It does not consume messages yet.

```
uv sync
uv run pytest
uv run ruff check .
uv run ruff format --check .
```

Settings come from environment variables, then from `../.env`. See `src/usul_worker/config.py`.
