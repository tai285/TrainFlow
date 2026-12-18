# ADR-004: Human-readable references from a Postgres sequence

Status: Accepted

## Context
Staff talk about "COM-000123", not UUIDs, so every business record needs a readable reference. Two requests can create records at the same moment, and references must never repeat or be reused after an archive.

## Alternatives
1. `count(*) + 1` in application code
2. `max(reference) + 1` inside a transaction
3. A Postgres `SEQUENCE` per record type, formatted in code

## Trade-offs
- `count + 1`: two simultaneous requests read the same count and collide; deleting or archiving rows can also reuse numbers.
- `max + 1`: still races unless the table is locked, and locking serialises all inserts.
- Sequence: `nextval()` is atomic and lock-free, so concurrent inserts always get different numbers. Gaps can appear when a transaction rolls back. That is acceptable: references must be unique, not gapless.

## Decision
One sequence per record type (`company_ref_seq`, later `course_ref_seq`, ...). The reference column also has a UNIQUE constraint as a second line of defence. The UUID stays the primary key; the reference is for people.

## Consequences
References may skip numbers after a failed insert. Finance invoice numbers may later need gapless numbering for regulatory reasons; if so, that module will get its own ADR instead of reusing this approach.
