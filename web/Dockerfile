# Build from the repository root: docker build -f web/Dockerfile .
FROM node:24.24.0-trixie-slim AS build
WORKDIR /src/web
COPY web/package.json web/package-lock.json web/.npmrc ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY web/index.html web/vite.config.ts web/tsconfig*.json ./
COPY web/src src
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.30.6-alpine3.24
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/web/dist /usr/share/nginx/html
USER 101:101
EXPOSE 8080
