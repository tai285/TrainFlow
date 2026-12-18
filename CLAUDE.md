# TrainFlow Engineering Rules

## Project
AI-assisted training operations platform (fictional provider; not an official HRD Corp product).

## Architecture
- Frontend: Next.js, React, TypeScript (apps/web)
- Backend: NestJS, TypeScript (apps/api), modular monolith
- Worker: BullMQ processors (apps/worker)
- Database: PostgreSQL + Prisma
- Queue: Redis + BullMQ
- Infra: Docker Compose

## Engineering principles
- Think through business requirements before coding; explain trade-offs before major changes.
- Keep controllers thin; business logic lives in services.
- Validate all external input. Enforce permissions on the backend, never only in the UI.
- Use database transactions for critical operations (enrolment, approval, payment).
- Prefer simple, maintainable solutions. No unnecessary dependencies.

## Database rules
- UUID primary keys; human-readable references (COM-000001) are separate columns.
- Money is stored as integer sen. Timestamps are UTC.
- Foreign keys and constraints everywhere; migrations for every schema change.
- Never silently delete historical records (archive / status instead).

## AI rules
- Never trust AI output without schema validation. Human approval for consequential actions.
- No unrestricted SQL; read-only, role-checked business tools only.

## Testing rules
- Run test suites in WSL (Ubuntu), not Windows.
- Test business rules, invalid and unauthorised requests, and concurrency-sensitive flows.
- Never claim tests passed without running them.

## Git rules
- Conventional Commits: `type(scope): subject`, imperative, lowercase, <=72 chars.
- Never commit, push or open a PR unless asked. No AI attribution in commits, PRs, code or docs.
- GitHub Actions CI is allowed for this repo (explicitly requested; overrides the global "no CI" default). CI must only call the same scripts run locally (`pnpm verify`).
- Never commit secrets.
