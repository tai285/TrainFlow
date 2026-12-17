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
