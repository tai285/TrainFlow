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
