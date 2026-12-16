# Business Requirements

## Problem
A training provider running 50-100 programmes a year manages participants in Excel, approvals by email, trainers over WhatsApp and invoices in spreadsheets. Result: duplicate records, unclear approval status, manual attendance, inconsistent finances, no overview.

## Roles
| Role | Responsibility |
|---|---|
| Admin | Users, permissions, settings; full access |
| Operations | Companies, courses, sessions, participants, enrolments, attendance |
| Manager | Dashboard, approvals, operational reports |
| Finance | Invoices, payments, financial reports |
| Trainer | Own assigned sessions and attendance only |

Principle: permissions are enforced in the backend. Hiding a button is not security.

## Main workflow (the demo story)
1. Client email arrives -> AI extracts a draft training request (human reviews).
2. Operations picks a course/session, registers participants, submits for approval.
3. Manager approves or rejects (with reason); every decision is recorded.
4. Enrolments confirm; trainer records attendance; certificates issued.
5. Finance invoices, records (partial) payments, tracks balance.
6. Management reviews dashboard and reports.

## Business rules (must be enforced in code AND, where possible, in the database)
**Companies**: registration number unique when present; archived companies cannot create enrolments; companies with history cannot be hard-deleted.
**Sessions/Trainers**: a trainer cannot be assigned to overlapping sessions; session end >= start.
**Enrolments**:
- R1 never exceed session capacity, even under concurrent requests (transaction + row lock)
- R2 one active enrolment per participant per session (partial unique index)
- R3 waitlist: promotion creates an *offer*; it is never auto-confirmed
- R4 cancellation records date, actor and reason
**Approvals**:
- cannot approve own request; only assigned approver or admin
- rejected requests need resubmission to be approved
- every decision timestamped and stored; concurrent decisions cannot conflict (first wins, second gets 409)
**Finance**: money in integer sen; payments cannot exceed balance; issued invoices are immutable (void and reissue); payments recorded in a transaction.
**AI**: output validated with Zod; unknown courses rejected; nothing consequential is created without human confirmation.
**Audit**: important actions logged append-only.

## Non-functional
Consistent API envelope, pagination/filter/sort, validation errors, Swagger docs, UTC timestamps, one-command Docker startup, tests protecting the rules above.
