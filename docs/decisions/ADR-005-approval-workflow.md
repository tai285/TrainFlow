# ADR-005: Approval workflow design

Status: accepted (2026-12-17)

## Context
Training requests must be approved before they become sessions. The business wants a configurable chain of steps, no self-approval, and a full history. Two people may click at the same time, and an administrator may edit the chain while requests are in flight.

## Decision
- **Configurable chain, snapshotted at submit.** `approval_step_templates` holds the current chain. Submitting a request copies the steps into `approval_steps`. Editing the chain later never changes a request already in flight, so a decision is always judged by the rules that applied when the request was submitted.
- **Role per step.** A step names the role that may decide it (Operations, Manager or Administrator). Administrators and Super Admins may decide any step.
- **Four-eyes rules, enforced on the backend.** The creator of a request cannot decide any step, and nobody can decide two steps of the same request. One function (`approvalBlock`) drives both the API check and the "can I decide?" flag the UI shows, so the two cannot disagree.
- **Serialised decisions.** Every change to a request first takes a row lock (`SELECT ... FOR UPDATE`). Concurrent decisions queue, and the loser re-reads the new state and is refused with 403/409.
- **Strict state machine.** DRAFT -> SUBMITTED -> APPROVED or REJECTED; DRAFT or SUBMITTED -> CANCELLED. A rejection skips the remaining steps. Rejecting or cancelling needs a reason.
- **History through the audit log.** Each transition writes an `audit_logs` row in the same transaction, which gives the request timeline without a second history table.
- **Database backstops.** CHECK constraints keep decided steps consistent (a decided step has a decider and time) and keep headcount, fees and dates valid.

## Trade-offs
- The chain is linear. Parallel approvals, conditional steps (for example by fee) and delegation are not supported yet.
- An approved request is not yet converted to a session automatically; operations creates the session by hand.
- With one demo user per role, the demo needs the administrator to take step 1 (the Operations user created the request and so cannot approve it).
