import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { pageMeta } from '../common/pagination.js';
import { formatReference, nextReference } from '../common/reference.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma, type Company, type CompanyContact } from '../generated/client.js';
import type {
  ContactDto,
  CreateCompanyDto,
  ListCompaniesQuery,
  UpdateCompanyDto,
  UpdateContactDto,
} from './companies.schemas.js';

export const formatCompanyReference = (n: bigint | number) => formatReference('COM', n);

// What we store in the audit log. Plain JSON, no Date objects.
const companySnapshot = (c: Company) => ({
  reference: c.reference,
  name: c.name,
  registrationNo: c.registrationNo,
  industry: c.industry,
  email: c.email,
  phone: c.phone,
  address: c.address,
  status: c.status,
});

const contactSnapshot = (c: CompanyContact) => ({
  id: c.id,
  name: c.name,
  email: c.email,
  phone: c.phone,
  jobTitle: c.jobTitle,
  isPrimary: c.isPrimary,
});

const notFound = () =>
  new NotFoundException({ code: 'COMPANY_NOT_FOUND', message: 'Company not found' });

const archivedError = () =>
  new ConflictException({
    code: 'COMPANY_ARCHIVED',
    message: 'This company is archived. Restore it before making changes.',
  });

@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(q: ListCompaniesQuery) {
    const where: Prisma.CompanyWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { reference: { contains: q.search, mode: 'insensitive' } },
              { registrationNo: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.company.findMany({
        where,
        orderBy: { [q.sort]: q.order },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.company.count({ where }),
    ]);
    return { items, meta: pageMeta(q.page, q.pageSize, total) };
  }

  async get(id: string) {
    const company = await this.prisma.company.findUnique({
      where: { id },
      include: { contacts: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] } },
    });
    if (!company) throw notFound();
    return company;
  }

  async create(dto: CreateCompanyDto, user: AuthUser) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const company = await tx.company.create({
          data: {
            reference: await nextReference(tx, 'COM'),
            name: dto.name,
            registrationNo: dto.registrationNo ?? null,
            industry: dto.industry ?? null,
            email: dto.email ?? null,
            phone: dto.phone ?? null,
            address: dto.address ?? null,
            createdById: user.id,
          },
        });
        await this.audit.record(tx, {
          userId: user.id,
          action: 'CREATE',
          entity: 'Company',
          entityId: company.id,
          after: companySnapshot(company),
        });
        return company;
      });
    } catch (e) {
      throw this.translateUniqueError(e);
    }
  }

  async update(id: string, dto: UpdateCompanyDto, user: AuthUser) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = await tx.company.findUnique({ where: { id } });
        if (!before) throw notFound();
        if (before.status === 'ARCHIVED') throw archivedError();

        const after = await tx.company.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.registrationNo !== undefined ? { registrationNo: dto.registrationNo } : {}),
            ...(dto.industry !== undefined ? { industry: dto.industry } : {}),
            ...(dto.email !== undefined ? { email: dto.email } : {}),
            ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
            ...(dto.address !== undefined ? { address: dto.address } : {}),
          },
        });
        await this.audit.record(tx, {
          userId: user.id,
          action: 'UPDATE',
          entity: 'Company',
          entityId: id,
          before: companySnapshot(before),
          after: companySnapshot(after),
        });
        return after;
      });
    } catch (e) {
      throw this.translateUniqueError(e);
    }
  }

  // Companies are never hard-deleted: they own history (enrolments, invoices).
  // "Removing" a company means archiving it.
  async archive(id: string, user: AuthUser) {
    return this.setStatus(id, user, 'ARCHIVED');
  }

  async restore(id: string, user: AuthUser) {
    return this.setStatus(id, user, 'ACTIVE');
  }

  private async setStatus(id: string, user: AuthUser, status: 'ACTIVE' | 'ARCHIVED') {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.company.findUnique({ where: { id } });
      if (!before) throw notFound();
      if (before.status === status) {
        throw new ConflictException({
          code: status === 'ARCHIVED' ? 'ALREADY_ARCHIVED' : 'ALREADY_ACTIVE',
          message: status === 'ARCHIVED' ? 'Company is already archived' : 'Company is already active',
        });
      }
      const after = await tx.company.update({
        where: { id },
        data: { status, archivedAt: status === 'ARCHIVED' ? new Date() : null },
      });
      await this.audit.record(tx, {
        userId: user.id,
        action: status === 'ARCHIVED' ? 'ARCHIVE' : 'RESTORE',
        entity: 'Company',
        entityId: id,
        before: companySnapshot(before),
        after: companySnapshot(after),
      });
      return after;
    });
  }

  // Reused by the enrolment module later: archived companies cannot enrol anyone.
  async assertActive(id: string) {
    const company = await this.prisma.company.findUnique({ where: { id }, select: { status: true } });
    if (!company) throw notFound();
    if (company.status === 'ARCHIVED') throw archivedError();
  }

  // ----- contacts -----

  async addContact(companyId: string, dto: ContactDto, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const company = await tx.company.findUnique({ where: { id: companyId } });
      if (!company) throw notFound();
      if (company.status === 'ARCHIVED') throw archivedError();

      // The first contact becomes primary automatically.
      const existing = await tx.companyContact.count({ where: { companyId } });
      const makePrimary = dto.isPrimary === true || existing === 0;
      if (makePrimary) {
        await tx.companyContact.updateMany({ where: { companyId, isPrimary: true }, data: { isPrimary: false } });
      }

      const contact = await tx.companyContact.create({
        data: {
          companyId,
          name: dto.name,
          email: dto.email ?? null,
          phone: dto.phone ?? null,
          jobTitle: dto.jobTitle ?? null,
          isPrimary: makePrimary,
        },
      });
      await this.audit.record(tx, {
        userId: user.id,
        action: 'CONTACT_ADDED',
        entity: 'Company',
        entityId: companyId,
        after: contactSnapshot(contact),
      });
      return contact;
    });
  }

  async updateContact(companyId: string, contactId: string, dto: UpdateContactDto, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const company = await tx.company.findUnique({ where: { id: companyId } });
      if (!company) throw notFound();
      if (company.status === 'ARCHIVED') throw archivedError();

      const before = await tx.companyContact.findFirst({ where: { id: contactId, companyId } });
      if (!before) {
        throw new NotFoundException({ code: 'CONTACT_NOT_FOUND', message: 'Contact not found' });
      }
      if (dto.isPrimary === true) {
        await tx.companyContact.updateMany({ where: { companyId, isPrimary: true }, data: { isPrimary: false } });
      }
      const after = await tx.companyContact.update({
        where: { id: contactId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.jobTitle !== undefined ? { jobTitle: dto.jobTitle } : {}),
          ...(dto.isPrimary !== undefined ? { isPrimary: dto.isPrimary } : {}),
        },
      });
      await this.audit.record(tx, {
        userId: user.id,
        action: 'CONTACT_UPDATED',
        entity: 'Company',
        entityId: companyId,
        before: contactSnapshot(before),
        after: contactSnapshot(after),
      });
      return after;
    });
  }

  async removeContact(companyId: string, contactId: string, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const company = await tx.company.findUnique({ where: { id: companyId } });
      if (!company) throw notFound();
      if (company.status === 'ARCHIVED') throw archivedError();

      const before = await tx.companyContact.findFirst({ where: { id: contactId, companyId } });
      if (!before) {
        throw new NotFoundException({ code: 'CONTACT_NOT_FOUND', message: 'Contact not found' });
      }
      await tx.companyContact.delete({ where: { id: contactId } });
      await this.audit.record(tx, {
        userId: user.id,
        action: 'CONTACT_REMOVED',
        entity: 'Company',
        entityId: companyId,
        before: contactSnapshot(before),
      });
      return { removed: true };
    });
  }

  // ----- activity timeline (the audit trail, newest first) -----

  async history(companyId: string) {
    const exists = await this.prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
    if (!exists) throw notFound();
    return this.prisma.auditLog.findMany({
      where: { entity: 'Company', entityId: companyId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        action: true,
        before: true,
        after: true,
        createdAt: true,
        user: { select: { fullName: true, role: { select: { name: true } } } },
      },
    });
  }

  // Two requests racing to use the same registration number: the UNIQUE index lets
  // exactly one win; the loser gets a clean 409 instead of a 500.
  private translateUniqueError(e: unknown) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return new ConflictException({
        code: 'REGISTRATION_NO_TAKEN',
        message: 'Another company already uses this registration number',
      });
    }
    return e;
  }
}
