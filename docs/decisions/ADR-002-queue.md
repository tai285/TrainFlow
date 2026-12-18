# ADR-002: Redis + BullMQ for background jobs

Status: Accepted

## Context
CSV imports, notifications, certificate generation and AI calls are slow or can fail independently of the user's request. They must not block HTTP responses, and a failure must not undo a committed business action (e.g. an approval).

## Alternatives
- Synchronous processing in the request
- BullMQ on Redis
- Kafka / RabbitMQ

## Trade-offs
- Synchronous: simplest, but slow requests and no retries.
- BullMQ: retries, backoff, delayed jobs, job inspection, native NestJS support, light to run.
- Kafka: powerful but heavy; not justified at this scale.

## Decision
BullMQ. Later we add a transactional outbox so an event is never lost if Redis is down when a business transaction commits.
