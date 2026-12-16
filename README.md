# TrainFlow

AI-assisted training operations platform for a fictional professional training provider. Manages clients, courses, sessions, trainers, participants, enrolments, approvals, attendance, invoicing and reporting.

> Portfolio project. Not an official HRD Corp platform.

## Stack
Next.js · NestJS · TypeScript · PostgreSQL · Prisma · Redis · BullMQ · Docker Compose

## Status
Phase 0 (foundation and decisions). See `docs/`.

## Repository layout
```
apps/      web (Next.js), api (NestJS), worker (BullMQ)
packages/  shared code
docs/      requirements, architecture, ADRs, database
```

## Docs
- [Solution proposals](docs/architecture/solution-proposals.md)
- ADRs: [database](docs/decisions/ADR-001-database.md), [queue](docs/decisions/ADR-002-queue.md), [auth](docs/decisions/ADR-003-authentication.md)
