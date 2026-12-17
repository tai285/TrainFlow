# ADR-008: AI email extraction

Status: accepted (2026-12-18)

## Decision
Staff paste a client email into the AI inbox. A provider proposes a training request. A person reviews and edits it. Accepting creates an ordinary **draft** request; submitting and approving stay with people and the existing approval chain.

## Why it is safe
- **Untrusted in, untrusted out.** The email is treated as data. The provider has no tools, no database access and cannot act. Its answer is validated against a strict Zod schema (`.strict()`, bounded numbers, real dates, valid email). Anything else is stored as `FAILED` with the reasons, and nothing is created.
- **No record ids from the model.** The schema has no id fields. Company and course are matched by the server against real, active records (contact email first, then exact name; an ambiguous name is left for the reviewer).
- **Human approval for the consequential step.** Accept runs the reviewer's values through the same validation as a manually typed request, forces `source = AI_EMAIL` and status `DRAFT`, and runs in one transaction with a row lock on the extraction: five simultaneous accepts create one request.
- **Cost and abuse.** 20 extractions per person per hour.
- **Privacy.** The audit log records the outcome and confidence, not the email text. Provider errors are not shown to users (they may contain secrets).
- **Consistency in the database.** A CHECK constraint ties status to request id and decider, so an "accepted" proposal without a request cannot exist.

## Provider
`AiProvider.extract(text, ctx)` returns `unknown`. The only implementation is `MockAiProvider`, an offline rule-based parser, so the full flow works and is testable without an API key. A real model would be a second class bound to the `AI_PROVIDER` token, selected from validated configuration; the validation and review flow would not change.

## Not done
- No real language model (needs an API key and an explicit decision on data leaving the machine).
- No conversational assistant or read-only business tools yet.
