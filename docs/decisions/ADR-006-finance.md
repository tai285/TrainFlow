# ADR-006: Invoices and payments

Status: accepted (2026-12-17)

## Context
Finance staff must bill companies for training and record what was paid. Mistakes in money records are expensive and hard to explain afterwards, so the design favours records that cannot silently change.

## Decisions
1. **Money is integer sen.** Line amount = quantity x unit price, stored. Tax = `round(subtotal x rate / 10000)` with the rate in basis points (800 = 8%), so no floating point ever touches an amount. A total is capped at 2,000,000,000 sen (about RM 20 million) to stay inside a 32-bit column.
2. **Invoice states:** DRAFT -> ISSUED -> PARTIALLY_PAID -> PAID, or VOID. Only a draft can be edited. An issued invoice is frozen. "Overdue" is not a stored state: it is computed from the due date, so it can never be stale.
3. **Payments are append-only.** A payment's amount, date, method and invoice can never change, and it can never be deleted (database trigger). A mistake is *reversed* with a reason; the original stays on record marked reversed, and the balance is restored.
4. **No overpayment.** A payment larger than the balance is refused. `paid_sen` on the invoice is kept in step with the payments inside one transaction.
5. **Concurrency.** Every money change locks the invoice row (`SELECT ... FOR UPDATE`) first. Eight simultaneous payments against one invoice can never push it past its total (tested).
6. **Void rules.** An invoice with recorded payments cannot be voided; reverse the payments first.
7. **Database as the last line of defence.** CHECK constraints enforce `total = subtotal + tax`, `0 <= paid <= total`, that status agrees with the amounts paid, and that void/reversed rows carry a reason. They hold even if application code is wrong.
8. **Billing from a session.** With no lines supplied, lines are built from the company's confirmed/completed participants in that session at the course fee, using the fee at the time of invoicing.
9. **Dates** (due date, paid-on) are Malaysia calendar dates (UTC+8). Payment dates cannot be in the future.
10. **Permissions.** `invoice:read` / `invoice:write` / `payment:write` belong to Finance and Admin. Operations and Managers cannot see invoices.

## Not done
- Invoice PDF, credit notes, multi-currency, part-refund of a single payment.
- A UI to edit a draft (the API supports it; the screen currently offers void-and-recreate).

## Consequences
- Corrections are visible. An audit entry is written in the same transaction for every issue, payment, reversal and void.
- Test data cannot simply be deleted; the e2e clean-up disables the payment trigger inside one transaction.
