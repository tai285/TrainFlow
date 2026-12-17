# Database ERD

Generated from `apps/api/prisma/schema.prisma` by `node scripts/generate-erd.mjs`. Do not edit by hand.

28 tables, 17 enums. Conventions: UUID primary keys; human-readable references (COM-000001) are separate columns; money is integer sen; timestamps are UTC (timestamptz); foreign keys everywhere; history is archived or status-flagged, never silently deleted.

```mermaid
erDiagram
  Role ||--|{ RolePermission : "roleId"
  Permission ||--|{ RolePermission : "permissionId"
  Role ||--|{ User : "roleId"
  User ||--|{ Session : "userId"
  User ||--o{ Company : "createdById"
  Company ||--|{ CompanyContact : "companyId"
  User ||--o{ AuditLog : "userId"
  CourseCategory ||--|{ Course : "categoryId"
  User ||--|o Trainer : "userId"
  Trainer ||--|{ TrainerUnavailability : "trainerId"
  Company ||--|{ Participant : "companyId"
  Course ||--|{ TrainingSession : "courseId"
  Company ||--o{ TrainingSession : "companyId"
  TrainingSession ||--|{ TrainerAssignment : "sessionId"
  Trainer ||--|{ TrainerAssignment : "trainerId"
  TrainingSession ||--|{ Enrolment : "sessionId"
  Participant ||--|{ Enrolment : "participantId"
  Company ||--|{ TrainingRequest : "companyId"
  Course ||--o{ TrainingRequest : "courseId"
  User ||--|{ TrainingRequest : "createdById"
  TrainingSession ||--|o TrainingRequest : "sessionId"
  TrainingRequest ||--|{ ApprovalStep : "requestId"
  User ||--o{ ApprovalStep : "decidedById"
  TrainingSession ||--|{ Attendance : "sessionId"
  Enrolment ||--|| Attendance : "enrolmentId"
  User ||--|{ Attendance : "markedById"
  Enrolment ||--|| Certificate : "enrolmentId"
  TrainingSession ||--|{ Certificate : "sessionId"
  User ||--|{ Certificate : "issuedById"
  Company ||--|{ Invoice : "companyId"
  TrainingSession ||--o{ Invoice : "sessionId"
  User ||--|{ Invoice : "createdById"
  Invoice ||--|{ InvoiceLine : "invoiceId"
  Invoice ||--|{ Payment : "invoiceId"
  User ||--|{ Payment : "recordedById"
  User ||--|{ Notification : "userId"
  User ||--|{ AiExtraction : "createdById"
  User ||--o{ AiExtraction : "decidedById"
  Company ||--o{ AiExtraction : "suggestedCompanyId"
  Course ||--o{ AiExtraction : "suggestedCourseId"
  TrainingRequest ||--|o AiExtraction : "requestId"
  OutboxEvent ||--|| EmailLog : "outboxEventId"
  Role {
    String id PK
    String name UK
    String description
    DateTime createdAt
  }
  Permission {
    String id PK
    String key UK
    String description
    DateTime createdAt
  }
  RolePermission {
    String roleId FK
    String permissionId FK
  }
  User {
    String id PK
    String email UK
    String fullName
    String passwordHash
    Boolean isActive
    String roleId FK
    DateTime createdAt
    DateTime updatedAt
  }
  Session {
    String id PK
    String tokenHash UK
    String userId FK
    DateTime expiresAt
    DateTime createdAt
  }
  Company {
    String id PK
    String reference UK
    String name
    String registrationNo UK
    String industry
    String email
    String phone
    String address
    enum_CompanyStatus status
    DateTime archivedAt
    DateTime createdAt
    DateTime updatedAt
    String createdById FK
  }
  CompanyContact {
    String id PK
    String companyId FK
    String name
    String email
    String phone
    String jobTitle
    Boolean isPrimary
    DateTime createdAt
    DateTime updatedAt
  }
  AuditLog {
    String id PK
    String userId FK
    String action
    String entity
    String entityId
    Json before
    Json after
    DateTime createdAt
  }
  CourseCategory {
    String id PK
    String name UK
    String description
    DateTime createdAt
  }
  Course {
    String id PK
    String reference UK
    String code UK
    String name
    String categoryId FK
    String description
    String objectives
    Int durationDays
    Int feeSen
    Int minParticipants
    Int maxParticipants
    enum_CourseStatus status
    DateTime archivedAt
    DateTime createdAt
    DateTime updatedAt
  }
  Trainer {
    String id PK
    String reference UK
    String fullName
    String email UK
    String phone
    String_array expertise
    String qualifications
    Int dailyRateSen
    enum_TrainerStatus status
    String userId FK,UK
    DateTime createdAt
    DateTime updatedAt
  }
  TrainerUnavailability {
    String id PK
    String trainerId FK
    DateTime startsOn
    DateTime endsOn
    String reason
    DateTime createdAt
  }
  Participant {
    String id PK
    String reference UK
    String companyId FK
    String fullName
    String email
    String phone
    String jobTitle
    String department
    enum_ParticipantStatus status
    DateTime createdAt
    DateTime updatedAt
  }
  TrainingSession {
    String id PK
    String reference UK
    String courseId FK
    String companyId FK
    DateTime startsAt
    DateTime endsAt
    enum_DeliveryMode deliveryMode
    String venue
    String onlineUrl
    Int capacity
    enum_SessionStatus status
    DateTime createdAt
    DateTime updatedAt
  }
  TrainerAssignment {
    String id PK
    String sessionId FK
    String trainerId FK
    Int feeSen
    DateTime createdAt
  }
  Enrolment {
    String id PK
    String reference UK
    String sessionId FK
    String participantId FK
    enum_EnrolmentStatus status
    String createdById
    DateTime cancelledAt
    String cancelledById
    String cancelReason
    DateTime createdAt
    DateTime updatedAt
  }
  TrainingRequest {
    String id PK
    String reference UK
    String companyId FK
    String courseId FK
    String topic
    Int participantCount
    DateTime preferredStart
    DateTime preferredEnd
    enum_DeliveryMode deliveryMode
    String venue
    String notes
    Int estimatedFeeSen
    enum_RequestSource source
    enum_RequestStatus status
    String createdById FK
    DateTime submittedAt
    DateTime decidedAt
    String sessionId FK,UK
    String cancelReason
    DateTime createdAt
    DateTime updatedAt
  }
  ApprovalStepTemplate {
    String id PK
    Int stepOrder UK
    String name
    String roleName
  }
  ApprovalStep {
    String id PK
    String requestId FK
    Int stepOrder
    String name
    String roleName
    enum_ApprovalStepStatus status
    String decidedById FK
    String comment
    DateTime decidedAt
  }
  Attendance {
    String id PK
    String sessionId FK
    String enrolmentId FK,UK
    enum_AttendanceStatus status
    String note
    String markedById FK
    DateTime markedAt
    DateTime updatedAt
  }
  Certificate {
    String id PK
    String reference UK
    String verificationCode UK
    String enrolmentId FK,UK
    String sessionId FK
    String participantName
    String companyName
    String courseName
    String courseCode
    DateTime sessionStart
    DateTime sessionEnd
    enum_CertificateStatus status
    String issuedById FK
    DateTime issuedAt
    DateTime revokedAt
    String revokedById
    String revokeReason
  }
  Invoice {
    String id PK
    String reference UK
    String companyId FK
    String sessionId FK
    enum_InvoiceStatus status
    Int taxRateBp
    Int subtotalSen
    Int taxSen
    Int totalSen
    Int paidSen
    DateTime dueDate
    String notes
    DateTime issuedAt
    DateTime voidedAt
    String voidReason
    String createdById FK
    DateTime createdAt
    DateTime updatedAt
  }
  InvoiceLine {
    String id PK
    String invoiceId FK
    Int position
    String description
    Int quantity
    Int unitPriceSen
    Int amountSen
  }
  Payment {
    String id PK
    String reference UK
    String invoiceId FK
    Int amountSen
    enum_PaymentMethod method
    DateTime paidOn
    String note
    enum_PaymentStatus status
    String recordedById FK
    DateTime createdAt
    DateTime reversedAt
    String reversedById
    String reverseReason
  }
  Notification {
    String id PK
    String userId FK
    String type
    String title
    String body
    String link
    DateTime createdAt
    DateTime readAt
  }
  AiExtraction {
    String id PK
    String provider
    String sourceText
    Json extracted
    Json issues
    String suggestedCompanyId FK
    String suggestedCourseId FK
    enum_AiExtractionStatus status
    String requestId FK,UK
    String rejectReason
    String createdById FK
    String decidedById FK
    DateTime decidedAt
    DateTime createdAt
  }
  OutboxEvent {
    String id PK
    String type
    Json payload
    enum_OutboxStatus status
    Int attempts
    String lastError
    DateTime availableAt
    DateTime createdAt
    DateTime updatedAt
  }
  EmailLog {
    String id PK
    String outboxEventId FK,UK
    String toAddress
    String subject
    String body
    String transport
    DateTime sentAt
  }
```

