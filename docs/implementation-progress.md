# Implementation Progress

Status scale: **Not started** < **In progress** < **Implemented** < **Tested** (automated test run, evidence below) < **Verified** (also exercised in the running app).

Last updated: 2026-12-18.

## Modules

| Area | Status | Evidence / notes |
|---|---|---|
| Auth: login, logout, me, Argon2id, server-side sessions | Verified | 14 e2e; manual login/logout in browser |
| RBAC: 6 roles, backend guards | Tested | e2e + unit: trainer 403 on companies/participants/enrolments, finance 403 on courses, manager read-only |
| User management (create, edit, role, deactivate, reset password, change own password) | Verified | 11 e2e + 3 unit: temporary password shown once (hash only stored), admins cannot touch super admins, no self-deactivation or self re-role, last active super admin protected under a row lock, deactivate/reset signs the person out at once, 5 parallel creates of one email -> 1 wins, no secrets in the audit log; browser: validation, create, one-time password dialog. ADR-007 |
| App shell: sidebar, breadcrumbs, theme, user menu, responsive | Verified | Browser: ops, trainer sessions; mobile width |
| Dashboard (real data) | Verified | 4 role-aware widgets (upcoming sessions, approvals waiting, outstanding/overdue payments, attendance to record); e2e: only permitted sections returned, figures equal the invoice list; browser: admin. No charts or filters yet |
| Companies API (CRUD, contacts, archive, audit, search, pagination) | Tested | 31 e2e + 14 unit |
| Companies UI (list, search, filter, paging, create/edit, contacts, archive, activity timeline) | Verified | Browser: validation, create, detail, add contact, archive/restore flow, 403 state. No automated UI tests yet |
| Customer notes | Not started | |
| Participants API (CRUD, duplicate detection, history) | Tested | e2e |
| Participants CSV import | Not started | Needs queue |
| Participants UI | Implemented | List, search, filter, create/edit, activate/deactivate. Form validated in code; not yet exercised in browser |
| Courses + categories API | Tested | e2e (integer-sen validation, archive rules) |
| Courses UI | Verified | Browser: validation errors, create (RM 1250.50 stored as 125050 sen), list |
| Trainers API (profile, leave, availability search, conflicts, workload) | Tested | e2e incl. concurrent assignment: exactly 1 wins |
| Trainers UI | Implemented | List, search, filter, create/edit, activate/deactivate; page loads in browser, form not yet exercised |
| Training sessions API (state machine, capacity, trainer assignment, cascade cancel, trainer-scoped view) | Tested | e2e |
| Sessions UI | Verified | Browser: create via API, open for enrolment, enrol 3 into 2 seats (2 confirmed, 1 waitlisted), promote refused while full ("No seat is free yet"), cancel needs a reason, cancel then promote. Trainer assign/remove UI not exercised in browser |
| Enrolments API (duplicate, capacity, waitlist, cancel, promote) | Tested | e2e incl. 10 parallel requests into 3 seats -> exactly 3 succeed |
| Enrolments UI | Verified | Browser: enrol dialog with waitlist warning, cancel with reason, promote, enrolments list |
| Training requests API + UI (create, edit draft, submit, cancel, history) | Verified | 27 e2e in WSL; browser: validation, create (fee 10 x RM1250.50 = RM12,505.00), submit, history timeline |
| Approval workflow (configurable chain, no self-approval, four-eyes, transaction-safe, approved request -> session) | Verified | e2e incl. 6 parallel approvals by one person -> exactly 1 succeeds, approve vs reject race -> 1 decision; browser: ops blocked as creator, admin approves step 1 then blocked from step 2, manager completes -> APPROVED. ADR-005 |
| Attendance API + UI | Verified | 8 e2e (rules, trainer scoping, corrections audited, concurrent marks -> 1 row); browser: mark roster, mark remaining present, save |
| Certificates (issue, PDF, revoke, public verify page) | Verified | 6 e2e (only attendees, idempotent under 4 parallel issues, snapshot survives rename, valid PDF, revoke, DB constraint); browser: issue 2 of 3 (absent person skipped), public verify page, list |
| Finance: invoices and payments | Verified | 22 e2e + 4 unit (sen maths, tax rounding, status rules, overpayment, reversal, void rules, audit, 8 parallel payments -> exactly 6 succeed, DB triggers/constraints); browser: invoice from session (3 x RM1,250.50 + 8% = RM4,051.62), overpayment blocked, partial payment -> Part paid. ADR-006. Since 2026-12-18: invoice PDF (issued, part paid, paid and void; draft refused; 20 tests incl. a layout unit test and a 60-line multi-page render) and an edit screen for drafts (5 component tests). The PDF layout has been checked by tests and code only, not visually (no PDF viewer available in this environment) |
| Reports + CSV export | Verified | Operations and finance summaries with date range, sessions and invoices CSV (formula-injection safe); 9 e2e + 4 unit (permissions, validation, totals consistent with dashboard); browser: admin |
| Notifications (in-app) | Verified | Written in the same transaction as the approval event; approvers told when a step is waiting (creator and earlier deciders excluded), creator told of the outcome; own-only read/mark-read; e2e: 5 tests; browser: bell badge, open, mark read, jump to request. Polls every 30 s. No email or BullMQ delivery yet |
| Redis/BullMQ worker, transactional outbox, email | Verified | Outbox row written in the same transaction as each notification; worker relays PENDING rows with `FOR UPDATE SKIP LOCKED` to BullMQ (job id = row id), retries with backoff, parks as FAILED with the reason; malformed events fail without retries; stale DISPATCHED events return to PENDING; delivery is exactly-once into an append-only `email_log` (DB trigger) via a log transport. 19 integration tests against real Postgres and Redis; live: submit request -> 2 emails with correct links; runs as a compose service. ADR-009. No real SMTP yet (needs your mail server and credentials) |
| AI assistant (read-only business tools) | Verified | 7 named, read-only tools (overdue invoices, upcoming sessions, approvals waiting, session seats, company summary, revenue, attendance) that read through the same services as the screens; each person is offered only tools their permissions allow; the planner (offline keyword router today) is untrusted: its answer must be exactly `{tool, input}` for an allowed tool with schema-valid input, else refused; no SQL, no writes, no free-form filters; audit records the tool, never the question or data; 60 questions/hour. 20 unit + e2e incl. trainer cannot reach finance data, instruction in the question ignored, hostile/oversized planner output refused, crash leaks nothing; browser: overdue question matches the dashboard. ADR-011. No language model connected |
| AI: email extraction, provider abstraction | Verified | Offline rule-based provider behind an `AiProvider` interface; output must pass a strict Zod schema (extra keys, absurd counts, bad dates refused -> FAILED, nothing created); matches only real companies/courses; a person reviews and accepts -> DRAFT request, source AI_EMAIL, never submitted or approved; 5 parallel accepts -> 1 request; 20/hour limit per person; audit without email text; DB state constraint. 16 unit + 11 e2e; browser: pasted email with an injected instruction -> proposal -> accepted draft. ADR-008. No real language model is connected (needs an API key and your decision); no chat assistant yet |
| Audit log (append-only) | Tested | DB trigger rejects UPDATE/DELETE/TRUNCATE; e2e proves it |
| OpenAPI / API reference | Verified | Generated from the running code (routes, Zod validation schemas, @Public and @RequirePermissions), so it cannot drift: 98 operations, permissions per route, request bodies, query and path parameters, shared error responses. `GET /api/v1/openapi.json` (signed-in only), committed copy `docs/api/openapi.json` with a test that fails if it is stale, in-app page at /api-docs. 10 e2e + 5 web tests, including a guard that exactly 3 routes (health, login, certificate check) are public. Not Swagger UI: a deliberate choice, since Zod schemas do not fit the `@nestjs/swagger` decorators |
| Docker Compose + images | Verified | `--profile app` runs migrate, api, worker and web; all healthy (rebuilt 2026-12-18 with all current modules) |
| Kubernetes manifests | Implemented | `k8s/`: namespace, config, api (2 replicas, probes, non-root, read-only root filesystem), worker, web, ingress exposing only the web app, default-deny NetworkPolicies, one-off migration Job, example Secret. 17 objects parse as valid YAML. **Never applied to a cluster** (none available) and not schema-validated; `kubectl apply --dry-run=client -k k8s/` is the first step |
| Container hardening | Verified | api, worker and web images run as the unprivileged `node` user, with no pnpm or network needed at runtime; compose stack rebuilt and healthy, migration exited 0, login checked |
| Documentation set | Implemented | docs index, architecture overview, security (with known gaps), operations, database design notes, generated ERD (`pnpm erd`), generated OpenAPI, 11 ADRs |
| GitHub Actions | Implemented | `.github/workflows/ci.yml` runs Postgres + Redis services, migrate, seed, then `pnpm verify`. Written but not yet run on GitHub (no run has been triggered) |
| `pnpm verify` script | Verified | lint + typecheck + build + unit + e2e; `scripts/wsl-test.sh` runs it in WSL |
| Web tests (Vitest + Testing Library, jsdom) | Tested | 54 tests: money and Malaysia-time formatting, money parsing edge cases, role-based sidebar rules, API client (errors, field messages, network failure, non-JSON), status badges, change-password dialog (validation, success payload, server error placement), users table (super admin rows hidden from administrators, no self-deactivation, confirm before deactivating). Run in WSL as part of `pnpm verify` |
| Playwright browser tests | Not started | Needs a browser download; not authorised yet |
| Seed data (rich demo dataset) | Verified | `prisma/seed.ts` = roles, permissions, 6 users, categories. `pnpm --filter api seed:demo` fills a running API with 6 companies, 24 participants, 5 courses, 3 trainers, sessions in every state (2 completed with attendance and 15 certificates, 1 running with attendance outstanding, open with a waitlist, draft), 3 invoices (paid, part paid, overdue), requests at every approval stage and one AI proposal; goes only through the public API so all rules, audit and notifications apply; idempotent. Run against the containers: dashboard shows real numbers; all 290 tests still pass with it present |
| Login lockout, public-verify rate limit, security headers | Verified | 5 failed sign-ins per address+account and 20 per account per 15 min -> 429 with Retry-After; unknown emails behave like wrong passwords; success clears; attacker address cannot lock the owner out elsewhere; verify 60/min per address; nosniff, frame deny, no-store, hidden framework header on the API; equivalent headers on the web app. 5 unit + 7 e2e; checked through the proxy on port 3100. ADR-010 |
| MongoDB activity feed | Verified | Worker projects `audit_logs` into a MongoDB `activity` collection (idempotent upserts by audit id; a slower pass re-reads the last 10 minutes for late commits; indexes for the read patterns); `GET /api/v1/activity` with keyset paging, entity filters, `activity:read` (administrators and managers), 503 when Mongo is absent or down; no before/after contents copied. 9 worker tests on real Postgres + Mongo, 9 e2e (permissions, paging incl. timestamp ties, filter injection, 503s), 3 web tests; browser: Activity page on the container stack. ADR-012 |
| Live notifications (WebSocket) | Verified | Trigger sends `pg_notify` (user id only) on commit; API forwards a refresh hint over `/api/v1/ws`; handshake needs the session cookie and a matching Origin, one-way socket, 5 per user, closes when the login ends. 6 e2e (refusals, commit-only delivery, rollback silent, only the right user, logout closes, client messages ignored), 5 web tests (reconnect backoff, cleanup); browser on the container stack through the Next proxy: bell went 7 to 8 in about 0.5 s with no reload |
| Search indexes, load test, Postman | Verified | `pg_trgm` GIN indexes on participants and companies search columns: specific search p50 691 ms to 23 ms through the API on 200,000 rows (`EXPLAIN` 218 ms to 1.8 ms). `scripts/loadtest.mjs` ran 9 read endpoints at 20 connections with 0 errors. `pnpm postman` generates a 102-request collection from the OpenAPI file. See docs/performance.md. Not measured: soak tests, many writers, WebSocket connection capacity |
| Env var validation | Tested | Zod schema checked at API start-up, never prints values; 4 unit. Web has none yet |

