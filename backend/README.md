# Backend

Spring Boot modular monolith. So far it starts, connects to PostgreSQL and RabbitMQ, runs Flyway and
exposes `/actuator/health`.

```
./mvnw verify            # build, tests, format check. Needs Docker for Testcontainers
./mvnw spotless:apply    # format
./mvnw spring-boot:run   # needs docker compose up and .env in the repository root
```

In PowerShell use `.\mvnw.cmd`. Run the commands in this directory, because `../.env` and `../contracts`
are relative paths.
