import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { pageMeta } from '../common/pagination.js';
import { nextReference } from '../common/reference.js';
import { CompaniesService } from '../companies/companies.service.js';
import { CoursesService } from '../courses/courses.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, TrainingSession } from '../generated/client.js';
import { TrainersService } from '../trainers/trainers.service.js';
import {
  STATUS_TRANSITIONS,
  type AssignTrainerDto,
  type ChangeStatusDto,
  type CreateSessionDto,
  type ListSessionsQuery,
  type UpdateSessionDto,
} from './sessions.schemas.js';

type Db = Prisma.TransactionClient;

// Seats are held by CONFIRMED and COMPLETED enrolments. WAITLISTED and CANCELLED hold none.
export const SEAT_HOLDING = ['CONFIRMED', 'COMPLETED'] as const;

const snapshot = (s: TrainingSession) => ({
  reference: s.reference,
  courseId: s.courseId,
  companyId: s.companyId,
  startsAt: s.startsAt.toISOString(),
  endsAt: s.endsAt.toISOString(),
  deliveryMode: s.deliveryMode,
  venue: s.venue,
  onlineUrl: s.onlineUrl,
  capacity: s.capacity,
  status: s.status,
});

const notFound = () => new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Training session not found' });
const invalid = (message: string, path?: string) =>
  new BadRequestException({
    code: 'VALIDATION_ERROR',
    message,
    details: [{ path: path ?? '', message }],
  });
const finished = () =>
  new ConflictException({ code: 'SESSION_CLOSED', message: 'Completed or cancelled sessions cannot be changed' });

