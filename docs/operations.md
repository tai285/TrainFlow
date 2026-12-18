# Operations

## Run everything locally (containers)
```bash
docker compose --profile app up -d --build --wait   # Postgres, Redis, migrate+seed, API, worker, web
```
Web: http://localhost:3100 · API: http://127.0.0.1:4001/api/v1/health. Stop with `docker compose --profile app down` (data stays in the `pgdata` volume; `down -v` deletes it).

Sample data: `API_URL=http://localhost:4001 pnpm --filter api seed:demo` (idempotent).

## Develop
```bash
cp .env.example .env && docker compose up -d --wait
pnpm install
pnpm --filter api exec prisma migrate deploy && pnpm --filter api exec prisma db seed
pnpm --filter api start:dev     # :4000
pnpm --filter web dev           # :3000
pnpm --filter worker start      # relays the outbox, "sends" email
```
Run the checks in WSL (Ubuntu): `pnpm verify:wsl` (lint, typecheck, build, unit, worker integration, web component and e2e tests). CI runs the same `pnpm verify`.

## Configuration
| Variable | Used by | Meaning |
|---|---|---|
| `DATABASE_URL` | api, worker | PostgreSQL URL (required) |
| `REDIS_URL` | worker (api optional) | Redis URL (worker requires it) |
| `MONGO_URL` | api, worker (both optional) | MongoDB URL for the activity feed; without it the feed answers 503 and nothing else changes |
| `PORT` | api | default 4000 |
| `PUBLIC_WEB_URL` | api, worker | base URL used in certificate and email links |
| `NODE_ENV` | api | `production` makes the session cookie `Secure` |
| `API_ORIGIN` | web (build time) | where `/api/v1` is proxied |
| `EMAIL_FROM`, `OUTBOX_QUEUE` | worker | sender name; queue name (default `outbox`) |
The API and worker validate their settings at start-up and stop with a readable message (values are never printed).

## Database
- Migrations: `pnpm --filter api exec prisma migrate deploy` (the compose `migrate` service does this before the API starts). Never edit an applied migration; add a new one. Raw-SQL guard rails (CHECKs, triggers) live in the migration files.
- The ERD is generated: `pnpm erd`. The API document is generated: `pnpm --filter api build && pnpm --filter api openapi:export` (a test fails if it is stale).
- **Backups**: not automated here. For a real deployment use `pg_dump` on a schedule (or managed backups) and test a restore. `audit_logs`, `payments` and `email_log` are append-only by trigger; restoring must preserve them.

## Worker
- Relays `outbox_events` (`PENDING`) to BullMQ every 2 s, retries with exponential backoff (5 attempts), parks failures as `FAILED` with the reason, and returns events stuck as `DISPATCHED` for 5 minutes to `PENDING`.
- Inspect: `SELECT status, count(*) FROM outbox_events GROUP BY status;` and `SELECT * FROM email_log ORDER BY sent_at DESC;`. A `FAILED` row means a person should look (bad address, mail error in `last_error`).
- Safe to run several workers: relays use `FOR UPDATE SKIP LOCKED` and job ids equal row ids.

## Activity feed (MongoDB)
- The worker copies `audit_logs` into the MongoDB `activity` collection about every 2 s, and re-reads the last 10 minutes every minute to catch late commits. See [ADR-012](decisions/ADR-012-activity-feed-and-realtime.md).
- It is a rebuildable copy. To rebuild (for example after changing how summaries read): `db.activity.deleteMany({})` and `db.projection_state.deleteMany({})` in `mongosh`, and the worker refills it from Postgres.
- Check: `docker compose exec mongo mongosh --quiet trainflow --eval 'db.activity.countDocuments()'`.

## Live notifications (WebSocket)
- The browser opens `/api/v1/ws` (same origin; the web app forwards the upgrade). The API pushes a "refresh" hint when Postgres reports a committed notification. If the socket is down the bell still polls.
- A reverse proxy in front of the API must forward WebSocket upgrades (`Upgrade` and `Connection` headers).

## Performance
- `TRAINFLOW_PASSWORD=<demo password> node scripts/loadtest.mjs [baseUrl] [seconds] [connections]` runs a read-only load test. Results and the search-index measurements are in [performance.md](performance.md).
- `pnpm postman` regenerates the Postman collection from the OpenAPI file.

## Troubleshooting
- **403 on a new screen after a permission change**: role permissions live in the database; re-run `pnpm --filter api exec prisma db seed`.
- **429 on sign-in**: lockout after repeated failures; wait the `Retry-After` seconds.
- **No email**: is the worker running, and is Redis reachable? Check `outbox_events` statuses.
- **Tests fail with a stale OpenAPI file**: regenerate it (command above).

## Kubernetes
Example manifests are in [../k8s](../k8s). They have **not been applied to a cluster** (no cluster was available); validate with `kubectl apply --dry-run=client -f k8s/` before use.
