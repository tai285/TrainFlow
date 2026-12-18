# Database design notes

The diagram is in [erd.md](erd.md) (generated from the schema). These are the decisions behind it. Everything below exists in the migrations and is covered by a test.

## Identity and money
- **UUID primary keys**; the human-readable reference (`COM-000001`, `SES-001450`, `INV-000340`) is a separate unique column, drawn from a per-type Postgres sequence ([ADR-004](../decisions/ADR-004-reference-numbers.md)). Sequences never roll back, so there can be gaps; a reference is an identifier, not a count.
- **Money is integer sen** (`*_sen`). Tax is stored in basis points. Rounding happens once, in one function, and is unit-tested. No floating point anywhere near money.
- **Timestamps are `timestamptz` in UTC**; dates that mean a calendar day (`due_date`, `paid_on`, leave days) are `date`, interpreted in Malaysia time (UTC+8, no daylight saving).

## History is never silently deleted
- Foreign keys use `ON DELETE RESTRICT` for business records; things are archived (companies, courses) or status-flagged (invoices `VOID`, payments `REVERSED`, certificates `REVOKED`, users deactivated).
- **`audit_logs` is append-only**: a trigger rejects UPDATE, DELETE and TRUNCATE. Audit rows are written in the same transaction as the change they describe.
- **`payments` cannot be edited or deleted** (trigger). A mistake is reversed, and the reversal is itself on record.
- **`email_log` is append-only** (trigger), like a ledger of what was sent.

## Concurrency
- **Capacity**: the session row is locked (`SELECT ... FOR UPDATE`) before counting seats, so ten simultaneous enrolments into three seats yield exactly three.
- **Trainer overlap**: a per-trainer advisory lock (`pg_advisory_xact_lock`) plus an overlap query inside the transaction. An exclusion constraint cannot span the session and assignment tables without duplicating times, so the lock is the mechanism.
- **Approvals, payments, scheduling, AI acceptance**: the request / invoice / extraction row is locked first, so racing requests queue and the loser sees the new state (409) instead of corrupting it.
- **Unique indexes are the real guard** against duplicate creation (one active enrolment per person and session, one primary contact per company, case-insensitive participant email, one certificate per enrolment); services translate the violation into a clean 409.

## Constraints the ORM cannot express (raw SQL in migrations)
- `CHECK` constraints tie state to data: a decided approval step has a decider; a revoked certificate has a reason; an accepted AI proposal has a request and a decider; a scheduled request is `APPROVED`; paid amounts never exceed totals.
- Partial unique indexes (listed above).

## Messaging
- **Transactional outbox** (`outbox_events`): written with the business change; the worker relays it to BullMQ using `FOR UPDATE SKIP LOCKED`; the job id is the row id ([ADR-009](../decisions/ADR-009-outbox-worker.md)). `email_log.outbox_event_id` is unique, so a retried job cannot send twice.
- **Notifications** are rows written in the same transaction as the event; read state is a timestamp.

## What is intentionally not here
- No soft-delete column everywhere; archive and status fields are explicit per entity.
- No stored "full" flag or balance cache that can disagree with the rows: seats left and overdue are computed; `paid_sen` is the one denormalised figure and is only changed under the invoice row lock.
