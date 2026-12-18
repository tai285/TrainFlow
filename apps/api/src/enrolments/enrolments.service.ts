import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { uniqueViolation } from '../common/db-errors.js';
import { pageMeta } from '../common/pagination.js';
import { nextReference } from '../common/reference.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/client.js';
import { SEAT_HOLDING } from '../sessions/sessions.service.js';
import type { CancelEnrolmentDto, CreateEnrolmentsDto, ListEnrolmentsQuery } from './enrolments.schemas.js';

type Db = Prisma.TransactionClient;

const sessionNotFound = () => new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Training session not found' });
const enrolmentNotFound = () => new NotFoundException({ code: 'ENROLMENT_NOT_FOUND', message: 'Enrolment not found' });
const duplicate = (details?: unknown) =>
  new ConflictException({
    code: 'DUPLICATE_ENROLMENT',
    message: 'One or more participants are already enrolled in this session',
    ...(details ? { details } : {}),
  });

@Injectable()
export class EnrolmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // Row lock on the session. Every enrolment change for that session queues here, so the
  // seat count we read below cannot change underneath us (this is what stops overbooking).
  private async lockSession(tx: Db, sessionId: string) {
    await tx.$queryRaw`SELECT id FROM training_sessions WHERE id = ${sessionId}::uuid FOR UPDATE`;
  }

  private seatsTaken(tx: Db, sessionId: string) {
    return tx.enrolment.count({ where: { sessionId, status: { in: [...SEAT_HOLDING] } } });
  }

  async create(dto: CreateEnrolmentsDto, user: AuthUser) {
    const participantIds = [...new Set(dto.participantIds)];
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockSession(tx, dto.sessionId);
        const session = await tx.trainingSession.findUnique({ where: { id: dto.sessionId } });
        if (!session) throw sessionNotFound();
        if (session.status !== 'OPEN') {
          throw new ConflictException({
            code: 'SESSION_NOT_OPEN',
            message: 'Registration is only possible while the session is open',
          });
        }

        const participants = await tx.participant.findMany({
          where: { id: { in: participantIds } },
          include: { company: { select: { id: true, name: true, status: true } } },
        });
        const found = new Set(participants.map((p) => p.id));
        const missing = participantIds.filter((id) => !found.has(id));
        if (missing.length > 0) {
          throw new NotFoundException({ code: 'PARTICIPANT_NOT_FOUND', message: 'Some participants do not exist', details: { missing } });
        }

        const inactive = participants.filter((p) => p.status !== 'ACTIVE');
        if (inactive.length > 0) {
          throw new ConflictException({
            code: 'PARTICIPANT_INACTIVE',
            message: `Inactive participants cannot be enrolled: ${inactive.map((p) => p.fullName).join(', ')}`,
          });
        }
        // Archived companies cannot create new enrolments.
        const archived = participants.filter((p) => p.company.status === 'ARCHIVED');
        if (archived.length > 0) {
          throw new ConflictException({
            code: 'COMPANY_ARCHIVED',
            message: `Company ${archived[0].company.name} is archived and cannot enrol participants`,
          });
        }
        if (session.companyId) {
          const outsiders = participants.filter((p) => p.companyId !== session.companyId);
          if (outsiders.length > 0) {
            throw new ConflictException({
              code: 'WRONG_COMPANY',
              message: 'This is an in-house session: only participants of that company can attend',
            });
          }
        }

        // Rule 2: no duplicate active enrolment (the partial unique index is the backstop).
        const existing = await tx.enrolment.findMany({
          where: { sessionId: session.id, participantId: { in: participantIds }, status: { not: 'CANCELLED' } },
          select: { participantId: true },
        });
        if (existing.length > 0) throw duplicate({ participantIds: existing.map((e) => e.participantId) });

        // Rule 1: capacity.
        const taken = await this.seatsTaken(tx, session.id);
        const seatsLeft = Math.max(0, session.capacity - taken);
        if (participantIds.length > seatsLeft && !dto.waitlistIfFull) {
          throw new ConflictException({
            code: 'SESSION_FULL',
            message: seatsLeft === 0
              ? 'This session is full'
              : `Only ${seatsLeft} seat(s) left but ${participantIds.length} requested`,
            details: { capacity: session.capacity, seatsLeft, requested: participantIds.length },
          });
        }

        const confirmed: unknown[] = [];
        const waitlisted: unknown[] = [];
        for (const [i, participantId] of participantIds.entries()) {
          const status = i < seatsLeft ? 'CONFIRMED' : 'WAITLISTED';
          const enrolment = await tx.enrolment.create({
            data: {
              reference: await nextReference(tx, 'ENR'),
              sessionId: session.id, participantId, status, createdById: user.id,
            },
          });
          await this.audit.record(tx, {
            userId: user.id, action: status === 'CONFIRMED' ? 'ENROL' : 'WAITLIST', entity: 'Enrolment',
            entityId: enrolment.id, after: { reference: enrolment.reference, sessionId: session.id, participantId, status },
          });
          (status === 'CONFIRMED' ? confirmed : waitlisted).push(enrolment);
        }
        return { confirmed, waitlisted, seatsLeft: Math.max(0, seatsLeft - confirmed.length) };
      });
    } catch (e) {
      throw uniqueViolation(e, 'DUPLICATE_ENROLMENT', 'One or more participants are already enrolled in this session');
    }
  }

  // Cancelling frees a seat. The next waitlisted person is *reported*, never auto-confirmed:
  // staff must offer the seat and promote deliberately.
  async cancel(id: string, dto: CancelEnrolmentDto, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.enrolment.findUnique({ where: { id } });
      if (!found) throw enrolmentNotFound();
      await this.lockSession(tx, found.sessionId);
      const before = await tx.enrolment.findUnique({ where: { id } }); // re-read under the lock
      if (!before) throw enrolmentNotFound();

      if (before.status === 'CANCELLED') {
        throw new ConflictException({ code: 'ALREADY_CANCELLED', message: 'This enrolment is already cancelled' });
      }
      if (before.status === 'COMPLETED') {
        throw new ConflictException({ code: 'ENROLMENT_COMPLETED', message: 'A completed enrolment cannot be cancelled' });
      }

      const after = await tx.enrolment.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: user.id, cancelReason: dto.reason },
      });
      await this.audit.record(tx, {
        userId: user.id, action: 'CANCEL', entity: 'Enrolment', entityId: id,
        before: { status: before.status }, after: { status: 'CANCELLED', reason: dto.reason },
      });

      const nextWaitlisted =
        before.status === 'CONFIRMED'
          ? await tx.enrolment.findFirst({
              where: { sessionId: before.sessionId, status: 'WAITLISTED' },
              orderBy: { createdAt: 'asc' },
              select: { id: true, reference: true, participant: { select: { id: true, fullName: true } } },
            })
          : null;
      return { enrolment: after, nextWaitlisted };
    });
  }

  async promote(id: string, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.enrolment.findUnique({ where: { id } });
      if (!found) throw enrolmentNotFound();
      await this.lockSession(tx, found.sessionId);

      const before = await tx.enrolment.findUnique({
        where: { id },
        include: { session: true, participant: { include: { company: { select: { status: true } } } } },
      });
      if (!before) throw enrolmentNotFound();
      if (before.status !== 'WAITLISTED') {
        throw new ConflictException({ code: 'NOT_WAITLISTED', message: 'Only waitlisted enrolments can be promoted' });
      }
      if (before.session.status !== 'OPEN') {
        throw new ConflictException({ code: 'SESSION_NOT_OPEN', message: 'Registration is only possible while the session is open' });
      }
      if (before.participant.company.status === 'ARCHIVED') {
        throw new ConflictException({ code: 'COMPANY_ARCHIVED', message: 'The participant\'s company is archived' });
      }
      const taken = await this.seatsTaken(tx, before.sessionId);
      if (taken >= before.session.capacity) {
        throw new ConflictException({ code: 'SESSION_FULL', message: 'No seat is free yet' });
      }

      const after = await tx.enrolment.update({ where: { id }, data: { status: 'CONFIRMED' } });
      await this.audit.record(tx, {
        userId: user.id, action: 'PROMOTE', entity: 'Enrolment', entityId: id,
        before: { status: 'WAITLISTED' }, after: { status: 'CONFIRMED' },
      });
      return after;
    });
  }

  async list(q: ListEnrolmentsQuery) {
    const where: Prisma.EnrolmentWhereInput = {
      ...(q.sessionId ? { sessionId: q.sessionId } : {}),
      ...(q.participantId ? { participantId: q.participantId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.companyId ? { participant: { companyId: q.companyId } } : {}),
      ...(q.search
        ? {
            OR: [
              { reference: { contains: q.search, mode: 'insensitive' } },
              { participant: { fullName: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.enrolment.findMany({
        where,
        include: {
          participant: { select: { id: true, reference: true, fullName: true, company: { select: { id: true, name: true } } } },
          session: { select: { id: true, reference: true, startsAt: true, course: { select: { name: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.enrolment.count({ where }),
    ]);
    return { items, meta: pageMeta(q.page, q.pageSize, total) };
  }

  async get(id: string) {
    const e = await this.prisma.enrolment.findUnique({
      where: { id },
      include: { participant: true, session: { include: { course: true } } },
    });
    if (!e) throw enrolmentNotFound();
    return e;
  }
}
