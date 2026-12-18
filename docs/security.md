# Security

What protects the system, where it is enforced, and what is **not** covered. Each claim has a test; see [implementation-progress.md](implementation-progress.md) for the evidence.

## Authentication
- Passwords are hashed with **Argon2id**. Sign-in takes the same time for an unknown email and a wrong password, and the reply is identical, so accounts cannot be enumerated.
- Sessions are **server-side**: a random 256-bit token in an **HTTP-only, SameSite=Lax** cookie (`Secure` in production); the database stores only its SHA-256, so a database leak cannot be replayed. Eight-hour lifetime.
- **Lockout**: 5 failed tries per address and account, 20 per account from anywhere, per 15 minutes; `429` with `Retry-After`. Failed attempts only; unknown emails count the same ([ADR-010](decisions/ADR-010-rate-limits-and-headers.md)).
- Deactivating a user, resetting a password or changing your own password deletes the affected sessions at once. Administrators cannot touch super admins, nobody can deactivate or re-role themselves, and the last active super admin is protected under a row lock ([ADR-007](decisions/ADR-007-users-and-notifications.md)).

## Authorisation
- Six roles with permissions stored in the database. **Every route** requires login unless marked `@Public()` and is checked by `@RequirePermissions(...)` on the backend. A test pins the public routes to exactly three (health, sign-in, certificate check) so a new route cannot become public by accident.
- Trainers see only their own sessions (a foreign id returns 404, not 403).

## Input and output
- Zod validates all external input; real calendar dates only (31 February is refused); money is integer sen.
- No raw SQL from user input. The AI assistant has **no SQL and no write tools**.
- API replies carry `nosniff`, frame denial, `no-referrer`, `no-store`, a locked-down CSP and no framework banner; the web app sends equivalent headers. CSV export neutralises spreadsheet formulas (`= + - @`). Email subjects are collapsed to one line; links in mail must be in-app paths.
- The public certificate check shows no company and is limited to 60 requests a minute per address.

## WebSocket
- The live-notification socket ([ADR-012](decisions/ADR-012-activity-feed-and-realtime.md)) needs the session cookie (401 otherwise) and an `Origin` that matches the web app (403 otherwise), so another website cannot open a socket as a signed-in user. It carries only a "refresh" hint and never data; the client's own messages are ignored; at most five sockets per user; sockets close when the login ends.
- The activity feed query is validated by schema and filters are values, never Mongo operators (tested with `$ne`-style input). The feed holds no before/after record contents.

## Integrity
- Append-only `audit_logs`, `payments` and `email_log` (database triggers). Row locks and unique indexes stop double submits and races. Constraints tie state to data (for example an approved step must have a decider).

## AI
- Email text is data. The extraction provider and the assistant planner are **untrusted**: strict schemas, no ids from the model, allow-listed tools, human review before anything is created, rate limits, and no email text or answers in the audit log.

## Secrets
- None in the repository. `.env` is ignored; `.env.example` holds local placeholders only. Demo passwords exist only in local seed data. Kubernetes manifests reference a Secret that you create yourself.

## Known gaps (honest list)
- Rate-limit counters live in memory per API process (multiply by instance count); a shared store is the next step. The per-user WebSocket limit is also per process.
- MongoDB in the compose file has no authentication (local use only, bound to 127.0.0.1). A real deployment needs credentials and TLS on `MONGO_URL`.
- No script/style CSP (needs Next.js nonces) and no HSTS (belongs on the TLS terminator).
- No second factor, no password-reset-by-email flow (an administrator resets), no forced change of temporary passwords.
- Mail goes to a log transport, not a real mail server.
- Dependency and image scanning are not automated.
