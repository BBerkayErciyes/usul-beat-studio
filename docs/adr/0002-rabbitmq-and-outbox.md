# 0002: RabbitMQ with a transactional outbox

Status: accepted, 2026-12-27

## Context

A job takes seconds or longer, so it cannot run inside the HTTP request. Backend and worker use different
languages. Saving a job and publishing a message are two systems: without care, a crash between them loses
the job or sends a message for a job that does not exist.

## Decision

- RabbitMQ carries requests to the worker and events back.
- `POST job` writes the job row and an outbox row in one transaction. A publisher reads the outbox, sends
  the message and marks the row after the broker confirms.
- Queues are quorum queues with a delivery limit and a dead letter queue.
- Consumers are idempotent. Delivery is at least once.
- Both sides use AMQP 0.9.1. In Spring Boot 4.2 this is `spring-boot-starter-rabbitmq`. The starter named
  `spring-boot-starter-amqp` is for generic AMQP 1.0.

## Trade-offs

- No job is lost when the broker is down or the backend stops at a bad moment.
- Messages can arrive twice, so every consumer must handle that.
- The outbox adds a table, a polling publisher and cleanup of old rows, plus a small delay.
- A PostgreSQL table as the queue would need one system less. RabbitMQ was preferred because the worker then
  needs no database access, and retry limits and dead lettering are broker features.
- Kafka was not chosen. Replay and high throughput are not needed.