// Cross-field rules that depend on the final (merged) values.
function assertShape(s: {
  startsAt: Date; endsAt: Date; deliveryMode: string; venue?: string | null; onlineUrl?: string | null;
}) {
  if (s.endsAt <= s.startsAt) throw invalid('End must be after start', 'endsAt');
  if (s.deliveryMode === 'IN_PERSON' && !s.venue) throw invalid('Venue is required for in-person sessions', 'venue');
  if (s.deliveryMode === 'ONLINE' && !s.onlineUrl) throw invalid('Meeting link is required for online sessions', 'onlineUrl');
}

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly courses: CoursesService,
    private readonly trainers: TrainersService,
    private readonly companies: CompaniesService,
  ) {}

  // ----- reads -----

  private async trainerIdFor(user: AuthUser) {
    const t = await this.prisma.trainer.findUnique({ where: { userId: user.id }, select: { id: true } });
    return t?.id ?? '00000000-0000-0000-0000-000000000000'; // trainer without a profile sees nothing
  }

  private async seatCounts(db: Db | PrismaService, sessionIds: string[]) {
    const rows = await db.enrolment.groupBy({
      by: ['sessionId', 'status'],
      where: { sessionId: { in: sessionIds }, status: { in: ['CONFIRMED', 'COMPLETED', 'WAITLISTED'] } },
      _count: { _all: true },
    });
    const map = new Map<string, { seatsTaken: number; waitlisted: number }>();
    for (const r of rows) {
      const cur = map.get(r.sessionId) ?? { seatsTaken: 0, waitlisted: 0 };
      if (r.status === 'WAITLISTED') cur.waitlisted += r._count._all;
      else cur.seatsTaken += r._count._all;
      map.set(r.sessionId, cur);
    }
    return map;
  }

  async list(q: ListSessionsQuery, user: AuthUser) {
    const where: Prisma.TrainingSessionWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.courseId ? { courseId: q.courseId } : {}),
      ...(q.companyId ? { companyId: q.companyId } : {}),
      ...(q.from || q.to
        ? { startsAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } }
        : {}),
      ...(q.search
        ? {
            OR: [
              { reference: { contains: q.search, mode: 'insensitive' } },
              { course: { name: { contains: q.search, mode: 'insensitive' } } },
              { venue: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    // Trainers only ever see sessions they teach, whatever filters they send.
    const trainerScope =
      user.role === 'TRAINER' ? await this.trainerIdFor(user) : q.trainerId;
    if (trainerScope) where.assignments = { some: { trainerId: trainerScope } };

    const [rows, total] = await Promise.all([
      this.prisma.trainingSession.findMany({
        where,
        include: {
          course: { select: { id: true, name: true, code: true } },
          company: { select: { id: true, name: true } },
          assignments: { select: { trainer: { select: { id: true, fullName: true } } } },
        },
        orderBy: { startsAt: q.order },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.trainingSession.count({ where }),
    ]);
    const seats = await this.seatCounts(this.prisma, rows.map((r) => r.id));
    const items = rows.map((r) => {
      const c = seats.get(r.id) ?? { seatsTaken: 0, waitlisted: 0 };
      return {
        ...r,
        trainers: r.assignments.map((a) => a.trainer),
        assignments: undefined,
        seatsTaken: c.seatsTaken,
        waitlisted: c.waitlisted,
        seatsLeft: Math.max(0, r.capacity - c.seatsTaken),
        isFull: c.seatsTaken >= r.capacity,
      };
    });
    return { items, meta: pageMeta(q.page, q.pageSize, total) };
  }

  async get(id: string, user: AuthUser) {
    const s = await this.prisma.trainingSession.findUnique({
      where: { id },
      include: {
        course: true,
        company: { select: { id: true, name: true, reference: true } },
        assignments: { include: { trainer: { select: { id: true, reference: true, fullName: true, userId: true } } } },
        enrolments: {
          where: { status: { not: 'CANCELLED' } },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true, reference: true, status: true, createdAt: true,
            participant: { select: { id: true, reference: true, fullName: true, company: { select: { id: true, name: true } } } },
          },
        },
      },
    });
    if (!s) throw notFound();

    if (user.role === 'TRAINER') {
      // 404, not 403: do not reveal sessions that belong to other trainers.
      if (!s.assignments.some((a) => a.trainer.userId === user.id)) throw notFound();
    }
    const canSeeParticipants =
      user.permissions.includes('enrolment:read') || user.permissions.includes('attendance:read');

    const taken = s.enrolments.filter((e) => e.status === 'CONFIRMED' || e.status === 'COMPLETED').length;
    return {
      ...s,
      assignments: s.assignments.map((a) => ({ id: a.id, feeSen: a.feeSen, trainer: { id: a.trainer.id, reference: a.trainer.reference, fullName: a.trainer.fullName } })),
      enrolments: canSeeParticipants ? s.enrolments : [],
      seatsTaken: taken,
      seatsLeft: Math.max(0, s.capacity - taken),
      isFull: taken >= s.capacity,
    };
  }

  // ----- writes -----

  // Runs inside the caller's transaction so a request can be turned into a session atomically.
  async createInTx(tx: Db, dto: CreateSessionDto, user: AuthUser) {
    const course = await this.courses.getSchedulable(dto.courseId);
    const capacity = dto.capacity ?? course.maxParticipants;
    if (capacity > course.maxParticipants) {
      throw invalid(`Capacity cannot exceed the course maximum (${course.maxParticipants})`, 'capacity');
    }
    assertShape(dto);
    if (dto.companyId) await this.companies.assertActive(dto.companyId);

    const session = await tx.trainingSession.create({
      data: {
        reference: await nextReference(tx, 'SES'),
        courseId: dto.courseId,
        companyId: dto.companyId ?? null,
        startsAt: dto.startsAt,
        endsAt: dto.endsAt,
        deliveryMode: dto.deliveryMode,
        venue: dto.venue ?? null,
        onlineUrl: dto.onlineUrl ?? null,
        capacity,
      },
    });
    for (const trainerId of [...new Set(dto.trainerIds)].sort()) {
      await this.assignInTx(tx, session, trainerId, undefined);
    }
    await this.audit.record(tx, {
      userId: user.id, action: 'CREATE', entity: 'TrainingSession', entityId: session.id, after: snapshot(session),
    });
    return session;
  }

  async create(dto: CreateSessionDto, user: AuthUser) {
    const session = await this.prisma.$transaction((tx) => this.createInTx(tx, dto, user));
    return this.get(session.id, user);
  }

  async update(id: string, dto: UpdateSessionDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.trainingSession.findUnique({
        where: { id }, include: { course: true, assignments: { select: { trainerId: true } } },
      });
      if (!before) throw notFound();
      if (before.status === 'COMPLETED' || before.status === 'CANCELLED') throw finished();

      const merged = {
        startsAt: dto.startsAt ?? before.startsAt,
        endsAt: dto.endsAt ?? before.endsAt,
        deliveryMode: dto.deliveryMode ?? before.deliveryMode,
        venue: dto.venue !== undefined ? dto.venue : before.venue,
        onlineUrl: dto.onlineUrl !== undefined ? dto.onlineUrl : before.onlineUrl,
        capacity: dto.capacity ?? before.capacity,
        companyId: dto.companyId !== undefined ? dto.companyId : before.companyId,
      };
      assertShape(merged);
      if (merged.capacity > before.course.maxParticipants) {
        throw invalid(`Capacity cannot exceed the course maximum (${before.course.maxParticipants})`, 'capacity');
      }
      if (dto.companyId) await this.companies.assertActive(dto.companyId);

      // Capacity can never drop below seats already taken.
      await tx.$queryRaw`SELECT id FROM training_sessions WHERE id = ${id}::uuid FOR UPDATE`;
      const taken = await tx.enrolment.count({ where: { sessionId: id, status: { in: [...SEAT_HOLDING] } } });
      if (merged.capacity < taken) {
        throw new ConflictException({
          code: 'CAPACITY_BELOW_ENROLMENTS',
          message: `${taken} participants already hold seats; capacity cannot be lower`,
        });
      }

      // Moving the session in time re-checks every assigned trainer.
      const timeChanged =
        merged.startsAt.getTime() !== before.startsAt.getTime() || merged.endsAt.getTime() !== before.endsAt.getTime();
      if (timeChanged) {
        for (const { trainerId } of [...before.assignments].sort((a, b) => a.trainerId.localeCompare(b.trainerId))) {
          await this.trainers.lock(tx, trainerId);
          await this.assertNoConflict(tx, trainerId, merged.startsAt, merged.endsAt, id);
        }
      }

      const after = await tx.trainingSession.update({
        where: { id },
        data: {
          startsAt: merged.startsAt, endsAt: merged.endsAt, deliveryMode: merged.deliveryMode,
          venue: merged.venue, onlineUrl: merged.onlineUrl, capacity: merged.capacity, companyId: merged.companyId,
        },
      });
      await this.audit.record(tx, {
        userId: user.id, action: 'UPDATE', entity: 'TrainingSession', entityId: id,
        before: snapshot(before), after: snapshot(after),
      });
    });
    return this.get(id, user);
  }

  async changeStatus(id: string, dto: ChangeStatusDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM training_sessions WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.trainingSession.findUnique({ where: { id } });
      if (!before) throw notFound();

      if (!STATUS_TRANSITIONS[before.status].includes(dto.status)) {
        throw new ConflictException({
          code: 'INVALID_STATUS_TRANSITION',
          message: `A ${before.status.toLowerCase().replace('_', ' ')} session cannot become ${dto.status.toLowerCase().replace('_', ' ')}`,
        });
      }
      if (dto.status === 'COMPLETED' && before.startsAt > new Date()) {
        throw new ConflictException({
          code: 'SESSION_NOT_STARTED',
          message: 'A session that has not started yet cannot be completed',
        });
      }

      const now = new Date();
      if (dto.status === 'CANCELLED') {
        // Everyone holding a seat or waiting is released, with the reason on record.
        await tx.enrolment.updateMany({
          where: { sessionId: id, status: { in: ['CONFIRMED', 'WAITLISTED'] } },
          data: { status: 'CANCELLED', cancelledAt: now, cancelledById: user.id, cancelReason: 'Session cancelled' },
        });
      }
      if (dto.status === 'COMPLETED') {
        await tx.enrolment.updateMany({ where: { sessionId: id, status: 'CONFIRMED' }, data: { status: 'COMPLETED' } });
        await tx.enrolment.updateMany({
          where: { sessionId: id, status: 'WAITLISTED' },
          data: { status: 'CANCELLED', cancelledAt: now, cancelledById: user.id, cancelReason: 'Session completed without a seat' },
        });
      }

      const after = await tx.trainingSession.update({ where: { id }, data: { status: dto.status } });
      await this.audit.record(tx, {
        userId: user.id, action: 'STATUS_CHANGE', entity: 'TrainingSession', entityId: id,
        before: { status: before.status }, after: { status: after.status },
      });
    });
    return this.get(id, user);
  }

  // ----- trainer assignment -----

  async assignTrainer(sessionId: string, dto: AssignTrainerDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const session = await tx.trainingSession.findUnique({ where: { id: sessionId } });
      if (!session) throw notFound();
      if (session.status === 'COMPLETED' || session.status === 'CANCELLED') throw finished();
      await this.assignInTx(tx, session, dto.trainerId, dto.feeSen);
      await this.audit.record(tx, {
        userId: user.id, action: 'TRAINER_ASSIGNED', entity: 'TrainingSession', entityId: sessionId,
        after: { trainerId: dto.trainerId },
      });
    });
    return this.get(sessionId, user);
  }

  async removeTrainer(sessionId: string, trainerId: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const session = await tx.trainingSession.findUnique({ where: { id: sessionId } });
      if (!session) throw notFound();
      if (session.status === 'COMPLETED' || session.status === 'CANCELLED') throw finished();
      const { count } = await tx.trainerAssignment.deleteMany({ where: { sessionId, trainerId } });
      if (count === 0) {
        throw new NotFoundException({ code: 'ASSIGNMENT_NOT_FOUND', message: 'Trainer is not assigned to this session' });
      }
      await this.audit.record(tx, {
        userId: user.id, action: 'TRAINER_REMOVED', entity: 'TrainingSession', entityId: sessionId,
        before: { trainerId },
      });
    });
    return this.get(sessionId, user);
  }

  private async assignInTx(tx: Db, session: TrainingSession, trainerId: string, feeSen: number | undefined) {
    const trainer = await tx.trainer.findUnique({ where: { id: trainerId } });
    if (!trainer) throw new NotFoundException({ code: 'TRAINER_NOT_FOUND', message: 'Trainer not found' });
    if (trainer.status !== 'ACTIVE') {
      throw new ConflictException({ code: 'TRAINER_INACTIVE', message: 'This trainer is inactive' });
    }
    // Lock first, then check, then insert: concurrent assignments of the same trainer queue up.
    await this.trainers.lock(tx, trainerId);
    await this.assertNoConflict(tx, trainerId, session.startsAt, session.endsAt, session.id);

    const exists = await tx.trainerAssignment.findUnique({ where: { sessionId_trainerId: { sessionId: session.id, trainerId } } });
    if (exists) {
      throw new ConflictException({ code: 'TRAINER_ALREADY_ASSIGNED', message: 'Trainer is already assigned to this session' });
    }
    await tx.trainerAssignment.create({
      data: { sessionId: session.id, trainerId, feeSen: feeSen ?? trainer.dailyRateSen },
    });
  }

  private async assertNoConflict(tx: Db, trainerId: string, startsAt: Date, endsAt: Date, excludeSessionId: string) {
    const c = await this.trainers.findConflicts(tx, trainerId, startsAt, endsAt, excludeSessionId);
    if (c.sessions.length > 0 || c.unavailable.length > 0) {
      throw new ConflictException({
        code: 'TRAINER_CONFLICT',
        message: c.sessions.length > 0
          ? `Trainer is already teaching ${c.sessions.map((s) => s.reference).join(', ')} at this time`
          : 'Trainer is unavailable during this period',
        details: c,
      });
    }
  }
}