## Tables

| Model | Table | Columns |
|---|---|---|
| Role | `roles` | 4 |
| Permission | `permissions` | 4 |
| RolePermission | `role_permissions` | 2 |
| User | `users` | 8 |
| Session | `sessions` | 5 |
| Company | `companies` | 13 |
| CompanyContact | `company_contacts` | 9 |
| AuditLog | `audit_logs` | 8 |
| CourseCategory | `course_categories` | 4 |
| Course | `courses` | 15 |
| Trainer | `trainers` | 12 |
| TrainerUnavailability | `trainer_unavailability` | 6 |
| Participant | `participants` | 11 |
| TrainingSession | `training_sessions` | 13 |
| TrainerAssignment | `trainer_assignments` | 5 |
| Enrolment | `enrolments` | 11 |
| TrainingRequest | `training_requests` | 21 |
| ApprovalStepTemplate | `approval_step_templates` | 4 |
| ApprovalStep | `approval_steps` | 9 |
| Attendance | `attendance` | 8 |
| Certificate | `certificates` | 17 |
| Invoice | `invoices` | 18 |
| InvoiceLine | `invoice_lines` | 7 |
| Payment | `payments` | 13 |
| Notification | `notifications` | 8 |
| AiExtraction | `ai_extractions` | 14 |
| OutboxEvent | `outbox_events` | 9 |
| EmailLog | `email_log` | 7 |