## Decisions
- Modular monolith + worker (docs/architecture/solution-proposals.md); ADR-001..006.
- Seat model: CONFIRMED + COMPLETED hold seats; "full" is computed, not stored. Waitlist promotion is manual and re-checks capacity.
- Trainer overlap: per-trainer `pg_advisory_xact_lock` + overlap query inside the transaction (an exclusion constraint cannot span two tables without duplicating times). Back-to-back sessions do not conflict. Leave days use Malaysia dates (UTC+8).
- Roles: SUPER_ADMIN (all), ADMIN (all except `system:manage`), OPERATIONS, MANAGER, FINANCE, TRAINER. Seed syncs role permissions exactly.
- Next 16: `/api/v1` proxied by rewrites; `cacheComponents` disabled (everything is per-user). TanStack Table pinned to v8 (v9 has a different API).
- Approval workflow: see docs/decisions/ADR-005-approval-workflow.md. An approved request is turned into a session by a person ("Create session"), once: the request row is locked, the session is created in the same transaction as the link, and a failure leaves nothing behind. Not automatic on purpose: dates, venue and trainers are human decisions.
- Finance rules: see docs/decisions/ADR-006-finance.md. Certificates keep a snapshot of names/course; verification is public and shows no company.
- Hosted telemetry in the NestJS scaffold removed (no third-party data egress).

