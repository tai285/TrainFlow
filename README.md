# TrainFlow

AI-assisted training operations platform for a fictional professional training provider. Manages clients, courses, sessions, trainers, participants, enrolments, approvals, attendance, invoicing and reporting.

> Portfolio project. Not an official HRD Corp platform.

## Stack
Next.js · NestJS 12 · TypeScript · PostgreSQL · Prisma 7 · Redis · BullMQ · Docker Compose

## Status
- Phase 0: requirements, ADRs, ERD (done)
- Phase 1: API foundation (Prisma schema, seed, login/logout/me, RBAC guards) and web login + role-aware dashboard shell (done)
- Phase 2: companies, participants, courses, trainers, sessions and enrolments, API and screens (done)
- Phase 3: training requests with a configurable approval chain, attendance, certificates with public verification, invoices and payments (done)
- Phase 4: containers for the full stack (done)
- Phase 5: role-aware dashboard, reports with CSV export, env validation, `pnpm verify` (done)
- Phase 6: user management (roles, deactivate, reset and change password) and in-app notifications (done)
- Phase 7: AI inbox: paste a client email, review the proposed request, accept it as a draft (done; offline rule-based provider, no real model connected)
- Phase 8: BullMQ worker with transactional outbox and email delivery (dev log transport), CI workflow (done)
- Phase 9: sign-in lockout, public-check rate limit, security headers (done)
- Phase 10: realistic demo dataset (`seed:demo`) (done)
- Phase 11: approved requests become sessions, generated OpenAPI reference, web component tests (done)
- Phase 12: assistant with read-only, permission-checked tools (done; offline keyword planner, no real model)
- Phase 13: docs set (architecture, security, operations, generated ERD), non-root images, example Kubernetes manifests (done; manifests not applied)
- Not built yet: real SMTP

## Repository layout
```
apps/      web (Next.js), api (NestJS), worker (BullMQ outbox relay and email)
packages/  shared code
docs/      requirements, architecture, ADRs, database
scripts/   helper scripts
```

## Run everything in containers
```bash
docker compose --profile app up -d --build --wait
```
Open http://localhost:3100. This starts Postgres, Redis, applies migrations and seed data, then runs the API, the worker and the web app. The API is also on http://127.0.0.1:4001/api/v1/health. Stop with `docker compose --profile app down` (data is kept in the `pgdata` volume).

To fill the app with realistic sample data (safe to run twice; talks to the API, so every rule applies):
```bash
API_URL=http://localhost:4001 pnpm --filter api seed:demo   # containers; use http://localhost:4000 for the dev API
```

Demo logins are for local use only: `admin@`, `ops@`, `manager@`, `finance@`, `trainer@` followed by `trainflow.test`. The shared demo password is the `DEMO_PASSWORD` constant in `apps/api/prisma/seed.ts`.

## Run locally for development
```bash
cp .env.example .env            # local placeholders only
docker compose up -d --wait     # Postgres + Redis
pnpm install
pnpm --filter api exec prisma migrate deploy
pnpm --filter api exec prisma db seed
pnpm --filter api start:dev     # http://localhost:4000/api/v1/health
pnpm --filter web dev           # http://localhost:3000 (proxies /api/v1 to the API)
pnpm --filter worker start      # relays the outbox to BullMQ and "sends" email (writes email_log)
```

Demo logins are the same as above.

## Tests
Tests run inside WSL (Ubuntu), with Postgres from Docker reachable on localhost:

```bash
wsl bash scripts/wsl-test.sh   # same as `pnpm verify` inside WSL
```

`pnpm verify` runs lint, typecheck, build, unit tests and e2e tests in one go.

## API conventions
- Reference: in the app under the account menu (API reference), as JSON at `/api/v1/openapi.json`, and committed at [docs/api/openapi.json](docs/api/openapi.json). It is generated from the code; refresh with `pnpm --filter api build && pnpm --filter api openapi:export` (a test fails if it is stale).
- Prefix `/api/v1`. Success: `{ "success": true, "data": ... }`. Error: `{ "success": false, "error": { "code", "message", "details?" } }`.
- Every route requires login unless marked `@Public()`. Permissions are enforced by `@RequirePermissions(...)` on the backend.

## Docs
Start at the [documentation index](docs/README.md): architecture, security, operations, database notes, ADRs, generated ERD and API reference, example Kubernetes manifests.

More:
- [Business requirements](docs/requirements/business-requirements.md)
- [ERD](docs/database/erd.md)
- [Solution proposals](docs/architecture/solution-proposals.md)
- ADRs: [database](docs/decisions/ADR-001-database.md), [queue](docs/decisions/ADR-002-queue.md), [auth](docs/decisions/ADR-003-authentication.md), [reference numbers](docs/decisions/ADR-004-reference-numbers.md), [approval workflow](docs/decisions/ADR-005-approval-workflow.md), [finance](docs/decisions/ADR-006-finance.md), [users and notifications](docs/decisions/ADR-007-users-and-notifications.md), [AI extraction](docs/decisions/ADR-008-ai-email-extraction.md), [outbox and worker](docs/decisions/ADR-009-outbox-worker.md), [rate limits and headers](docs/decisions/ADR-010-rate-limits-and-headers.md), [assistant](docs/decisions/ADR-011-assistant.md)
