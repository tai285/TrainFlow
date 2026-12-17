import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { CompaniesService } from '../companies/companies.service.js';
import { uniqueViolation } from '../common/db-errors.js';
import { pageMeta } from '../common/pagination.js';
import { nextReference } from '../common/reference.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Participant, Prisma } from '../generated/client.js';
import {
  normaliseName,
  type CreateParticipantDto,
  type DuplicateCheckDto,
  type ListParticipantsQuery,
  type UpdateParticipantDto,
} from './participants.schemas.js';

const snapshot = (p: Participant) => ({
  reference: p.reference,
  companyId: p.companyId,
  fullName: p.fullName,
  email: p.email,
  phone: p.phone,
  jobTitle: p.jobTitle,
  department: p.department,
  status: p.status,
});

const notFound = () =>
  new NotFoundException({ code: 'PARTICIPANT_NOT_FOUND', message: 'Participant not found' });
const emailTaken = (e: unknown) =>
  uniqueViolation(e, 'PARTICIPANT_EMAIL_TAKEN', 'A participant with this email already exists');

@Injectable()
export class ParticipantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly companies: CompaniesService,
  ) {}

  async list(q: ListParticipantsQuery) {
    const where: Prisma.ParticipantWhereInput = {
      ...(q.companyId ? { companyId: q.companyId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.search
        ? {
            OR: [
              { fullName: { contains: q.search, mode: 'insensitive' } },
              { email: { contains: q.search, mode: 'insensitive' } },
              { reference: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.participant.findMany({
        where,
        include: { company: { select: { id: true, name: true, reference: true } } },
        orderBy: { [q.sort]: q.order },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.participant.count({ where }),
    ]);
    return { items, meta: pageMeta(q.page, q.pageSize, total) };
  }

  // Profile + full training/enrolment history.
  async get(id: string) {
    const p = await this.prisma.participant.findUnique({
      where: { id },
      include: {
        company: { select: { id: true, name: true, reference: true, status: true } },
        enrolments: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true, reference: true, status: true, createdAt: true, cancelReason: true,
            session: {
              select: {
                id: true, reference: true, startsAt: true, endsAt: true, status: true,
                course: { select: { id: true, name: true, code: true } },
              },
            },
          },
        },
      },
    });
    if (!p) throw notFound();
    return p;
  }

  async create(dto: CreateParticipantDto, user: AuthUser) {
    await this.companies.assertActive(dto.companyId); // archived companies take no new people
    try {
      return await this.prisma.$transaction(async (tx) => {
        const p = await tx.participant.create({
          data: {
            reference: await nextReference(tx, 'PAR'),
            companyId: dto.companyId,
            fullName: dto.fullName,
            email: dto.email ?? null,
            phone: dto.phone ?? null,
            jobTitle: dto.jobTitle ?? null,
            department: dto.department ?? null,
          },
        });
        await this.audit.record(tx, {
          userId: user.id, action: 'CREATE', entity: 'Participant', entityId: p.id, after: snapshot(p),
        });
        return p;
      });
    } catch (e) {
      throw emailTaken(e);
    }
  }

  async update(id: string, dto: UpdateParticipantDto, user: AuthUser) {
    if (dto.companyId) await this.companies.assertActive(dto.companyId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = await tx.participant.findUnique({ where: { id } });
        if (!before) throw notFound();
        const after = await tx.participant.update({
          where: { id },
          data: {
            ...(dto.companyId !== undefined ? { companyId: dto.companyId } : {}),
            ...(dto.fullName !== undefined ? { fullName: dto.fullName } : {}),
            ...(dto.email !== undefined ? { email: dto.email } : {}),
            ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
            ...(dto.jobTitle !== undefined ? { jobTitle: dto.jobTitle } : {}),
            ...(dto.department !== undefined ? { department: dto.department } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
          },
        });
        await this.audit.record(tx, {
          userId: user.id, action: 'UPDATE', entity: 'Participant', entityId: id,
          before: snapshot(before), after: snapshot(after),
        });
        return after;
      });
    } catch (e) {
      throw emailTaken(e);
    }
  }

  // Possible duplicates only. The system never merges records by itself: a human decides.
  async findPossibleDuplicates(dto: DuplicateCheckDto) {
    const byEmail = dto.email
      ? await this.prisma.participant.findMany({
          where: { email: { equals: dto.email, mode: 'insensitive' } },
          select: { id: true, reference: true, fullName: true, email: true, companyId: true },
        })
      : [];

    const sameCompany = await this.prisma.participant.findMany({
      where: { companyId: dto.companyId },
      select: { id: true, reference: true, fullName: true, email: true, companyId: true },
    });
    const wanted = normaliseName(dto.fullName);
    const byName = sameCompany.filter((p) => normaliseName(p.fullName) === wanted);

    const seen = new Set<string>();
    const matches = [
      ...byEmail.map((p) => ({ ...p, reason: 'SAME_EMAIL' as const })),
      ...byName.map((p) => ({ ...p, reason: 'SAME_NAME_IN_COMPANY' as const })),
    ].filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));

    return { hasDuplicates: matches.length > 0, matches };
  }
}