## Test results log
- 2026-12-17 (WSL Ubuntu, real Postgres): API 33 unit + 119 e2e = 152 passed, 0 failed (after adding requests/approvals).
- 2026-12-17 (WSL Ubuntu, real Postgres): API 37 unit + 155 e2e = 192 passed, 0 failed, two consecutive full runs (after attendance, certificates, finance).
- 2026-12-17 (WSL Ubuntu, `pnpm verify`): oxlint 0 errors, typecheck clean, api and web build OK, 48 unit + 180 e2e = 228 passed, 0 failed, four consecutive full runs (after dashboard, reports, env validation, user management, notifications).
- 2026-12-18 (WSL Ubuntu, `pnpm verify`): 64 unit + 195 e2e = 259 passed, 0 failed (after AI email extraction and the date-validation fix).
- 2026-12-18 (WSL Ubuntu, `pnpm verify`): 64 api unit + 19 worker integration + 195 e2e = 278 passed, 0 failed (after the BullMQ worker and outbox).
- 2026-12-18 (WSL Ubuntu, `pnpm verify`): 69 api unit + 19 worker integration + 202 e2e = 290 passed, 0 failed (after rate limits and security headers).
- 2026-12-18 (WSL Ubuntu, `pnpm verify`): 69 api unit + 19 worker + 54 web + 202 e2e = 344 passed, 0 failed (after web component tests).
- 2026-12-18 (WSL Ubuntu, `pnpm verify`): 92 api unit + 20 worker + 77 web + 239 e2e = 428 passed, 0 failed (after invoice PDF and draft editing).
- 2026-12-18 (WSL Ubuntu, `pnpm verify`): 83 api unit + 20 worker + 72 web + 235 e2e = 410 passed, 0 failed, two consecutive runs with the worker container running (after the assistant; relays now handle only event types they own).
- 2026-12-18 (WSL Ubuntu, `pnpm verify`): 69 api unit + 19 worker + 67 web + 219 e2e = 374 passed, 0 failed, two earlier runs green (after the OpenAPI document and API reference page; e2e timeout raised to 20 s because Argon2 sign-ins can pass 5 s under load).
- 2026-12-18 (WSL Ubuntu, `pnpm verify`): 69 api unit + 19 worker + 59 web + 209 e2e = 356 passed, 0 failed (after scheduling approved requests). Browser: approved demo request -> server refused a missing venue next to the field -> session SES created, linked from the request, history entry, button gone.
- 2026-12-18 (WSL Ubuntu, `pnpm verify`): lint 0 errors, typecheck clean, builds OK, 92 api unit + 29 worker (9 new: activity projector on real Postgres and MongoDB) + 85 web (8 new) + 254 e2e (15 new: activity feed, WebSocket) = 460 passed, 0 failed. A first run failed one realtime test because other test files notified the shared demo accounts at the same moment; the test now uses private accounts.
- 2026-12-17 (Windows): web `lint` 0 problems, `typecheck` clean, `build` succeeds. Web has no automated tests yet.

