# ADR-012: MongoDB activity feed, live notifications and search indexes

Status: accepted (2026-12-18)

## Problem
Three separate gaps came up together.
1. **A readable "who did what" timeline.** The audit log (`audit_logs`) is the record of truth, but it is shaped for integrity (append-only, JSON before/after), not for browsing. A timeline is read often, filtered by kind of record, and paged newest-first.
2. **The notification bell polled every 30 seconds**, so a new approval request could sit unseen for half a minute.
3. **List searches read whole tables.** The screens search with "contains, ignoring case", which is `ILIKE '%term%'`; a btree index cannot serve that.

## Decision

### 1. Activity feed in MongoDB, as a rebuildable read model
- **Postgres stays the source of truth.** The worker copies `audit_logs` rows into a MongoDB `activity` collection (one document per row, `_id` = the audit log id). Nothing in the API writes to Mongo, so a Mongo outage can never block a business action, and the feed can be rebuilt from scratch by deleting the collection and the `projection_state` checkpoint.
- **Why a document store here.** The feed is a denormalised, append-only, read-heavy list: actor name and a ready-made summary sentence are stored with each entry, so reading needs no joins. That is a genuine fit for documents, unlike the relational core (approvals, money, enrolments), which stays in PostgreSQL where constraints and transactions matter.
- **No sensitive content.** Documents carry the actor, action, kind and id of the record, and a summary sentence. The audit log's `before`/`after` JSON (which can hold personal data) is never copied.
- **Correct under concurrency.** The projector writes with upserts keyed by audit id, so re-reading a row cannot duplicate it. A transaction that started earlier can commit after a later one and land behind the checkpoint, so a slower pass re-reads the last ten minutes. Tests cover idempotency, paging past one batch, and the late-commit case.
- **Reading.** `GET /api/v1/activity` (permission `activity:read`: administrators and managers) uses keyset paging on `(at, _id)`, so history does not shift under a reader while new events arrive. Filters are validated by schema and passed as values, never as Mongo operators (tested with `$ne` payloads). Indexes match the read patterns: `(at,_id)`, `(entity,entityId,at,_id)`, `(entity,at,_id)`, `(actorId,at)`.
- **Optional.** Without `MONGO_URL` the API and worker run as before; only the feed reports `503 ACTIVITY_UNAVAILABLE`.

### 2. Live notifications over a WebSocket, driven by `LISTEN/NOTIFY`
- A trigger on `notifications` calls `pg_notify` with the **user id only**. Postgres delivers a NOTIFY **only if the transaction commits**, so a browser is never told about something it cannot yet read (tested with commit and rollback).
- Each API instance holds one listener connection and forwards a `{"type":"notifications.changed"}` hint to that user's open sockets. This works across several instances with no extra infrastructure.
- **The socket carries a hint, not data.** The browser reacts by calling the normal REST endpoint, so permissions are checked exactly as before and the socket can never leak content.
- **Handshake security.** The session cookie is required (401 without it); the `Origin` header must match the web app's origin (403 otherwise), which blocks cross-site WebSocket hijacking; only one path is served; the socket is one-way (client messages are ignored); at most five sockets per user; and a periodic check closes sockets whose login has ended (logout, expiry, deactivation).
- **Graceful fallback.** The bell still polls, every 30 s when the socket is down and every 120 s while it is live, and reconnects with exponential backoff.

### 3. Trigram indexes for search
- `pg_trgm` GIN indexes on the searched columns of `participants` and `companies`.
- Measured on 200,000 generated participants (details in [../performance.md](../performance.md)): a specific search dropped from about 218 ms to about 2 ms in the query plan.

## Consequences
- One more service to run (MongoDB), kept out of the critical path on purpose.
- The feed lags the audit log by about two seconds, and the page refreshes every 15 s.
- WebSockets need the proxy to forward upgrade requests; the web app's `/api/v1` rewrite does.
- Trigram indexes cost disk and slow writes a little. Terms shorter than three characters still scan.
- Not done: a live push for the activity feed (it polls), moving the audit log itself out of Postgres (deliberately not done), per-user socket quotas across instances (the limit is per instance).
