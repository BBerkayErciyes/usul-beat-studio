# Build from the repository root: docker build -f worker/Dockerfile .
FROM ghcr.io/astral-sh/uv:0.13.13 AS uv

FROM python:3.12.16-slim-trixie
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1 UV_PYTHON_DOWNLOADS=never PYTHONUNBUFFERED=1
# The same layout as the repository, because the worker finds templates and schemas from there.
WORKDIR /app/worker
COPY worker/pyproject.toml worker/uv.lock worker/README.md ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project
COPY worker/src src
COPY usul ../usul
COPY contracts/schemas ../contracts/schemas
# The kit is synthesized once, so the container needs no writable directory.
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev \
    && .venv/bin/python -c "from usul_worker.synth_kit import ensure_synth_kit; ensure_synth_kit()"
ENV PATH=/app/worker/.venv/bin:$PATH
USER 10001:10001
EXPOSE 9100
ENTRYPOINT ["python", "-m", "usul_worker.service"]
