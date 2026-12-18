# Architecture overview

TrainFlow is a **modular monolith** with a separate worker. One deployable API, one web app, one worker, PostgreSQL and Redis, plus an optional MongoDB for the read-only activity feed. The reasoning for staying a monolith is in [solution-proposals.md](solution-proposals.md).

```mermaid
flowchart LR
  Browser -->|same origin| Web["Next.js web (apps/web)"]
  Web -->|"/api/v1 rewrite"| API["NestJS API (apps/api)"]
  API --> PG[("PostgreSQL")]
  API -. "outbox row, same transaction" .-> PG
  Worker["BullMQ worker (apps/worker)"] -->|"relay (SKIP LOCKED)"| PG
  Worker <--> Redis[("Redis / BullMQ")]
  Worker -->|"email (log transport)"| PG
  Worker -->|"project audit_logs"| Mongo[("MongoDB activity feed")]
  API -->|"read feed"| Mongo
  PG -. "NOTIFY on commit" .-> API
  API -. "WebSocket hint" .-> Browser
```

## Applications
| App | What it does |
|---|---|
| `apps/web` | Next.js App Router UI. The browser only talks to this origin; `/api/v1/*` is rewritten to the API, so there is no CORS and the session cookie stays same-site. TanStack Query for server state, React Hook Form + Zod for forms, shadcn/Radix for components. |
| `apps/api` | NestJS modular monolith (ESM). Controllers stay thin; business rules live in services. Prisma 7 with the pg adapter. Zod validates every external input. |
| `apps/worker` | Relays the transactional outbox to BullMQ and delivers email, and projects the audit log into the MongoDB activity feed. Plain `pg`, no ORM. |

## API modules
`auth` (sessions, login lockout), `users`, `companies`, `participants`, `courses`, `trainers`, `sessions`, `enrolments`, `requests` (approval chain, scheduling), `attendance`, `certificates`, `finance` (invoices, payments, PDF), `reports` (JSON and CSV), `dashboard`, `notifications` (with a WebSocket push in `realtime`), `activity` (MongoDB feed), `ai` (email extraction, assistant), `audit`, `openapi`, `health`. Each module owns its routes, schemas, service and tests. Modules talk through services, never through each other's tables, except for read-only reporting.

## Request path
1. Global `AuthGuard` resolves the HTTP-only session cookie to a user and permissions (server-side session; only a hash of the token is stored).
2. `PermissionsGuard` enforces `@RequirePermissions(...)` on the **backend**. Hiding a button in the UI is never the protection.
3. A `ZodValidationPipe` validates body, query and params.
4. The service runs the business rule, usually inside a transaction that also writes the audit row (and, where relevant, notification and outbox rows).
5. `ResponseInterceptor` / `AllExceptionsFilter` give every reply the same envelope: `{ success, data }` or `{ success: false, error: { code, message, details? } }`. Unknown errors become a generic 500 so internals never leak.

## Cross-cutting rules
- **Transactions** for every critical operation (enrolment, approval, payment, scheduling, AI acceptance), with row locks where two people could race.
- **Audit**: append-only, written in the same transaction.
- **Rate limits and security headers**: [ADR-010](../decisions/ADR-010-rate-limits-and-headers.md).
- **AI** never acts: it proposes (email extraction) or reads (assistant). Output is schema-validated and a person approves anything consequential: [ADR-008](../decisions/ADR-008-ai-email-extraction.md), [ADR-011](../decisions/ADR-011-assistant.md).

## Where things are documented
Decisions: [docs/decisions](../decisions). Database: [erd.md](../database/erd.md), [design-notes.md](../database/design-notes.md). API: [openapi.json](../api/openapi.json), also in the app under the account menu. Security: [security.md](../security.md). Running it: [operations.md](../operations.md). Status and evidence: [implementation-progress.md](../implementation-progress.md).
