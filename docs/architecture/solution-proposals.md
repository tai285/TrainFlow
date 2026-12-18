# Solution Proposals (Phase 0)

Before writing code we compare candidate architectures. This is the "propose solutions and trade-offs" step.

## Proposal A: Modular monolith + background worker (CHOSEN)
One NestJS codebase split into domain modules (companies, enrolments, approvals...), plus a separate worker process sharing the same code and database.

- Pros: one deployable, simple transactions across modules (enrolment + approval in one DB transaction), easy local dev, easy to reason about and test.
- Cons: modules can become tangled without discipline; scaling is all-or-nothing (acceptable here).

## Proposal B: Microservices (rejected)
Separate services for enrolments, finance, approvals, AI.

- Pros: independent scaling and deployment.
- Cons: distributed transactions, network failures, much more infra. Our hardest requirements (no overbooking, no double approval) need strong consistency, which a single database gives us for free. Overkill for a one-developer project.

## Proposal C: Serverless / BaaS (e.g. Firebase) (rejected)
- Pros: fast to start.
- Cons: weak relational modelling, hard multi-row transactions, does not demonstrate NestJS/SQL skills the role asks for.

## Decision
Proposal A. Module boundaries are enforced by convention (modules only talk through exported services), so a module could be extracted later if ever needed.
