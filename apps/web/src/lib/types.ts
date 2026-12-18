// Shapes returned by the API (data part of the { success, data } envelope).

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
export interface Paged<T> {
  items: T[];
  meta: PageMeta;
}

export type CompanyStatus = "ACTIVE" | "ARCHIVED";

export interface Company {
  id: string;
  reference: string;
  name: string;
  registrationNo: string | null;
  industry: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  status: CompanyStatus;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyContact {
  id: string;
  companyId: string;
  name: string;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  isPrimary: boolean;
}

export interface CompanyDetail extends Company {
  contacts: CompanyContact[];
}

export interface AuditEntry {
  id: string;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
  user: { fullName: string; role: { name: string } } | null;
}

export interface Participant {
  id: string;
  reference: string;
  companyId: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  department: string | null;
  status: "ACTIVE" | "INACTIVE";
  company?: { id: string; name: string; reference: string };
}

export interface CourseCategory {
  id: string;
  name: string;
  description: string | null;
}

export interface Course {
  id: string;
  reference: string;
  code: string;
  name: string;
  categoryId: string;
  description: string | null;
  objectives: string | null;
  durationDays: number;
  feeSen: number;
  minParticipants: number;
  maxParticipants: number;
  status: "ACTIVE" | "ARCHIVED";
  category?: { id: string; name: string };
}

export interface Trainer {
  id: string;
  reference: string;
  fullName: string;
  email: string;
  phone: string | null;
  expertise: string[];
  qualifications: string | null;
  dailyRateSen: number;
  status: "ACTIVE" | "INACTIVE";
}

export type SessionStatus = "DRAFT" | "OPEN" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type EnrolmentStatus = "CONFIRMED" | "WAITLISTED" | "CANCELLED" | "COMPLETED";

export interface SessionRow {
  id: string;
  reference: string;
  courseId: string;
  companyId: string | null;
  startsAt: string;
  endsAt: string;
  deliveryMode: "IN_PERSON" | "ONLINE";
  venue: string | null;
  onlineUrl: string | null;
  capacity: number;
  status: SessionStatus;
  course: { id: string; name: string; code: string };
  company: { id: string; name: string } | null;
  trainers: { id: string; fullName: string }[];
  seatsTaken: number;
  waitlisted: number;
  seatsLeft: number;
  isFull: boolean;
}

export interface SessionEnrolment {
  id: string;
  reference: string;
  status: EnrolmentStatus;
  createdAt: string;
  participant: { id: string; reference: string; fullName: string; company: { id: string; name: string } };
}

export interface SessionDetail extends Omit<SessionRow, "trainers" | "waitlisted" | "course"> {
  course: Course;
  assignments: { id: string; feeSen: number; trainer: { id: string; reference: string; fullName: string } }[];
  enrolments: SessionEnrolment[];
}

export interface EnrolmentRow {
  id: string;
  reference: string;
  status: EnrolmentStatus;
  createdAt: string;
  cancelReason: string | null;
  participant: { id: string; reference: string; fullName: string; company: { id: string; name: string } };
  session: { id: string; reference: string; startsAt: string; course: { name: string } };
}

export type RequestStatus = "DRAFT" | "SUBMITTED" | "APPROVED" | "REJECTED" | "CANCELLED";

export interface ApprovalStepRow {
  id: string;
  stepOrder: number;
  name: string;
  roleName: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "SKIPPED";
  comment: string | null;
  decidedAt: string | null;
  decidedBy?: { id: string; fullName: string } | null;
}

export interface TrainingRequestRow {
  id: string;
  reference: string;
  companyId: string;
  courseId: string | null;
  topic: string;
  participantCount: number;
  preferredStart: string | null;
  preferredEnd: string | null;
  deliveryMode: "IN_PERSON" | "ONLINE";
  venue: string | null;
  notes: string | null;
  estimatedFeeSen: number | null;
  source: "MANUAL" | "AI_EMAIL";
  status: RequestStatus;
  cancelReason: string | null;
  sessionId: string | null;
  session: { id: string; reference: string; status: string } | null;
  createdAt: string;
  submittedAt: string | null;
  company: { id: string; name: string; reference?: string };
  course: { id: string; name: string; code: string } | null;
  createdBy: { id: string; fullName: string };
  steps: ApprovalStepRow[];
  currentStep: { stepOrder: number; name: string } | null;
  canDecide?: boolean;
  decideBlockedReason?: string | null;
}

export interface ApprovalConfigStep {
  stepOrder: number;
  name: string;
  roleName: string;
}

export type AttendanceStatus = "PRESENT" | "LATE" | "ABSENT" | "EXCUSED";

export interface AttendanceRosterItem {
  id: string;
  reference: string;
  status: EnrolmentStatus;
  participant: { id: string; reference: string; fullName: string; company: { name: string } };
  attendance: { status: AttendanceStatus; note: string | null; markedAt: string; markedBy: { fullName: string } } | null;
}

export interface AttendanceRoster {
  sessionStatus: SessionStatus;
  canMark: boolean;
  summary: { total: number; marked: number; unmarked: number };
  items: AttendanceRosterItem[];
}

export interface CertificateRow {
  id: string;
  reference: string;
  verificationCode: string;
  sessionId: string;
  participantName: string;
  companyName: string;
  courseName: string;
  courseCode: string;
  sessionStart: string;
  sessionEnd: string;
  status: "ISSUED" | "REVOKED";
  issuedAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
}

export interface CertificateVerification {
  valid: boolean;
  status: "ISSUED" | "REVOKED";
  reference: string;
  participantName: string;
  courseName: string;
  sessionStart: string;
  sessionEnd: string;
  issuedAt: string;
  revokedAt: string | null;
}

export type InvoiceStatus = "DRAFT" | "ISSUED" | "PARTIALLY_PAID" | "PAID" | "VOID";
export type PaymentMethod = "BANK_TRANSFER" | "CHEQUE" | "CASH" | "CARD" | "OTHER";

export interface InvoiceLineRow { id: string; position: number; description: string; quantity: number; unitPriceSen: number; amountSen: number }
export interface PaymentRow {
  id: string; reference: string; amountSen: number; method: PaymentMethod; paidOn: string; note: string | null;
  status: "RECORDED" | "REVERSED"; reverseReason: string | null; createdAt: string; recordedBy: { fullName: string };
}
export interface InvoiceRow {
  id: string; reference: string; status: InvoiceStatus; taxRateBp: number;
  subtotalSen: number; taxSen: number; totalSen: number; paidSen: number; balanceSen: number;
  dueDate: string | null; issuedAt: string | null; voidReason: string | null; notes: string | null;
  isOverdue: boolean; createdAt: string;
  company: { id: string; name: string; reference?: string };
  session?: { id: string; reference: string } | null;
  lines?: InvoiceLineRow[];
  payments?: PaymentRow[];
}

export interface AiExtraction {
  id: string;
  provider: string;
  status: "PENDING_REVIEW" | "ACCEPTED" | "REJECTED" | "FAILED";
  sourceText: string;
  extracted: {
    companyName: string | null; contactEmail: string | null; courseName: string | null; topic: string | null;
    participantCount: number | null; preferredStart: string | null; preferredEnd: string | null;
    deliveryMode: "IN_PERSON" | "ONLINE" | null; venue: string | null; notes: string | null; confidence: number;
  } | null;
  issues: string[] | null;
  suggestedCompany: { id: string; name: string; reference: string } | null;
  suggestedCourse: { id: string; name: string; code: string } | null;
  requestId: string | null;
  rejectReason: string | null;
  createdBy: { id: string; fullName: string };
  createdAt: string;
  decidedAt: string | null;
}
