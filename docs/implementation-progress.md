# Implementation Progress

Status scale: **Not started** < **In progress** < **Implemented** < **Tested** (automated test run, evidence below) < **Verified** (also exercised in the running app).

Last updated: 2026-12-17.

## Modules

| Area | Status | Evidence / notes |
|---|---|---|
| Auth: login, logout, me, Argon2id, server-side sessions | Verified | 14 e2e; manual login/logout in browser |
| RBAC: 6 roles, backend guards | Tested | e2e + unit: trainer 403 on companies/participants/enrolments, finance 403 on courses, manager read-only |
| User management (CRUD, activate/deactivate) | Not started | |
| App shell: sidebar, breadcrumbs, theme, user menu, responsive | Verified | Browser: ops, trainer sessions; mobile width |
| Dashboard (real data, charts, filters) | In progress | Shell + role-based widgets only; no real numbers yet |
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
| Approval workflow (configurable chain, no self-approval, four-eyes, transaction-safe) | Verified | e2e incl. 6 parallel approvals by one person -> exactly 1 succeeds, approve vs reject race -> 1 decision; browser: ops blocked as creator, admin approves step 1 then blocked from step 2, manager completes -> APPROVED. ADR-005 |
| Attendance API + UI | Verified | 8 e2e (rules, trainer scoping, corrections audited, concurrent marks -> 1 row); browser: mark roster, mark remaining present, save |
| Certificates (issue, PDF, revoke, public verify page) | Verified | 6 e2e (only attendees, idempotent under 4 parallel issues, snapshot survives rename, valid PDF, revoke, DB constraint); browser: issue 2 of 3 (absent person skipped), public verify page, list |
| Finance: invoices and payments | Verified | 22 e2e + 4 unit (sen maths, tax rounding, status rules, overpayment, reversal, void rules, audit, 8 parallel payments -> exactly 6 succeed, DB triggers/constraints); browser: invoice from session (3 x RM1,250.50 + 8% = RM4,051.62), overpayment blocked, partial payment -> Part paid. ADR-006. No invoice PDF and no UI to edit a draft yet |
| Reports + CSV export | Not started | |
| Notifications (in-app, BullMQ) | Not started | |
| Redis/BullMQ worker, transactional outbox | Not started | Redis container runs; no worker yet |
| AI: email extraction, assistant, provider abstraction | Not started | |
| Audit log (append-only) | Tested | DB trigger rejects UPDATE/DELETE/TRUNCATE; e2e proves it |
| Swagger/OpenAPI | Not started | |
| Docker Compose (postgres, redis only) | In progress | Dev DB/Redis only; app images not built |
| Kubernetes manifests | Not started | |
| GitHub Actions | Not started | Now permitted by project owner (see CLAUDE.md) |
| `pnpm verify` script | Not started | |
| Playwright / RTL tests | Not started | |
| Seed data (rich demo dataset) | In progress | 6 role users, 1 trainer profile, 5 course categories only |
| Env var validation | Not started | |

## Decisions
- Modular monolith + worker (docs/architecture/solution-proposals.md); ADR-001..006.
- Seat model: CONFIRMED + COMPLETED hold seats; "full" is computed, not stored. Waitlist promotion is manual and re-checks capacity.
- Trainer overlap: per-trainer `pg_advisory_xact_lock` + overlap query inside the transaction (an exclusion constraint cannot span two tables without duplicating times). Back-to-back sessions do not conflict. Leave days use Malaysia dates (UTC+8).
- Roles: SUPER_ADMIN (all), ADMIN (all except `system:manage`), OPERATIONS, MANAGER, FINANCE, TRAINER. Seed syncs role permissions exactly.
- Next 16: `/api/v1` proxied by rewrites; `cacheComponents` disabled (everything is per-user). TanStack Table pinned to v8 (v9 has a different API).
- Approval workflow: see docs/decisions/ADR-005-approval-workflow.md. Approved requests are not yet auto-converted to sessions.
- Finance rules: see docs/decisions/ADR-006-finance.md. Certificates keep a snapshot of names/course; verification is public and shows no company.
- Hosted telemetry in the NestJS scaffold removed (no third-party data egress).

## Test results log
- 2026-12-17 (WSL Ubuntu, real Postgres): API 33 unit + 119 e2e = 152 passed, 0 failed (after adding requests/approvals).
- 2026-12-17 (WSL Ubuntu, real Postgres): API 37 unit + 155 e2e = 192 passed, 0 failed, two consecutive full runs (after attendance, certificates, finance).
- 2026-12-17 (Windows): web `lint` 0 problems, `typecheck` clean, `build` succeeds. Web has no automated tests yet.

## Known issues / limitations
- e2e tests share the development database. Their records carry a unique tag and are deleted afterwards, but append-only audit rows remain by design, and sequences leave reference gaps (ADR-004).
- Dev servers run on Windows outside Docker; app containers are not built yet.
- No automated UI tests yet.
- Attendance, certificates and finance are not committed yet (waiting for the owner's go-ahead).
- A new permission or role change needs `tsx prisma/seed.ts` to be re-run: role permissions live in the database. Without it the API answers 403 for the new routes.
- The public verify endpoint has no rate limit yet.
- The web `next build` was not re-run after attendance/certificates/finance (lint and typecheck are clean).

## Blockers
- None.

## External permissions still required
- None currently. Pushing to a remote, cloud deployment, a real AI API key and real SMTP are not authorised and will use local mocks.