## Known issues / limitations
- Fixed 2026-12-18: request preferred dates and trainer leave dates accepted impossible dates such as 31 February (Node rolls them into March). They now use `z.iso.date`, with a regression test.
- AI extraction uses an offline rule-based provider, so quality is limited to simple patterns; a real model needs an API key (your decision) and would be added behind the same interface and validation.
- e2e tests share the development database. Their records carry a unique tag and are deleted afterwards, but append-only audit rows remain by design, and sequences leave reference gaps (ADR-004).
- Dev servers run on Windows outside Docker; containers share the dev database.
- `docs/database/erd.md` and `docs/api/openapi.json` are generated; regenerate them after schema or route changes.
- No browser (Playwright) tests yet; the web app has component and library tests only.
- Notifications arrive live over a WebSocket (polling is the fallback); email goes to the dev log transport, not a real mail server.
- Temporary passwords are not forced to change on first sign-in (no flag in the schema); the UI tells the admin to ask the person to change it.
- Tests share the development database and run in parallel files, so cross-table totals are compared with a retry until two reads agree.
- A new permission or role change needs `tsx prisma/seed.ts` to be re-run: role permissions live in the database. Without it the API answers 403 for the new routes.
- Rate limits are in memory per API process (see ADR-010); with several API instances the effective limit is higher. No CSP for scripts/styles yet (needs nonces).
- Report totals are summed in the database, not paged; fine for this scale.

## Blockers
- None.

## External permissions still required
- None currently. Pushing to a remote, cloud deployment, a real AI API key and real SMTP are not authorised and will use local mocks.
