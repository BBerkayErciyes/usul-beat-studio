# Build from the repository root: docker build -f worker/Dockerfile .
FROM ghcr.io/astral-sh/uv:0.13.13 AS uv

FROM python:3.12.16-slim-trixie
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1 UV_PYTHON_DOWNLOADS=never PYTHONUNBUFFERED=1
# The same layout as the repository, because the worker finds styles and schemas from there.
WORKDIR /app/worker
COPY worker/pyproject.toml worker/uv.lock worker/README.md ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project
COPY worker/src src
# The sounds a song is made of, and the styles that use them.
COPY worker/sounds sounds
COPY styles ../styles
COPY contracts/schemas ../contracts/schemas
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev
ENV PATH=/app/worker/.venv/bin:$PATH
# The cache of rendered instruments, a volume in docker-compose.yml.
RUN install -d -o 10001 -g 10001 /pieces
ENV WORKER_PIECES_DIR=/pieces
USER 10001:10001
EXPOSE 9100
ENTRYPOINT ["python", "-m", "usul_worker.service"]
