<div align="center">

<img src="docs/images/banner.svg" alt="TrainFlow: AI-assisted training operations, from request to certificate" width="100%">

<br>

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-7-47A248?logo=mongodb&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

**One platform for the whole training lifecycle:** a client emails a request, it is approved, scheduled, delivered, certified and invoiced.

<sub>Portfolio project for a fictional training provider. Not an official HRD Corp platform.</sub>

[Screenshots](#screenshots) · [How it works](#how-it-works) · [Quick start](#quick-start) · [Demo accounts](#demo-accounts) · [Engineering](#engineering-decisions) · [Docs](#docs)

</div>

---

## Screenshots

Real screens from the running stack, filled by the demo seed.

<table>
  <tr>
    <td width="50%"><img src="docs/images/dashboard.png" alt="Role-aware dashboard"><br><sub><b>Dashboard</b>: what needs this person's attention today</sub></td>
    <td width="50%"><img src="docs/images/sessions.png" alt="Training sessions list"><br><sub><b>Sessions</b>: seats, trainers and waiting lists</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/approvals.png" alt="Approvals and approval chain"><br><sub><b>Approvals</b>: a configurable chain, with separation of duties</sub></td>
    <td width="50%"><img src="docs/images/reports.png" alt="Operations and finance reports"><br><sub><b>Reports</b>: operations and finance, with CSV export</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/images/ai-inbox.png" alt="AI inbox"><br><sub><b>AI inbox</b>: paste a client email, review the proposed request, accept it as a draft. Nothing is created until a person says so.</sub></td>
  </tr>
</table>

## Highlights

| | |
|---|---|
| 📨 **Request to session** | Training requests run through an approval chain; approved requests become scheduled sessions. |
| 🔐 **Role-based access** | Six roles with database-stored permissions, enforced on the backend, never only in the UI. |
| 💰 **Money done carefully** | Integer sen, append-only payments, transactions and row locks on every critical write. |
| ✉️ **Reliable email** | Transactional outbox, BullMQ worker with retries and backoff, append-only delivery log. |
| 🤖 **AI on a leash** | Email extraction and a chat assistant, both schema-validated and read-only. Offline providers; no real model connected. |
| 🎓 **Certificates** | Issued per attendee, with a public, rate-limited verification page. |
| ⚡ **Live notifications** | A WebSocket pushes a refresh hint the moment a notification commits (Postgres `LISTEN/NOTIFY`); the browser then fetches through the normal permission-checked API. |
| 🕒 **Activity feed** | A MongoDB read model of the audit log, built by the worker: who did what, newest first, with cursor paging. Postgres stays the record of truth. |
| 🚀 **Measured performance** | Trigram indexes made a specific search about 30x faster on 200,000 rows; load-test results are in the docs. |
| 📊 **Reports and PDFs** | Operations and finance summaries, CSV export, invoice PDFs. |
| 📚 **Documented** | Generated OpenAPI reference and ERD, eleven ADRs, security and operations notes. |

## How it works

### The lifecycle

```mermaid
flowchart LR
  A["📨 Client email"] -->|"AI inbox<br/>(human reviews)"| B["📝 Request<br/>draft"]
  B --> C{"✅ Approval chain"}
  C -->|approved| D["📅 Session"]
  C -->|rejected| X["❌ Closed"]
  D --> E["👥 Enrolments<br/>+ waiting list"]
  E --> F["🗓️ Attendance"]
  F --> G["🎓 Certificates"]
  F --> H["🧾 Invoice"]
  H --> I["💳 Payments"]
```

### The system

```mermaid
flowchart LR
  Browser --> Web["Next.js<br/>apps/web"]
  Web -- "/api/v1 proxy" --> API["NestJS API<br/>apps/api"]
  API --> PG[("PostgreSQL")]
  Worker["BullMQ worker<br/>apps/worker"] -- "polls outbox" --> PG
  Worker <--> Redis[("Redis")]
  Worker --> Mail["Email<br/>(dev log transport)"]
  Worker -- "projects audit log" --> Mongo[("MongoDB<br/>activity feed")]
  API -- "reads feed" --> Mongo
  PG -. "NOTIFY on commit" .-> API
  API -. "WebSocket hint" .-> Browser
```

### Why email never gets lost

The API writes the email intent into the **same database transaction** as the business change. The worker delivers it afterwards, so a crash can delay an email but never lose or duplicate the change that caused it.

```mermaid
sequenceDiagram
  participant API
  participant DB as PostgreSQL
  participant W as Worker
  participant Q as Redis / BullMQ
  API->>DB: business change + outbox row (one transaction)
  W->>DB: claim rows (FOR UPDATE SKIP LOCKED)
  W->>Q: enqueue job (id = row id)
  Q->>W: process job
  W->>DB: write email_log, mark row done
  Note over W,DB: Failures retry with backoff, then park as FAILED
```

## Quick start

Run the whole stack in containers:

```bash
docker compose --profile app up -d --build --wait
```

Open **http://localhost:3100**. This starts Postgres, Redis and MongoDB, applies migrations and seed data, then runs the API, the worker and the web app. The API health check is at http://127.0.0.1:4001/api/v1/health. Stop with `docker compose --profile app down` (data stays in the `pgdata` volume).

Fill the app with realistic sample data (safe to run twice; it goes through the API, so every rule applies):

```bash
API_URL=http://localhost:4001 pnpm --filter api seed:demo
```

Use `http://localhost:4000` instead when running the dev API.

## Demo accounts

Local use only. Every address is `<name>@trainflow.test`; the shared password is the `DEMO_PASSWORD` constant in [`apps/api/prisma/seed.ts`](apps/api/prisma/seed.ts).

| Role | Login | Sees |
|---|---|---|
| 👑 Super admin | `superadmin@` | Everything |
| 🛠️ Admin | `admin@` | Everything day to day, plus user management |
| 📋 Operations | `ops@` | Requests, scheduling, attendance |
| 🧭 Manager | `manager@` | Approvals and reports |
| 💼 Finance | `finance@` | Invoices, payments, finance report |
| 🎤 Trainer | `trainer@` | Their own sessions |

## Engineering decisions

<details>
<summary><b>Data integrity</b></summary>

- UUID primary keys; human-readable references (`COM-000001`, `INV-000340`) are separate columns with per-type sequences.
- Money is integer sen. Timestamps are stored in UTC and shown in Malaysia time (UTC+8).
- Foreign keys and CHECK constraints everywhere. Payments, audit logs and the email log are append-only, enforced by database triggers.
- Nothing is silently deleted: records are archived or moved to a status.
</details>

<details>
<summary><b>Concurrency</b></summary>

- Approvals, payments, seat allocation, AI acceptance and scheduling take row locks inside a transaction.
- The outbox relay uses `FOR UPDATE SKIP LOCKED`, so several workers can run safely.
</details>

<details>
<summary><b>Security</b></summary>

- Server-side sessions in an HTTP-only cookie; only a SHA-256 hash is stored. Argon2id password hashing.
- Sign-in lockout, per-IP and per-account rate limits, rate-limited public certificate check, security headers on API and web.
- Every route needs login unless marked `@Public()`; permissions are checked by `@RequirePermissions(...)` on the backend.
- Containers run as the non-root `node` user.
</details>

<details>
<summary><b>AI safety</b></summary>

- Model output is untrusted: strict Zod validation before anything is used, and a person approves every consequential action.
- The assistant calls a fixed list of read-only, permission-checked tools. No SQL, no writes.
- Pasted email text is treated as data, never as instructions.
</details>

## Development

```bash
cp .env.example .env            # local placeholders only
docker compose up -d --wait     # Postgres + Redis + MongoDB
pnpm install
pnpm --filter api exec prisma migrate deploy
pnpm --filter api exec prisma db seed
pnpm --filter api start:dev     # http://localhost:4000/api/v1/health
pnpm --filter web dev           # http://localhost:3000 (proxies /api/v1 to the API)
pnpm --filter worker start      # relays the outbox to BullMQ and "sends" email (writes email_log)
```

```
apps/      web (Next.js), api (NestJS), worker (BullMQ outbox relay and email)
packages/  shared code
docs/      requirements, architecture, ADRs, database, API reference
scripts/   helper scripts
k8s/       example Kubernetes manifests (not applied to a cluster)
```

## Tests

Tests run inside WSL (Ubuntu), with Postgres from Docker reachable on localhost:

```bash
wsl bash scripts/wsl-test.sh   # same as `pnpm verify` inside WSL
```

`pnpm verify` runs lint, typecheck, build, unit tests and e2e tests in one go. The last full run passed 460 tests: 92 API unit, 29 worker, 85 web and 254 API end-to-end.

## API conventions

- **Reference:** in the app under the account menu (API reference), as JSON at `/api/v1/openapi.json`, and committed at [docs/api/openapi.json](docs/api/openapi.json). It is generated from the code; refresh with `pnpm --filter api build && pnpm --filter api openapi:export` (a test fails if it is stale).
- **Prefix:** `/api/v1`
- **Success:** `{ "success": true, "data": ... }`
- **Error:** `{ "success": false, "error": { "code", "message", "details?" } }`

## Status

| Phase | Scope | State |
|---|---|---|
| 0 | Requirements, ADRs, ERD | ✅ |
| 1 | API foundation (schema, seed, login, RBAC guards), web login and dashboard shell | ✅ |
| 2 | Companies, participants, courses, trainers, sessions, enrolments | ✅ |
| 3 | Requests with approval chain, attendance, certificates, invoices, payments | ✅ |
| 4 | Containers for the full stack | ✅ |
| 5 | Role-aware dashboard, reports with CSV export, env validation, `pnpm verify` | ✅ |
| 6 | User management and in-app notifications | ✅ |
| 7 | AI inbox | ✅ offline rule-based provider |
| 8 | BullMQ worker, transactional outbox, email delivery, CI workflow | ✅ dev log transport |
| 9 | Sign-in lockout, public-check rate limit, security headers | ✅ |
| 10 | Realistic demo dataset (`seed:demo`) | ✅ |
| 11 | Approved requests become sessions, generated OpenAPI, web component tests | ✅ |
| 12 | Assistant with read-only, permission-checked tools | ✅ offline keyword planner |
| 13 | Docs set, non-root images, example Kubernetes manifests | ✅ manifests not applied |
| 14 | MongoDB activity feed, WebSocket live notifications, trigram search indexes, load test, Postman collection | ✅ |

**Not built yet:** real SMTP delivery and a real LLM provider.

## Docs

Start at the [documentation index](docs/README.md): architecture, security, operations, database notes, ADRs, generated ERD and API reference, example Kubernetes manifests.

- [Business requirements](docs/requirements/business-requirements.md)
- [ERD](docs/database/erd.md)
- [Solution proposals](docs/architecture/solution-proposals.md)
- ADRs: [database](docs/decisions/ADR-001-database.md) · [queue](docs/decisions/ADR-002-queue.md) · [auth](docs/decisions/ADR-003-authentication.md) · [reference numbers](docs/decisions/ADR-004-reference-numbers.md) · [approval workflow](docs/decisions/ADR-005-approval-workflow.md) · [finance](docs/decisions/ADR-006-finance.md) · [users and notifications](docs/decisions/ADR-007-users-and-notifications.md) · [AI extraction](docs/decisions/ADR-008-ai-email-extraction.md) · [outbox and worker](docs/decisions/ADR-009-outbox-worker.md) · [rate limits and headers](docs/decisions/ADR-010-rate-limits-and-headers.md) · [assistant](docs/decisions/ADR-011-assistant.md)
