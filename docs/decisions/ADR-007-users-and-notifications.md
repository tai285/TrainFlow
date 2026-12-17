# ADR-007: User management and in-app notifications

Status: accepted (2026-12-17)

## User management
- Accounts are never deleted: they are deactivated (history keeps pointing at a real person). Deactivating or resetting a password deletes that person's sessions, so it takes effect at once.
- An administrator sets a role; the server generates a temporary password, stores only its Argon2id hash and shows the plain text once. It is never logged or audited.
- Only a super admin may create, change, deactivate or reset a super admin. Nobody can deactivate or change the role of their own account.
- The last active super admin cannot be demoted or deactivated. The check runs under `SELECT ... FOR UPDATE` on all active super admin rows, so two simultaneous demotions cannot both succeed.
- Changing your own password needs the current one, enforces 12+ characters and signs out every other device.
- Trade-off: no "must change on first login" flag yet (would need a schema column). The UI tells the administrator to ask for a change.

## Notifications
- A `notifications` row is written in the same transaction as the event (submit, approve, reject), so there is never a message about something that rolled back.
- The insert is one `INSERT ... SELECT` limited to users that still exist and are active, so a removed account cannot turn a real approval into an error.
- Recipients of "approval needed": active holders of the step's role plus administrators, minus the request's creator and anyone who already decided an earlier step (they could not act on it).
- Everything is scoped by `userId`; there is no way to read or mark someone else's notification. Read state is a timestamp; rows are kept.
- Delivery is in-app and polled every 30 seconds. Email or push would go through the transactional outbox and the BullMQ worker (not built yet, see ADR-002).
