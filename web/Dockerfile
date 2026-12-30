# Build from the repository root: docker build -f web/Dockerfile .
# The code and sounds of the worker for the editor, which renders in the browser.
FROM ghcr.io/astral-sh/uv:0.13.13 AS uv
FROM python:3.12.16-slim-trixie AS core
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /src/worker
COPY worker/pyproject.toml worker/uv.lock worker/README.md ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project
COPY worker/src src
COPY worker/sounds sounds
COPY worker/tools/build_demo_assets.py tools/
COPY styles ../styles
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev
RUN .venv/bin/python tools/build_demo_assets.py /core

FROM node:24.24.0-trixie-slim AS build
WORKDIR /src/web
COPY web/package.json web/package-lock.json web/.npmrc ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY web/index.html web/vite.config.ts web/tsconfig*.json ./
COPY web/scripts/python-assets.mjs scripts/
COPY web/demo/licenses demo/licenses
COPY THIRD_PARTY_NOTICES.md ../
COPY --from=core /core /core
RUN node scripts/python-assets.mjs --core /core
COPY web/src src
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.30.6-alpine3.24
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/web/dist /usr/share/nginx/html
USER 101:101
EXPOSE 8080
