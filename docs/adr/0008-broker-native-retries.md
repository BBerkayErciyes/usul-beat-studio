# 0008: Retries with RabbitMQ quorum queues

Status: accepted, 2026-12-27. Adds details to [ADR 0002](0002-rabbitmq-and-outbox.md)

## Context

Failed jobs need a limited number of retries with a rising delay, and a message that crashes the worker must not
come back forever. The usual way is one waiting queue per delay, with a message TTL that leads back to the work
queue. RabbitMQ 4.4 quorum queues have a delivery limit and delayed retries, so we measured them on 4.4.2:

| Case | Counts as an attempt | Delay |
| --- | --- | --- |
| `basic.reject` with requeue | yes | minimum × attempts, up to the maximum |
| Connection lost, for example a crash | yes | the same |
| `basic.nack` with requeue | no | none with retry type `failed`, the minimum with `all` |

After the limit the queue sends the message to its dead letter exchange with the reason `delivery_limit`.

## Decision

- No waiting queues. The arguments of the work queue define the limit and the delays.
- The worker settles by hand: `reject` for a failed attempt, `nack` only to give a message back on shutdown.
- The attempt number is the header `x-delivery-count` plus one. The message itself does not change.
- When a transient error uses up the last attempt, the worker sends `failed` and acks. The dead letter queue is
  only for messages that the worker could not handle: crashes and messages that break the contract.
- The backend declares all queues. The worker only checks that its queue exists, and waits for it.

## Trade-offs

- Fewer queues, and a crash is counted and delayed in the same way as an error.
- The delays rise linearly, not exponentially.
- This needs RabbitMQ 4.3 or later. A client library that settles with `nack` by default would retry forever.
- Queue arguments cannot be changed. New values for `JOB_MAX_ATTEMPTS`, `JOB_RETRY_MIN` or `JOB_RETRY_MAX` need
  a queue with a new name, or an empty queue that is deleted first. The worker needs the same limit.
