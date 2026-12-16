# ADR-001: PostgreSQL instead of MongoDB

Status: Accepted

## Context
The domain is highly relational: companies, participants, sessions, enrolments, approvals, invoices, payments. Several rules need atomic multi-row operations (capacity checks, payment balances).

## Alternatives
- PostgreSQL
- MongoDB

## Trade-offs
- PostgreSQL: foreign keys, CHECK/UNIQUE/partial-unique constraints, row locking (`SELECT ... FOR UPDATE`), mature transactions, JSONB where flexibility is needed.
- MongoDB: flexible documents, but relational integrity and cross-document transactions need deliberate handling.

## Decision
PostgreSQL with Prisma. Constraints in the database (e.g. a partial unique index for one active enrolment per participant+session) are the last line of defence even if application code has a bug.
