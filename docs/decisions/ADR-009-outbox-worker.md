# ADR-009: Transactional outbox and BullMQ worker

Status: accepted (2026-12-18)

## Problem
Sending email from the request that approves something couples a business action to a mail server. If the server is slow the approval is slow; if the send fails after the commit the message is lost; if it is sent before a rollback the person is told about something that never happened.

## Decision
- The API writes an `outbox_events` row in the **same transaction** as the change (and the in-app notification). An event exists if and only if the change committed.
- A separate worker (`apps/worker`, plain `pg` + BullMQ, no ORM) relays PENDING rows to a BullMQ queue and processes the jobs. The API never talks to the mail system.
- **No double hand-off.** Relay selects with `FOR UPDATE SKIP LOCKED` (several relays can run), and the job id is the row id, so enqueueing the same event twice is ignored by the queue. If the process dies after enqueueing but before the status commit, the next pass re-enqueues the same id harmlessly.
- **Retries.** Jobs retry with exponential backoff (5 attempts by default). After the last attempt, or at once for an event that can never succeed (bad address, bad link), the row becomes `FAILED` with the reason, for a person to look at. Events stuck as `DISPATCHED` for 5 minutes (queue wiped, worker killed) go back to `PENDING`.
- **Exactly-once into the log.** The dev transport "sends" by inserting into `email_log` with a unique `outbox_event_id`; a retry cannot create a second message. `email_log` is append-only (trigger), like the audit log. A real SMTP transport implements the same interface and would be at-least-once, since a mail server cannot deduplicate.
- **Safe content.** Subjects are collapsed to one line (no header injection); links must be in-app paths (`/...`, never `//host` or absolute URLs); plain text only.

## Consequences
- Email is eventually consistent (about 2 seconds with the default poll).
- Polling the outbox is simple and needs no extra infrastructure; at larger scale it could switch to `LISTEN/NOTIFY` or logical decoding.
- Not done: a real SMTP transport (needs mail server details and credentials from the owner), a dead-letter screen in the UI, per-user email preferences.
