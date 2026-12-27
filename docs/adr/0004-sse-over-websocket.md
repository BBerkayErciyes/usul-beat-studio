# 0004: Server-Sent Events instead of WebSocket

Status: accepted, 2026-12-27

## Context

The browser must see job state changes. Data flows in one direction, from server to browser, with a few small
events per job.

## Decision

The backend offers an SSE stream per job. The first event is the current state, later events are changes. The
stream ends after a final state.

## Trade-offs

- Plain HTTP. The browser's `EventSource` reconnects by itself.
- No client to server messages. Commands are normal HTTP requests.
- `EventSource` cannot set request headers. If accounts are added later, authentication has to use cookies
  or a fetch based client.
- Over HTTP/1.1 a browser allows about six connections per host, and each open stream uses one. Production
  should use HTTP/2.
- An open stream belongs to one backend instance. With several instances, each one must learn about every
  state change.
- Polling would be simpler still and remains a fallback, because the job state is also a normal resource.
