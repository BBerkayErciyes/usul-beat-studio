# 0001: Modular monolith for the backend

Status: accepted, 2026-12-27

## Context

The backend covers jobs, the usul catalog, artifact storage and messaging. One person maintains it. The
heavy work, generation and rendering, runs in a separate Python worker already.

## Decision

One Spring Boot application with four modules as top-level packages: `job`, `catalog`, `storage`,
`messaging`. Only `job` may depend on the others. A test verifies this with Spring Modulith.

Spring Modulith is used for its annotations and for that test only. Its event publication registry is not
used, because the outbox in [ADR 0002](0002-rabbitmq-and-outbox.md) covers that need.

## Trade-offs

- One deployment, one database and local transactions. The outbox depends on this.
- Modules cannot be scaled or released separately. The part that needs scaling, the worker, can be.
- Boundaries hold only as long as the test does. They are package rules, not network rules.
