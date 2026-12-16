# ERD (core, Phase 1-3)

```mermaid
erDiagram
    ROLES ||--o{ USERS : has
    ROLES ||--o{ ROLE_PERMISSIONS : grants
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : in
    COMPANIES ||--o{ COMPANY_CONTACTS : has
    COMPANIES ||--o{ PARTICIPANTS : employs
    COURSE_CATEGORIES ||--o{ COURSES : groups
    COURSES ||--o{ TRAINING_SESSIONS : "scheduled as"
    TRAINERS ||--o{ TRAINER_ASSIGNMENTS : works
    TRAINING_SESSIONS ||--o{ TRAINER_ASSIGNMENTS : staffed_by
    TRAINING_SESSIONS ||--o{ ENROLMENTS : has
    PARTICIPANTS ||--o{ ENROLMENTS : registers
    USERS ||--o{ AUDIT_LOGS : performs

    USERS { uuid id PK string email UK uuid role_id FK string password_hash bool is_active }
    COMPANIES { uuid id PK string reference UK string name string registration_no UK string status }
    PARTICIPANTS { uuid id PK string reference UK uuid company_id FK string email string full_name }
    COURSES { uuid id PK string reference UK uuid category_id FK int standard_fee_sen int max_capacity string status }
    TRAINING_SESSIONS { uuid id PK string reference UK uuid course_id FK timestamptz starts_at timestamptz ends_at int capacity string status }
    TRAINER_ASSIGNMENTS { uuid id PK uuid session_id FK uuid trainer_id FK int fee_sen }
    ENROLMENTS { uuid id PK uuid session_id FK uuid participant_id FK string status timestamptz cancelled_at uuid cancelled_by string cancel_reason }
    AUDIT_LOGS { uuid id PK uuid user_id FK string action string entity string entity_id jsonb before jsonb after timestamptz created_at }
```

## Key design notes
- **Course vs session are separate**: one course, many dated sessions.
- **Enrolment uniqueness**: `UNIQUE (session_id, participant_id) WHERE status NOT IN ('CANCELLED')` (partial index; written as raw SQL in a Prisma migration).
- **Trainer overlap**: enforced in the service inside a transaction; Postgres can also enforce it with an exclusion constraint (`tstzrange` + `btree_gist`), which we will evaluate in Phase 3.
- **Capacity**: enforced by locking the session row (`SELECT ... FOR UPDATE`) before counting confirmed enrolments.
- Money columns end in `_sen` (integer). All timestamps are `timestamptz` (UTC).
