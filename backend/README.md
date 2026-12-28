# Backend

Spring Boot modular monolith with the job API. Design: [docs/design/phase-3-jobs.md](../docs/design/phase-3-jobs.md),
edits: [docs/design/phase-4b-editing.md](../docs/design/phase-4b-editing.md).

| Path | Content |
| --- | --- |
| `/api/v1` | Usuls, jobs, edits of a beat, event streams, artifacts, kits |
| `/swagger-ui.html`, `/v3/api-docs` | API description |
| `/actuator/health`, `/actuator/prometheus` | Health and metrics |

```
./mvnw verify            # build, tests, format check. Needs Docker for Testcontainers
./mvnw spotless:apply    # format
./mvnw spring-boot:run   # needs docker compose up and .env in the repository root
```

In PowerShell use `.\mvnw.cmd`. Run the commands in this directory, because `../.env`, `../contracts` and `../usul`
are relative paths. The build packs the schemas and the templates into the jar.