## Enums

- **CompanyStatus**: ACTIVE, ARCHIVED
- **CourseStatus**: ACTIVE, ARCHIVED
- **TrainerStatus**: ACTIVE, INACTIVE
- **ParticipantStatus**: ACTIVE, INACTIVE
- **DeliveryMode**: IN_PERSON, ONLINE
- **SessionStatus**: DRAFT, OPEN, IN_PROGRESS, COMPLETED, CANCELLED
- **EnrolmentStatus**: CONFIRMED, WAITLISTED, CANCELLED, COMPLETED
- **RequestStatus**: DRAFT, SUBMITTED, APPROVED, REJECTED, CANCELLED
- **RequestSource**: MANUAL, AI_EMAIL
- **ApprovalStepStatus**: PENDING, APPROVED, REJECTED, SKIPPED
- **AttendanceStatus**: PRESENT, LATE, ABSENT, EXCUSED
- **CertificateStatus**: ISSUED, REVOKED
- **InvoiceStatus**: DRAFT, ISSUED, PARTIALLY_PAID, PAID, VOID
- **PaymentMethod**: BANK_TRANSFER, CHEQUE, CASH, CARD, OTHER
- **PaymentStatus**: RECORDED, REVERSED
- **AiExtractionStatus**: PENDING_REVIEW, ACCEPTED, REJECTED, FAILED
- **OutboxStatus**: PENDING, DISPATCHED, PROCESSED, FAILED
