# TrainFlow

AI-assisted training operations platform for a fictional professional training provider. Manages clients, courses, sessions, trainers, participants, enrolments, approvals, attendance, invoicing and reporting.

> Portfolio project. Not an official HRD Corp platform.

## Stack
Next.js · NestJS 12 · TypeScript · PostgreSQL · Prisma 7 · Redis · BullMQ · Docker Compose

## Status
- Phase 0: requirements, ADRs, ERD (done)
- Phase 1: API foundation (Prisma schema, seed, login/logout/me, RBAC guards) and web login + role-aware dashboard shell (done)
- Phase 2: Companies API (CRUD, contacts, archive, audit trail, search and pagination) done; company screens next

## Repository layout
```
apps/      web (Next.js, later), api (NestJS), worker (BullMQ, later)
packages/  shared code
docs/      requirements, architecture, ADRs, database
scripts/   helper scripts
```

## Run everything in containers
```bash
docker compose --profile app up -d --build --wait
```
Open http://localhost:3100. This starts Postgres, Redis, applies migrations and seed data, then runs the API and web app. The API is also on http://127.0.0.1:4001/api/v1/health. Stop with `docker compose --profile app down` (data is kept in the `pgdata` volume).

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
```

Demo users (local seed data only): `admin@`, `ops@`, `manager@`, `finance@`, `trainer@` + `trainflow.test`. The shared demo password is the `DEMO_PASSWORD` constant in `apps/api/prisma/seed.ts`.

## Tests
Tests run inside WSL (Ubuntu), with Postgres from Docker reachable on localhost:

```bash
wsl bash scripts/wsl-test.sh
```

## API conventions
- Prefix `/api/v1`. Success: `{ "success": true, "data": ... }`. Error: `{ "success": false, "error": { "code", "message", "details?" } }`.
- Every route requires login unless marked `@Public()`. Permissions are enforced by `@RequirePermissions(...)` on the backend.

## Docs
- [Business requirements](docs/requirements/business-requirements.md)
- [ERD](docs/database/erd.md)
- [Solution proposals](docs/architecture/solution-proposals.md)
- ADRs: [database](docs/decisions/ADR-001-database.md), [queue](docs/decisions/ADR-002-queue.md), [auth](docs/decisions/ADR-003-authentication.md)
